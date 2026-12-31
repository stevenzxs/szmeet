package models

import (
	"math"
	"time"

	lkauth "github.com/livekit/protocol/auth"
	"github.com/livekit/protocol/livekit"
	"github.com/mynaparrot/plugnmeet-protocol/plugnmeet"
)

// livekitRoomConfig derives the LiveKit room configuration from plugNmeet's
// stored empty timeout. LiveKit applies EmptyTimeout while a room has never had
// a participant and DepartureTimeout after the last participant leaves, so the
// same budget must be wired into both to keep the empty_timeout contract.
func livekitRoomConfig(emptyTimeout uint64) *livekit.RoomConfiguration {
	if emptyTimeout == 0 {
		return nil
	}
	if emptyTimeout > math.MaxUint32 {
		emptyTimeout = math.MaxUint32
	}
	timeout := uint32(emptyTimeout)
	return &livekit.RoomConfiguration{
		EmptyTimeout:     timeout,
		DepartureTimeout: timeout,
	}
}

// generateLivekitAccessToken mirrors plugnmeet-protocol's LiveKit token helper
// and adds LiveKit's room configuration so the auto-created room uses the
// timeouts plugNmeet calculated for it.
func generateLivekitAccessToken(apiKey, secret string, tokenValidity time.Duration, c *plugnmeet.PlugNmeetTokenClaims, canPublish, canSubscribe bool, originalUserId string, roomConfig *livekit.RoomConfiguration) (string, error) {
	at := lkauth.NewAccessToken(apiKey, secret)
	grant := &lkauth.VideoGrant{
		RoomJoin:     true,
		Room:         c.RoomId,
		RoomAdmin:    c.IsAdmin,
		Hidden:       c.IsHidden,
		CanPublish:   &canPublish,
		CanSubscribe: &canSubscribe,
	}

	at.SetVideoGrant(grant).
		SetIdentity(c.UserId).
		SetName(c.Name).
		SetValidFor(tokenValidity)

	if roomConfig != nil {
		at.SetRoomConfig(roomConfig)
	}
	if originalUserId != "" {
		at.SetAttributes(map[string]string{
			"original_user_id": originalUserId,
		})
	}

	return at.ToJWT()
}
