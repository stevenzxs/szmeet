package mailer

import (
	"context"
	"testing"

	"github.com/mynaparrot/plugnmeet-server/pkg/config"
	"github.com/sirupsen/logrus"
)

func TestMailerFactorySelectsProvider(t *testing.T) {
	logger := logrus.New()
	logger.SetLevel(logrus.PanicLevel)

	logCfg := &config.AppConfig{ProductAuth: &config.ProductAuthConfig{Email: config.EmailConfig{Provider: "log"}}}
	if _, ok := New(logCfg, logger).(*LogMailer); !ok {
		t.Fatal("expected *LogMailer for provider=log")
	}

	smtpCfg := &config.AppConfig{ProductAuth: &config.ProductAuthConfig{Email: config.EmailConfig{Provider: "smtp", SMTPHost: "localhost"}}}
	if _, ok := New(smtpCfg, logger).(*SMTPMailer); !ok {
		t.Fatal("expected *SMTPMailer for provider=smtp")
	}

	if err := New(logCfg, logger).SendVerificationCode(context.Background(), "user@example.com", "123456"); err != nil {
		t.Fatalf("LogMailer.SendVerificationCode failed: %v", err)
	}
}
