package models

import (
	"context"
	"encoding/json"
	"fmt"
	"math/rand"
	"time"

	"github.com/mynaparrot/plugnmeet-protocol/plugnmeet"
	"github.com/mynaparrot/plugnmeet-server/pkg/insights"
	insightsservice "github.com/mynaparrot/plugnmeet-server/pkg/services/insights"
	redisservice "github.com/mynaparrot/plugnmeet-server/pkg/services/redis"
	"github.com/nats-io/nats.go"
	"google.golang.org/protobuf/proto"
)

// getAgentKey creates a unique identifier for an agent using the new robust format.
// NEW FORMAT: {roomId}@{serviceName}
func getAgentKey(roomName string, serviceType insights.ServiceType) string {
	return fmt.Sprintf("%s@%s", roomName, serviceType)
}

// HandleIncomingAgentTask is the core logic that runs on every server.
func (s *InsightsModel) HandleIncomingAgentTask(msg *nats.Msg) {
	payload := new(insights.InsightsTaskPayload)
	err := json.Unmarshal(msg.Data, &payload)
	if err != nil {
		s.logger.WithError(err).Error("failed to unmarshal insights task payload")
		return
	}
	if !payload.Deadline.IsZero() && !time.Now().Before(payload.Deadline) {
		return
	}

	// Create a helper function to send the reply
	reply := func(status bool, message string) {
		if msg.Reply == "" {
			// Not a request, just a fire-and-forget message
			return
		}
		res := &AgentTaskResponse{Status: status, Msg: message}
		resBytes, _ := json.Marshal(res)
		err := s.natsConn.Publish(msg.Reply, resBytes)
		if err != nil {
			s.logger.WithError(err).Error("failed to publish reply")
		}
	}

	if payload.Task == TaskGetRoomAgentStatus {
		key := getAgentKey(payload.RoomId, payload.ServiceType)
		s.lock.RLock()
		agent := s.roomAgents[key]
		s.lock.RUnlock()
		if agent != nil {
			res, _ := json.Marshal(AgentTaskResponse{Status: agent.IsRunning(), RoomWide: agent.CapturesWholeRoom()})
			_ = msg.Respond(res)
		}
		return
	}
	if payload.Task == TaskUserEnd {
		if ok := s.endLocalAgentTask(payload.ServiceType, payload.RoomId, payload.UserId); ok {
			reply(true, "agent task ended for user successfully")
		}
		return
	} else if payload.Task == TaskEndRoomAgentByServiceName {
		if ok := s.removeAgentForRoom(payload.ServiceType, payload.RoomId); ok {
			reply(true, "agent removed successfully")
		}
		return
	} else if payload.Task == TaskEndRoomAllAgents {
		// Never block the NATS subscription on the same control lock an HTTP
		// command may be holding while waiting for a NATS reply.
		go s.cleanupEndedInsightsRoom(payload.RoomId, payload.RoomTableId, payload.RoomSID)
		return
	} else if payload.Task == TaskGetUserStatus {
		key := getAgentKey(payload.RoomId, payload.ServiceType)
		s.lock.RLock()
		agent, ok := s.roomAgents[key]
		s.lock.RUnlock()

		if ok { // This server is the leader
			serviceType, opts, isActive := agent.GetUserTaskOptions(payload.UserId)
			t, _ := insights.FromServiceType(serviceType)
			res := &plugnmeet.InsightsGetUserStatusRes{
				ServiceType: t,
				IsActive:    isActive,
			}
			switch serviceType {
			case insights.ServiceTypeTranscription:
				options := &insights.TranscriptionOptions{}
				if err := json.Unmarshal(opts, &options); err == nil {
					res.SpokenLang = &options.SpokenLang
					res.AllowedTranscriptionStorage = &options.AllowedTranscriptionStorage
				}
			}
			if marshal, err := proto.Marshal(res); err == nil {
				err := msg.Respond(marshal)
				if err != nil {
					s.logger.WithError(err).Error("failed to respond to user status request")
				}
			}
		}
		// Non-leaders simply ignore the request and do not reply.
		return
	}

	if payload.Task == TaskConfigureAgent {
		if payload.RoomSID != "" && !s.minutesRoomActive(payload.RoomId, payload.RoomTableId, payload.RoomSID) {
			reply(false, "room agent start expired")
			return
		}
		key := getAgentKey(payload.RoomId, payload.ServiceType)

		// 1. Check if we are the leader and the agent is already running locally.
		s.lock.RLock()
		agent, ok := s.roomAgents[key]
		s.lock.RUnlock()

		if ok {
			if !agent.IsRunning() || agent.RoomTableID() != payload.RoomTableId || (payload.RoomSID != "" && agent.RoomSID() != payload.RoomSID) {
				s.shutdownAgent(key, agent)
				ok = false
			}
		}
		if ok {
			// We are the leader. This is an UPDATE request.
			s.logger.Infof("updating configuration for running agent: %s", key)
			if payload.CaptureAllParticipantsTracks {
				if !agent.CapturesWholeRoom() {
					reply(false, "targeted agent must be stopped before enabling room-wide capture")
					return
				}
			} else {
				agent.UpdateAllowedUsers(payload.TargetUsers)
			}
			reply(true, "agent configured successfully")
			return // The update is done.
		}

		// 2. If no local agent, this is a BOOT request.
		// ADD JITTER: Wait for a random period to avoid a thundering herd on Redis.
		time.Sleep(time.Duration(rand.Intn(250)) * time.Millisecond)
		if !payload.Deadline.IsZero() && !time.Now().Before(payload.Deadline) {
			return
		}

		// Now, try to become the leader.
		redisLock := s.redisService.NewLock(key, 30*time.Second)
		isLeader, err := redisLock.TryLock(s.ctx)
		if err != nil {
			s.logger.WithError(err).Error("failed leader election attempt")
			reply(false, "failed leader election attempt")
			return
		}

		if isLeader {
			s.logger.Infof("Acquired leadership for agent '%s'", key)
			// Create the agent...
			if err := s.manageLocalAgent(payload, redisLock); err != nil {
				s.logger.WithError(err).Error("failed to manage local agent")
				reply(false, "failed to manage local agent")
				return
			}

			s.lock.RLock()
			newAgent, ok := s.roomAgents[key]
			s.lock.RUnlock()
			if !ok || newAgent == nil {
				s.logger.Warnf("agent '%s' disappeared before activation", key)
				reply(false, "agent not available")
				return
			}
			if payload.CaptureAllParticipantsTracks {
				newAgent.ActivateRoomWideTask()
			} else {
				newAgent.UpdateAllowedUsers(payload.TargetUsers)
			}
			reply(true, "agent configured successfully")
		}

	} else if payload.Task == TaskUserStart {
		key := getAgentKey(payload.RoomId, payload.ServiceType)
		s.lock.RLock()
		agent, ok := s.roomAgents[key]
		s.lock.RUnlock()

		if !ok {
			// not exist in this server
			return
		}

		err := agent.ActivateTaskForUser(payload.UserId, payload.Options)
		if err != nil {
			s.logger.WithError(err).Errorf("failed to activate task for user %s", payload.UserId)
			reply(false, "failed to manage local agent")
			return
		}
		reply(true, "agent configured successfully")
	}
}

