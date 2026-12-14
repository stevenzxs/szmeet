package mailer

import (
	"context"
	"crypto/tls"
	"fmt"
	"net"
	"net/smtp"
	"time"

	"github.com/mynaparrot/plugnmeet-server/pkg/config"
	"github.com/sirupsen/logrus"
)

type Mailer interface {
	SendVerificationCode(ctx context.Context, toEmail, code string) error
}

type LogMailer struct {
	logger *logrus.Entry
}

type SMTPMailer struct {
	cfg    config.EmailConfig
	logger *logrus.Entry
}

func New(cfg *config.AppConfig, logger *logrus.Logger) Mailer {
	emailCfg := cfg.ProductAuth.Email
	if emailCfg.Provider == "smtp" {
		return &SMTPMailer{cfg: emailCfg, logger: logger.WithField("service", "mailer")}
	}
	return &LogMailer{logger: logger.WithField("service", "mailer")}
}

func (l *LogMailer) SendVerificationCode(ctx context.Context, toEmail, code string) error {
	l.logger.Infof("development verification code for %s: %s", toEmail, code)
	return nil
}

func (s *SMTPMailer) SendVerificationCode(ctx context.Context, toEmail, code string) error {
	addr := net.JoinHostPort(s.cfg.SMTPHost, fmt.Sprintf("%d", s.cfg.SMTPPort))
	from := s.cfg.FromAddress
	if from == "" {
		from = "noreply@localhost"
	}
	msg := []byte(fmt.Sprintf(
		"From: %s <%s>\r\nTo: %s\r\nSubject: Verification Code\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\nYour verification code is: %s (valid for 10 minutes)\r\n",
		s.cfg.FromName, from, toEmail, code,
	))

	var auth smtp.Auth
	if s.cfg.SMTPUsername != "" {
		auth = smtp.PlainAuth("", s.cfg.SMTPUsername, s.cfg.SMTPPassword, s.cfg.SMTPHost)
	}

	dialer := &net.Dialer{Timeout: 10 * time.Second}
	if s.cfg.SMTPPort == 465 {
		conn, err := tls.DialWithDialer(dialer, "tcp", addr, &tls.Config{ServerName: s.cfg.SMTPHost, MinVersion: tls.VersionTLS12})
		if err != nil {
			return err
		}
		c, err := smtp.NewClient(conn, s.cfg.SMTPHost)
		if err != nil {
			return err
		}
		defer c.Close()
		if auth != nil {
			if err := c.Auth(auth); err != nil {
				return err
			}
		}
		if err := c.Mail(from); err != nil {
			return err
		}
		if err := c.Rcpt(toEmail); err != nil {
			return err
		}
		w, err := c.Data()
		if err != nil {
			return err
		}
		if _, err := w.Write(msg); err != nil {
			return err
		}
		if err := w.Close(); err != nil {
			return err
		}
		return c.Quit()
	}

	return smtp.SendMail(addr, auth, from, []string{toEmail}, msg)
}
