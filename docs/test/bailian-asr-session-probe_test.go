// Loaded into the Bailian package by verify-bailian-asr-session.mjs using a Go overlay.
package bailian

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"
	"github.com/mynaparrot/plugnmeet-server/pkg/insights"
)

func TestBailianSessionUpdateProtocolProbe(t *testing.T) {
	const reason = "parse parameters failed"
	for _, scenario := range []struct {
		name              string
		requireModalities bool
		addModalities     bool
	}{
		{name: "client_events_documented_fields"},
		{name: "strict_modalities_as_sent", requireModalities: true},
		{name: "strict_modalities_single_field_control", requireModalities: true, addModalities: true},
	} {
		t.Run(scenario.name, func(t *testing.T) {
			srv := newBailianTestServer(t)
			decision := make(chan string, 1)
			srv.setOnClient(func(conn *websocket.Conn, msg map[string]any) {
				if msg["type"] == "session.finish" {
					return
				}
				if err := validateBailianProbeUpdate(msg); err != nil {
					decision <- err.Error()
					return
				}
				session := msg["session"].(map[string]any)
				// Clone before modifying: the captured wire payload remains unmodified.
				if scenario.addModalities {
					clone := make(map[string]any, len(session)+1)
					for k, v := range session {
						clone[k] = v
					}
					clone["modalities"] = []any{"text"}
					session = clone
				}
				modalities, ok := session["modalities"].([]any)
				if scenario.requireModalities && (!ok || len(modalities) != 1 || modalities[0] != "text") {
					err := conn.WriteControl(websocket.CloseMessage,
						websocket.FormatCloseMessage(websocket.CloseInvalidFramePayloadData, reason), time.Now().Add(time.Second))
					if err != nil {
						decision <- fmt.Sprintf("mock close failed: %v", err)
						return
					}
					decision <- "close 1007"
					return
				}
				srv.send(`{"type":"session.updated","event_id":"event_updated","session":{"id":"sess_test","object":"realtime.session","model":"qwen3-asr-flash-realtime","modalities":["text"],"input_audio_format":"pcm","sample_rate":16000,"input_audio_transcription":{"language":"zh"},"turn_detection":{"type":"server_vad","threshold":0.2,"silence_duration_ms":900}}}`)
				decision <- "session.updated"
			})
			stream := newRawTestBailianStream(t, srv.srv.URL, insights.TranscriptionOptions{SpokenLang: "zh"})
			defer stream.Close()

			update, ok := srv.nextMessage(2 * time.Second)
			if !ok || update["type"] != "session.update" {
				t.Fatalf("expected session.update before any audio, got %v", update)
			}
			payload, err := json.Marshal(update)
			if err != nil {
				t.Fatal(err)
			}
			t.Logf("captured first client frame: %s", payload)

			var outcome string
			select {
			case outcome = <-decision:
			case <-time.After(2 * time.Second):
				t.Fatal("mock did not respond to session.update")
			}
			// The strict mock models a hypothesis. Expect acceptance if the actual
			// client later starts including the field, without changing the probe.
			session := update["session"].(map[string]any)
			modalities, ok := session["modalities"].([]any)
			hasTextModalities := ok && len(modalities) == 1 && modalities[0] == "text"
			if scenario.requireModalities && !scenario.addModalities && !hasTextModalities {
				if outcome != "close 1007" {
					t.Fatalf("expected modeled close 1007, got %s", outcome)
				}
				event := waitBailianEvent(t, stream, insights.EventTypeError, 2*time.Second)
				if stream.ready.Load() || !strings.Contains(event.Error, "1007") || !strings.Contains(event.Error, reason) {
					t.Fatalf("expected pre-ready provider error with 1007 and reason, got %q (ready=%v)", event.Error, stream.ready.Load())
				}
				waitBailianEvent(t, stream, insights.EventTypeSessionStopped, 2*time.Second)
				t.Logf("modeled pre-ready rejection: %s", event.Error)
				return
			}
			if outcome != "session.updated" {
				t.Fatalf("expected session.updated, got %s", outcome)
			}
			waitBailianEvent(t, stream, insights.EventTypeSessionStarted, 2*time.Second)
			t.Log("mock acknowledged session.update; client emitted session_started")
		})
	}
}

func validateBailianProbeUpdate(msg map[string]any) error {
	eventID, _ := msg["event_id"].(string)
	session, ok := msg["session"].(map[string]any)
	if msg["type"] != "session.update" || eventID == "" || !ok {
		return fmt.Errorf("invalid session.update envelope")
	}
	if session["input_audio_format"] != "pcm" || session["sample_rate"] != float64(16000) {
		return fmt.Errorf("expected PCM at 16000 Hz")
	}
	if value, present := session["modalities"]; present {
		modalities, ok := value.([]any)
		if !ok || len(modalities) != 1 || modalities[0] != "text" {
			return fmt.Errorf("if present, modalities must be [text]")
		}
	}
	transcription, _ := session["input_audio_transcription"].(map[string]any)
	if transcription["language"] != "zh" {
		return fmt.Errorf("expected input_audio_transcription.language=zh")
	}
	vad, _ := session["turn_detection"].(map[string]any)
	threshold, thresholdOK := vad["threshold"].(float64)
	silence, silenceOK := vad["silence_duration_ms"].(float64)
	if vad["type"] != "server_vad" || !thresholdOK || threshold < -1 || threshold > 1 ||
		!silenceOK || silence < 200 || silence > 6000 || silence != float64(int(silence)) {
		return fmt.Errorf("expected server_vad with documented threshold and silence duration")
	}
	return nil
}
