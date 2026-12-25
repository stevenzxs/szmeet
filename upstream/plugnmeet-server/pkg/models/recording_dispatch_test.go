package models

import (
	"net/url"
	"testing"

	"github.com/mynaparrot/plugnmeet-protocol/plugnmeet"
)

// parseRecorderJoinQuery parses the join URL the way the recorder builds it:
// host + "/?access_token=" + <AccessToken>. The AccessToken may carry extra
// "&key=value" parameters (e.g. custom_design, room_av_only), so parsing the
// full URL must split them into separate query values.
func parseRecorderJoinQuery(t *testing.T, accessToken string) url.Values {
	t.Helper()
	joinURL := "https://meet.example.com/?access_token=" + accessToken
	parsed, err := url.Parse(joinURL)
	if err != nil {
		t.Fatalf("failed to parse join url: %v", err)
	}
	return parsed.Query()
}

func TestBuildRecorderAccessTokenMediaOnlyAppendsRoomAVOnly(t *testing.T) {
	token := "header.payload.signature"
	variant := plugnmeet.CloudRecordingVariants_MEDIA_ONLY_CLOUD_RECORDING
	req := &plugnmeet.RecordingReq{RecordingVariant: &variant}

	accessToken := buildRecorderAccessToken(token, req)

	query := parseRecorderJoinQuery(t, accessToken)
	if got := query.Get("access_token"); got != token {
		t.Errorf("access_token query = %q, want original token %q", got, token)
	}
	if got := query.Get("room_av_only"); got != "1" {
		t.Errorf("room_av_only query = %q, want %q", got, "1")
	}
}

func TestBuildRecorderAccessTokenFullScreenHasNoRoomAVOnly(t *testing.T) {
	token := "header.payload.signature"

	for name, req := range map[string]*plugnmeet.RecordingReq{
		"nil variant":     {},
		"full screen set": {RecordingVariant: plugnmeet.CloudRecordingVariants_FULL_SCREEN_CLOUD_RECORDING.Enum()},
	} {
		t.Run(name, func(t *testing.T) {
			accessToken := buildRecorderAccessToken(token, req)
			query := parseRecorderJoinQuery(t, accessToken)
			if got := query.Get("access_token"); got != token {
				t.Errorf("access_token query = %q, want original token %q", got, token)
			}
			if got := query.Get("room_av_only"); got != "" {
				t.Errorf("room_av_only query = %q, want empty", got)
			}
		})
	}
}

func TestBuildRecorderAccessTokenCombinesCustomDesignAndRoomAVOnly(t *testing.T) {
	token := "header.payload.signature"
	variant := plugnmeet.CloudRecordingVariants_MEDIA_ONLY_CLOUD_RECORDING
	design := "https://design.example.com/custom.css"
	req := &plugnmeet.RecordingReq{
		CustomDesign:     &design,
		RecordingVariant: &variant,
	}

	accessToken := buildRecorderAccessToken(token, req)

	query := parseRecorderJoinQuery(t, accessToken)
	if got := query.Get("access_token"); got != token {
		t.Errorf("access_token query = %q, want original token %q", got, token)
	}
	if got := query.Get("custom_design"); got != design {
		t.Errorf("custom_design query = %q, want %q", got, design)
	}
	if got := query.Get("room_av_only"); got != "1" {
		t.Errorf("room_av_only query = %q, want %q", got, "1")
	}
}
