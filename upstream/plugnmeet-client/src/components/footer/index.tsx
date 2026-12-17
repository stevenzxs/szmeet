import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import { store, useAppDispatch, useAppSelector } from '../../store';
import { setActiveSidePanel } from '../../store/slices/bottomIconsActivitySlice';
import { PollsIconSVG } from '../../assets/Icons/PollsIconSVG';
import { APP_LAYOUT_CLASSES } from '../../helpers/dimensions';
import { useHybridLockForwarder } from '../../helpers/nativeBridge';
import { getVisibleToolbarItems, ToolbarItemKey } from '../../helpers/toolbarConfig';
import { participantsSelector } from '../../store/slices/participantSlice';

import WebcamIcon from './icons/webcam';
import MicrophoneIcon from './icons/microphone';
import ChatIcon from './icons/chat';
import ParticipantIcon from './icons/participant';
import ScreenshareIcon from './icons/screenshare';
import MenusIcon from './icons/menus';
import WhiteboardIcon from './icons/whiteboard';
import EndMeetingButton from './icons/endMeeting';
import PollsIcon from './icons/polls';
import InviteButton from './icons/invite';
import LayoutMenu from './icons/layoutMenu';
import MeetingMinutesButton from './icons/meetingMinutes';
import ToolbarButton from './toolbarButton';

const Footer = () => {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();

  const { isAdmin, isRecorder, features } = useMemo(() => {
    const { currentRoom, currentUser } = store.getState().session;
    const roomFeatures = currentRoom.metadata?.roomFeatures;
    const admin = !!currentUser?.metadata?.isAdmin;
    return {
      isAdmin: admin,
      isRecorder: !!currentUser?.isRecorder,
      features: {
        isAdmin: admin,
        allowWebcams: !!roomFeatures?.allowWebcams,
        adminOnlyWebcams: !!roomFeatures?.adminOnlyWebcams,
        allowScreenshare: !!roomFeatures?.allowScreenShare,
        allowChat: !!roomFeatures?.chatFeatures?.isAllow,
        allowWhiteboard: !!roomFeatures?.whiteboardFeatures?.isAllow,
        allowPolls: !!roomFeatures?.pollsFeatures?.isAllow,
      },
    };
  }, []);

  const visibleItems = useMemo(() => getVisibleToolbarItems(features), [features]);

  const participantsTotal = useAppSelector(participantsSelector.selectTotal);
  const activeRightPanel = useAppSelector((state) => state.bottomIconsActivity.activeSidePanel);
  const activeLeftPanel = useAppSelector((state) => state.bottomIconsActivity.activeLeftPanel);
  const isMicActive = useAppSelector((state) => state.bottomIconsActivity.isActiveMicrophone);
  const isMicMuted = useAppSelector((state) => state.bottomIconsActivity.isMicMuted);
  const isWebcamActive = useAppSelector((state) => state.bottomIconsActivity.isActiveWebcam);
  const isWebcamMuted = useAppSelector((state) => state.bottomIconsActivity.isWebcamMuted);
  const isScreenSharing = useAppSelector((state) => state.bottomIconsActivity.isActiveScreenshare);
  const isWhiteboardActive = useAppSelector(
    (state) => state.bottomIconsActivity.isActiveWhiteboard,
  );
  const isPollsEnabled = useAppSelector(
    (state) => !!state.session.currentRoom.metadata?.roomFeatures?.pollsFeatures?.isActive,
  );

  // forwards lock-settings changes to the native host (hybrid mode only)
  useHybridLockForwarder();

  if (isRecorder) {
    return null;
  }

  const renderItem = (key: ToolbarItemKey) => {
    switch (key) {
      case 'mic':
        return (
          <ToolbarButton
            key={key}
            toolbarKey={key}
            label={t('productRoom.toolbar.mic')}
            active={isMicActive && !isMicMuted}
            danger={isMicActive && isMicMuted}
          >
            <MicrophoneIcon />
          </ToolbarButton>
        );
      case 'webcam':
        return (
          <ToolbarButton
            key={key}
            toolbarKey={key}
            label={t('productRoom.toolbar.webcam')}
            active={isWebcamActive && !isWebcamMuted}
          >
            <WebcamIcon />
          </ToolbarButton>
        );
      case 'screenshare':
        return (
          <ToolbarButton
            key={key}
            toolbarKey={key}
            label={t('productRoom.toolbar.screenshare')}
            active={isScreenSharing}
          >
            <ScreenshareIcon />
          </ToolbarButton>
        );
      case 'invite':
        return <InviteButton key={key} />;
      case 'participants':
        return (
          <ToolbarButton
            key={key}
            toolbarKey={key}
            label={t('productRoom.toolbar.participants', { total: participantsTotal })}
            active={activeRightPanel === 'PARTICIPANTS'}
          >
            <ParticipantIcon />
          </ToolbarButton>
        );
      case 'chat':
        return (
          <ToolbarButton
            key={key}
            toolbarKey={key}
            label={t('productRoom.toolbar.chat')}
            active={activeLeftPanel === 'CHAT'}
          >
            <ChatIcon />
          </ToolbarButton>
        );
      case 'layout':
        return <LayoutMenu key={key} />;
      case 'whiteboard':
        return (
          <ToolbarButton
            key={key}
            toolbarKey={key}
            label={t('productRoom.toolbar.whiteboard')}
            active={isWhiteboardActive}
          >
            <WhiteboardIcon />
          </ToolbarButton>
        );
      case 'polls':
        if (!isPollsEnabled) {
          return (
            <ToolbarButton
              key={key}
              toolbarKey={key}
              label={t('productRoom.toolbar.polls')}
              icon={<PollsIconSVG classes="h-5 w-auto" />}
              active={activeRightPanel === 'POLLS'}
              onClick={() => dispatch(setActiveSidePanel('POLLS'))}
            />
          );
        }
        return (
          <ToolbarButton
            key={key}
            toolbarKey={key}
            label={t('productRoom.toolbar.polls')}
            active={activeRightPanel === 'POLLS'}
          >
            <PollsIcon />
          </ToolbarButton>
        );
      case 'minutes':
        return <MeetingMinutesButton key={key} />;
      case 'leave':
        return (
          <ToolbarButton key={key} toolbarKey={key} label={t('productRoom.toolbar.leave')} danger>
            <EndMeetingButton />
          </ToolbarButton>
        );
      default:
        return null;
    }
  };

  return (
    <footer
      id="main-footer"
      aria-label={t('footer.aria-label').toString()}
      className={`px-1 md:px-3 flex items-center justify-center bg-white dark:border-Gray-800 dark:bg-dark-primary ${APP_LAYOUT_CLASSES.footerHeight} border-t border-Gray-200 relative z-[100]`}
    >
      <div className="footer-inner flex w-full max-w-full items-center justify-start gap-0.5 overflow-x-auto md:justify-center md:gap-1.5">
        {visibleItems.map(renderItem)}
        <div className="mx-1 hidden h-9 w-px shrink-0 bg-Gray-200 dark:bg-Gray-700 md:block" />
        <ToolbarButton label={t('footer.icons.menu')} className="hidden md:flex" toolbarKey="more">
          <MenusIcon isAdmin={isAdmin} />
        </ToolbarButton>
        <div className="md:hidden">
          <MenusIcon isAdmin={isAdmin} />
        </div>
      </div>
    </footer>
  );
};

export default React.memo(Footer);
