package mailer

import (
	"bytes"
	"context"
	"strings"
	"testing"

	"github.com/mynaparrot/plugnmeet-server/pkg/config"
	"github.com/mynaparrot/plugnmeet-server/pkg/internal/smtptest"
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

func boolPtr(v bool) *bool { return &v }

func TestLogMailerRedactsSensitiveByDefault(t *testing.T) {
	var buf bytes.Buffer
	logger := logrus.New()
	logger.SetOutput(&buf)
	logger.SetLevel(logrus.InfoLevel)

	cfg := &config.AppConfig{ProductAuth: &config.ProductAuthConfig{Email: config.EmailConfig{Provider: "log"}}}
	if err := New(cfg, logger).SendVerificationCode(context.Background(), "secret@example.com", "654321"); err != nil {
		t.Fatalf("LogMailer.SendVerificationCode failed: %v", err)
	}
	out := buf.String()
	if strings.Contains(out, "secret@example.com") || strings.Contains(out, "654321") {
		t.Fatalf("default log mode must not write recipient or code: %q", out)
	}
	if !strings.Contains(out, "redacted") {
		t.Fatalf("expected redacted log marker, got %q", out)
	}
}

func TestLogMailerVerboseLocalSwitch(t *testing.T) {
	cases := []struct {
		name    string
		email   config.EmailConfig
		verbose bool
	}{
		{
			name:    "legacy return_dev_code local dev",
			email:   config.EmailConfig{Provider: "log", ReturnDevCode: true},
			verbose: true,
		},
		{
			name:    "explicit log_dev_code on",
			email:   config.EmailConfig{Provider: "log", LogDevCode: boolPtr(true)},
			verbose: true,
		},
		{
			name:    "explicit log_dev_code off overrides return_dev_code",
			email:   config.EmailConfig{Provider: "log", ReturnDevCode: true, LogDevCode: boolPtr(false)},
			verbose: false,
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			var buf bytes.Buffer
			logger := logrus.New()
			logger.SetOutput(&buf)
			logger.SetLevel(logrus.InfoLevel)
			cfg := &config.AppConfig{ProductAuth: &config.ProductAuthConfig{Email: tc.email}}
			if err := New(cfg, logger).SendVerificationCode(context.Background(), "dev@example.com", "123456"); err != nil {
				t.Fatalf("LogMailer.SendVerificationCode failed: %v", err)
			}
			out := buf.String()
			hasDetails := strings.Contains(out, "dev@example.com") && strings.Contains(out, "123456")
			if hasDetails != tc.verbose {
				t.Fatalf("verbose=%v, log=%q", tc.verbose, out)
			}
		})
	}
}

func TestSMTPMailerUsesSharedTransport(t *testing.T) {
	srv, err := smtptest.New("", "")
	if err != nil {
		t.Fatalf("start fake SMTP: %v", err)
	}
	defer srv.Close()
	host, port := srv.Addr()
	logger := logrus.New()
	logger.SetLevel(logrus.PanicLevel)
	cfg := &config.AppConfig{ProductAuth: &config.ProductAuthConfig{Email: config.EmailConfig{
		Provider:    "smtp",
		SMTPHost:    host,
		SMTPPort:    port,
		FromAddress: "noreply@example.invalid",
		FromName:    "会聚会议",
	}}}
	if err := New(cfg, logger).SendVerificationCode(context.Background(), "to@example.com", "123456"); err != nil {
		t.Fatalf("SMTPMailer.SendVerificationCode failed: %v", err)
	}
	msgs := srv.Messages()
	if len(msgs) != 1 || !strings.Contains(msgs[0].To, "to@example.com") || !strings.Contains(msgs[0].Data, "123456") {
		t.Fatalf("unexpected SMTP messages: %+v", msgs)
	}
	for _, want := range []string{
		"From: 云会议 <noreply@example.invalid>",
		"Subject: " + VerificationCodeSubject,
		"您正在使用云会议（szmeet.whclaw.top）进行邮箱验证，本次验证码为：123456",
		"验证码 10 分钟内有效。请勿将验证码泄露给他人。",
		"如非本人操作，请忽略本邮件。",
	} {
		if !strings.Contains(msgs[0].Data, want) {
			t.Fatalf("verification mail missing %q: %q", want, msgs[0].Data)
		}
	}
}

