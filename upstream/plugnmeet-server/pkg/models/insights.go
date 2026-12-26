package models

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/mynaparrot/plugnmeet-protocol/hooks"
	"github.com/mynaparrot/plugnmeet-protocol/plugnmeet"
	"github.com/mynaparrot/plugnmeet-server/pkg/config"
	"github.com/mynaparrot/plugnmeet-server/pkg/insights"
	insightsservice "github.com/mynaparrot/plugnmeet-server/pkg/services/insights"
	natsservice "github.com/mynaparrot/plugnmeet-server/pkg/services/nats"
	redisservice "github.com/mynaparrot/plugnmeet-server/pkg/services/redis"
	systemsettingservice "github.com/mynaparrot/plugnmeet-server/pkg/services/systemsettings"
	systemsettingstypes "github.com/mynaparrot/plugnmeet-server/pkg/systemsettings/types"
	"github.com/nats-io/nats.go"
	"github.com/nats-io/nats.go/jetstream"
	"github.com/redis/go-redis/v9"
	"github.com/sirupsen/logrus"
	"go.uber.org/fx"
	"gorm.io/gorm"
)

const (
	TaskConfigureAgent            = "configureAgent"
	TaskUserStart                 = "userStart"
	TaskUserEnd                   = "userEnd"
	TaskGetUserStatus             = "getUserStatus"
	TaskGetRoomAgentStatus        = "getRoomAgentStatus"
	TaskEndRoomAgentByServiceName = "endRoomAgentByServiceName"
	TaskEndRoomAllAgents          = "endRoomAllAgents"
)

type AgentTaskResponse struct {
	Status   bool   `json:"status"`
	Msg      string `json:"msg"`
	RoomWide bool   `json:"room_wide,omitempty"`
}

type InsightsModel struct {
	ctx           context.Context
	appConfig     *config.AppConfig
	db            *gorm.DB
	rds           *redis.Client
	natsConn      *nats.Conn
	js            jetstream.JetStream
	logger        *logrus.Entry
	lock          sync.RWMutex
	roomAgents    map[string]*insightsservice.RoomAgent // Maps a unique key (roomName@serviceName) to a dedicated agent
	agentLeases   map[string]*redisservice.Lock
	minutesRooms  sync.Map // room ID -> *minutesRoom
	redisService  *redisservice.RedisService
	natsService   *natsservice.NatsService
	artifactModel *ArtifactModel
}

type InsightsModelArgs struct {
	fx.In
	Ctx           context.Context
	AppConfig     *config.AppConfig
	DB            *gorm.DB
	RDS           *redis.Client
	NatsConn      *nats.Conn
	JS            jetstream.JetStream
	RedisService  *redisservice.RedisService
	NatsService   *natsservice.NatsService
	ArtifactModel *ArtifactModel
	Logger        *logrus.Logger
}

func NewInsightsModel(args InsightsModelArgs) *InsightsModel {
	return &InsightsModel{
		ctx:           args.Ctx,
		appConfig:     args.AppConfig,
		db:            args.DB,
		rds:           args.RDS,
		natsConn:      args.NatsConn,
		js:            args.JS,
		redisService:  args.RedisService,
		natsService:   args.NatsService,
		roomAgents:    make(map[string]*insightsservice.RoomAgent),
		agentLeases:   make(map[string]*redisservice.Lock),
		artifactModel: args.ArtifactModel,
		logger:        args.Logger.WithField("model", "insights"),
	}
}

// ConfigureAgent sends a configuration task and waits for confirmation.
func (s *InsightsModel) ConfigureAgent(payload *insights.InsightsTaskPayload, timeout time.Duration) error {
	s.logger.Infof("Sending request to configure agent for service '%s' in room '%s'", payload.ServiceType, payload.RoomId)

	payload.Deadline = time.Now().Add(timeout)
	p, err := json.Marshal(payload)
	if err != nil {
		return err
	}

	// Use nats request/reply
	msg, err := s.natsConn.Request(insights.InsightsNatsChannel, p, timeout)
	if err != nil {
		return fmt.Errorf("NATS request failed: %w", err)
	}

	var res AgentTaskResponse
	if err := json.Unmarshal(msg.Data, &res); err != nil {
		return fmt.Errorf("failed to parse response from agent: %w", err)
	}

	if !res.Status {
		return fmt.Errorf("agent failed to process task: %s", res.Msg)
	}

	return nil // Success!
}

