package models

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/mynaparrot/plugnmeet-protocol/plugnmeet"
	"github.com/mynaparrot/plugnmeet-server/pkg/config"
	"github.com/mynaparrot/plugnmeet-server/pkg/insights"
	"github.com/mynaparrot/plugnmeet-server/pkg/insights/providers/bailian"
	"github.com/mynaparrot/plugnmeet-server/pkg/insights/providers/management"
	insightsservice "github.com/mynaparrot/plugnmeet-server/pkg/services/insights"
	redisservice "github.com/mynaparrot/plugnmeet-server/pkg/services/redis"
	"github.com/nats-io/nats.go"
)

var ErrMinutesForbidden = errors.New("meeting minutes are unavailable in this room")

func (s *InsightsModel) lockMinutesRoom(roomID string) *minutesRoom {
	for {
		value, ok := s.minutesRooms.Load(roomID)
		if !ok {
			value, _ = s.minutesRooms.LoadOrStore(roomID, new(minutesRoom))
		}
		room := value.(*minutesRoom)
		room.control.Lock()
		if current, _ := s.minutesRooms.Load(roomID); current == room {
			return room
		}
		room.control.Unlock()
	}
}

// Serialize agents and metadata across API replicas as well as local callers.
func (s *InsightsModel) lockInsightsControls(roomID string) (*minutesRoom, func(), error) {
	room := s.lockMinutesRoom(roomID)
	lease := s.redisService.NewLock(redisservice.Prefix+"insights-controls:"+roomID, 60*time.Second)
	ctx, cancel := context.WithTimeout(s.ctx, 12*time.Second)
	defer cancel()
	for {
		acquired, err := lease.TryLock(ctx)
		if err != nil {
			room.control.Unlock()
			return nil, nil, err
		}
		if acquired {
			return room, func() {
				ctx, cancel := context.WithTimeout(context.WithoutCancel(s.ctx), 2*time.Second)
				defer cancel()
				if err := lease.Unlock(ctx); err != nil {
					s.logger.WithError(err).Warn("could not release room insights controls lock")
				}
				room.control.Unlock()
			}, nil
		}
		select {
		case <-ctx.Done():
			room.control.Unlock()
			return nil, nil, ctx.Err()
		case <-time.After(50 * time.Millisecond):
		}
	}
}

func (s *InsightsModel) clearMinutesRoom(roomID string, tableID uint64) {
	if value, ok := s.minutesRooms.Load(roomID); ok {
		room := value.(*minutesRoom)
		room.control.Lock()
		defer room.control.Unlock()
		if tableID == 0 || room.roomTableID.Load() == tableID {
			room.stopSummary()
			s.minutesRooms.CompareAndDelete(roomID, room)
		}
	}
}

func (s *InsightsModel) IngestMinutesFinal(msg *nats.Msg) {
	var event insights.MinutesFinalEvent
	if json.Unmarshal(msg.Data, &event) != nil || event.RoomTableID == 0 {
		return
	}
	if value, ok := s.minutesRooms.Load(event.RoomID); ok {
		room := value.(*minutesRoom)
		if room.roomTableID.Load() == event.RoomTableID {
			room.addFinal(event)
		}
	}
}

// resetMinutesForRoom is called under the controls lock, including when a room ID is reused.
func resetMinutesForRoom(room *minutesRoom, tableID uint64) {
	resetMinutesRoomInstance(room, tableID, "")
}

func resetMinutesRoomInstance(room *minutesRoom, tableID uint64, sid string) {
	if room.roomTableID.Load() == tableID && room.roomSID == sid {
		return
	}
	room.stopSummary()
	room.mu.Lock()
	room.cards, room.lastSeq, room.lastApplied = nil, 0, MinutesRequest{}
	room.roomSID, room.closing, room.archiveCard = sid, false, nil
	room.windowFloor = time.Time{}
	room.roomTableID.Store(tableID)
	room.mu.Unlock()
}

