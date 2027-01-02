import { createSlice, PayloadAction } from '@reduxjs/toolkit';

import { DeviceOrientation, IBottomIconsSlice, SidePanelType } from './interfaces/bottomIcons';

const initialState: IBottomIconsSlice = {
  isActiveMicrophone: false,
  isActiveWebcam: false,
  isActiveRaisehand: false,
  isActiveRecording: false,
  isActiveScreenshare: false,
  isActiveSharedNotePad: false,
  isActiveWhiteboard: false,
  isActiveInsightsAiTextChat: false,

  activeSidePanel: 'PARTICIPANTS',
  minutesOpen: false,
  activeLeftPanel: null,

  isMicMuted: false,
  isWebcamMuted: false,
  screenWidth: 1024,
  screenHeight: 500,
  deviceOrientation: 'portrait',

  showMicrophoneModal: false,
  showVideoShareModal: false,
  showLockSettingsModal: false,
  showRtmpModal: false,
  showExternalMediaPlayerModal: false,
  showManageWaitingRoomModal: false,
  showManageBreakoutRoomModal: false,
  showDisplayExternalLinkModal: false,
  showSpeechSettingsModal: false,
  showSpeechSettingOptionsModal: false,
  showInsightsAISettingsModal: false,

  totalUnreadChatMsgs: 0,

  isEnabledExtendedVerticalCamView: false,
  isEnabledFloatSelfView: true,
};