// ActivateAgentTaskForUser publishes a 'start' message to activate a room agent for a long-running task for a specific user.
func (s *InsightsModel) ActivateAgentTaskForUser(payload *insights.InsightsTaskPayload, timeout time.Duration) error {
	s.logger.Infof("Publishing start agent task request for service '%s' in room '%s' for user '%s'", payload.ServiceType, payload.RoomId, payload.UserId)

	p, err := json.Marshal(payload)
	if err != nil {
		return err
	}

	msg, err := s.natsConn.Request(insights.InsightsNatsChannel, p, timeout)
	if err != nil {
		return fmt.Errorf("NATS request failed: %w", err)
	}

	var res AgentTaskResponse
	if err := json.Unmarshal(msg.Data, &res); err != nil {
		return fmt.Errorf("failed to parse response from agent: %w", err)
	}

	if !res.Status {
		return fmt.Errorf("agent failed to process task: %s", res.Msg)
	}

	return nil
}

// EndAgentTaskForUser now only publishes an 'end' message.
func (s *InsightsModel) EndAgentTaskForUser(payload *insights.InsightsTaskPayload, timeout time.Duration) error {
	s.logger.Infof("Publishing end task request for service '%s' in room '%s' for user '%s'", payload.ServiceType, payload.RoomId, payload.UserId)

	p, err := json.Marshal(payload)
	if err != nil {
		return err
	}

	msg, err := s.natsConn.Request(insights.InsightsNatsChannel, p, timeout)
	if err != nil {
		return fmt.Errorf("NATS request failed: %w", err)
	}

	var res AgentTaskResponse
	if err := json.Unmarshal(msg.Data, &res); err != nil {
		return fmt.Errorf("failed to parse response from agent: %w", err)
	}

	if !res.Status {
		return fmt.Errorf("agent failed to process task: %s", res.Msg)
	}

	return nil // Success!
}

func (s *InsightsModel) EndRoomAgentTaskByServiceName(serviceType insights.ServiceType, roomName string, timeout time.Duration) error {
	s.logger.Infof("Publishing end task request for service '%s' in room '%s'", serviceType, roomName)
	if s.removeAgentForRoom(serviceType, roomName) {
		return nil
	}
	leaseHeld, err := s.agentLeaseHeld(serviceType, roomName)
	if err != nil || !leaseHeld {
		return err
	}

	payload := &insights.InsightsTaskPayload{
		Task:        TaskEndRoomAgentByServiceName,
		ServiceType: serviceType,
		RoomId:      roomName,
		Deadline:    time.Now().Add(timeout),
	}
	p, err := json.Marshal(payload)
	if err != nil {
		return err
	}

	msg, err := s.natsConn.Request(insights.InsightsNatsChannel, p, timeout)
	if err != nil {
		// A timeout is success only if the leader actually released its lease.
		if held, leaseErr := s.agentLeaseHeld(serviceType, roomName); leaseErr == nil && !held {
			return nil
		}
		return fmt.Errorf("NATS request failed: %w", err)
	}

	var res AgentTaskResponse
	if err := json.Unmarshal(msg.Data, &res); err != nil {
		return fmt.Errorf("failed to parse response from agent: %w", err)
	}

	if !res.Status {
		return fmt.Errorf("agent failed to process task: %s", res.Msg)
	}

	return nil // Success!
}

// EndRoomAllAgentTasks will close everything for this room
func (s *InsightsModel) EndRoomAllAgentTasks(roomName string, tableID uint64, sid string) error {
	s.logger.Infof("Publishing end all room tasks request for room '%s'", roomName)
	payload := &insights.InsightsTaskPayload{
		Task: TaskEndRoomAllAgents, RoomId: roomName, RoomTableId: tableID, RoomSID: sid,
	}
	p, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	return s.natsConn.Publish(insights.InsightsNatsChannel, p)
}