func (s *InsightsModel) ControlMinutes(roomID string, req MinutesRequest) (MinutesSession, error) {
	if IsMeetingNotesDisabled(context.Background(), s.db) {
		return MinutesSession{}, ErrMeetingNotesDisabled
	}
	if s.natsService == nil {
		return MinutesSession{}, ErrMinutesForbidden
	}
	room, unlock, err := s.lockInsightsControls(roomID)
	if err != nil {
		return MinutesSession{}, err
	}
	defer unlock()
	info, meta, err := s.natsService.GetRoomInfoWithMetadata(roomID)
	if err != nil {
		return MinutesSession{}, err
	}
	if info == nil || !s.natsService.IsRoomStatusActive(info.Status) {
		return MinutesSession{}, ErrMinutesForbidden
	}
	resetMinutesRoomInstance(room, info.DbTableId, info.RoomSid)
	features := meta.GetRoomFeatures().GetInsightsFeatures()
	if meta.GetRoomFeatures().GetEndToEndEncryptionFeatures().GetEnabledSelfInsertEncryptionKey() || features == nil {
		return MinutesSession{}, ErrMinutesForbidden
	}
	ignored, err := room.command(req, func(_ string) error {
		return s.applyMinutesAction(room, info, meta, req)
	})
	if err != nil {
		return MinutesSession{}, err
	}
	status, err := s.minutesRuntimeStatus(room, roomID)
	return MinutesSession{MinutesStatus: status, Seq: room.lastSeq, Ignored: ignored}, err
}

func (s *InsightsModel) ReadMinutes(roomID string, since int64, includeCards bool) (MinutesCards, error) {
	if IsMeetingNotesDisabled(context.Background(), s.db) {
		return MinutesCards{MinutesStatus: MinutesStatus{Status: true}, Cards: []MinutesCard{}}, ErrMeetingNotesDisabled
	}
	if s.natsService == nil {
		return MinutesCards{MinutesStatus: MinutesStatus{Status: true}, Cards: []MinutesCard{}}, ErrMinutesForbidden
	}
	room := s.lockMinutesRoom(roomID)
	defer room.control.Unlock()
	info, meta, err := s.natsService.GetRoomInfoWithMetadata(roomID)
	result := MinutesCards{MinutesStatus: MinutesStatus{Status: true}, Cards: []MinutesCard{}}
	if err != nil {
		return result, err
	}
	if info == nil || !s.natsService.IsRoomStatusActive(info.Status) {
		return result, nil
	}
	resetMinutesRoomInstance(room, info.DbTableId, info.RoomSid)
	if meta.GetRoomFeatures().GetEndToEndEncryptionFeatures().GetEnabledSelfInsertEncryptionKey() {
		return result, ErrMinutesForbidden
	}
	result.MinutesStatus, err = s.minutesRuntimeStatus(room, roomID)
	if includeCards {
		result.Cards = room.cardsSince(since)
	}
	return result, err
}

func (s *InsightsModel) minutesRuntimeStatus(room *minutesRoom, roomID string) (MinutesStatus, error) {
	transcription, err := s.agentStatus(insights.ServiceTypeTranscription, roomID)
	if err != nil {
		return MinutesStatus{}, err
	}
	summary := room.summaryRunning()
	if !summary {
		legacy, err := s.agentStatus(insights.ServiceTypeMeetingSummarizing, roomID)
		if err != nil {
			return MinutesStatus{}, err
		}
		summary = legacy.Status
	}
	return MinutesStatus{Status: true, Running: transcription.Status || summary, TranscriptionEnabled: transcription.Status, SummarizationEnabled: summary}, nil
}

