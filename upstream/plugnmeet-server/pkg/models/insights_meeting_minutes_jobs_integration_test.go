package models

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
	"github.com/mynaparrot/plugnmeet-server/pkg/insights"
	"github.com/nats-io/nats.go/jetstream"
	"github.com/sirupsen/logrus"
	"github.com/stretchr/testify/require"
)

func requireMeetingMinutesFixtures(t *testing.T) {
	t.Helper()
	if os.Getenv("TEST_NATS_URL") == "" || os.Getenv("TEST_REDIS_HOST") == "" {
		t.Skip("requires disposable JetStream and Redis fixtures (TEST_NATS_URL and TEST_REDIS_HOST)")
	}
}

func TestAsyncMeetingMinutesJobViaJetStreamSchedulesConsumesAndReconciles(t *testing.T) {
	requireMeetingMinutesFixtures(t)
	var captured atomic.Value
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Text string `json:"text"`
		}
		_ = json.NewDecoder(r.Body).Decode(&body)
		captured.Store(body.Text)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(historyProviderSuccess))
	}))
	defer srv.Close()
	f := newMeetingSummaryFixture(t, srv.URL+"/v1/ai/minutes", nil)
	legacy := "# 会议纪要\n\n## 完整转写（UTC）\n\n[05:37:03] 张三(u-1): 早期讨论了降噪耳机采购。\n[05:55:00] 李四(u-2): 后期讨论了ISO27001审核、机房设备清单和投票助手。\n"
	require.NoError(t, f.db.Create(&dbmodels.MeetingMinutes{
		RoomSID: f.sid, RoomID: f.roomID, RoomTableID: f.tableID, Finished: true,
		Content: legacy, MinutesStatus: dbmodels.MinutesStatusGenerating,
	}).Error)
	t.Cleanup(func() {
		_ = f.model.js.DeleteStream(context.Background(), insights.MeetingMinutesJobsStream)
	})

	ctx, cancel := context.WithTimeout(f.ctx, 10*time.Second)
	defer cancel()
	require.NoError(t, scheduleMeetingMinutesJob(ctx, f.model.db, f.model.js, f.model.natsService, f.sid))

	consumer, err := f.roomStore.CreateMeetingMinutesJobStreamWithConsumer(ctx, logrus.NewEntry(logrus.New()))
	require.NoError(t, err)
	done := make(chan error, 1)
	consumeCtx, err := consumer.Consume(func(msg jetstream.Msg) {
		var payload insights.MeetingMinutesJobPayload
		if err := json.Unmarshal(msg.Data(), &payload); err != nil {
			_ = msg.Nak()
			done <- err
			return
		}
		metadata, err := msg.Metadata()
		if err != nil {
			_ = msg.Nak()
			done <- err
			return
		}
		if err := f.model.StartProcessingMeetingMinutesJob(&payload, metadata); err != nil {
			_ = msg.Nak()
			done <- err
			return
		}
		if err := msg.Ack(); err != nil {
			done <- err
			return
		}
		done <- nil
	})
	require.NoError(t, err)
	t.Cleanup(consumeCtx.Stop)

	select {
	case err := <-done:
		require.NoError(t, err)
	case <-time.After(8 * time.Second):
		t.Fatal("async meeting minutes job was not consumed")
	}
	var stored dbmodels.MeetingMinutes
	require.NoError(t, f.db.First(&stored, "room_sid = ?", f.sid).Error)
	require.Equal(t, dbmodels.MinutesStatusReady, stored.MinutesStatus)
	require.Equal(t, legacy, stored.Content)
	require.Contains(t, stored.MinutesContent, "## ✅ 决议：\n- 周五发布 1.0 版本\n")
	require.Contains(t, stored.MinutesContent, "ISO27001资料仅提供资产清单")
	require.Contains(t, stored.MinutesContent, "## ⚠️ 待跟进疑问：\n未记录\n")
	require.NotContains(t, stored.MinutesContent, "风险X不能写成疑问")
	text, _ := captured.Load().(string)
	require.Contains(t, text, "早期讨论了降噪耳机采购")
	require.Contains(t, text, "后期讨论了ISO27001审核、机房设备清单和投票助手")
	consumeCtx.Stop()

	// Janitor reconciliation re-enqueues stale generating archives only.
	staleSID := "stale-generating-" + f.sid
	require.NoError(t, f.db.Create(&dbmodels.MeetingMinutes{
		RoomSID: staleSID, RoomID: f.roomID, RoomTableID: f.tableID + 1, Finished: true,
		Content: legacy, MinutesStatus: dbmodels.MinutesStatusGenerating,
		MinutesStatusAt: new(time.Now().UTC().Add(-time.Hour)),
	}).Error)
	janitor := &JanitorModel{
		ctx: f.ctx, db: f.model.db, js: f.model.js, natsService: f.model.natsService,
		logger: logrus.NewEntry(logrus.New()),
	}
	janitor.reconcilePendingMeetingMinutesJobs()
	msg, err := consumer.Next(jetstream.FetchMaxWait(2 * time.Second))
	require.NoError(t, err)
	require.NotNil(t, msg)
	var stalePayload insights.MeetingMinutesJobPayload
	require.NoError(t, json.Unmarshal(msg.Data(), &stalePayload))
	require.Equal(t, staleSID, stalePayload.RoomSID)
	require.NoError(t, msg.Ack())
}