// ActivateTextTask performs a direct, stateless text-based task using the configured provider.
func (s *InsightsModel) ActivateTextTask(ctx context.Context, serviceType insights.ServiceType, options []byte) (interface{}, error) {
	// 1. Get the configuration for the requested service.
	targetAccount, serviceConfig, err := s.appConfig.Insights.GetProviderAccountForService(serviceType)
	if err != nil {
		return nil, fmt.Errorf("failed to get provider account for service '%s': %w", serviceType, err)
	}

	// 2. Create the appropriate task using the factory.
	args := &insightsservice.TaskArgs{
		Ctx:             ctx,
		ServiceType:     serviceType,
		AppConf:         s.appConfig,
		NatsConn:        s.natsConn,
		JS:              s.js,
		ServiceConfig:   serviceConfig,
		ProviderAccount: targetAccount,
		NatsService:     s.natsService,
		RedisService:    s.redisService,
		Logger:          s.logger,
	}
	task, err := insightsservice.NewTask(args)
	if err != nil {
		return nil, fmt.Errorf("failed to create task for service '%s': %w", serviceType, err)
	}

	// 3. Run the stateless task and return the results channel.
	return task.RunStateless(ctx, options)
}

// GetSupportedLanguagesForService returns the list of supported languages for a single, specific service.
//
// Contract:
//   - Service configured & healthy: returns the provider's language list.
//   - Service type not defined in insights.services config: returns an empty,
//     non-nil list and no error. Callers must treat an empty list as
//     "this deployment does not offer the service", not as a failure.
//   - Service defined but misconfigured (missing provider/account/credentials):
//     returns an error so genuine configuration problems stay visible.
func (s *InsightsModel) GetSupportedLanguagesForService(ctx context.Context, serviceType insights.ServiceType) ([]*plugnmeet.InsightsSupportedLangInfo, error) {
	if s.appConfig == nil || s.appConfig.Insights == nil {
		return nil, fmt.Errorf("insights feature wasn't configured")
	}
	if _, configured := s.appConfig.Insights.Services[serviceType]; !configured {
		return []*plugnmeet.InsightsSupportedLangInfo{}, nil
	}

	// 1. Get the configuration for the requested service.
	targetAccount, serviceConfig, err := s.appConfig.Insights.GetProviderAccountForService(serviceType)
	if err != nil {
		return nil, fmt.Errorf("failed to get provider account for service '%s': %w", serviceType, err)
	}
	targetAccount, providerType, err := s.applySystemSettingsCredentialsForService(ctx, serviceConfig, targetAccount)
	if err != nil {
		return nil, fmt.Errorf("failed to apply system settings credentials for service '%s': %w", serviceType, err)
	}
	if targetAccount == nil {
		return nil, fmt.Errorf("meeting notes enabled but provider credentials not configured for service '%s'", serviceType)
	}

	// 2. Create a new provider instance on-the-fly.
	args := &insightsservice.ProviderArgs{
		Ctx:             ctx,
		ProviderType:    providerType,
		ProviderAccount: targetAccount,
		ServiceConfig:   serviceConfig,
		RDS:             s.rds,
		Logger:          s.logger,
	}
	provider, err := insightsservice.NewProvider(args)
	if err != nil {
		return nil, fmt.Errorf("failed to create provider for service '%s': %w", serviceType, err)
	}

	// 3. Call the provider's GetSupportedLanguages method and return the results.
	// Here, we assume the 'serviceName' from the config (e.g., "transcription", "translation")
	// is the canonical name the provider understands.
	return provider.GetSupportedLanguages(serviceType), nil
}

func (s *InsightsModel) Shutdown() {
	s.minutesRooms.Range(func(key, _ any) bool {
		s.clearMinutesRoom(key.(string), 0)
		return true
	})
	s.lock.RLock()
	// Find all agents that belong to this room without holding a write lock for the whole loop.
	toShutdown := make([]string, 0)
	for key := range s.roomAgents {
		toShutdown = append(toShutdown, key)
	}
	s.lock.RUnlock()

	// Now, call the safe shutdown method for each.
	for _, key := range toShutdown {
		s.shutdownAndRemoveAgent(key)
	}

	s.logger.Infoln("Insights Service shutdown complete.")
}