func (s *InsightsModel) applyMinutesAction(room *minutesRoom, info *plugnmeet.NatsKvRoomInfo, meta *plugnmeet.RoomMetadata, req MinutesRequest) error {
	features := meta.GetRoomFeatures().GetInsightsFeatures()
	transcription := features.GetTranscriptionFeatures()
	insightsEnabled := s.appConfig.Insights != nil && s.appConfig.Insights.Enabled && features.GetIsAllow()
	switch req.Action {
	case "start_transcription":
		if !insightsEnabled || !transcription.GetIsAllow() {
			return ErrMinutesForbidden
		}
		if err := s.ensureMinutesTranscription(info, meta, transcription); err != nil {
			return err
		}
		if !s.minutesRoomActive(info.RoomId, info.DbTableId, info.RoomSid) {
			return ErrMinutesForbidden
		}
		transcription.IsEnabled = true
		return s.natsService.UpdateAndBroadcastRoomMetadata(info.RoomId, meta)
	case "stop_transcription":
		if err := s.stopMinutesTranscription(info.RoomId, transcription); err != nil {
			return err
		}
		if !s.minutesRoomActive(info.RoomId, info.DbTableId, info.RoomSid) {
			return nil
		}
		return s.natsService.UpdateAndBroadcastRoomMetadata(info.RoomId, meta)
	}

	summary := features.GetAiFeatures().GetMeetingSummarizationFeatures()
	if req.Action == "start" || req.Action == "start_summary" {
		if !insightsEnabled ||
			!features.GetAiFeatures().GetIsAllow() || !summary.GetIsAllow() || (req.Action == "start" && !transcription.GetIsAllow()) {
			return ErrMinutesForbidden
		}
		var summarize minutesSummarizer
		if !room.summaryRunning() {
			ctx, cancel := context.WithTimeout(s.ctx, 5*time.Second)
			var err error
			summarize, _, err = s.prepareMinutesSummarizer(ctx, info.DbTableId)
			cancel()
			if err != nil {
				return err
			}
		}
		if req.Action == "start" {
			if err := s.ensureMinutesTranscription(info, meta, transcription); err != nil {
				return err
			}
			transcription.IsEnabled = true
		}
		if err := s.EndRoomAgentTaskByServiceName(insights.ServiceTypeMeetingSummarizing, info.RoomId, 5*time.Second); err != nil {
			return err
		}
		if !s.minutesRoomActive(info.RoomId, info.DbTableId, info.RoomSid) {
			return ErrMinutesForbidden
		}
		summary.IsEnabled = true
		if err := s.natsService.UpdateAndBroadcastRoomMetadata(info.RoomId, meta); err != nil {
			// An active agent or a partially persisted metadata update is kept observable;
			// retrying the same command reconciles metadata without restarting the agent.
			return err
		}
		var interval time.Duration
		if req.IntervalSeconds != nil {
			interval = minutesInterval(*req.IntervalSeconds)
		}
		if summarize != nil {
			archive := minutesArchive{s.db, info.RoomId, info.DbTableId, info.RoomSid}
			room.mu.Lock()
			room.archiveCard = func(card MinutesCard) error {
				ctx, cancel := context.WithTimeout(context.WithoutCancel(s.ctx), 5*time.Second)
				defer cancel()
				err := archive.addCard(ctx, card)
				if err != nil {
					s.logger.WithField("room_sid", archive.sid).Error("failed to archive meeting summary card")
				}
				return err
			}
			room.mu.Unlock()
		}
		room.startSummary(s.ctx, interval, summarize)
		return nil
	}

	room.stopSummary()
	summaryErr := s.EndRoomAgentTaskByServiceName(insights.ServiceTypeMeetingSummarizing, info.RoomId, 5*time.Second)
	if summaryErr == nil && summary != nil {
		summary.IsEnabled = false
	}
	var transcriptionErr error
	if req.Action == "stop" {
		transcriptionErr = s.stopMinutesTranscription(info.RoomId, transcription)
	}
	if !s.minutesRoomActive(info.RoomId, info.DbTableId, info.RoomSid) {
		return errors.Join(summaryErr, transcriptionErr)
	}
	return errors.Join(summaryErr, transcriptionErr, s.natsService.UpdateAndBroadcastRoomMetadata(info.RoomId, meta))
}

func (s *InsightsModel) stopMinutesTranscription(roomID string, features *plugnmeet.InsightsTranscriptionFeatures) error {
	if err := s.EndRoomAgentTaskByServiceName(insights.ServiceTypeTranscription, roomID, 5*time.Second); err != nil {
		return err
	}
	clearTranscriptionFlags(features)
	return nil
}

func (s *InsightsModel) minutesRoomActive(roomID string, tableID uint64, sid string) bool {
	info, err := s.natsService.GetRoomInfo(roomID)
	return err == nil && info != nil && info.DbTableId == tableID && info.RoomSid == sid && s.natsService.IsRoomStatusActive(info.Status)
}

func clearTranscriptionFlags(features *plugnmeet.InsightsTranscriptionFeatures) {
	if features != nil {
		features.IsEnabled = false
		features.IsEnabledTranslation = false
		features.IsEnabledSpeechSynthesis = false
	}
}

func (s *InsightsModel) prepareMinutesSummarizer(ctx context.Context, meetingId uint64) (minutesSummarizer, string, error) {
	account, service, err := s.appConfig.Insights.GetProviderAccountForService(insights.ServiceTypeMeetingSummarizing)
	if err != nil {
		return nil, "", err
	}
	account, providerType, err := s.applySystemSettingsCredentialsForService(ctx, service, account)
	if err != nil || account == nil {
		return nil, "", errors.Join(errors.New("meeting summarization credentials unavailable"), err)
	}

	switch providerType {
	case config.ProviderManagementPlatform:
		summaryURL := account.GetOptionsString("summary_url", "")
		if summaryURL == "" {
			return nil, "", errors.New("management platform summary URL not configured")
		}
		apiKey := account.Credentials.APIKey
		windowIndex := 0
		// The platform requires an integer meeting id and a 1-based window index
		// per meeting. roomTableId is the stable DB identity for this room.
		return func(ctx context.Context, text string) (string, error) {
			windowIndex++
			summary, err := management.SummarizeWindow(ctx, summaryURL, apiKey, int64(meetingId), windowIndex, text)
			if err != nil && ctx.Err() == nil {
				s.logger.WithError(err).Warn("management platform meeting summary generation failed")
			}
			return summary, err
		}, "management-platform", nil

	default:
		model := service.GetOptionsString("summarize_model", "")
		if model == "" {
			return nil, "", errors.New("meeting summarization model not configured")
		}
		provider, err := insightsservice.NewProvider(&insightsservice.ProviderArgs{
			Ctx: s.ctx, ProviderType: providerType, ProviderAccount: account, ServiceConfig: service, Logger: s.logger, RDS: s.rds,
		})
		if err != nil {
			return nil, "", err
		}
		return func(ctx context.Context, text string) (string, error) {
			summary, err := bailian.SummarizeMeetingText(ctx, provider, model, text)
			if err != nil && ctx.Err() == nil {
				s.logger.WithError(err).Warn("meeting minutes generation failed")
			}
			return summary, err
		}, model, nil
	}
}

