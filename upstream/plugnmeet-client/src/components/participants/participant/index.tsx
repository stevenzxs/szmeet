import React, { memo } from 'react';
import clsx from 'clsx';
import { useTranslation } from 'react-i18next';

import Avatar from './avatar';
import ParticipantName from './name';
import RaiseHandIcon from './icons/raiseHand';
import MicIcon from './icons/mic';
import WebcamIcon from './icons/webcam';
import ScreenShareIcon from './icons/screenShare';
import MenuIcon from './icons/menu';
import VisibilityIcon from './icons/visibility';
import PresenterIcon from './icons/presenterIcon';
import WaitingApproval from './waitingApproval';
import ConnectionQualityIcon from './icons/connectionQuality';

import { ICurrentUser } from '../../../store/slices/interfaces/session';
import { IVisibleParticipantInfo } from '../../../store/slices/interfaces/participant';
import { store, useAppSelector } from '../../../store';
import { participantsSelector } from '../../../store/slices/participantSlice';

interface IParticipantComponentProps {
  participant: IVisibleParticipantInfo;
  currentUser: ICurrentUser | undefined;
  isRemoteParticipant: boolean;
  isHighlighted?: boolean;
  openRemoveParticipantAlert(name: string, userId: string, type: string): void;
}

const ParticipantComponent = ({
  participant,
  currentUser,
  isRemoteParticipant,
  isHighlighted,
  openRemoveParticipantAlert,
}: IParticipantComponentProps) => {
  const { t } = useTranslation();
  const isRaisedHand = useAppSelector(
    (state) =>
      participantsSelector.selectById(state, participant.userId)?.metadata.raisedHand?.isRaised,
  );
  const onOpenRemoveParticipantAlert = (user_id: string, type: string) => {
    if (user_id === participant.userId) {
      openRemoveParticipantAlert(participant.name, user_id, type);
    }
  };
  const currentUserIsAdmin = !!store.getState().session.currentUser?.metadata?.isAdmin;

  const roleLabel = isRaisedHand
    ? t('productRoom.participants.raisedHand', '已举手')
    : participant.isAdmin
      ? t('productRoom.participants.host', '主持人')
      : t('productRoom.participants.member', '普通成员');

  return (
    <div
      className={clsx(
        'relative flex h-16 w-full items-center justify-between gap-2.5 rounded-lg bg-suite-subtle px-2.5 transition-colors duration-200 dark:bg-suite-subtle-dark',
        isHighlighted && 'ring-2 ring-emerald-500',
      )}
    >
      <div className="left flex min-w-0 flex-1 items-center gap-2.5">
        <Avatar participant={participant} />
        <div className="flex min-w-0 flex-col gap-1">
          <ParticipantName
            name={participant.name}
            isCurrentUser={currentUser?.userId === participant.userId}
          />
          <span
            className={clsx(
              'truncate text-xs leading-tight',
              isRaisedHand
                ? 'text-amber-800 dark:text-suite-warning-dark'
                : 'text-suite-muted dark:text-suite-muted-dark',
            )}
          >
            {roleLabel}
          </span>
        </div>
      </div>
      <div className="right flex shrink-0 items-center justify-end">
        <div className="icon-group flex items-center justify-center gap-1 text-suite-muted dark:text-suite-muted-dark [&_svg]:!h-[15px] [&_svg]:!w-[15px]">
          <ConnectionQualityIcon userId={participant.userId} />
          <RaiseHandIcon userId={participant.userId} />
          <VisibilityIcon userId={participant.userId} />
          <PresenterIcon userId={participant.userId} />
          <WebcamIcon userId={participant.userId} />
          <ScreenShareIcon userId={participant.userId} />
          <MicIcon userId={participant.userId} isRemoteParticipant={isRemoteParticipant} />
          {currentUser?.userId !== participant.userId && (
            <MenuIcon
              userId={participant.userId}
              name={participant.name}
              isAdmin={participant.isAdmin}
              currentUserIsAdmin={currentUserIsAdmin}
              openRemoveParticipantAlert={onOpenRemoveParticipantAlert}
            />
          )}
        </div>
      </div>
      {currentUser?.metadata?.isAdmin && (
        <WaitingApproval
          userId={participant.userId}
          name={participant.name}
          openRemoveParticipantAlert={onOpenRemoveParticipantAlert}
        />
      )}
    </div>
  );
};

export default memo(ParticipantComponent);
