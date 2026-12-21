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
		&dbmodels.SystemSettings{},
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
	return nil
}

func (s *DatabaseService) alignProductTableCollations(log *logrus.Entry) error {
	tables := []string{
		(&dbmodels.ProductUser{}).TableName(),
		(&dbmodels.SystemState{}).TableName(),
		(&dbmodels.EmailVerificationCode{}).TableName(),
		(&dbmodels.ScheduledMeeting{}).TableName(),
		(&dbmodels.SystemSettings{}).TableName(),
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
