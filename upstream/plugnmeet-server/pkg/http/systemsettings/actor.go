package systemsettings

// actorIdentity is the minimal identity shape needed by system settings handlers.
type actorIdentity interface {
	GetID() uint64
}