// StartProcessingSummarizeJob will be called by the NATS subscription in the controller.
func (s *InsightsModel) StartProcessingSummarizeJob(payload *insights.SummarizeJobPayload, metadata *jetstream.MsgMetadata) (err error) {
	log := s.logger.WithFields(logrus.Fields{
		"roomTableId":  payload.RoomTableId,
		"roomId":       payload.RoomId,
		"filePath":     payload.FilePath,
		"service":      "meeting_summarizing",
		"numDelivered": metadata.NumDelivered,
	})
	log.Infoln("received new meeting summarization job")

	originalPath := payload.FilePath // copy the original path for defer usage
	defer func() {
		if err != nil {
			if insights.SummarizeJobMaxDeliverNum == metadata.NumDelivered || errors.Is(err, insights.ErrUnsupportedSummaryAudio) {
				log.Warn("discarding failed meeting summary audio")
				// so, maximum delivery done, and we can delete the original file to ensure it's remain as orphan
				if s.appConfig.Hooks != nil {
					req := &hooks.DeleteHookData{
						InputPath:    originalPath,
						HookFileType: hooks.HookFileTypeArtifact,
					}
					if _, err := s.appConfig.Hooks.RunDeleteHook(req, log); err != nil {
						log.WithError(err).Error("delete hook pipeline failed")
					}
				} else {
					if _, err := s.artifactModel.MoveToTrash(originalPath); err != nil {
						log.WithError(err).Error("failed to delete file")
					}
				}
			}
		}
	}()

	// 1. Get the configuration for the service.
	targetAccount, serviceConfig, err := s.appConfig.Insights.GetProviderAccountForService(insights.ServiceTypeMeetingSummarizing)
	if err != nil {
		log.WithError(err).Error("failed to get provider account")
		return err
	}
	providerType := serviceConfig.Provider
	if providerType == config.ProviderBailian {
		return insights.ErrUnsupportedSummaryAudio
	}

	// 1.5. Configuration bridge: if system settings has meeting notes enabled with
	// decrypted credentials for the selected provider, use them instead of config.yaml.
	// This is a server-side private path - credentials never leave this function.
	if s.db != nil {
		targetAccount, providerType, err = s.applySystemSettingsCredentials(s.ctx, targetAccount, serviceConfig)
		if err != nil {
			log.WithError(err).Error("failed to apply system settings credentials")
			return err
		}
		if targetAccount == nil {
			err = fmt.Errorf("meeting notes enabled but provider credentials not configured")
			log.Error(err.Error())
			return err
		}
	}
	if providerType == config.ProviderManagementPlatform {
		// The management platform summarizes text windows, not audio files.
		return insights.ErrUnsupportedSummaryAudio
	}

	// 2. Create a new provider instance.
	args := &insightsservice.ProviderArgs{
		Ctx:             s.ctx,
		ProviderType:    providerType,
		ProviderAccount: targetAccount,
		ServiceConfig:   serviceConfig,
		RDS:             s.rds,
		Logger:          log,
	}
	provider, err := insightsservice.NewProvider(args)
	if err != nil {
		log.WithError(err).Error("failed to create provider")
		return err
	}

	summarizeModel, ok := serviceConfig.Options["summarize_model"].(string)
	if !ok {
		err = fmt.Errorf("summarize_model not configured for meeting_summarizing service")
		log.Error(err.Error())
		return err
	}
	userPrompt := string(payload.Options)

	// download the file to local
	if s.appConfig.Hooks != nil {
		req := &hooks.DownloadHookData{
			InputPath:    payload.FilePath,
			HookFileType: hooks.HookFileTypeArtifact,
		}
		outputDir := filepath.Join(*s.appConfig.ArtifactsSettings.StoragePath, strings.ToLower(plugnmeet.RoomArtifactType_MEETING_SUMMARY.String()), payload.RoomId)
		res, err := s.appConfig.Hooks.RunDownloadHook(s.ctx, req, &outputDir, time.Minute*3, log)
		if err != nil {
			log.WithError(err).Error("download hook pipeline failed")
			return err
		}
		if res != nil && res.OutputPath != "" {
			defer os.RemoveAll(outputDir) // delete the dir when we're done
			payload.FilePath = res.OutputPath
		}
	}

	// 3. Start the batch job.
	jobId, fileName, err := provider.StartBatchSummarizeAudioFile(s.ctx, payload.FilePath, summarizeModel, userPrompt)
	if err != nil {
		log.WithError(err).Error("failed to start batch summarization job")
		return err
	}
	log.Infof("Successfully added batch job with ID: %s for fileName: %s", jobId, fileName)

	pendingJob := &insights.SummarizePendingJobPayload{
		RoomTableId:      payload.RoomTableId,
		JobId:            jobId,
		FileName:         fileName,
		OriginalFilePath: payload.FilePath,
		CreatedAt:        time.Now().Format(time.RFC3339),
	}

	marshal, err := json.Marshal(&pendingJob)
	if err != nil {
		log.WithError(err).Error("failed to marshal pending job")
		return err
	}

	data := map[string]string{
		jobId: string(marshal),
	}

	// 4. Store the job ID in Redis for the janitor to track.
	if err = s.rds.HSet(s.ctx, insights.PendingSummarizeJobRedisKey, data).Err(); err != nil {
		log.WithError(err).Error("failed to store pending summarization job in Redis")
		return err
	}

	log.Infof("Successfully registered new batch job with ID: %s for fileName: %s", jobId, fileName)
	return nil
}

