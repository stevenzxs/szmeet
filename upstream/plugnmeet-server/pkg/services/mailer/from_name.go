package mailer

import (
	"strings"
	"unicode"
	"unicode/utf8"
)

const (
	// DefaultFromName is the product brand name used for outbound mail when no
	// explicit sender name is configured.
	DefaultFromName = "云会议"
	// MaxFromNameLen is the maximum number of runes accepted for smtp.fromName.
	MaxFromNameLen = 128
)

// legacyFromNames are historical brand values that must never be shown as the
// sender name again. Comparison is case-insensitive after trimming.
var legacyFromNames = map[string]struct{}{
	"plugnmeet": {},
	"会聚会议":      {},
}

// IsLegacyFromName reports whether name is a historical sender name that
// should fall back to the current product configuration.
func IsLegacyFromName(name string) bool {
	_, ok := legacyFromNames[strings.ToLower(strings.TrimSpace(name))]
	return ok
}

// ResolveFromName returns the effective sender name for outbound mail:
//   - trim the saved smtp_config.fromName;
//   - if it is empty or a legacy value (plugNmeet / 会聚会议), fall back to the
//     startup product_auth.email.from_name;
//   - if that is also empty or legacy, fall back to DefaultFromName (云会议);
//   - any other explicit custom value is preserved verbatim after trimming.
//
// The function is idempotent, so passing an already-resolved value never
// rewrites a valid custom name.
func ResolveFromName(saved, startup string) string {
	saved = strings.TrimSpace(saved)
	if saved != "" && !IsLegacyFromName(saved) {
		return saved
	}
	startup = strings.TrimSpace(startup)
	if startup != "" && !IsLegacyFromName(startup) {
		return startup
	}
	return DefaultFromName
}

// NormalizeFromName validates and trims an admin-supplied sender name.
// It rejects invalid UTF-8, any control character (including CR/LF), and
// values longer than MaxFromNameLen runes. Empty input is allowed and later
// resolved through ResolveFromName.
func NormalizeFromName(raw string) (string, bool) {
	if !utf8.ValidString(raw) {
		return "", false
	}
	for _, r := range raw {
		if unicode.IsControl(r) {
			return "", false
		}
	}
	trimmed := strings.TrimSpace(raw)
	if utf8.RuneCountInString(trimmed) > MaxFromNameLen {
		return "", false
	}
	return trimmed, true
}