const bottomIconsSlice = createSlice({
  name: 'bottomIconsActivity',
  initialState,
  reducers: {
    setActiveSidePanel: (state, action: PayloadAction<Exclude<SidePanelType, 'MINUTES'>>) => {
      if (action.payload === null) {
        state.activeSidePanel = null;
        state.activeLeftPanel = null;
        return;
      }

      // Chat docks on the left so it can stay open alongside right-hand panels.
      if (action.payload === 'CHAT') {
        state.activeLeftPanel = state.activeLeftPanel === 'CHAT' ? null : 'CHAT';
        if (state.activeLeftPanel === 'CHAT') {
          state.totalUnreadChatMsgs = 0;
        }
        return;
      }

      // If the payload is the same as the current active panel, it means we're toggling it off.
      if (state.activeSidePanel === action.payload) {
        state.activeSidePanel = null;
      } else {
        state.activeSidePanel = action.payload;
      }
    },
    toggleMinutesPanel: (state) => {
      state.minutesOpen = !state.minutesOpen;
    },
    setMinutesPanelOpen: (state, action: PayloadAction<boolean>) => {
      state.minutesOpen = action.payload;
    },
    updateIsActiveMicrophone: (state, action: PayloadAction<boolean>) => {
      state.isActiveMicrophone = action.payload;
    },
    updateIsMicMuted: (state, action: PayloadAction<boolean>) => {
      state.isMicMuted = action.payload;
    },
    updateIsActiveWebcam: (state, action: PayloadAction<boolean>) => {
      state.isActiveWebcam = action.payload;
    },
    updateIsWebcamMuted: (state, action: PayloadAction<boolean>) => {
      state.isWebcamMuted = action.payload;
    },
    updateIsActiveRaisehand: (state, action: PayloadAction<boolean>) => {
      state.isActiveRaisehand = action.payload;
    },
    updateIsActiveRecording: (state, action: PayloadAction<boolean>) => {
      state.isActiveRecording = action.payload;
    },
    updateIsActiveScreenshare: (state, action: PayloadAction<boolean>) => {
      state.isActiveScreenshare = action.payload;

      if (state.isActiveScreenshare) {
        // Make room for screen sharing without interrupting the minutes session.
        state.activeSidePanel = null;
        state.isActiveWhiteboard = false;
      }
    },
    updateIsActiveSharedNotePad: (state, action: PayloadAction<boolean>) => {
      state.isActiveSharedNotePad = action.payload;
    },
    updateIsActiveWhiteboard: (state, action: PayloadAction<boolean>) => {
      state.isActiveWhiteboard = action.payload;
    },
    updateIsActiveInsightsAiTextChat: (state, action: PayloadAction<boolean>) => {
      state.isActiveInsightsAiTextChat = action.payload;
    },
    updateScreenWidth: (state, action: PayloadAction<number>) => {
      state.screenWidth = action.payload;
    },
    updateScreenHeight: (state, action: PayloadAction<number>) => {
      state.screenHeight = action.payload;
    },
    updateDeviceOrientation: (state, action: PayloadAction<DeviceOrientation>) => {
      state.deviceOrientation = action.payload;
    },

    // modal related
    updateShowMicrophoneModal: (state, action: PayloadAction<boolean>) => {
      state.showMicrophoneModal = action.payload;
    },
    updateShowVideoShareModal: (state, action: PayloadAction<boolean>) => {
      state.showVideoShareModal = action.payload;
    },
    updateShowLockSettingsModal: (state, action: PayloadAction<boolean>) => {
      state.showLockSettingsModal = action.payload;
    },
    updateShowRtmpModal: (state, action: PayloadAction<boolean>) => {
      state.showRtmpModal = action.payload;
    },
    updateShowExternalMediaPlayerModal: (state, action: PayloadAction<boolean>) => {
      state.showExternalMediaPlayerModal = action.payload;
    },
    updateShowManageWaitingRoomModal: (state, action: PayloadAction<boolean>) => {
      state.showManageWaitingRoomModal = action.payload;
    },
    updateShowManageBreakoutRoomModal: (state, action: PayloadAction<boolean>) => {
      state.showManageBreakoutRoomModal = action.payload;
    },
    updateDisplayExternalLinkRoomModal: (state, action: PayloadAction<boolean>) => {
      state.showDisplayExternalLinkModal = action.payload;
    },
    updateDisplaySpeechSettingsModal: (state, action: PayloadAction<boolean>) => {
      state.showSpeechSettingsModal = action.payload;
    },
    updateDisplaySpeechSettingOptionsModal: (state, action: PayloadAction<boolean>) => {
      state.showSpeechSettingOptionsModal = action.payload;
    },
    updateDisplayInsightsAISettingsModal: (state, action: PayloadAction<boolean>) => {
      state.showInsightsAISettingsModal = action.payload;
    },
    updateTotalUnreadChatMsgs: (state) => {
      if (state.activeLeftPanel !== 'CHAT') {
        state.totalUnreadChatMsgs += 1;
      }
    },
    updateIsEnabledExtendedVerticalCamView: (state, action: PayloadAction<boolean>) => {
      state.isEnabledExtendedVerticalCamView = action.payload;
    },
    updateIsEnabledFloatSelfView: (state, action: PayloadAction<boolean>) => {
      state.isEnabledFloatSelfView = action.payload;
    },
  },
});

export const {
  setActiveSidePanel,
  toggleMinutesPanel,
  setMinutesPanelOpen,
  updateIsActiveMicrophone,
  updateIsMicMuted,
  updateIsActiveWebcam,
  updateIsWebcamMuted,
  updateIsActiveRaisehand,
  updateIsActiveRecording,
  updateIsActiveScreenshare,
  updateIsActiveSharedNotePad,
  updateIsActiveWhiteboard,
  updateIsActiveInsightsAiTextChat,
  updateShowMicrophoneModal,
  updateShowVideoShareModal,
  updateShowLockSettingsModal,
  updateShowManageWaitingRoomModal,
  updateShowRtmpModal,
  updateShowExternalMediaPlayerModal,
  updateShowManageBreakoutRoomModal,
  updateDisplayExternalLinkRoomModal,
  updateScreenWidth,
  updateScreenHeight,
  updateDeviceOrientation,
  updateTotalUnreadChatMsgs,
  updateDisplaySpeechSettingsModal,
  updateDisplaySpeechSettingOptionsModal,
  updateIsEnabledExtendedVerticalCamView,
  updateIsEnabledFloatSelfView,
  updateDisplayInsightsAISettingsModal,
} = bottomIconsSlice.actions;

export default bottomIconsSlice.reducer;
