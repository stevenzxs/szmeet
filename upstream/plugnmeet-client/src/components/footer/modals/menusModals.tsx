import React, { Suspense } from 'react';

import { useAppSelector } from '../../../store';
import LockSettingsModal from './lockSettingsModal';
import RtmpModal from './rtmpModal';
import ManageWaitingRoom from '../../waiting-room';
import ExternalMediaPlayerModal from '../../external-media-player/modal';
import DisplayExternalLinkModal from '../../display-external-link/modal';
import TranslationTranscriptionSettingModal from '../../translation-transcription/settingModal';
import InsightsAiSettingsModal from '../../insights-ai';

const BreakoutRoom = React.lazy(() => import('../../breakout-room'));

// Both responsive menu buttons stay mounted; their portaled dialogs share one owner.
const MenusModals = () => {
  const showLockSettingsModal = useAppSelector(
    (state) => state.bottomIconsActivity.showLockSettingsModal,
  );
  const showRtmpModal = useAppSelector((state) => state.bottomIconsActivity.showRtmpModal);
  const showExternalMediaPlayerModal = useAppSelector(
    (state) => state.bottomIconsActivity.showExternalMediaPlayerModal,
  );
  const showManageWaitingRoomModal = useAppSelector(
    (state) => state.bottomIconsActivity.showManageWaitingRoomModal,
  );
  const showManageBreakoutRoomModal = useAppSelector(
    (state) => state.bottomIconsActivity.showManageBreakoutRoomModal,
  );
  const showDisplayExternalLinkModal = useAppSelector(
    (state) => state.bottomIconsActivity.showDisplayExternalLinkModal,
  );
  const showSpeechSettingsModal = useAppSelector(
    (state) => state.bottomIconsActivity.showSpeechSettingsModal,
  );
  const showInsightsAISettingsModal = useAppSelector(
    (state) => state.bottomIconsActivity.showInsightsAISettingsModal,
  );

  return (
    <>
      {showLockSettingsModal && <LockSettingsModal />}
      {showRtmpModal && <RtmpModal />}
      {showExternalMediaPlayerModal && <ExternalMediaPlayerModal />}
      {showManageWaitingRoomModal && <ManageWaitingRoom />}
      {showManageBreakoutRoomModal && (
        <Suspense fallback={null}>
          <BreakoutRoom />
        </Suspense>
      )}
      {showDisplayExternalLinkModal && <DisplayExternalLinkModal />}
      {showSpeechSettingsModal && <TranslationTranscriptionSettingModal />}
      {showInsightsAISettingsModal && <InsightsAiSettingsModal />}
    </>
  );
};

export default MenusModals;
