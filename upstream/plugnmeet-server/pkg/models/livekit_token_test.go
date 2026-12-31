package models

import (
	"math"
	"testing"
	"time"

	lkauth "github.com/livekit/protocol/auth"
	"github.com/mynaparrot/plugnmeet-protocol/plugnmeet"
)

func TestLivekitRoomConfigMirrorsEmptyTimeout(t *testing.T) {
	if cfg := livekitRoomConfig(0); cfg != nil {
		t.Fatalf("zero timeout must not set a room configuration: %+v", cfg)
	}
	cfg := livekitRoomConfig(300)
	if cfg == nil || cfg.EmptyTimeout != 300 || cfg.DepartureTimeout != 300 {
		t.Fatalf("quick timeout must configure both LiveKit timeouts: %+v", cfg)
	}
	cfg = livekitRoomConfig(7500)
	if cfg == nil || cfg.EmptyTimeout != 7500 || cfg.DepartureTimeout != 7500 {
		t.Fatalf("scheduled timeout must configure both LiveKit timeouts: %+v", cfg)
	}
	cfg = livekitRoomConfig(math.MaxUint64)
	if cfg == nil || cfg.EmptyTimeout != math.MaxUint32 || cfg.DepartureTimeout != math.MaxUint32 {
		t.Fatalf("oversized timeout must clamp to uint32: %+v", cfg)
	}
}

func TestLivekitAccessTokenCarriesRoomTimeoutConfiguration(t *testing.T) {
	const key, secret = "test-livekit-key", "test-livekit-secret-0123456789abcdef"
	claims := &plugnmeet.PlugNmeetTokenClaims{
		RoomId: "room-timeout", Name: "Host", UserId: "u-1", IsAdmin: true,
	}
	cfg := livekitRoomConfig(7500)
	tok, err := generateLivekitAccessToken(key, secret, time.Minute, claims, true, false, "orig-user", cfg)
	if err != nil {
		t.Fatalf("generate token: %v", err)
	}
	verifier, err := lkauth.ParseAPIToken(tok)
	if err != nil {
		t.Fatalf("parse token: %v", err)
	}
	_, grants, err := verifier.Verify(secret)
	if err != nil {
		t.Fatalf("verify token: %v", err)
	}
	if grants.RoomConfig == nil {
		t.Fatal("livekit access token must carry roomConfig so LiveKit applies plugNmeet timeouts")
	}
	if grants.RoomConfig.EmptyTimeout != 7500 || grants.RoomConfig.DepartureTimeout != 7500 {
		t.Fatalf("roomConfig timeouts = empty:%d departure:%d, want 7500/7500",
			grants.RoomConfig.EmptyTimeout, grants.RoomConfig.DepartureTimeout)
	}
	if grants.Identity != "u-1" || grants.Name != "Host" {
		t.Fatalf("unexpected identity claims: identity=%q name=%q", grants.Identity, grants.Name)
	}
	if grants.Video == nil || !grants.Video.RoomJoin || grants.Video.Room != "room-timeout" || !grants.Video.RoomAdmin {
		t.Fatalf("unexpected video grant: %+v", grants.Video)
	}
	if grants.Video.CanPublish == nil || !*grants.Video.CanPublish || grants.Video.CanSubscribe == nil || *grants.Video.CanSubscribe {
		t.Fatalf("unexpected publish/subscribe permissions: %+v", grants.Video)
	}
	if grants.Attributes["original_user_id"] != "orig-user" {
		t.Fatalf("native twin attribute missing: %+v", grants.Attributes)
	}

	plainTok, err := generateLivekitAccessToken(key, secret, time.Minute, claims, true, true, "", nil)
	if err != nil {
		t.Fatalf("generate token without room config: %v", err)
	}
	plainVerifier, err := lkauth.ParseAPIToken(plainTok)
	if err != nil {
		t.Fatalf("parse plain token: %v", err)
	}
	_, plainGrants, err := plainVerifier.Verify(secret)
	if err != nil {
		t.Fatalf("verify plain token: %v", err)
	}
	if plainGrants.RoomConfig != nil {
		t.Fatalf("nil room config must not emit roomConfig: %+v", plainGrants.RoomConfig)
	}
}
