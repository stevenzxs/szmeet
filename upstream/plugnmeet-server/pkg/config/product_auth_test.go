package config

import (
	"testing"
	"time"
)

func TestProductAuthDefaults(t *testing.T) {
	app := &AppConfig{
		Client: ClientInfo{
			Debug:  true,
			Secret: "fallback-client-secret",
		},
	}
	got, err := InitAppConfig(app)
	if err != nil {
		t.Fatalf("InitAppConfig failed: %v", err)
	}
	if got.ProductAuth == nil {
		t.Fatal("expected ProductAuth to be initialized")
	}
	if got.ProductAuth.JWTTTL != 12*time.Hour {
		t.Fatalf("expected JWTTTL 12h, got %v", got.ProductAuth.JWTTTL)
	}
	if got.ProductAuth.JWTSecret != "fallback-client-secret" {
		t.Fatalf("expected JWTSecret fallback to Client.Secret, got %q", got.ProductAuth.JWTSecret)
	}
	if got.ProductAuth.Email.Provider != "log" {
		t.Fatalf("expected Email.Provider 'log', got %q", got.ProductAuth.Email.Provider)
	}
	if got.ProductAuth.Email.SMTPPort != 587 {
		t.Fatalf("expected Email.SMTPPort 587, got %d", got.ProductAuth.Email.SMTPPort)
	}
	if got.ProductAuth.Email.FromName != "云会议" {
		t.Fatalf("expected Email.FromName default '云会议', got %q", got.ProductAuth.Email.FromName)
	}
}

func TestProductAuthExplicitValuesPreserved(t *testing.T) {
	app := &AppConfig{
		Client: ClientInfo{Debug: true, Secret: "client-secret"},
		ProductAuth: &ProductAuthConfig{
			JWTSecret: "dedicated-product-secret",
			JWTTTL:    2 * time.Hour,
			Email: EmailConfig{
				Provider:    "smtp",
				SMTPHost:    "smtp.example.com",
				SMTPPort:    465,
				FromAddress: "meet@example.com",
			},
		},
	}
	got, err := InitAppConfig(app)
	if err != nil {
		t.Fatalf("InitAppConfig failed: %v", err)
	}
	if got.ProductAuth.JWTSecret != "dedicated-product-secret" || got.ProductAuth.JWTTTL != 2*time.Hour {
		t.Fatalf("explicit ProductAuth values overwritten: %+v", got.ProductAuth)
	}
	if got.ProductAuth.Email.Provider != "smtp" || got.ProductAuth.Email.SMTPPort != 465 {
		t.Fatalf("explicit Email values overwritten: %+v", got.ProductAuth.Email)
	}
}
