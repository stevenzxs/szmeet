package config

import (
	"time"

	"github.com/sirupsen/logrus"
)

type ProductAuthConfig struct {
	JWTSecret string        `yaml:"jwt_secret"`
	JWTTTL    time.Duration `yaml:"jwt_ttl"`
	Email     EmailConfig   `yaml:"email"`
}

type EmailConfig struct {
	Provider      string `yaml:"provider"`
	ReturnDevCode bool   `yaml:"return_dev_code"`
	// LogDevCode is a local-only verbose log switch. When nil it inherits the
	// legacy log-provider + return_dev_code behavior so existing local log-mode
	// checks keep working; when false it always redacts recipient/code.
	LogDevCode   *bool  `yaml:"log_dev_code"`
	SMTPHost     string `yaml:"smtp_host"`
	SMTPPort     int    `yaml:"smtp_port"`
	SMTPUsername string `yaml:"smtp_username"`
	SMTPPassword string `yaml:"smtp_password"`
	FromAddress  string `yaml:"from_address"`
	FromName     string `yaml:"from_name"`
}

// LogVerificationDetails reports whether the LogMailer may write the real
// recipient address and verification code to logs. It defaults to false unless
// the legacy local dev combination (provider=log + return_dev_code) is active
// or log_dev_code is explicitly enabled.
func (c EmailConfig) LogVerificationDetails() bool {
	if c.LogDevCode != nil {
		return *c.LogDevCode
	}
	return c.Provider == "log" && c.ReturnDevCode
}

func handleProductAuthSettings(appCnf *AppConfig) {
	if appCnf.ProductAuth == nil {
		appCnf.ProductAuth = &ProductAuthConfig{}
	}
	if appCnf.ProductAuth.JWTSecret == "" {
		appCnf.ProductAuth.JWTSecret = appCnf.Client.Secret
	}
	if appCnf.ProductAuth.JWTTTL <= 0 {
		appCnf.ProductAuth.JWTTTL = 12 * time.Hour
	}
	if appCnf.ProductAuth.Email.Provider == "" {
		appCnf.ProductAuth.Email.Provider = "log"
	}
	if appCnf.ProductAuth.Email.SMTPPort <= 0 {
		appCnf.ProductAuth.Email.SMTPPort = 587
	}
	if appCnf.ProductAuth.Email.FromName == "" {
		appCnf.ProductAuth.Email.FromName = "plugNmeet"
	}
	if appCnf.ProductAuth.Email.ReturnDevCode {
		logrus.Warn("SECURITY WARNING: product_auth.email.return_dev_code is enabled; verification codes are exposed in API responses. Never enable this in production.")
	}
}