func TestHistoryMinutesConversionConcurrentLockAndRetry(t *testing.T) {
	requireMeetingMinutesFixtures(t)
	started := make(chan struct{}, 1)
	release := make(chan struct{})
	var failFirst atomic.Bool
	failFirst.Store(true)
	var calls atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		n := calls.Add(1)
		select {
		case started <- struct{}{}:
		default:
		}
		<-release
		if failFirst.Load() && n == 1 {
			http.Error(w, "temporary", http.StatusInternalServerError)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(historyProviderSuccess))
	}))
	defer srv.Close()
	f := newMeetingSummaryFixture(t, srv.URL+"/v1/ai/minutes", nil)
	legacy := "# 会议纪要\n\n## 完整转写（UTC）\n\n[05:37:03] 张三(u-1): 早期讨论了降噪耳机采购。\n[05:55:00] 李四(u-2): 后期讨论了ISO27001审核。\n"
	require.NoError(t, f.db.Create(&dbmodels.MeetingMinutes{
		RoomSID: f.sid, RoomID: f.roomID, RoomTableID: f.tableID, Finished: true, Content: legacy,
	}).Error)
	t.Cleanup(func() {
		_ = f.rds.Del(context.Background(), minutesGenerationLockPrefix+f.sid).Err()
	})
	record, err := loadHistoryMinutesRecord(context.Background(), f.db, f.sid)
	require.NoError(t, err)

	type result struct {
		content string
		err     error
	}
	firstCh := make(chan result, 1)
	go func() {
		content, err := f.model.ResolveHistoryMeetingMinutes(f.ctx, *record)
		firstCh <- result{content, err}
	}()
	select {
	case <-started:
	case <-time.After(5 * time.Second):
		t.Fatal("conversion never reached provider")
	}
	// A concurrent request for the same legacy archive must be rejected as
	// generating rather than calling the provider twice or returning old format.
	_, concurrentErr := f.model.ResolveHistoryMeetingMinutes(f.ctx, *record)
	require.ErrorIs(t, concurrentErr, ErrMinutesGenerating)
	close(release)
	first := <-firstCh
	require.ErrorIs(t, first.err, ErrSummaryGeneration)
	require.EqualValues(t, 1, calls.Load())
	var stored dbmodels.MeetingMinutes
	require.NoError(t, f.db.First(&stored, "room_sid = ?", f.sid).Error)
	require.Equal(t, legacy, stored.Content)
	require.Empty(t, stored.MinutesContent)
	// Lock must be released after transient failure so retry can succeed.
	failFirst.Store(false)
	content, err := f.model.ResolveHistoryMeetingMinutes(f.ctx, *record)
	require.NoError(t, err)
	require.True(t, strings.Contains(content, "## ✅ 决议："))
	require.EqualValues(t, 2, calls.Load())
	require.NoError(t, f.db.First(&stored, "room_sid = ?", f.sid).Error)
	require.Equal(t, dbmodels.MinutesStatusReady, stored.MinutesStatus)
	require.Equal(t, legacy, stored.Content)
}

func TestFinishMinutesRoomFreezesArchiveAndSchedulesUnifiedJob(t *testing.T) {
	requireMeetingMinutesFixtures(t)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(historyProviderSuccess))
	}))
	defer srv.Close()
	f := newMeetingSummaryFixture(t, srv.URL+"/v1/ai/minutes", nil)
	start := time.Now().UTC().Add(-10 * time.Minute)
	f.addFencedFinal("早期讨论了降噪耳机采购。", start)
	f.addFencedFinal("中期讨论了鸡腿擀面。", start.Add(time.Minute))
	f.addFencedFinal("后期讨论了ISO27001审核、机房设备清单和投票助手。", start.Add(2*time.Minute))
	t.Cleanup(func() {
		_ = f.model.js.DeleteStream(context.Background(), insights.MeetingMinutesJobsStream)
	})

	f.model.finishMinutesRoom(f.roomID, f.tableID, f.sid)
	var stored dbmodels.MeetingMinutes
	require.NoError(t, f.db.First(&stored, "room_sid = ?", f.sid).Error)
	require.True(t, stored.Finished)
	require.Equal(t, dbmodels.MinutesStatusGenerating, stored.MinutesStatus)
	require.NotEmpty(t, stored.Content)
	require.Contains(t, stored.Content, "## 完整转写（UTC）")
	require.Empty(t, stored.MinutesContent)
	original := stored.Content

	ctx, cancel := context.WithTimeout(f.ctx, 10*time.Second)
	defer cancel()
	consumer, err := f.roomStore.CreateMeetingMinutesJobStreamWithConsumer(ctx, logrus.NewEntry(logrus.New()))
	require.NoError(t, err)
	done := make(chan error, 1)
	consumeCtx, err := consumer.Consume(func(msg jetstream.Msg) {
		var payload insights.MeetingMinutesJobPayload
		if err := json.Unmarshal(msg.Data(), &payload); err != nil {
			_ = msg.Nak()
			done <- err
			return
		}
		metadata, err := msg.Metadata()
		if err != nil {
			_ = msg.Nak()
			done <- err
			return
		}
		err = f.model.StartProcessingMeetingMinutesJob(&payload, metadata)
		if err == nil {
			err = msg.Ack()
		} else {
			_ = msg.Nak()
		}
		done <- err
	})
	require.NoError(t, err)
	defer consumeCtx.Stop()
	select {
	case err := <-done:
		require.NoError(t, err)
	case <-time.After(8 * time.Second):
		t.Fatal("finishMinutesRoom did not publish a consumable async job")
	}
	require.NoError(t, f.db.First(&stored, "room_sid = ?", f.sid).Error)
	require.Equal(t, dbmodels.MinutesStatusReady, stored.MinutesStatus)
	require.Equal(t, original, stored.Content, "original archive content must stay frozen and untouched")
	require.Contains(t, stored.MinutesContent, "## ✅ 决议：")
	require.NotContains(t, stored.MinutesContent, "## 完整转写")
}
