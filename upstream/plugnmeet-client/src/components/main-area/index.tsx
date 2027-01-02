import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { debounce } from 'es-toolkit';
import { useTranslation } from 'react-i18next';

import { store, useAppDispatch, useAppSelector } from '../../store';
import {
  setActiveSidePanel,
  updateIsEnabledExtendedVerticalCamView,
} from '../../store/slices/bottomIconsActivitySlice';

import { useMainAreaState } from './hooks/useMainAreaState';
import { useMainAreaCustomCSS } from './hooks/useMainAreaCustomCSS';
import { APP_LAYOUT_CLASSES, MAIN_AREA_DIMENSIONS } from '../../helpers/dimensions';
import { useSidePanelResize } from './hooks/useSidePanelResize';
import { useMinutesSessionSync } from './hooks/useMinutesSessionSync';
import { useMeetingSummaryDownload } from './hooks/useMeetingSummaryDownload';
import { triggerRefreshWhiteboard } from '../../store/slices/whiteboard';
import { updateIsSidePanelOpened } from '../../store/slices/roomSettingsSlice';
import { getMediaServerConn } from '../../helpers/livekit/utils';
import { isMeetingNotesEnabled } from '../../helpers/meetingNotes';

import ActiveSpeakers from '../active-speakers';
import MainView from './mainView';
import PollsComponent from '../polls';
import ChatComponent from '../chat';
import ParticipantsComponent from '../participants';
import RoomsPanel from '../breakout-room/roomsPanel';
import MinutesPanel from '../insights-ai/minutesPanel';
import SidePanel from './sidePanel';
import { PipProvider } from '../pip/pipProvider';
import PublicChatPip from '../pip/publicChatPip';
import { WifiOff } from '@ricons/tabler';
import { selectSpeakingParticipants } from '../../store/slices/activeSpeakersSlice';
import { participantsSelector } from '../../store/slices/participantSlice';