// manageLocalAgent now only creates the agent. The user activation is separate.
func (s *InsightsModel) manageLocalAgent(payload *insights.InsightsTaskPayload, redisLock *redisservice.Lock) error {
	key := getAgentKey(payload.RoomId, payload.ServiceType)

	s.lock.Lock()
	if _, ok := s.roomAgents[key]; ok {
		// Agent already exists, nothing to do.
		s.lock.Unlock()
		return nil
	}
	s.lock.Unlock()
	roomInfo, err := s.natsService.GetRoomInfo(payload.RoomId)
	if err != nil || roomInfo == nil || roomInfo.DbTableId != payload.RoomTableId ||
		(payload.RoomSID != "" && roomInfo.RoomSid != payload.RoomSID) || !s.natsService.IsRoomStatusActive(roomInfo.Status) {
		_ = redisLock.Unlock(s.ctx)
		return fmt.Errorf("room is no longer active")
	}
	payload.RoomSID = roomInfo.RoomSid

	s.logger.Infof("no agent found for service '%s' in room %s, creating a new one", payload.ServiceType, payload.RoomId)

	// Use the new helper method to get both configs
	targetAccount, serviceConfig, err := s.appConfig.Insights.GetProviderAccountForService(payload.ServiceType)
	if err != nil {
		_ = redisLock.Unlock(s.ctx)
		return err
	}
	targetAccount, providerType, err := s.applySystemSettingsCredentialsForService(s.ctx, serviceConfig, targetAccount)
	if err != nil {
		_ = redisLock.Unlock(s.ctx)
		return err
	}
	if targetAccount == nil {
		_ = redisLock.Unlock(s.ctx)
		return fmt.Errorf("meeting notes enabled but provider credentials not configured")
	}

	// Route the room agent through the effective provider (e.g. management-platform
	// when selected in system settings) without mutating the shared config entry.
	serviceConfig = withProvider(serviceConfig, providerType)

	args := &insightsservice.RoomAgentArgs{
		Ctx:             s.ctx,
		AppConf:         s.appConfig,
		NatsConn:        s.natsConn,
		JS:              s.js,
		ServiceConfig:   serviceConfig,
		ProviderAccount: targetAccount,
		NatsService:     s.natsService,
		RedisService:    s.redisService,
		Logger:          s.logger,
		Payload:         payload,
	}
	if payload.ServiceType == insights.ServiceTypeTranscription {
		args.ArchiveFinal = s.minutesFinalPublisher(roomInfo, payload.CaptureAllParticipantsTracks)
	}

	// NOTE: no lock is held here on purpose. NewRoomAgent performs token generation
	// and a blocking LiveKit room join, which must not stall other agent operations.
	agent, err := insightsservice.NewRoomAgent(args)
	if err != nil {
		_ = redisLock.Unlock(s.ctx)
		return fmt.Errorf("failed to create insights agent: %w", err)
	}
	current, err := s.natsService.GetRoomInfo(payload.RoomId)
	if err != nil || current == nil || current.RoomSid != payload.RoomSID || current.DbTableId != payload.RoomTableId ||
		!s.natsService.IsRoomStatusActive(current.Status) || (!payload.Deadline.IsZero() && !time.Now().Before(payload.Deadline)) {
		agent.Shutdown()
		_ = redisLock.Unlock(s.ctx)
		return fmt.Errorf("room agent start expired")
	}

	s.lock.Lock()
	if _, ok := s.roomAgents[key]; ok {
		// Another goroutine created the agent while we were working.
		// Shut down the one we just created to avoid leaking it.
		s.lock.Unlock()
		agent.Shutdown()
		return nil
	}
	s.roomAgents[key] = agent
	s.agentLeases[key] = redisLock
	s.lock.Unlock()

	go s.superviseAgent(agent, redisLock)
	return nil
}