func (s *InsightsModel) ensureMinutesTranscription(info *plugnmeet.NatsKvRoomInfo, meta *plugnmeet.RoomMetadata, features *plugnmeet.InsightsTranscriptionFeatures) error {
	state, err := s.agentStatus(insights.ServiceTypeTranscription, info.RoomId)
	if err != nil {
		return err
	}
	if state.Status && state.RoomWide {
		return nil
	}
	langs, err := s.GetSupportedLanguagesForService(s.ctx, insights.ServiceTypeTranscription)
	if err != nil {
		return err
	}
	payload, err := minutesTranscriptionPayload(info, meta, features, langs)
	if err != nil {
		return err
	}
	if state.Status {
		if err := s.EndRoomAgentTaskByServiceName(insights.ServiceTypeTranscription, info.RoomId, 5*time.Second); err != nil {
			return err
		}
	}
	if err := s.ConfigureAgent(payload, 10*time.Second); err != nil {
		// The old targeted agent may already be gone; publish that fact if no replacement started.
		if status, checkErr := s.agentStatus(insights.ServiceTypeTranscription, info.RoomId); checkErr == nil && !status.Status {
			return errors.Join(err, s.broadcastEndTranscription(info.RoomId))
		}
		return err
	}
	return nil
}

func minutesTranscriptionPayload(info *plugnmeet.NatsKvRoomInfo, meta *plugnmeet.RoomMetadata, features *plugnmeet.InsightsTranscriptionFeatures, langs []*plugnmeet.InsightsSupportedLangInfo) (*insights.InsightsTaskPayload, error) {
	var selected *plugnmeet.InsightsSupportedLangInfo
	var allowed []string
	for _, lang := range langs {
		if slices.Contains(features.AllowedSpokenLangs, lang.Code) {
			allowed = append(allowed, lang.Code)
		}
		if lang.Locale == features.GetDefaultSubtitleLang() || lang.Code == features.GetDefaultSubtitleLang() {
			selected = lang
		}
	}
	if selected == nil {
		for _, lang := range langs {
			if lang.Code == "zh" || lang.Code == "zh-CN" {
				selected = lang
				break
			}
		}
	}
	if selected == nil && len(langs) > 0 {
		selected = langs[0]
	}
	if selected == nil {
		return nil, fmt.Errorf("no supported spoken language for meeting minutes")
	}
	if !slices.Contains(allowed, selected.Code) {
		allowed = append(allowed, selected.Code)
	}
	features.AllowedSpokenLangs = allowed
	features.DefaultSubtitleLang = new(selected.Locale)
	opts := insights.TranscriptionOptions{SpokenLang: selected.Code}
	if features.IsEnabledTranslation {
		opts.TransLangs = features.AllowedTransLangs
	}
	options, err := json.Marshal(opts)
	if err != nil {
		return nil, err
	}
	var e2eeKey *string
	if e2ee := meta.GetRoomFeatures().GetEndToEndEncryptionFeatures(); e2ee != nil {
		e2eeKey = e2ee.EncryptionKey
	}
	return &insights.InsightsTaskPayload{
		Task: TaskConfigureAgent, ServiceType: insights.ServiceTypeTranscription, RoomId: info.RoomId,
		RoomTableId: info.DbTableId, RoomE2EEKey: e2eeKey,
		RoomSID: info.RoomSid, HiddenAgent: true, CaptureAllParticipantsTracks: true, Options: options,
		AllowedTransLangs: features.AllowedTransLangs, EnabledTranscriptionTransSynthesis: features.IsEnabledSpeechSynthesis,
	}, nil
}