func (s *InsightsModel) OnAfterRoomEnded(dbTableId uint64, roomId, roomSid string) {
	log := s.logger.WithFields(logrus.Fields{
		"room_id":       roomId,
		"room_sid":      roomSid,
		"room_table_id": dbTableId,
		"method":        "OnAfterRoomEnded",
	})

	s.finishMinutesRoom(roomId, dbTableId, roomSid)
	if err := s.EndRoomAllAgentTasks(roomId, dbTableId, roomSid); err != nil {
		log.WithError(err).Error("Error in agent task cleanup")
	}

	s.artifactModel.CreateAllRoomUsageArtifacts(roomId, roomSid, dbTableId, log)
}

// applySystemSettingsCredentials checks if system settings has meeting notes enabled
// with decrypted credentials for the selected provider. If so, it returns a new
// ProviderAccount with the decrypted credentials, suitable for creating an Insights provider.
//
// SECURITY: This function handles plaintext credentials. The returned ProviderAccount
// must ONLY be used to create a provider instance and must never be:
//   - serialized into HTTP responses
//   - stored in room metadata
//   - written to logs
//   - sent to any client
//
// Returns:
//   - (account, provider, nil) if system settings provides valid credentials
//     (or no override is needed), where provider is the effective provider type
//   - (nil, provider, nil) if meeting notes is enabled but required credentials
//     or endpoints are missing
//   - (nil, "", err) on unexpected errors
func (s *InsightsModel) applySystemSettingsCredentials(ctx context.Context, account *config.ProviderAccount, serviceConfig *config.ServiceConfig) (*config.ProviderAccount, config.ProviderType, error) {
	settingsModel := systemsettingservice.NewProductAdminSystemSettingsModel(s.db, s.appConfig.Client.Secret, s.logger.Logger)
	runtimeCfg, err := settingsModel.GetMeetingNotesRuntimeConfig(ctx)
	if err != nil {
		return nil, "", fmt.Errorf("failed to read meeting notes runtime config: %w", err)
	}
	return applyMeetingNotesRuntimeCredentials(runtimeCfg, account, serviceConfig.Provider)
}

func (s *InsightsModel) applySystemSettingsCredentialsForService(ctx context.Context, serviceConfig *config.ServiceConfig, account *config.ProviderAccount) (*config.ProviderAccount, config.ProviderType, error) {
	if serviceConfig.Provider != config.ProviderBailian && serviceConfig.Provider != config.ProviderManagementPlatform {
		return account, serviceConfig.Provider, nil
	}
	return s.applySystemSettingsCredentials(ctx, account, serviceConfig)
}

