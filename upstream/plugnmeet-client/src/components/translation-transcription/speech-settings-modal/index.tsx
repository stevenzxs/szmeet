import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { InsightsTranscriptionFeatures, InsightsUserSessionAction } from 'plugnmeet-protocol-js';
import { toast } from 'react-toastify';

import { useAppDispatch, useAppSelector } from '../../../store';
import { updateDisplaySpeechSettingOptionsModal } from '../../../store/slices/bottomIconsActivitySlice';

import Modal from '../../../helpers/ui/modal';
import SpeechInputSettings from './speechInputSettings';
import SubtitleFontSizeSlider from './subtitleFontSizeSlider';
import SubtitleLangSelector from './subtitleLangSelector';
import { getUserTaskStatus, startOrStopUserSession } from '../helpers/apiConnections';
import {
  resolveSpokenLang,
  shouldShowSessionControls,
  userSessionAutoStartState,
} from '../helpers/userSessionAutoStart';
import { getMediaServerConnRoom } from '../../../helpers/livekit/utils';
import { isHybridMode } from '../../../helpers/nativeBridge';
import { updateSelectedSubtitleLang } from '../../../store/slices/speechServicesSlice';
import SettingsSwitch from '../../../helpers/ui/settingsSwitch';

interface SpeechSettingsModalProps {
  transcriptionFeatures: InsightsTranscriptionFeatures;
  enabledSpeechSynthesis: boolean;
  setEnabledSpeechSynthesis: React.Dispatch<React.SetStateAction<boolean>>;
}

