import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { ClipboardCheck, MessageCircle, Users } from '@ricons/tabler';

import { store, useAppDispatch, useAppSelector } from '../../store';
import { setActiveSidePanel } from '../../store/slices/bottomIconsActivitySlice';
import { APP_LAYOUT_CLASSES } from '../../helpers/dimensions';
import { useHybridLockForwarder } from '../../helpers/nativeBridge';
import { getVisibleToolbarItems, ToolbarItemKey } from '../../helpers/toolbarConfig';
import { participantsSelector } from '../../store/slices/participantSlice';

import WebcamIcon from './icons/webcam';
import MicrophoneIcon from './icons/microphone';
import ScreenshareIcon from './icons/screenshare';
import MenusIcon from './icons/menus';
import MenusModals from './modals/menusModals';
import WhiteboardIcon from './icons/whiteboard';
import EndMeetingButton from './icons/endMeeting';
import PollsIcon from './icons/polls';
import InviteButton from './icons/invite';
import LayoutMenu from './icons/layoutMenu';
import MeetingMinutesButton from './icons/meetingMinutes';
import Translation from './icons/translation';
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
  const unreadChatCount = useAppSelector((state) => state.bottomIconsActivity.totalUnreadChatMsgs);

  // forwards lock-settings changes to the native host (hybrid mode only)
  useHybridLockForwarder();

  if (isRecorder) {
    return null;
  }

  const micOff = !isMicActive || isMicMuted;
  const webcamOff = !isWebcamActive || isWebcamMuted;

  const renderItem = (key: ToolbarItemKey) => {
    switch (key) {
      case 'mic':
        return (
          <ToolbarButton
            key={key}
            toolbarKey={key}
            label={
              !isMicActive
                ? t('productRoom.toolbar.micStart', '开启音频')
                : isMicMuted
                  ? t('productRoom.toolbar.micUnmute', '取消静音')
                  : t('productRoom.toolbar.micMute', '静音')
            }
            danger={micOff}
          >
            <MicrophoneIcon />
          </ToolbarButton>
        );
      case 'webcam':
        return (
          <ToolbarButton
            key={key}
            toolbarKey={key}
            label={
              webcamOff
                ? t('productRoom.toolbar.webcamStart', '开启视频')
                : t('productRoom.toolbar.webcamStop', '关闭视频')
            }
            danger={webcamOff}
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
            onClick={() => dispatch(setActiveSidePanel('PARTICIPANTS'))}
            className="participants"
            icon={
              <>
                <Users width={18} height={18} aria-hidden="true" />
                {activeRightPanel !== 'PARTICIPANTS' && (
                  <span className="unseen-message-count absolute -top-1.5 -right-2 flex h-4 min-w-4 items-center justify-center rounded-full bg-suite-primary px-1 text-[10px] leading-none text-white">
                    {participantsTotal}
                  </span>
                )}
              </>
            }
          />
        );
      case 'chat':
        return (
          <ToolbarButton
            key={key}
            toolbarKey={key}
            label={t('productRoom.toolbar.chat')}
            active={activeLeftPanel === 'CHAT'}
            onClick={() => dispatch(setActiveSidePanel('CHAT'))}
            className="message"
            icon={
              <>
                <MessageCircle width={18} height={18} aria-hidden="true" />
                {activeLeftPanel !== 'CHAT' && unreadChatCount > 0 && (
                  <span className="absolute -top-1.5 -right-2 flex h-4 min-w-4 items-center justify-center rounded-full bg-suite-danger px-1 text-[10px] leading-none text-white">
                    {unreadChatCount > 99 ? '99+' : unreadChatCount}
                  </span>
                )}
              </>
            }
          />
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
            className={
              isWhiteboardActive
                ? 'text-suite-speaker dark:text-suite-speaker-dark'
                : 'text-suite-speaker hover:bg-sky-50 dark:text-suite-speaker-dark dark:hover:bg-sky-950/30'
            }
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
              icon={<ClipboardCheck width={18} height={18} aria-hidden="true" />}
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
          <ToolbarButton
            key={key}
            toolbarKey={key}
            label={
              isAdmin
                ? t('productRoom.toolbar.endMeeting', '结束会议')
                : t('productRoom.toolbar.leave')
            }
            danger
          >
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
      className={`relative z-[100] flex items-center justify-center border-t border-suite-border bg-suite-surface px-1 md:px-3 dark:border-suite-border-dark dark:bg-suite-surface-dark ${APP_LAYOUT_CLASSES.footerHeight}`}
    >
      <div className="footer-inner flex w-full max-w-full items-center justify-start gap-0.5 overflow-x-auto md:justify-center md:gap-1">
        {visibleItems.map(renderItem)}
        {/* personal transcription settings entry (renders null when the room
            transcription service is disabled); on mobile the same entry is
            available in the "more" menu */}
        <Translation />
        <div className="mx-1 hidden h-9 w-px shrink-0 bg-suite-border md:block dark:bg-suite-border-dark" />
        <ToolbarButton label={t('footer.icons.menu')} className="hidden md:flex" toolbarKey="more">
          <MenusIcon isAdmin={isAdmin} />
        </ToolbarButton>
        <div className="md:hidden">
          <MenusIcon isAdmin={isAdmin} />
        </div>
      </div>
      <MenusModals />
    </footer>
  );
};

export default React.memo(Footer);
