package crypto

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestEncryptDecryptSecret_RoundTrip(t *testing.T) {
	encrypted, err := EncryptSecret("0123456789abcdef0123456789abcdef", "secret-value")
	require.NoError(t, err)
	require.NotEmpty(t, encrypted)

	decrypted, err := DecryptSecret("0123456789abcdef0123456789abcdef", encrypted)
	require.NoError(t, err)
	assert.Equal(t, "secret-value", decrypted)
}

func TestIsEncrypted(t *testing.T) {
	assert.False(t, IsEncrypted("short"))
	assert.False(t, IsEncrypted("plain-password"))

	encrypted, err := EncryptSecret("0123456789abcdef0123456789abcdef", "secret-value")
	require.NoError(t, err)
	assert.True(t, IsEncrypted(encrypted))
}
