package mailer

import (
	"crypto/tls"
	"errors"
	"fmt"
	"net"
	"net/smtp"
	"net/textproto"
	"strconv"
	"strings"
	"time"
)

type smtpStage string

const (
	smtpConfig   smtpStage = "smtp_config_validate"
	smtpConnect  smtpStage = "smtp_connect"
	smtpTLS      smtpStage = "smtp_tls"
	smtpGreeting smtpStage = "smtp_greeting"
	smtpAuth     smtpStage = "smtp_auth"
	smtpEnvelope smtpStage = "smtp_envelope"
	smtpData     smtpStage = "smtp_data"
	smtpQuit     smtpStage = "smtp_quit"
)

type smtpFailure struct {
	stage smtpStage
	cause error
}

func (e *smtpFailure) Error() string { return e.cause.Error() }
func (e *smtpFailure) Unwrap() error { return e.cause }

// SMTPFailureDetails returns only fixed diagnostic labels and approved SMTP reply codes.
func SMTPFailureDetails(err error) (stage, category string, status int) {
	var failure *smtpFailure
	if !errors.As(err, &failure) {
		return "mailer", "mailer_error", 0
	}
	stage = string(failure.stage)
	var reply *textproto.Error
	if errors.As(err, &reply) {
		switch reply.Code {
		case 421, 450, 451, 452, 454, 500, 501, 502, 503, 504, 530, 534, 535, 538, 550, 551, 552, 553, 554, 555:
			status = reply.Code
		}
		return stage, "smtp_rejected", status
	}
	var dnsErr *net.DNSError
	if errors.As(err, &dnsErr) {
		return string(smtpConnect), "dns_error", 0
	}
	var netErr net.Error
	if errors.As(err, &netErr) && netErr.Timeout() {
		return stage, "timeout", 0
	}
	switch failure.stage {
	case smtpConfig:
		return stage, "invalid_config", 0
	case smtpConnect:
		return stage, "connection_error", 0
	case smtpTLS:
		return stage, "tls_error", 0
	case smtpAuth:
		return stage, "authentication_error", 0
	default:
		return stage, "smtp_protocol_error", 0
	}
}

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
// verification codes and admin test emails. Empty or legacy sender names are
// normalized to the current default; valid custom names are preserved.
func BuildSMTPMessage(fromName, from, to, subject, body string) []byte {
	fromName = ResolveFromName(fromName, "")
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
		return &smtpFailure{smtpConfig, err}
	}
	if timeout <= 0 {
		timeout = 10 * time.Second
	}

	addr := net.JoinHostPort(cfg.Server, strconv.Itoa(cfg.Port))
	from := cfg.FromAddress
	if from == "" {
		from = "noreply@localhost"
	}
	cfg.FromName = ResolveFromName(cfg.FromName, "")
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
			var op *net.OpError
			if errors.As(err, &op) && op.Op == "dial" {
				return &smtpFailure{smtpConnect, err}
			}
			return &smtpFailure{smtpTLS, err}
		}
		_ = conn.SetDeadline(time.Now().Add(timeout))
		c, err := smtp.NewClient(conn, cfg.Server)
		if err != nil {
			_ = conn.Close()
			return &smtpFailure{smtpGreeting, err}
		}
		defer c.Close()
		return deliverSMTP(c, auth, from, toEmail, msg)
	}

	conn, err := dialer.Dial("tcp", addr)
	if err != nil {
		return &smtpFailure{smtpConnect, err}
	}
	_ = conn.SetDeadline(time.Now().Add(timeout))
	c, err := smtp.NewClient(conn, cfg.Server)
	if err != nil {
		_ = conn.Close()
		return &smtpFailure{smtpGreeting, err}
	}
	defer c.Close()
	if err := c.Hello("localhost"); err != nil {
		return &smtpFailure{smtpGreeting, err}
	}
	if ok, _ := c.Extension("STARTTLS"); ok {
		if err := c.StartTLS(&tls.Config{ServerName: cfg.Server, MinVersion: tls.VersionTLS12}); err != nil {
			return &smtpFailure{smtpTLS, err}
		}
	}
	if auth != nil {
		if ok, _ := c.Extension("AUTH"); !ok {
			return &smtpFailure{smtpAuth, errors.New("smtp: server doesn't support AUTH")}
		}
		if err := c.Auth(auth); err != nil {
			return &smtpFailure{smtpAuth, err}
		}
	}
	return deliverSMTP(c, nil, from, toEmail, msg)
}

func deliverSMTP(c *smtp.Client, auth smtp.Auth, from, toEmail string, msg []byte) error {
	if auth != nil {
		if err := c.Auth(auth); err != nil {
			return &smtpFailure{smtpAuth, err}
		}
	}
	if err := c.Mail(from); err != nil {
		return &smtpFailure{smtpEnvelope, err}
	}
	if err := c.Rcpt(toEmail); err != nil {
		return &smtpFailure{smtpEnvelope, err}
	}
	w, err := c.Data()
	if err != nil {
		return &smtpFailure{smtpData, err}
	}
	if _, err := w.Write(msg); err != nil {
		return &smtpFailure{smtpData, err}
	}
	if err := w.Close(); err != nil {
		return &smtpFailure{smtpData, err}
	}
	if err := c.Quit(); err != nil {
		return &smtpFailure{smtpQuit, err}
	}
	return nil
}
