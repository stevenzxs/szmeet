package crypto

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"io"
	"strings"
)

func normalizeKey(secret string) []byte {
	key := []byte(secret)
	if len(key) < 32 {
		padded := make([]byte, 32)
		copy(padded, key)
		return padded
	}
	if len(key) > 32 {
		return key[:32]
	}
	return key
}

// IsEncrypted reports whether text looks like an encrypted base64 payload.
// IsEncrypted reports whether text is a plausible encrypted payload produced by EncryptSecret.
// It only checks base64 shape and minimum size, not plaintext heuristics.
func IsEncrypted(text string) bool {
	if len(text) < 20 {
		return false
	}
	if _, err := base64.StdEncoding.DecodeString(text); err != nil {
		return false
	}
	return strings.IndexByte(text, ' ') < 0
}

// EncryptSecret encrypts plaintext with AES-256-GCM.
func EncryptSecret(secretKey, plaintext string) (string, error) {
	block, err := aes.NewCipher(normalizeKey(secretKey))
	if err != nil {
		return "", err
	}

	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}

	nonce := make([]byte, gcm.NonceSize())
	if _, err := io.ReadFull(rand.Reader, nonce); err != nil {
		return "", err
	}

	ciphertext := gcm.Seal(nonce, nonce, []byte(plaintext), nil)
	return base64.StdEncoding.EncodeToString(ciphertext), nil
}

// DecryptSecret decrypts ciphertext encrypted by EncryptSecret.
func DecryptSecret(secretKey, ciphertext string) (string, error) {
	data, err := base64.StdEncoding.DecodeString(ciphertext)
	if err != nil {
		return "", err
	}

	block, err := aes.NewCipher(normalizeKey(secretKey))
	if err != nil {
		return "", err
	}

	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}

	nonceSize := gcm.NonceSize()
	if len(data) < nonceSize {
		return "", errors.New("ciphertext too short")
	}

	nonce, ciphertextBytes := data[:nonceSize], data[nonceSize:]
	plaintext, err := gcm.Open(nil, nonce, ciphertextBytes, nil)
	if err != nil {
		return "", err
	}

	return string(plaintext), nil
}