const MainArea = () => {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const mediaServerConn = getMediaServerConn();
  const minutesSession = useMinutesSessionSync();
  const summaryDownload = useMeetingSummaryDownload();
  const minutesOpen = useAppSelector(
    (state) =>
      state.bottomIconsActivity.minutesOpen &&
      isMeetingNotesEnabled(state.session.currentRoom.metadata),
  );

  const { isRecorder, roomFeatures } = useMemo(() => {
    const session = store.getState().session;
    const roomFeatures = session.currentRoom.metadata?.roomFeatures;
    return {
      isRecorder: !!session.currentUser?.isRecorder,
      roomFeatures,
    };
  }, []);

  const showBreakoutRoomsPanel = useAppSelector((state) => {
    const meta = state.session.currentRoom?.metadata;
    return !!meta?.roomFeatures?.breakoutRoomFeatures?.isActive && !meta?.isBreakoutRoom;
  });

  const isNatsServerConnected = useAppSelector((state) => state.roomSettings.isNatsServerConnected);
  const natsPrevioulyState = useRef<boolean>(isNatsServerConnected);

  const extendedViewPreference = useRef<boolean>(false);
  const wasAnyPanelOpen = useRef<boolean>(false);

  const {
    columnCameraWidth,
    columnCameraPosition,
    activeSidePanel,
    activeLeftPanel,
    hasScreenShareSubscribers,
    hasVideoSubscribers,
    isActiveWhiteboard,
    isActiveExternalMediaPlayer,
    isActiveDisplayExternalLink,
  } = useMainAreaState();

  useEffect(() => {
    if (!roomFeatures?.chatFeatures?.isAllow) {
      // If chat is not allowed and it's the active left panel, close it.
      if (store.getState().bottomIconsActivity.activeLeftPanel === 'CHAT') {
        dispatch(setActiveSidePanel('CHAT'));
      }
    }

    // if recorder then webcam always has extended view
    if (isRecorder) {
      dispatch(updateIsEnabledExtendedVerticalCamView(true));
    }

    // ask for notification permission
    // we'll not bother if permission was rejected before
    if (!isRecorder && 'Notification' in window && Notification.permission !== 'denied') {
      Notification.requestPermission().then();
    }
  }, [dispatch, isRecorder, roomFeatures]);

  useEffect(() => {
    if (!mediaServerConn) {
      return;
    }

    const publications = Array.from(
      mediaServerConn.room.localParticipant.trackPublications.values(),
    );

    if (!isNatsServerConnected) {
      // NATS has disconnected. Pause all upstream tracks.
      const pausePromises = publications.map((pub) => pub.pauseUpstream());
      Promise.all(pausePromises).then();
    } else if (isNatsServerConnected && !natsPrevioulyState.current) {
      // NATS has reconnected (was previously false, now true). Resume tracks.
      const resumePromises = publications.map((pub) => pub.resumeUpstream());
      Promise.all(resumePromises).then();
    }

    // Update the ref to prepare for the next change.
    natsPrevioulyState.current = isNatsServerConnected;
  }, [isNatsServerConnected, mediaServerConn]);

  const customCSS = useMainAreaCustomCSS({
    hasScreenShareSubscribers,
    isActiveWhiteboard,
    isActiveExternalMediaPlayer,
    isActiveDisplayExternalLink,
    isRecorder,
  });

  const debouncedRefresh = useMemo(
    () =>
      debounce(() => {
        dispatch(triggerRefreshWhiteboard());
      }, 500),
    [dispatch],
  );

  const handleSidePanelToggled = useCallback(() => {
    // This logic can be simplified now.
    // We just need to know if *any* panel is open.
    const {
      activeSidePanel: rightPanel,
      activeLeftPanel: leftPanel,
      minutesOpen,
    } = store.getState().bottomIconsActivity;
    const anyPanelIsOpen = minutesOpen || rightPanel !== null || leftPanel !== null;
    dispatch(updateIsSidePanelOpened(anyPanelIsOpen));

    if (isActiveWhiteboard) {
      debouncedRefresh();
    }

    if (anyPanelIsOpen && !wasAnyPanelOpen.current && !isRecorder) {
      // Save the user's current preference before forcing extended view off,
      // so we can restore it when the last panel closes.
      extendedViewPreference.current =
        store.getState().bottomIconsActivity.isEnabledExtendedVerticalCamView;
      dispatch(updateIsEnabledExtendedVerticalCamView(false));
    } else if (
      !anyPanelIsOpen &&
      wasAnyPanelOpen.current &&
      !isRecorder &&
      extendedViewPreference.current
    ) {
      // Restore extended view only if the screen is wide enough to accommodate
      // the side panel + extended strip + reasonable content area.
      const screenWidth = store.getState().bottomIconsActivity.screenWidth;
      if (screenWidth >= MAIN_AREA_DIMENSIONS.verticalWebcams.extendedRestoreMinWidth) {
        dispatch(updateIsEnabledExtendedVerticalCamView(true));
      }
      extendedViewPreference.current = false;
    }
    wasAnyPanelOpen.current = anyPanelIsOpen;
  }, [dispatch, debouncedRefresh, isActiveWhiteboard, isRecorder]);

  const {
    panelWidth: rightPanelWidth,
    isResizing: isRightResizing,
    dragHandleProps: rightDragHandleProps,
    nudgeWidth: nudgeRightWidth,
    resetWidth: resetRightWidth,
  } = useSidePanelResize({
    isRecorder,
    side: 'right',
    defaultWidth: APP_LAYOUT_CLASSES.sidePanel.defaultWidth,
    cssVar: '--utility-panel-width',
    storageKey: 'pnm-sidePanel-width:right',
    onResizeEnd: isActiveWhiteboard ? () => debouncedRefresh() : undefined,
  });
  const {
    panelWidth: minutesWidth,
    isResizing: isMinutesResizing,
    dragHandleProps: minutesDragHandleProps,
    nudgeWidth: nudgeMinutesWidth,
    resetWidth: resetMinutesWidth,
  } = useSidePanelResize({
    isRecorder,
    side: 'right',
    defaultWidth: APP_LAYOUT_CLASSES.sidePanel.minutesWidth,
    cssVar: '--minutes-panel-width',
    storageKey: 'pnm-sidePanel-width:right:minutes',
    onResizeEnd: isActiveWhiteboard ? () => debouncedRefresh() : undefined,
  });
  const {
    panelWidth: leftPanelWidth,
    isResizing: isLeftResizing,
    dragHandleProps: leftDragHandleProps,
    nudgeWidth: nudgeLeftWidth,
    resetWidth: resetLeftWidth,
  } = useSidePanelResize({
    isRecorder,
    side: 'left',
    defaultWidth: APP_LAYOUT_CLASSES.sidePanel.defaultWidth,
    cssVar: '--chat-panel-width',
    storageKey: 'pnm-sidePanel-width:left',
    onResizeEnd: isActiveWhiteboard ? () => debouncedRefresh() : undefined,
  });

  const speakingParticipants = useAppSelector(selectSpeakingParticipants);
  const participantsTotal = useAppSelector(participantsSelector.selectTotal);
  const focusActiveSpeaker = useAppSelector((state) => state.roomSettings.focusActiveSpeakerWebcam);
  const extendedStrip = useAppSelector(
    (state) => state.bottomIconsActivity.isEnabledExtendedVerticalCamView,
  );
  const mediaDegradation = useAppSelector((state) => state.roomSettings.mediaDegradation);
  const showWeakNetworkHint =
    mediaDegradation.videoQualityReduced ||
    mediaDegradation.incomingWebcamPaused ||
    mediaDegradation.outgoingCameraPaused;

  const layoutLabel = hasScreenShareSubscribers
    ? t('productRoom.stage.screenShareView', '屏幕共享视图')
    : extendedStrip
      ? t('productRoom.stage.sidebarView', '缩略图侧栏')
      : focusActiveSpeaker
        ? t('productRoom.stage.speakerView', '演讲者视图')
        : t('productRoom.stage.gridView', '自适应网格');
  const stageTitle = speakingParticipants[0]?.name
    ? t('productRoom.stage.speakingNow', '正在讲话：{{name}}', {
        name: speakingParticipants[0].name,
      })
    : t('productRoom.stage.inProgress', '会议进行中');

  const isResizing = isRightResizing || isLeftResizing || isMinutesResizing;
  const anyRightPanelActive = activeSidePanel !== null;
  const anyLeftPanelActive = activeLeftPanel !== null;
  const bothRightPanelsOpen = minutesOpen && anyRightPanelActive;
  const chatAndMinutesOpen = minutesOpen && anyLeftPanelActive;
  const allDocksOpen = bothRightPanelsOpen && anyLeftPanelActive;
  const rightDockSize = bothRightPanelsOpen
    ? '[--right-panel-width:min(var(--minutes-panel-width,450px),50vw)] xl:[--right-panel-width:calc(var(--minutes-dock-width)_+_var(--utility-dock-width))] [--minutes-dock-width:min(var(--minutes-panel-width,450px),32vw)] [--utility-dock-width:min(var(--utility-panel-width,330px),25vw)]'
    : minutesOpen
      ? '[--right-panel-width:min(var(--minutes-panel-width,450px),60vw)]'
      : '[--right-panel-width:var(--utility-panel-width,330px)]';
  // Stacked at narrow widths, adjacent on wide screens. Neither dock covers the other.
  const mobileDockSize = allDocksOpen
    ? '[--mobile-dock-height:min(200px,100%/3)]'
    : '[--mobile-dock-height:min(240px,50%)]';
  const utilityDock = bothRightPanelsOpen
    ? 'end-0 bottom-[var(--mobile-dock-height)] h-[var(--mobile-dock-height)] md:bottom-1/2 md:h-1/2 md:w-[var(--right-panel-width)] xl:end-[var(--minutes-dock-width)] xl:bottom-0 xl:h-full xl:w-[var(--utility-dock-width)]'
    : undefined;
  const minutesDock = bothRightPanelsOpen
    ? 'end-0 bottom-0 h-[var(--mobile-dock-height)] md:h-1/2 md:w-[var(--right-panel-width)] xl:h-full xl:w-[var(--minutes-dock-width)]'
    : chatAndMinutesOpen
      ? 'end-0 bottom-0 h-[var(--mobile-dock-height)] md:h-full md:w-[var(--right-panel-width)]'
      : undefined;
  const chatBottom = allDocksOpen
    ? 'bottom-[calc(2*var(--mobile-dock-height))]'
    : 'bottom-[var(--mobile-dock-height)]';
  const chatDock = chatAndMinutesOpen
    ? `start-0 ${chatBottom} h-[var(--mobile-dock-height)] md:bottom-0 md:h-full ${APP_LAYOUT_CLASSES.sidePanel.leftWidth}`
    : undefined;
  const chatDockSize = chatAndMinutesOpen
    ? '[--left-panel-width:min(var(--chat-panel-width,330px),40vw)] xl:[--left-panel-width:var(--chat-panel-width,330px)]'
    : '[--left-panel-width:var(--chat-panel-width,330px)]';
  const mobileDockPadding = allDocksOpen
    ? 'max-md:pb-[calc(3*var(--mobile-dock-height))]!'
    : bothRightPanelsOpen || chatAndMinutesOpen
      ? 'max-md:pb-[calc(2*var(--mobile-dock-height))]!'
      : '';
  const mainAreaClasses = `plugNmeet-app-main-area overflow-hidden relative flex flex-1 w-full bg-suite-stage dark:bg-suite-stage-dark ${customCSS} column-camera-width-${columnCameraWidth} column-camera-position-${columnCameraPosition} ${isResizing ? 'side-panel-resizing' : ''}`;
  const middleAreaClasses = `middle-area relative flex h-full w-full flex-col gap-3 p-3 transition-all duration-300 md:gap-4 md:p-6 ${
    anyRightPanelActive || minutesOpen ? APP_LAYOUT_CLASSES.middleAreaOpen : ''
  } ${activeLeftPanel ? APP_LAYOUT_CLASSES.middleAreaLeftOpen : ''} ${
    isResizing ? 'transition-none!' : ''
  } ${mobileDockPadding}`;

  return (
    <div
      id="main-area"
      className={`${mainAreaClasses} ${rightDockSize} ${chatDockSize} ${mobileDockSize}`}
    >
      <div className="inner flex min-h-0 flex-1 justify-between">
        <div className={middleAreaClasses}>
          {isNatsServerConnected && (
            <>
              {!isRecorder && (
                <div
                  data-stage-statusbar
                  className="flex h-10 shrink-0 items-center justify-between gap-3 rounded-lg bg-suite-surface px-[14px] text-xs dark:bg-suite-surface-dark"
                >
                  <span className="truncate text-suite-text dark:text-suite-text-dark">
                    {stageTitle}
                  </span>
                  <span className="shrink-0 text-suite-muted dark:text-suite-muted-dark">
                    {layoutLabel} · {participantsTotal} {t('productRoom.stage.peopleUnit', '人')}
                  </span>
                </div>
              )}
              <div className="relative min-h-0 w-full flex-1">
                <div className="pointer-events-none absolute top-2 start-1/2 z-[9999] w-full -translate-x-1/2 [will-change:transform] [backface-visibility:hidden] rtl:translate-x-1/2">
                  <ActiveSpeakers
                    activeSidePanel={minutesOpen ? 'MINUTES' : activeSidePanel}
                    activeLeftPanel={activeLeftPanel}
                  />
                </div>
                <MainView
                  isRecorder={isRecorder}
                  isActiveWhiteboard={isActiveWhiteboard}
                  isActiveExternalMediaPlayer={!!isActiveExternalMediaPlayer}
                  isActiveDisplayExternalLink={!!isActiveDisplayExternalLink}
                  hasScreenShareSubscribers={hasScreenShareSubscribers}
                  hasVideoSubscribers={hasVideoSubscribers}
                />
              </div>
              {!isRecorder && showWeakNetworkHint && (
                <div
                  role="status"
                  className="flex h-9 shrink-0 items-center gap-2 rounded-lg bg-suite-surface px-3 text-xs dark:bg-suite-surface-dark"
                >
                  <WifiOff
                    width={15}
                    height={15}
                    className="shrink-0 text-amber-800 dark:text-suite-warning-dark"
                    aria-hidden="true"
                  />
                  <span className="truncate text-suite-muted dark:text-suite-muted-dark">
                    {t(
                      'productRoom.stage.weakNetworkHint',
                      '网络不稳定，已自动降低清晰度以保证会议流畅',
                    )}
                  </span>
                </div>
              )}
            </>
          )}
        </div>
        {roomFeatures?.chatFeatures?.isAllow && (
          <SidePanel
            side="left"
            isActive={activeLeftPanel === 'CHAT'}
            dockClassName={chatDock}
            panelClass="chat-panel"
            ariaLabel="Chat panel"
            onToggle={handleSidePanelToggled}
            dragHandleProps={leftDragHandleProps}
            panelWidthForA11y={leftPanelWidth}
            onNudgeWidth={nudgeLeftWidth}
            onResetWidth={resetLeftWidth}
            anyPanelActive={anyLeftPanelActive}
          >
            <ChatComponent />
          </SidePanel>
        )}
        <SidePanel
          side="right"
          isActive={activeSidePanel === 'PARTICIPANTS'}
          dockClassName={utilityDock}
          panelClass="participants-panel"
          ariaLabel={t('left-panel.participants', { total: '' }).toString().replace(' ()', '')}
          onToggle={handleSidePanelToggled}
          dragHandleProps={rightDragHandleProps}
          panelWidthForA11y={rightPanelWidth}
          onNudgeWidth={nudgeRightWidth}
          onResetWidth={resetRightWidth}
          anyPanelActive={anyRightPanelActive || minutesOpen}
        >
          <ParticipantsComponent />
        </SidePanel>
        <SidePanel
          side="right"
          isActive={minutesOpen}
          dockClassName={minutesDock}
          panelClass="minutes-panel"
          ariaLabel={t('productRoom.minutes.title')}
          onToggle={handleSidePanelToggled}
          dragHandleProps={minutesDragHandleProps}
          panelWidthForA11y={minutesWidth}
          onNudgeWidth={nudgeMinutesWidth}
          onResetWidth={resetMinutesWidth}
          anyPanelActive={anyRightPanelActive}
        >
          <MinutesPanel open={minutesOpen} {...minutesSession} summaryDownload={summaryDownload} />
        </SidePanel>
        {roomFeatures?.pollsFeatures?.isAllow && (
          <SidePanel
            side="right"
            isActive={activeSidePanel === 'POLLS'}
            dockClassName={utilityDock}
            panelClass="polls-panel"
            ariaLabel="Polls panel"
            onToggle={handleSidePanelToggled}
            dragHandleProps={rightDragHandleProps}
            panelWidthForA11y={rightPanelWidth}
            onNudgeWidth={nudgeRightWidth}
            onResetWidth={resetRightWidth}
            anyPanelActive={anyRightPanelActive || minutesOpen}
          >
            <PollsComponent />
          </SidePanel>
        )}
        {showBreakoutRoomsPanel && (
          <SidePanel
            side="right"
            isActive={activeSidePanel === 'BREAKOUT_ROOMS'}
            dockClassName={utilityDock}
            panelClass="breakout-rooms-panel"
            ariaLabel={t('breakout-room.rooms-panel-title').toString()}
            onToggle={handleSidePanelToggled}
            dragHandleProps={rightDragHandleProps}
            panelWidthForA11y={rightPanelWidth}
            onNudgeWidth={nudgeRightWidth}
            onResetWidth={resetRightWidth}
            anyPanelActive={anyRightPanelActive || minutesOpen}
          >
            <RoomsPanel />
          </SidePanel>
        )}
      </div>
    </div>
  );
};

const MainAreaWithPip = () => (
  <PipProvider>
    <MainArea />
    <PublicChatPip />
  </PipProvider>
);

export default MainAreaWithPip;
