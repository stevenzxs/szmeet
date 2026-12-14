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
import { triggerRefreshWhiteboard } from '../../store/slices/whiteboard';
import { updateIsSidePanelOpened } from '../../store/slices/roomSettingsSlice';
import { getMediaServerConn } from '../../helpers/livekit/utils';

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

const MainArea = () => {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const mediaServerConn = getMediaServerConn();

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
    const { activeSidePanel: rightPanel, activeLeftPanel: leftPanel } =
      store.getState().bottomIconsActivity;
    const anyPanelIsOpen = rightPanel !== null || leftPanel !== null;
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
    } else if (!anyPanelIsOpen && wasAnyPanelOpen.current && !isRecorder && extendedViewPreference.current) {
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
    onResizeEnd: isActiveWhiteboard ? () => debouncedRefresh() : undefined,
  });

  const isResizing = isRightResizing || isLeftResizing;
  const anyRightPanelActive = activeSidePanel !== null;
  const anyLeftPanelActive = activeLeftPanel !== null;
  const mainAreaClasses = `plugNmeet-app-main-area overflow-hidden relative flex flex-1 w-full ${customCSS} column-camera-width-${columnCameraWidth} column-camera-position-${columnCameraPosition} ${isResizing ? 'side-panel-resizing' : ''}`;
  const middleAreaClasses = `middle-area relative transition-all duration-300 w-full ${
    activeSidePanel ? APP_LAYOUT_CLASSES.middleAreaOpen : ''
  } ${activeLeftPanel ? APP_LAYOUT_CLASSES.middleAreaLeftOpen : ''} ${
    isResizing ? 'transition-none!' : ''
  }`;

  return (
    <div id="main-area" className={mainAreaClasses}>
      <div className="inner flex justify-between flex-1">
        <div className={middleAreaClasses}>
          {isNatsServerConnected && (
            <>
              <div className="absolute top-2 start-1/2 ltr:-translate-x-1/2 rtl:translate-x-1/2 z-[9999] pointer-events-none w-full [will-change:transform] [backface-visibility:hidden]">
                <ActiveSpeakers
                  activeSidePanel={activeSidePanel}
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
            </>
          )}
        </div>
        {roomFeatures?.chatFeatures?.isAllow && (
          <SidePanel
            side="left"
            isActive={activeLeftPanel === 'CHAT'}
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
          panelClass="participants-panel"
          ariaLabel={t('left-panel.participants', { total: '' }).toString().replace(' ()', '')}
          onToggle={handleSidePanelToggled}
          dragHandleProps={rightDragHandleProps}
          panelWidthForA11y={rightPanelWidth}
          onNudgeWidth={nudgeRightWidth}
          onResetWidth={resetRightWidth}
          anyPanelActive={anyRightPanelActive}
        >
          <ParticipantsComponent />
        </SidePanel>
        <SidePanel
          side="right"
          isActive={activeSidePanel === 'MINUTES'}
          panelClass="minutes-panel"
          ariaLabel={t('productRoom.minutes.title')}
          onToggle={handleSidePanelToggled}
          dragHandleProps={rightDragHandleProps}
          panelWidthForA11y={rightPanelWidth}
          onNudgeWidth={nudgeRightWidth}
          onResetWidth={resetRightWidth}
          anyPanelActive={anyRightPanelActive}
        >
          <MinutesPanel />
        </SidePanel>
        {roomFeatures?.pollsFeatures?.isAllow && (
          <SidePanel
            side="right"
            isActive={activeSidePanel === 'POLLS'}
            panelClass="polls-panel"
            ariaLabel="Polls panel"
            onToggle={handleSidePanelToggled}
            dragHandleProps={rightDragHandleProps}
            panelWidthForA11y={rightPanelWidth}
            onNudgeWidth={nudgeRightWidth}
            onResetWidth={resetRightWidth}
            anyPanelActive={anyRightPanelActive}
          >
            <PollsComponent />
          </SidePanel>
        )}
        {showBreakoutRoomsPanel && (
          <SidePanel
            side="right"
            isActive={activeSidePanel === 'BREAKOUT_ROOMS'}
            panelClass="breakout-rooms-panel"
            ariaLabel={t('breakout-room.rooms-panel-title').toString()}
            onToggle={handleSidePanelToggled}
            dragHandleProps={rightDragHandleProps}
            panelWidthForA11y={rightPanelWidth}
            onNudgeWidth={nudgeRightWidth}
            onResetWidth={resetRightWidth}
            anyPanelActive={anyRightPanelActive}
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
