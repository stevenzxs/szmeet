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
	)
	if err != nil {
		log.WithError(err).Error("Failed to migrate database")
		return err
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
