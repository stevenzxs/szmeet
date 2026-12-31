package models

import (
	"context"
	"encoding/json"
	"os"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/mynaparrot/plugnmeet-protocol/plugnmeet"
	"github.com/mynaparrot/plugnmeet-server/pkg/config"
	"github.com/mynaparrot/plugnmeet-server/pkg/insights"
	natsservice "github.com/mynaparrot/plugnmeet-server/pkg/services/nats"
	redisservice "github.com/mynaparrot/plugnmeet-server/pkg/services/redis"
	"github.com/nats-io/nats.go"
	"github.com/nats-io/nats.go/jetstream"
	"github.com/redis/go-redis/v9"
	"github.com/sirupsen/logrus"
	"github.com/stretchr/testify/require"
)

func TestMinutesTranscriptionControl(t *testing.T) {
	natsURL, redisAddr := os.Getenv("TEST_NATS_URL"), os.Getenv("TEST_REDIS_HOST")
	if natsURL == "" || redisAddr == "" {
		t.Skip("requires disposable JetStream and Redis fixtures (TEST_NATS_URL and TEST_REDIS_HOST)")
	}
	ctx := t.Context()
	nc, err := nats.Connect(natsURL, nats.Timeout(2*time.Second))
	require.NoError(t, err)
	t.Cleanup(nc.Close)
	js, err := jetstream.New(nc)
	require.NoError(t, err)
	rds := redis.NewClient(&redis.Options{Addr: redisAddr})
	t.Cleanup(func() { _ = rds.Close() })
	require.NoError(t, rds.Ping(ctx).Err())
	roomID, ttl := "minutes-"+uuid.NewString(), time.Minute
	app := &config.AppConfig{
		Insights: newTestInsightsConfig(map[insights.ServiceType]*config.ServiceConfig{
			insights.ServiceTypeTranscription: {Provider: config.ProviderBailian, ID: "system-settings-bailian"},
		}),
		NatsInfo:  config.NatsInfo{DefaultTTL: &ttl, RoomStreamName: roomID, Subjects: config.NatsSubjects{SystemPublic: "test.public"}},
		RedisInfo: config.RedisInfo{DefaultTTL: &ttl},
	}
	logger := logrus.New()
	roomStore := natsservice.New(natsservice.Args{Ctx: ctx, App: app, Nc: nc, Js: js, Logger: logger})
	model := NewInsightsModel(InsightsModelArgs{Ctx: ctx, AppConfig: app, RDS: rds, NatsConn: nc, NatsService: roomStore,
		RedisService: redisservice.New(redisservice.Args{Ctx: ctx, App: app, Rc: rds, Logger: logger}), Logger: logger})
	meta := newRoomCreateReqWithTranslation(true).Metadata // No AI or summary permissions.
	transcription := meta.RoomFeatures.InsightsFeatures.TranscriptionFeatures
	transcription.IsEnabledTranslation = true
	transcription.IsEnabledSpeechSynthesis = true
	_, err = roomStore.AddRoom(1, roomID, "", nil, nil, meta)
	require.NoError(t, err)
	t.Cleanup(func() { _ = js.DeleteKeyValue(context.Background(), natsservice.ConsolidatedRoomBucketPrefix+roomID) })
	_, err = js.CreateStream(ctx, jetstream.StreamConfig{Name: roomID, Subjects: []string{"test.public." + roomID + ".system"}})
	require.NoError(t, err)
	t.Cleanup(func() { _ = js.DeleteStream(context.Background(), roomID) })
	key := getAgentKey(roomID, insights.ServiceTypeTranscription)
	t.Cleanup(func() { _ = rds.Del(context.Background(), key).Err() })
	var starts, stops, otherTasks atomic.Int32
	var failStop atomic.Bool
	_, err = nc.Subscribe(insights.InsightsNatsChannel, func(msg *nats.Msg) {
		var req insights.InsightsTaskPayload
		if json.Unmarshal(msg.Data, &req) != nil || req.RoomId != roomID {
			return
		}
		response := AgentTaskResponse{Status: true, RoomWide: true}
		if req.ServiceType != insights.ServiceTypeTranscription {
			otherTasks.Add(1)
			response.Status = false
		} else {
			switch req.Task {
			case TaskConfigureAgent:
				response.Status = starts.Add(1) > 1 && rds.Set(ctx, key, "test", ttl).Err() == nil
			case TaskEndRoomAgentByServiceName:
				stops.Add(1)
				response.Status = !failStop.Load() && rds.Del(ctx, key).Err() == nil
			case TaskGetRoomAgentStatus:
			default:
				otherTasks.Add(1)
				response.Status = false
			}
		}
		payload, _ := json.Marshal(response)
		_ = msg.Respond(payload)
	})
	require.NoError(t, err)
	require.NoError(t, nc.Flush())
	readMetadata := func() *plugnmeet.RoomMetadata {
		t.Helper()
		current, err := roomStore.GetRoomMetadataStruct(roomID)
		require.NoError(t, err)
		return current
	}
	readFlags := func() *plugnmeet.InsightsTranscriptionFeatures {
		return readMetadata().GetRoomFeatures().GetInsightsFeatures().GetTranscriptionFeatures()
	}
	start := MinutesRequest{Action: "start_transcription", Seq: 10}
	app.Insights.Enabled = false
	_, err = model.ControlMinutes(roomID, start)
	require.ErrorIs(t, err, ErrMinutesForbidden)
	app.Insights.Enabled = true
	transcription.IsAllow = false
	require.NoError(t, roomStore.UpdateAndBroadcastRoomMetadata(roomID, meta))
	_, err = model.ControlMinutes(roomID, start)
	require.ErrorIs(t, err, ErrMinutesForbidden)
	transcription.IsAllow = true
	meta.RoomFeatures.InsightsFeatures.IsAllow = false
	require.NoError(t, roomStore.UpdateAndBroadcastRoomMetadata(roomID, meta))
	_, err = model.ControlMinutes(roomID, start)
	require.ErrorIs(t, err, ErrMinutesForbidden)
	meta.RoomFeatures.InsightsFeatures.IsAllow = true
	require.NoError(t, roomStore.UpdateAndBroadcastRoomMetadata(roomID, meta))
	require.Zero(t, starts.Load())

	_, err = model.ControlMinutes(roomID, start)
	require.ErrorContains(t, err, "agent failed to process task")
	stale, err := model.ControlMinutes(roomID, MinutesRequest{Action: "stop_transcription", Seq: 9})
	require.NoError(t, err)
	require.True(t, stale.Ignored)
	require.EqualValues(t, 10, stale.Seq)
	require.False(t, stale.Running)
	started, err := model.ControlMinutes(roomID, start)
	require.NoError(t, err)
	require.Equal(t, MinutesSession{MinutesStatus: MinutesStatus{Status: true, Running: true, TranscriptionEnabled: true}, Seq: 10}, started)
	require.True(t, readFlags().IsEnabled)
	metadataID := readMetadata().GetMetadataId()
	duplicate, err := model.ControlMinutes(roomID, MinutesRequest{Action: start.Action, Seq: start.Seq})
	require.NoError(t, err)
	require.Equal(t, started, duplicate)
	require.EqualValues(t, 2, starts.Load())
	require.Equal(t, metadataID, readMetadata().GetMetadataId())

	room := model.lockMinutesRoom(roomID)
	room.startSummary(ctx, 15*time.Second, func(context.Context, string) (string, error) { return "保留卡片", nil })
	t.Cleanup(room.stopSummary)
	now := time.Now().UTC()
	room.addFinal(insights.MinutesFinalEvent{At: now, Text: "先生成一张卡片。"})
	room.summarizeWindow(room.generation, now.Add(time.Second))
	room.addFinal(insights.MinutesFinalEvent{At: now.Add(2 * time.Second), Text: "保留待总结的窗口。"})
	ticker := room.ticker
	room.control.Unlock()

	stop := MinutesRequest{Action: "stop_transcription", Seq: 11, IntervalSeconds: new(300)}
	failStop.Store(true)
	_, err = model.ControlMinutes(roomID, stop)
	require.ErrorContains(t, err, "agent failed to process task")
	require.True(t, readFlags().IsEnabled)
	failStop.Store(false)
	stopped, err := model.ControlMinutes(roomID, stop)
	require.NoError(t, err)
	require.Equal(t, MinutesSession{MinutesStatus: MinutesStatus{Status: true, Running: true, SummarizationEnabled: true}, Seq: 11}, stopped)
	flags := readFlags()
	require.False(t, flags.IsEnabled || flags.IsEnabledTranslation || flags.IsEnabledSpeechSynthesis)
	metadataID = readMetadata().GetMetadataId()
	duplicate, err = model.ControlMinutes(roomID, MinutesRequest{Action: stop.Action, Seq: stop.Seq, IntervalSeconds: new(300)})
	require.NoError(t, err)
	require.Equal(t, stopped, duplicate)
	require.EqualValues(t, 2, stops.Load())
	require.Equal(t, metadataID, readMetadata().GetMetadataId())

	started, err = model.ControlMinutes(roomID, MinutesRequest{Action: start.Action, Seq: 12, IntervalSeconds: new(300)})
	require.NoError(t, err)
	require.Equal(t, MinutesSession{MinutesStatus: MinutesStatus{Status: true, Running: true, TranscriptionEnabled: true, SummarizationEnabled: true}, Seq: 12}, started)
	require.EqualValues(t, 3, starts.Load())
	require.Zero(t, otherTasks.Load())
	require.Same(t, ticker, room.ticker)
	require.Equal(t, 15*time.Second, room.interval)
	require.Len(t, room.window, 1)
	require.Len(t, room.cardsSince(0), 1)

	require.NoError(t, roomStore.UpdateRoomStatus(roomID, natsservice.RoomStatusEnded))
	_, err = model.ControlMinutes(roomID, MinutesRequest{Action: start.Action, Seq: 13})
	require.ErrorIs(t, err, ErrMinutesForbidden)
	require.EqualValues(t, 3, starts.Load())
}