// withProvider returns a service config whose provider type is the effective one,
// copying the struct only when it differs so the shared config.yaml entry is
// never mutated by a runtime override.
func withProvider(serviceConfig *config.ServiceConfig, provider config.ProviderType) *config.ServiceConfig {
	if serviceConfig == nil || serviceConfig.Provider == provider {
		return serviceConfig
	}
	cp := *serviceConfig
	cp.Provider = provider
	return &cp
}

// applyMeetingNotesRuntimeCredentials resolves the effective provider account
// and provider type for a service, overriding the config.yaml account with
// decrypted system-settings credentials when meeting notes is enabled for the
// selected provider.
//
// It returns the fallback provider (the config.yaml service provider) when
// meeting notes is disabled or the selected provider is unknown, so existing
// Azure/Google/OpenAI and Bailian behavior is preserved. An empty apiKey is
// acceptable for management-platform: the platform token is managed by the
// Jigasi deployment, so it must not be treated as "credentials unavailable".
func applyMeetingNotesRuntimeCredentials(runtimeCfg *systemsettingstypes.MeetingNotesRuntimeConfig, account *config.ProviderAccount, fallbackProvider config.ProviderType) (*config.ProviderAccount, config.ProviderType, error) {
	// If meeting notes is globally disabled, do not override.
	if !runtimeCfg.Enabled {
		return account, fallbackProvider, nil
	}

	// Only apply credentials for the selected provider.
	// This does not affect Azure/Google/OpenAI existing capabilities.
	switch runtimeCfg.Provider {
	case "bailian":
		// Validate required Bailian fields
		if runtimeCfg.BailianAsrApiKey == "" || runtimeCfg.BailianWorkspaceId == "" {
			return nil, config.ProviderBailian, nil // enabled but missing required credentials
		}

		// Create a copy of the account with decrypted credentials
		newAccount := &config.ProviderAccount{
			ID: account.ID,
			Credentials: config.CredentialsConfig{
				APIKey: runtimeCfg.BailianAsrApiKey,
				Region: "", // not used for Bailian
			},
			Options: map[string]interface{}{},
		}
		// Copy existing options
		for k, v := range account.Options {
			newAccount.Options[k] = v
		}
		// Override with system settings values
		newAccount.Options["workspace_id"] = runtimeCfg.BailianWorkspaceId
		if runtimeCfg.BailianAsrAppKey != "" {
			newAccount.Options["asr_model"] = runtimeCfg.BailianAsrAppKey
		}
		if runtimeCfg.BailianLlmApiKey != "" {
			newAccount.Options["llm_api_key"] = runtimeCfg.BailianLlmApiKey
		}
		if runtimeCfg.BailianLlmModelId != "" {
			newAccount.Options["llm_model"] = runtimeCfg.BailianLlmModelId
		}
		return newAccount, config.ProviderBailian, nil

	case "management-platform":
		// Require the three endpoint URLs; the apiKey may be empty by design
		// (the platform token is managed by the Jigasi deployment config).
		if runtimeCfg.MgmtPlatformUrl == "" || runtimeCfg.MgmtSummaryUrl == "" || runtimeCfg.MgmtMinutesUrl == "" {
			return nil, config.ProviderManagementPlatform, nil // enabled but not configured
		}

		newAccount := &config.ProviderAccount{
			ID: "system-settings-management-platform",
			Credentials: config.CredentialsConfig{
				APIKey: runtimeCfg.MgmtApiKey,
				Region: "",
			},
			Options: map[string]interface{}{
				"platform_url": runtimeCfg.MgmtPlatformUrl,
				"summary_url":  runtimeCfg.MgmtSummaryUrl,
				"minutes_url":  runtimeCfg.MgmtMinutesUrl,
			},
		}
		return newAccount, config.ProviderManagementPlatform, nil

	default:
		// Unknown provider - do not override
		return account, fallbackProvider, nil
	}
}
