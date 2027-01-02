package dbservice

import (
	"context"

	"github.com/mynaparrot/plugnmeet-server/pkg/dbmodels"
	"github.com/sirupsen/logrus"
	"go.uber.org/fx"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

type DatabaseService struct {
	db     *gorm.DB
	ctx    context.Context
	logger *logrus.Entry
}

type Args struct {
	fx.In
	Ctx    context.Context
	Db     *gorm.DB
	Logger *logrus.Logger
}

func New(args Args) *DatabaseService {
	s := &DatabaseService{
		db:     args.Db.WithContext(args.Ctx),
		ctx:    args.Ctx,
		logger: args.Logger.WithField("service", "database"),
	}

	return s
}

// AutoMigrate should be run after initializing of dbservice to ensure DB is ready before using it
// don't use OnStart hook for AutoMigrate
func (s *DatabaseService) AutoMigrate() error {
	log := s.logger.WithField("method", "AutoMigrate")
	err := s.db.AutoMigrate(
		&dbmodels.RoomInfo{},
		&dbmodels.Recording{},
		&dbmodels.RoomArtifact{},
		&dbmodels.Analytics{},
		&dbmodels.ProductUser{},
		&dbmodels.SystemState{},
		&dbmodels.EmailVerificationCode{},
		&dbmodels.ScheduledMeeting{},
		&dbmodels.MeetingMinutes{},
		&dbmodels.MeetingMinutesEntry{},
		&dbmodels.SystemSettings{},
		&dbmodels.AdminMenu{},
		&dbmodels.AdminRole{},
		&dbmodels.AdminRoleMenu{},
		&dbmodels.AdminRolePermission{},
	)
	if err != nil {
		log.WithError(err).Error("Failed to migrate database")
		return err
	}
	// Upstream install.sql creates tables with utf8mb4_unicode_ci, whereas newer
	// MariaDB servers default to utf8mb4_uca1400_ai_ci. Align product tables so
	// cross-table joins on room_id never fail with Error 1267 (illegal mix of collations).
	if s.db.Dialector.Name() == "mysql" {
		if err := s.alignProductTableCollations(log); err != nil {
			return err
		}
	}
	if err := s.seedInitialData(log); err != nil {
		return err
	}
	return nil
}

// seedInitialData seeds rows that must exist before the server serves
// traffic. Every seed here is idempotent so existing data volumes pick up
// new defaults on restart without wiping admin customizations.
func (s *DatabaseService) seedInitialData(log *logrus.Entry) error {
	var userCount int64
	if err := s.db.Model(&dbmodels.ProductUser{}).Count(&userCount).Error; err != nil {
		return err
	}
	if err := s.db.Clauses(clause.OnConflict{DoNothing: true}).Create(&dbmodels.SystemState{
		ID:               1,
		AdminInitialized: userCount > 0,
	}).Error; err != nil {
		log.WithError(err).Error("Failed to seed system_state singleton")
		return err
	}
	// Seed the six built-in admin navigation menus on first boot only. The
	// seed is a no-op once any menu row exists, so restarts with existing
	// data never reset admin customizations.
	var menuCount int64
	if err := s.db.Model(&dbmodels.AdminMenu{}).Count(&menuCount).Error; err != nil {
		return err
	}
	if menuCount == 0 {
		defaults := dbmodels.DefaultAdminMenus()
		if err := s.db.Clauses(clause.OnConflict{DoNothing: true}).Create(&defaults).Error; err != nil {
			log.WithError(err).Error("Failed to seed default admin menus")
			return err
		}
	}
	// Seed the two built-in roles (admin/user) idempotently. Default grants are
	// written only once (admin = all menus + all 18 permissions, user = empty);
	// existing role metadata and any later manual grant edits are preserved.
	// Older data volumes (and focused unit tests) may predate the RBAC tables,
	// so create them on demand before seeding.
	if !s.db.Migrator().HasTable(&dbmodels.AdminRole{}) {
		if err := s.db.AutoMigrate(&dbmodels.AdminRole{}, &dbmodels.AdminRoleMenu{}, &dbmodels.AdminRolePermission{}); err != nil {
			log.WithError(err).Error("Failed to migrate admin role tables")
			return err
		}
	}
	seedCtx := s.ctx
	if seedCtx == nil {
		seedCtx = context.Background()
	}
	if err := dbmodels.SeedDefaultAdminRoles(seedCtx, s.db); err != nil {
		log.WithError(err).Error("Failed to seed default admin roles")
		return err
	}
	return nil
}

func (s *DatabaseService) alignProductTableCollations(log *logrus.Entry) error {
	tables := []string{
		(&dbmodels.ProductUser{}).TableName(),
		(&dbmodels.SystemState{}).TableName(),
		(&dbmodels.EmailVerificationCode{}).TableName(),
		(&dbmodels.ScheduledMeeting{}).TableName(),
		(&dbmodels.MeetingMinutes{}).TableName(),
		(&dbmodels.MeetingMinutesEntry{}).TableName(),
		(&dbmodels.SystemSettings{}).TableName(),
		(&dbmodels.AdminMenu{}).TableName(),
		(&dbmodels.AdminRole{}).TableName(),
		(&dbmodels.AdminRoleMenu{}).TableName(),
		(&dbmodels.AdminRolePermission{}).TableName(),
	}
	for _, table := range tables {
		var collation string
		err := s.db.Raw(
			"SELECT TABLE_COLLATION FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?",
			table,
		).Scan(&collation).Error
		if err != nil {
			return err
		}
		if collation == "" || collation == "utf8mb4_unicode_ci" {
			continue
		}
		log.WithFields(logrus.Fields{"table": table, "from": collation}).Info("Aligning table collation to utf8mb4_unicode_ci")
		if err := s.db.Exec(
			"ALTER TABLE `" + table + "` CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci",
		).Error; err != nil {
			return err
		}
	}
	return nil
}