func TestResolveFromNameRules(t *testing.T) {
	cases := []struct {
		name, saved, startup, want string
	}{
		{"saved current brand", "云会议", "其他启动值", "云会议"},
		{"saved legacy plugNmeet falls back to startup", "plugNmeet", "启动发件人", "启动发件人"},
		{"saved legacy 会聚会议 falls back to startup", "会聚会议", "启动发件人", "启动发件人"},
		{"legacy comparison trims and ignores case", "  PlugNMeEt  ", "启动发件人", "启动发件人"},
		{"saved empty falls back to startup", "   ", "启动发件人", "启动发件人"},
		{"custom saved value preserved", "  我的会议  ", "启动发件人", "我的会议"},
		{"startup empty falls back to default", "plugNmeet", "", "云会议"},
		{"startup legacy falls back to default", "会聚会议", "会聚会议", "云会议"},
		{"both empty falls back to default", "", "", "云会议"},
		{"custom startup preserved when saved empty", "", "  自定义启动值  ", "自定义启动值"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := ResolveFromName(tc.saved, tc.startup); got != tc.want {
				t.Fatalf("ResolveFromName(%q, %q) = %q, want %q", tc.saved, tc.startup, got, tc.want)
			}
			// Resolving an effective custom name again is idempotent.
			if got := ResolveFromName(tc.want, tc.startup); got != tc.want {
				t.Fatalf("ResolveFromName is not idempotent for %q: got %q", tc.want, got)
			}
		})
	}
}

func TestNormalizeFromNameValidation(t *testing.T) {
	if got, ok := NormalizeFromName("  云会议  "); !ok || got != "云会议" {
		t.Fatalf("trim valid fromName: got %q ok=%v", got, ok)
	}
	if got, ok := NormalizeFromName("   "); !ok || got != "" {
		t.Fatalf("empty fromName allowed and trimmed: got %q ok=%v", got, ok)
	}
	if got, ok := NormalizeFromName(strings.Repeat("名", MaxFromNameLen)); !ok || len([]rune(got)) != MaxFromNameLen {
		t.Fatalf("128-rune fromName should be accepted: ok=%v", ok)
	}
	invalid := []string{
		strings.Repeat("名", MaxFromNameLen+1),
		"bad\r\nname",
		"bad\nname",
		"bad\tname",
		"bad\x00name",
		string([]byte{0xff, 0xfe}),
	}
	for _, raw := range invalid {
		if got, ok := NormalizeFromName(raw); ok {
			t.Fatalf("invalid fromName %q should be rejected, got %q", raw, got)
		}
	}
}

func TestSendSMTPMessageNormalizesLegacyButKeepsCustomFromName(t *testing.T) {
	srv, err := smtptest.New("", "")
	if err != nil {
		t.Fatalf("start fake SMTP: %v", err)
	}
	defer srv.Close()
	host, port := srv.Addr()
	base := SMTPConfig{
		Server: host, Port: port, Encryption: "NONE",
		FromAddress: "noreply@example.invalid",
	}
	legacy := base
	legacy.FromName = "plugNmeet"
	if err := SendSMTPMessage(legacy, "to@example.invalid", "s", "b", 0); err != nil {
		t.Fatalf("send legacy: %v", err)
	}
	custom := base
	custom.FromName = "我的会议"
	if err := SendSMTPMessage(custom, "to@example.invalid", "s", "b", 0); err != nil {
		t.Fatalf("send custom: %v", err)
	}
	msgs := srv.Messages()
	if len(msgs) != 2 {
		t.Fatalf("expected 2 messages, got %d", len(msgs))
	}
	if !strings.Contains(msgs[0].Data, "From: 云会议 <noreply@example.invalid>") {
		t.Fatalf("legacy sender name not normalized: %q", msgs[0].Data)
	}
	if !strings.Contains(msgs[1].Data, "From: 我的会议 <noreply@example.invalid>") {
		t.Fatalf("custom sender name not preserved: %q", msgs[1].Data)
	}
}

func TestVerificationCodeTemplateMatchesContract(t *testing.T) {
	if VerificationCodeSubject != "云会议验证码" {
		t.Fatalf("unexpected subject: %q", VerificationCodeSubject)
	}
	want := "您好：\n\n您正在使用云会议（szmeet.whclaw.top）进行邮箱验证，本次验证码为：123456\n\n验证码 10 分钟内有效。请勿将验证码泄露给他人。\n\n如非本人操作，请忽略本邮件。"
	if got := VerificationCodeBody("123456"); got != want {
		t.Fatalf("unexpected body:\n%q\nwant:\n%q", got, want)
	}
}
