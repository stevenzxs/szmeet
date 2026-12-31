package mailer

import (
	"crypto/tls"
	"errors"
	"fmt"
	"net"
	"net/smtp"
	"strconv"
	"strings"
	"time"
)

// SMTPConfig is the shared runtime SMTP configuration used by both the
// registration verification-code mailer and the admin SMTP test-email chain.
// Password must already be decrypted before being placed here.
type SMTPConfig struct {
	Server      string
	Port        int
	Encryption  string
	Username    string
	Password    string
	FromAddress string
	FromName    string
}

// Validate reports whether the minimum connection fields are present.
func (c SMTPConfig) Validate() error {
	if strings.TrimSpace(c.Server) == "" || c.Port < 1 || c.Port > 65535 {
		return fmt.Errorf("invalid SMTP configuration")
	}
	return nil
}

// BuildSMTPMessage builds the plain-text UTF-8 message used for both
// verification codes and admin test emails.
func BuildSMTPMessage(fromName, from, to, subject, body string) []byte {
	return []byte(fmt.Sprintf(
		"From: %s <%s>\r\nTo: %s\r\nSubject: %s\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n%s\r\n",
		fromName, from, to, subject, body,
	))
}

// SendSMTPMessage is the single SMTP delivery implementation shared by the
// registration mailer and admin test email. Port 465 (or explicit SSL/TLS)
// uses implicit TLS; other ports use the standard library's STARTTLS-capable
// delivery path.
func SendSMTPMessage(cfg SMTPConfig, toEmail, subject, body string, timeout time.Duration) error {
	if err := cfg.Validate(); err != nil {
		return err
	}
	if timeout <= 0 {
		timeout = 10 * time.Second
	}

	addr := net.JoinHostPort(cfg.Server, strconv.Itoa(cfg.Port))
	from := cfg.FromAddress
	if from == "" {
		from = "noreply@localhost"
	}
	msg := BuildSMTPMessage(cfg.FromName, from, toEmail, subject, body)

	var auth smtp.Auth
	if cfg.Username != "" {
		auth = smtp.PlainAuth("", cfg.Username, cfg.Password, cfg.Server)
	}

	dialer := &net.Dialer{Timeout: timeout}
	if cfg.Encryption == "SSL/TLS" || cfg.Port == 465 {
		conn, err := tls.DialWithDialer(dialer, "tcp", addr, &tls.Config{
			ServerName: cfg.Server,
			MinVersion: tls.VersionTLS12,
		})
		if err != nil {
			return err
		}
		_ = conn.SetDeadline(time.Now().Add(timeout))
		c, err := smtp.NewClient(conn, cfg.Server)
		if err != nil {
			_ = conn.Close()
			return err
		}
		defer c.Close()
		return deliverSMTP(c, auth, from, toEmail, msg)
	}

	conn, err := dialer.Dial("tcp", addr)
	if err != nil {
		return err
	}
	_ = conn.SetDeadline(time.Now().Add(timeout))
	c, err := smtp.NewClient(conn, cfg.Server)
	if err != nil {
		_ = conn.Close()
		return err
	}
	defer c.Close()
	if err := c.Hello("localhost"); err != nil {
		return err
	}
	if ok, _ := c.Extension("STARTTLS"); ok {
		if err := c.StartTLS(&tls.Config{ServerName: cfg.Server, MinVersion: tls.VersionTLS12}); err != nil {
			return err
		}
	}
	if auth != nil {
		if ok, _ := c.Extension("AUTH"); !ok {
			return errors.New("smtp: server doesn't support AUTH")
		}
		if err := c.Auth(auth); err != nil {
			return err
		}
	}
	return deliverSMTP(c, nil, from, toEmail, msg)
}

func deliverSMTP(c *smtp.Client, auth smtp.Auth, from, toEmail string, msg []byte) error {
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
