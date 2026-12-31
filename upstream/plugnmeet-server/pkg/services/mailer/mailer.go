package mailer

import (
	"context"
	"fmt"
	"time"

	"github.com/mynaparrot/plugnmeet-server/pkg/config"
	"github.com/sirupsen/logrus"
)

type Mailer interface {
	SendVerificationCode(ctx context.Context, toEmail, code string) error
}

type LogMailer struct {
	logger       *logrus.Entry
	logSensitive bool
}

type SMTPMailer struct {
	cfg    config.EmailConfig
	logger *logrus.Entry
}

func New(cfg *config.AppConfig, logger *logrus.Logger) Mailer {
	var emailCfg config.EmailConfig
	if cfg != nil && cfg.ProductAuth != nil {
		emailCfg = cfg.ProductAuth.Email
	}
	if emailCfg.Provider == "smtp" {
		return &SMTPMailer{cfg: emailCfg, logger: logger.WithField("service", "mailer")}
	}
	return &LogMailer{
		logger:       logger.WithField("service", "mailer"),
		logSensitive: emailCfg.LogVerificationDetails(),
	}
}

func (l *LogMailer) SendVerificationCode(ctx context.Context, toEmail, code string) error {
	if l.logSensitive {
		l.logger.Infof("development verification code for %s: %s", toEmail, code)
		return nil
	}
	// Never write real recipient addresses or verification codes to logs
	// unless the local-only verbose switch is explicitly enabled.
	l.logger.Info("development verification code generated (recipient and code redacted)")
	return nil
}

func (s *SMTPMailer) SendVerificationCode(ctx context.Context, toEmail, code string) error {
	return SendSMTPMessage(SMTPConfig{
		Server:      s.cfg.SMTPHost,
		Port:        s.cfg.SMTPPort,
		Encryption:  startupEncryption(s.cfg),
		Username:    s.cfg.SMTPUsername,
		Password:    s.cfg.SMTPPassword,
		FromAddress: s.cfg.FromAddress,
		FromName:    s.cfg.FromName,
	}, toEmail, "Verification Code",
		fmt.Sprintf("Your verification code is: %s (valid for 10 minutes)", code),
		10*time.Second)
}

func startupEncryption(cfg config.EmailConfig) string {
	if cfg.SMTPPort == 465 {
		return "SSL/TLS"
	}
	return ""
}
