package models

import (
	"testing"

	natsservice "github.com/mynaparrot/plugnmeet-server/pkg/services/nats"
)

func TestShouldEmptyCloseByCreationTimeout(t *testing.T) {
	const createdAt, timeout, now = uint64(1000), uint64(300), uint64(1400)
	if !shouldEmptyCloseByCreationTimeout(natsservice.RoomStatusCreated, 0, now, createdAt, timeout) {
		t.Fatal("never-started room past its creation timeout must be eligible for cleanup")
	}
	if shouldEmptyCloseByCreationTimeout(natsservice.RoomStatusCreated, 0, createdAt+timeout, createdAt, timeout) {
		t.Fatal("creation timeout boundary must not close early")
	}
	if shouldEmptyCloseByCreationTimeout(natsservice.RoomStatusCreated, 1, now, createdAt, timeout) {
		t.Fatal("occupied room must not be closed")
	}
	// Started quick/scheduled rooms rely on LiveKit departure timeout and the
	// scheduled expiry janitor; creation time alone must not close them when
	// they empty after being occupied longer than empty_timeout.
	if shouldEmptyCloseByCreationTimeout(natsservice.RoomStatusActive, 0, now, createdAt, timeout) {
		t.Fatal("started room must not be empty-closed from createdAt+empty_timeout")
	}
	if shouldEmptyCloseByCreationTimeout(natsservice.RoomStatusTriggeredEnd, 0, now, createdAt, timeout) {
		t.Fatal("room already being ended must not be closed again")
	}
}