// superviseAgent is the "Janitor" that maintains leadership and health.
func (s *InsightsModel) superviseAgent(agent *insightsservice.RoomAgent, redisLock *redisservice.Lock) {
	ticker := time.NewTicker(15 * time.Second)
	defer ticker.Stop()

	key := getAgentKey(agent.Room.Name(), agent.GetServiceType())
	s.logger.Infof("Supervisor started for agent '%s'", key)

	for {
		select {
		case <-ticker.C:
			if err := redisLock.Refresh(s.ctx); err != nil {
				s.logger.Warnf("Lost leadership for agent '%s', shutting down.", key)
				if s.shutdownAgent(key, agent) {
					s.reconcileExitedAgent(agent)
				}
				return
			}
		case <-agent.Ctx.Done():
			s.logger.Infof("Agent for '%s' context was canceled, shutting down.", key)
			if s.shutdownAgent(key, agent) {
				s.reconcileExitedAgent(agent)
			}
			return
		}
	}
}

// endLocalAgentTask is the internal method for the leader to use.
func (s *InsightsModel) endLocalAgentTask(serviceType insights.ServiceType, roomName, userId string) bool {
	key := getAgentKey(roomName, serviceType)
	s.lock.RLock()
	agent, ok := s.roomAgents[key]
	s.lock.RUnlock()

	if ok {
		agent.EndTasksForUser(userId)
	}
	return ok
}

// shutdownAndRemoveAgent is the internal method that safely shuts down and removes a single agent.
func (s *InsightsModel) shutdownAndRemoveAgent(key string) bool {
	s.lock.RLock()
	agent := s.roomAgents[key]
	s.lock.RUnlock()
	if agent == nil {
		return false
	}
	s.shutdownAgent(key, agent)
	return true
}

