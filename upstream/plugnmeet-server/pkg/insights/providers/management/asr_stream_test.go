package management

import (
	"context"
	"encoding/binary"
	"testing"

	"github.com/mynaparrot/plugnmeet-server/pkg/insights"
	"github.com/sirupsen/logrus"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestBuildStreamURL(t *testing.T) {
	tests := []struct {
		name     string
		platform string
		apiKey   string
		want     string
	}{
		{
			name:     "no token",
			platform: "wss://mp.example.com/v1/asr/stream/direct",
			want:     "wss://mp.example.com/v1/asr/stream/direct?sample_rate=16000",
		},
		{
			name:     "with token",
			platform: "wss://mp.example.com/v1/asr/stream/direct",
			apiKey:   "secret token",
			want:     "wss://mp.example.com/v1/asr/stream/direct?sample_rate=16000&token=secret+token",
		},
		{
			name:     "existing query",
			platform: "wss://mp.example.com/v1/asr/stream/direct?diarization=0",
			want:     "wss://mp.example.com/v1/asr/stream/direct?diarization=0&sample_rate=16000",
		},
		{
			name:     "empty platform",
			platform: "",
			want:     "",
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got, err := buildStreamURL(tc.platform, tc.apiKey)
			if tc.want == "" {
				require.Error(t, err)
				return
			}
			require.NoError(t, err)
			assert.Equal(t, tc.want, got)
		})
	}
}

func TestBuildFrameHeader(t *testing.T) {
	h := buildFrameHeader(960, 3, flagFirst)

	assert.Equal(t, []byte("AMR1"), h[0:4])
	assert.EqualValues(t, 960, binary.LittleEndian.Uint64(h[4:12]))
	assert.EqualValues(t, 16000, binary.LittleEndian.Uint16(h[12:14]))
	assert.EqualValues(t, 3, h[14])
	assert.EqualValues(t, flagFirst, h[15])
	assert.Len(t, h, 16)
}

func TestPCM16LE(t *testing.T) {
	out := pcm16LE([]int16{1, -1, 32767, -32768})
	assert.Equal(t, []byte{1, 0, 0xFF, 0xFF, 0xFF, 0x7F, 0x00, 0x80}, out)
}

func TestHandleServerEvent(t *testing.T) {
	newStream := func() (*realtimeStream, <-chan *insights.TranscriptionEvent) {
		s := &realtimeStream{
			ctx:       context.Background(),
			logger:    logrus.NewEntry(logrus.New()),
			userId:    "user-1",
			opts:      insights.TranscriptionOptions{SpokenLang: "zh", UserName: "张三"},
			resultsCh: make(chan *insights.TranscriptionEvent, 10),
		}
		return s, s.resultsCh
	}

	t.Run("ready emits session started", func(t *testing.T) {
		s, ch := newStream()
		s.handleServerEvent([]byte(`{"type":"ready","sessionId":"s-1","sampleRate":16000,"frameMs":20,"diarization":false}`))
		ev := <-ch
		assert.Equal(t, insights.EventTypeSessionStarted, ev.Type)
		assert.True(t, s.ready.Load())
	})

	t.Run("partial emits partial result", func(t *testing.T) {
		s, ch := newStream()
		s.handleServerEvent([]byte(`{"type":"partial","seq":1,"text":"今天讨论","start":0,"end":600}`))
		ev := <-ch
		assert.Equal(t, insights.EventTypePartialResult, ev.Type)
		assert.Equal(t, "今天讨论", ev.Result.Text)
		assert.True(t, ev.Result.IsPartial)
		assert.Equal(t, "zh-CN", ev.Result.Lang)
		assert.Equal(t, "user-1", ev.Result.FromUserId)
		assert.Equal(t, "张三", ev.Result.FromUserName)
	})

	t.Run("final emits final result", func(t *testing.T) {
		s, ch := newStream()
		s.handleServerEvent([]byte(`{"type":"final","seq":2,"segSeq":1,"text":"今天讨论发布计划。","start":210,"end":1350}`))
		ev := <-ch
		assert.Equal(t, insights.EventTypeFinalResult, ev.Type)
		assert.Equal(t, "今天讨论发布计划。", ev.Result.Text)
		assert.False(t, ev.Result.IsPartial)
	})

	t.Run("empty text ignored", func(t *testing.T) {
		s, ch := newStream()
		s.handleServerEvent([]byte(`{"type":"partial","seq":1,"text":"  ","start":0,"end":600}`))
		select {
		case ev := <-ch:
			t.Fatalf("unexpected event for empty text: %+v", ev)
		default:
		}
	})

	t.Run("error emits error", func(t *testing.T) {
		s, ch := newStream()
		s.handleServerEvent([]byte(`{"type":"error","code":4004,"message":"sample rate mismatch"}`))
		ev := <-ch
		assert.Equal(t, insights.EventTypeError, ev.Type)
		assert.Contains(t, ev.Error, "4004")
	})

	t.Run("done emits session stopped", func(t *testing.T) {
		s, ch := newStream()
		s.handleServerEvent([]byte(`{"type":"done","sessionId":"s-1","segments":2,"chars":30,"protocolErrors":0,"reason":"client_stop"}`))
		ev := <-ch
		assert.Equal(t, insights.EventTypeSessionStopped, ev.Type)
	})
}