const SpeechSettingsModal = ({
  transcriptionFeatures,
  enabledSpeechSynthesis,
  setEnabledSpeechSynthesis,
}: SpeechSettingsModalProps) => {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const currentUser = useAppSelector((state) => state.session.currentUser);
  const liveTranscriptionFeatures =
    useAppSelector(
      (state) =>
        state.session.currentRoom.metadata?.roomFeatures?.insightsFeatures?.transcriptionFeatures,
    ) ?? transcriptionFeatures;
  const mediaServerConn = getMediaServerConnRoom();

  const isActiveDisplayOptionsModal = useAppSelector(
    (state) => state.bottomIconsActivity.showSpeechSettingOptionsModal,
  );
  const isActiveMicrophone = useAppSelector(
    (state) => state.bottomIconsActivity.isActiveMicrophone,
  );
  const isMicMuted = useAppSelector((state) => state.bottomIconsActivity.isMicMuted);
  const hybrid = isHybridMode();
  const selectedSubtitleLang = useAppSelector((state) => state.speechServices.selectedSubtitleLang);
  const [isServiceActive, setIsServiceActive] = useState<boolean>(false);
  const [readyToStart, setReadyToStart] = useState<boolean>(false);

  const [enableSpeech, setEnableSpeech] = useState<boolean>(false);
  const [selectedSpeechLang, setSelectedSpeechLang] = useState<string>('');
  const [allowTranscriptionStorage, setAllowTranscriptionStorage] = useState<boolean>(true);

  useEffect(() => {
    if (!isActiveDisplayOptionsModal) {
      return;
    }
    if (hybrid) {
      // Mic published and not muted — same readiness as web isMicrophoneEnabled.
      setReadyToStart(isActiveMicrophone && !isMicMuted);
    } else if (mediaServerConn) {
      setReadyToStart(mediaServerConn.localParticipant.isMicrophoneEnabled);
    }
  }, [isActiveDisplayOptionsModal, hybrid, isActiveMicrophone, isMicMuted, mediaServerConn]);

  useEffect(() => {
    if (!isActiveDisplayOptionsModal) {
      return;
    }
    getUserTaskStatus().then((res) => {
      setIsServiceActive(!!res.isActive);
      // keep the "enable transcription" switch in sync with the real running
      // state, otherwise a running session shows as an OFF + disabled switch
      // with no way to stop it.
      setEnableSpeech(!!res.isActive);
      if (res.spokenLang) {
        setSelectedSpeechLang(res.spokenLang);
      } else {
        // nothing selected yet: default to the first room-allowed spoken
        // language so the start request always carries a valid language.
        setSelectedSpeechLang(liveTranscriptionFeatures.allowedSpokenLangs?.[0] ?? '');
      }
      if (typeof res.allowedTranscriptionStorage !== 'undefined') {
        setAllowTranscriptionStorage(res.allowedTranscriptionStorage);
      }
    });
    // oxlint-disable-next-line exhaustive-deps, react/exhaustive-effect-dependencies
  }, [isActiveDisplayOptionsModal]);

  const setSelectedSubtitleLang = useCallback(
    (lang: string) => {
      dispatch(updateSelectedSubtitleLang(lang));
    },
    [dispatch],
  );

  const canShowSpeechSetting = useMemo(() => {
    return !!liveTranscriptionFeatures.allowedSpeechUsers?.find((u) => u === currentUser?.userId);
  }, [currentUser?.userId, liveTranscriptionFeatures.allowedSpeechUsers]);

  const onCloseModal = useCallback(() => {
    dispatch(updateDisplaySpeechSettingOptionsModal(false));
  }, [dispatch]);

  const startOrStopService = useCallback(async () => {
    const action = isServiceActive
      ? InsightsUserSessionAction.USER_SESSION_ACTION_STOP
      : InsightsUserSessionAction.USER_SESSION_ACTION_START;

    // never send an empty spoken language: fall back to the first
    // room-allowed spoken language.
    const spokenLang = resolveSpokenLang(
      selectedSpeechLang,
      liveTranscriptionFeatures.allowedSpokenLangs,
    );
    const res = await startOrStopUserSession(action, allowTranscriptionStorage, spokenLang);
    if (!res.status) {
      toast(t(res.msg), {
        type: 'error',
      });
      return;
    }

    // sync the displayed state with the real server-side status instead of
    // toggling a local assumption.
    const status = await getUserTaskStatus();
    setIsServiceActive(!!status.isActive);
    if (status.spokenLang) {
      setSelectedSpeechLang(status.spokenLang);
    }

    // an explicit user stop suppresses the room-level auto start until the
    // service is disabled & enabled again.
    userSessionAutoStartState.userStopped =
      action === InsightsUserSessionAction.USER_SESSION_ACTION_STOP;

    toast(t('notifications.request-submitted-wait'), {
      type: 'info',
    });

    onCloseModal();
  }, [
    onCloseModal,
    t,
    isServiceActive,
    allowTranscriptionStorage,
    selectedSpeechLang,
    liveTranscriptionFeatures.allowedSpokenLangs,
  ]);

  return (
    <Modal
      show={isActiveDisplayOptionsModal}
      onClose={onCloseModal}
      title={t('speech-services.start-modal-title')}
      customClass="showSpeechSettingPopup overflow-hidden"
    >
      <div className="-mx-4">
        {canShowSpeechSetting && (
          <SpeechInputSettings
            isServiceActive={isServiceActive}
            transcriptionFeatures={liveTranscriptionFeatures}
            enableSpeech={enableSpeech}
            setEnableSpeech={setEnableSpeech}
            allowTranscriptionStorage={allowTranscriptionStorage}
            setAllowTranscriptionStorage={setAllowTranscriptionStorage}
            selectedSpeechLang={selectedSpeechLang}
            setSelectedSpeechLang={setSelectedSpeechLang}
          />
        )}
        <SubtitleLangSelector
          transcriptionFeatures={liveTranscriptionFeatures}
          selectedSubtitleLang={selectedSubtitleLang}
          setSelectedSubtitleLang={setSelectedSubtitleLang}
        />
        <SubtitleFontSizeSlider />
        {!liveTranscriptionFeatures.isEnabledSpeechSynthesis && (
          <div className="bg-Gray-25 dark:bg-dark-primary border-y border-dotted border-Gray-100 dark:border-Gray-800 -mx-4 px-8 py-4">
            <SettingsSwitch
              label={t('speech-services.enable-speech-synthesis')}
              enabled={enabledSpeechSynthesis}
              onChange={setEnabledSpeechSynthesis}
            />
          </div>
        )}
      </div>

      {canShowSpeechSetting &&
      shouldShowSessionControls(enableSpeech, isServiceActive) &&
      !readyToStart &&
      !isServiceActive ? (
        <div className="text-xs text-red-500 dark:text-red-400 pt-4 -mx-4 px-4">
          {t('speech-services.mic-not-ready-warning')}
        </div>
      ) : null}

      {canShowSpeechSetting && shouldShowSessionControls(enableSpeech, isServiceActive) && (
        <div className="bottom-area pt-4 mt-4 text-Gray-950 border-t border-Gray-100 dark:border-Gray-800 flex justify-end gap-5 -mx-4 px-4">
          <button
            className="primary-button h-10 w-1/2 cursor-pointer focus-ring rounded-[15px] border border-[#0088CC] bg-Blue px-8 text-sm font-semibold text-white shadow-button-shadow transition-all duration-300 hover:bg-white hover:text-Gray-950 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-200 disabled:text-slate-400 disabled:shadow-none 3xl:text-base"
            onClick={startOrStopService}
          >
            {canShowSpeechSetting && isServiceActive
              ? t('speech-services.stop-service')
              : t('speech-services.start-service')}
          </button>
        </div>
      )}
    </Modal>
  );
};

export default SpeechSettingsModal;