func (s *InsightsModel) shutdownAgent(key string, agent *insightsservice.RoomAgent) bool {
	agent.Shutdown()
	s.lock.Lock()
	if s.roomAgents[key] != agent {
		s.lock.Unlock()
		return false
	}
	lease := s.agentLeases[key]
	delete(s.roomAgents, key)
	delete(s.agentLeases, key)
	s.lock.Unlock()
	ctx, cancel := context.WithTimeout(context.WithoutCancel(s.ctx), 2*time.Second)
	defer cancel()
	if err := lease.Unlock(ctx); err != nil {
		s.logger.WithError(err).Warn("could not release insights agent lease")
	}
	return true
}

func (s *InsightsModel) reconcileExitedAgent(agent *insightsservice.RoomAgent) {
	roomID := agent.Room.Name()
	if !s.minutesRoomActive(roomID, agent.RoomTableID(), agent.RoomSID()) {
		return
	}
	room, unlock, err := s.lockInsightsControls(roomID)
	if err != nil {
		return
	}
	defer unlock()
	if !s.minutesRoomActive(roomID, agent.RoomTableID(), agent.RoomSID()) {
		return
	}
	status, err := s.agentStatus(agent.GetServiceType(), roomID)
	if err != nil || status.Status {
		return
	}
	if agent.GetServiceType() == insights.ServiceTypeTranscription {
		_ = s.broadcastEndTranscription(roomID)
	} else if agent.GetServiceType() == insights.ServiceTypeMeetingSummarizing && !room.summaryRunning() {
		_ = s.clearLegacySummaryFlag(roomID)
	}
}

func (s *InsightsModel) agentLeaseHeld(service insights.ServiceType, roomID string) (bool, error) {
	ctx, cancel := context.WithTimeout(s.ctx, 2*time.Second)
	defer cancel()
	count, err := s.rds.Exists(ctx, getAgentKey(roomID, service)).Result()
	return count > 0, err
}

func (s *InsightsModel) agentStatus(service insights.ServiceType, roomID string) (AgentTaskResponse, error) {
	key := getAgentKey(roomID, service)
	s.lock.RLock()
	agent := s.roomAgents[key]
	s.lock.RUnlock()
	if agent != nil {
		return AgentTaskResponse{Status: agent.IsRunning(), RoomWide: agent.CapturesWholeRoom()}, nil
	}
	held, err := s.agentLeaseHeld(service, roomID)
	if err != nil || !held {
		return AgentTaskResponse{}, err
	}
	p, err := json.Marshal(insights.InsightsTaskPayload{Task: TaskGetRoomAgentStatus, ServiceType: service, RoomId: roomID})
	if err != nil {
		return AgentTaskResponse{}, err
	}
	msg, err := s.natsConn.Request(insights.InsightsNatsChannel, p, 2*time.Second)
	if err != nil {
		if held, leaseErr := s.agentLeaseHeld(service, roomID); leaseErr == nil && !held {
			return AgentTaskResponse{}, nil
		}
		return AgentTaskResponse{}, err
	}
	var res AgentTaskResponse
	err = json.Unmarshal(msg.Data, &res)
	return res, err
}

func (s *InsightsModel) removeAgentForRoom(serviceType insights.ServiceType, roomName string) bool {
	s.logger.Infof("removing agent for service '%s' in room '%s'", serviceType, roomName)
	key := getAgentKey(roomName, serviceType)
	return s.shutdownAndRemoveAgent(key)
}

// removeAgentsForRoom now uses the new shutdownAndRemoveAgent method.
func (s *InsightsModel) cleanupEndedInsightsRoom(roomName string, tableID uint64, sid string) {
	if roomName == "" || tableID == 0 || sid == "" {
		return
	}
	s.closeMinutesRoom(roomName, tableID, sid)
	s.lock.RLock()
	// Find all agents that belong to this room without holding a write lock for the whole loop.
	agents := make(map[string]*insightsservice.RoomAgent)
	for key, agent := range s.roomAgents {
		if agent.Room.Name() == roomName && agent.RoomTableID() == tableID && agent.RoomSID() == sid {
			agents[key] = agent
		}
	}
	s.lock.RUnlock()

	// Now, call the safe shutdown method for each key.
	for key, agent := range agents {
		s.shutdownAgent(key, agent)
	}

	if len(agents) > 0 {
		s.logger.Infof("removed %d insights agents for room %s", len(agents), roomName)
	}
}
