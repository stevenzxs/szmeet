package models

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"log"
	"strings"
	"testing"

	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
	"github.com/mynaparrot/plugnmeet-server/pkg/internal/smtptest"
	"github.com/sirupsen/logrus"
	"gorm.io/gorm"
	gormlogger "gorm.io/gorm/logger"
)

func TestSendCodeLogsSanitizedFailureStages(t *testing.T) {
	const recipient = "diagnostic-recipient@example.invalid"
	const marker = "sensitive-fixture-value"
	for _, tc := range []struct {
		stage, category string
		status          int
		setup           func(*testing.T, *gorm.DB, *smtptest.Server) string
	}{
		{"precheck", "database_error", 0, func(t *testing.T, db *gorm.DB, _ *smtptest.Server) string {
			if err := db.Callback().Query().Before("gorm:query").Register("fail_lookup", func(tx *gorm.DB) { tx.AddError(errors.New(marker)) }); err != nil {
				t.Fatal(err)
			}
			return ""
		}},
		{"smtp_config_read", "database_error", 0, func(t *testing.T, db *gorm.DB, _ *smtptest.Server) string {
			if err := db.Exec("DROP TABLE pnm_system_settings").Error; err != nil {
				t.Fatal(err)
			}
			return ""
		}},
		{"smtp_config_validate", "invalid_config", 0, func(_ *testing.T, _ *gorm.DB, _ *smtptest.Server) string {
			return `{"server":"sensitive-fixture-value","port":"not-an-integer"}`
		}},
		{"smtp_config_validate", "credential_decryption_failed", 0, func(_ *testing.T, _ *gorm.DB, _ *smtptest.Server) string {
			return `{"server":"sensitive-fixture-value","port":25,"password":"sensitive-fixture-value"}`
		}},
		{"smtp_connect", "connection_error", 0, func(t *testing.T, _ *gorm.DB, _ *smtptest.Server) string {
			host, port := closedLocalPort(t)
			return testSMTPConfigJSON(t, host, port, "", "", "NONE")
		}},
		{"smtp_tls", "tls_error", 0, func(t *testing.T, _ *gorm.DB, srv *smtptest.Server) string {
			host, port := srv.Addr()
			return testSMTPConfigJSON(t, host, port, "", "", "SSL/TLS")
		}},
		{"smtp_auth", "smtp_rejected", 535, func(t *testing.T, _ *gorm.DB, srv *smtptest.Server) string {
			host, port := srv.Addr()
			return testSMTPConfigJSON(t, host, port, marker, marker, "NONE")
		}},
		{"smtp_envelope", "smtp_rejected", 550, func(t *testing.T, _ *gorm.DB, srv *smtptest.Server) string {
			srv.SetRejectRcpt(true)
			host, port := srv.Addr()
			return testSMTPConfigJSON(t, host, port, "fixture-user", "fixture-pass", "NONE")
		}},
		{"smtp_data", "smtp_rejected", 554, func(t *testing.T, _ *gorm.DB, srv *smtptest.Server) string {
			srv.SetDataReply("554 " + marker)
			host, port := srv.Addr()
			return testSMTPConfigJSON(t, host, port, "fixture-user", "fixture-pass", "NONE")
		}},
		{"smtp_data", "smtp_rejected", 0, func(t *testing.T, _ *gorm.DB, srv *smtptest.Server) string {
			srv.SetDataReply("599 " + marker)
			host, port := srv.Addr()
			return testSMTPConfigJSON(t, host, port, "fixture-user", "fixture-pass", "NONE")
		}},
		{"persist", "database_error", 0, func(t *testing.T, db *gorm.DB, srv *smtptest.Server) string {
			if err := db.Exec(`CREATE TRIGGER fail_insert BEFORE INSERT ON ` + (&dbmodels.EmailVerificationCode{}).TableName() + `
				BEGIN SELECT RAISE(ABORT, 'sensitive-fixture-value'); END`).Error; err != nil {
				t.Fatal(err)
			}
			host, port := srv.Addr()
			return testSMTPConfigJSON(t, host, port, "fixture-user", "fixture-pass", "NONE")
		}},
	} {
		t.Run(tc.stage+"/"+tc.category, func(t *testing.T) {
			srv, err := smtptest.New("fixture-user", "fixture-pass")
			if err != nil {
				t.Fatal(err)
			}
			defer srv.Close()
			base, db, fm := newEmailCodeTestModel(t)
			if raw := tc.setup(t, db, srv); raw != "" {
				saveTestSMTPConfig(t, db, raw)
			}
			var ormOutput, output bytes.Buffer
			db.Config.Logger = gormlogger.New(log.New(&ormOutput, "", 0), gormlogger.Config{LogLevel: gormlogger.Info})
			logger := logrus.New()
			logger.SetFormatter(&logrus.JSONFormatter{})
			logger.SetOutput(&output)
			model := NewProductEmailCodeModel(db, fm, base.app, logger)
			if devCode, err := model.SendCode(context.Background(), recipient); err == nil || devCode != "" {
				t.Fatal("expected send failure and no development code")
			}
			var entry map[string]any
			decoder := json.NewDecoder(&output)
			if err := decoder.Decode(&entry); err != nil {
				t.Fatalf("missing structured failure diagnostic: %v", err)
			}
			if entry["stage"] != tc.stage || entry["error_category"] != tc.category {
				t.Errorf("expected stage %s and category %s", tc.stage, tc.category)
			}
			for key := range entry {
				switch key {
				case "time", "level", "msg", "model", "stage", "error_category", "smtp_status":
				default:
					t.Error("unexpected diagnostic field")
				}
			}
			status, ok := entry["smtp_status"].(float64)
			if (tc.status != 0) != ok || int(status) != tc.status {
				t.Errorf("expected SMTP status %d", tc.status)
			}
			if err := decoder.Decode(&entry); !errors.Is(err, io.EOF) {
				t.Error("expected one diagnostic per failure")
			}
			logs, _ := json.Marshal(entry)
			combined := string(logs) + ormOutput.String()
			for _, secret := range []string{recipient, marker, "fixture-user", "fixture-pass", "mailbox unavailable", "Authentication failed"} {
				if strings.Contains(combined, secret) {
					t.Error("a sensitive fixture value appeared in logs")
				}
			}
			if tc.stage == "persist" {
				msgs := srv.Messages()
				if len(msgs) != 1 {
					t.Fatal("SMTP fixture did not accept mail before persistence failed")
				}
				if strings.Contains(combined, extractVerificationCode(t, msgs[0].Data)) {
					t.Error("verification code appeared in logs")
				}
			}
		})
	}
}

func TestSendCodeDoesNotDiagnoseSuccessOrCooldown(t *testing.T) {
	base, db, fm := newEmailCodeTestModel(t)
	var output bytes.Buffer
	logger := logrus.New()
	logger.SetOutput(&output)
	model := NewProductEmailCodeModel(db, fm, base.app, logger)
	ctx := context.Background()
	const recipient = "cooldown@example.invalid"
	if _, err := model.SendCode(ctx, recipient); err != nil {
		t.Fatal("expected initial send to succeed")
	}
	if _, err := model.SendCode(ctx, recipient); !errors.Is(err, ErrEmailCodeCooldown) {
		t.Fatal("expected immediate retry to hit cooldown")
	}
	if output.Len() != 0 {
		t.Error("success or cooldown emitted a diagnostic")
	}
}
