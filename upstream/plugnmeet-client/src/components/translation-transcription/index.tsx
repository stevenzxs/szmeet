import React, { useEffect, useRef, useState } from 'react';
import { isEmpty } from 'es-toolkit/compat';
import { InsightsUserSessionAction } from 'plugnmeet-protocol-js';

import { store, useAppDispatch, useAppSelector } from '../../store';
import SpeechSettingsModal from './speech-settings-modal';
import { updateSelectedSubtitleLang } from '../../store/slices/speechServicesSlice';
import { isMeetingNotesEnabled } from '../../helpers/meetingNotes';

import SubtitleTextsHistory from './displays/history';
import LiveSubtitle from './displays/liveSubtitle';
import { useSubtitleSpeechSynthesis } from './helpers/useSubtitleSpeechSynthesis';
import {
  getEffectiveSubtitleLang,
  supportedTranscriptionLangs,
  supportedTranslationLangs,
} from './helpers/supportedLangs';
import { getUserTaskStatus, startOrStopUserSession } from './helpers/apiConnections';
import {
  resolveSpokenLang,
  shouldAutoStartUserSession,
  userSessionAutoStartState,
} from './helpers/userSessionAutoStart';

const TranslationTranscription = () => {
  const dispatch = useAppDispatch();
  const transcriptionFeatures = useAppSelector(
    (state) =>
      state.session.currentRoom.metadata?.roomFeatures?.insightsFeatures?.transcriptionFeatures,
  );
  const meetingNotesEnabled = useAppSelector((state) =>
    isMeetingNotesEnabled(state.session.currentRoom.metadata),
  );
  const isTranscriptionEnabled = useAppSelector(
    (state) =>
      isMeetingNotesEnabled(state.session.currentRoom.metadata) &&
      !!state.session.currentRoom.metadata?.roomFeatures?.insightsFeatures?.transcriptionFeatures
        ?.isEnabled,
  );
  const showLocalSubtitles = useAppSelector((state) => state.speechServices.showLocalSubtitles);
  const { start, stop } = useSubtitleSpeechSynthesis();

  const [, setIsOpenPopover] = useState<boolean>(false);
  const [enabledSpeechSynthesis, setEnabledSpeechSynthesis] = useState(false);
  const prevIsEnabledRef = useRef<boolean>(false);

  // On initial mount, if no subtitle language is selected by the user,
  // we'll set it to the default language configured for the room.
  useEffect(() => {
    const state = store.getState();
    const insightsFeatures = state.session.currentRoom.metadata?.roomFeatures?.insightsFeatures;

    const selectedLang = state.speechServices.selectedSubtitleLang;
    const defaultSubtitleLang = insightsFeatures?.transcriptionFeatures?.defaultSubtitleLang;
    if (isEmpty(selectedLang) && defaultSubtitleLang) {
      dispatch(updateSelectedSubtitleLang(defaultSubtitleLang));
    }

    if (insightsFeatures && insightsFeatures.transcriptionFeatures?.isAllow) {
      // prepare languages
      Promise.allSettled([supportedTranscriptionLangs(), supportedTranslationLangs()]).then(() => {
        // The language maps are now populated, so make sure the selected
        // subtitle language is valid & non-empty (falling back to the room
        // default / first allowed spoken language) before any subtitle
        // message can arrive.
        const current = store.getState().speechServices.selectedSubtitleLang;
        const effective = getEffectiveSubtitleLang();
        if (effective !== '' && current !== effective) {
          dispatch(updateSelectedSubtitleLang(effective));
        }
      });
    }

    //oxlint-disable-next-line
  }, []);

  // When the room-level transcription service is enabled, automatically
  // start the personal user session for users who were granted speech
  // permission, so subtitles start flowing without any extra manual step.
  // An explicit user stop suppresses auto start until the service is
  // disabled & enabled again.
  useEffect(() => {
    const isEnabled = isTranscriptionEnabled;
    if (!prevIsEnabledRef.current && isEnabled) {
      // new enable cycle: re-allow auto start
      userSessionAutoStartState.userStopped = false;
    }
    prevIsEnabledRef.current = isEnabled;

    if (!isEnabled) {
      return;
    }

    // read the freshest features at effect run time
    const features =
      store.getState().session.currentRoom.metadata?.roomFeatures?.insightsFeatures
        ?.transcriptionFeatures;
    if (!features) {
      return;
    }

    const currentUserId = store.getState().session.currentUser?.userId;
    const isAllowedUser =
      !!currentUserId && (features.allowedSpeechUsers ?? []).includes(currentUserId);
    if (!isAllowedUser || userSessionAutoStartState.userStopped) {
      return;
    }

    let cancelled = false;
    getUserTaskStatus()
      .then((res) => {
        if (
          cancelled ||
          !shouldAutoStartUserSession({
            isEnabled: true,
            isAllowedUser,
            isSessionActive: res.isActive,
            userStopped: userSessionAutoStartState.userStopped,
          })
        ) {
          return;
        }

        // prefer the user's last spoken language, otherwise fall back to the
        // first room-allowed spoken language so the request is never empty.
        const spokenLang = resolveSpokenLang(res.spokenLang, features.allowedSpokenLangs);
        return startOrStopUserSession(
          InsightsUserSessionAction.USER_SESSION_ACTION_START,
          true,
          spokenLang,
        );
      })
      .then((res) => {
        if (res && !res.status) {
          console.error('auto-start user transcription session failed:', res.msg);
        }
      })
      .catch((e) => {
        console.error('auto-start user transcription session error:', e);
      });

    return () => {
      cancelled = true;
    };
  }, [isTranscriptionEnabled]);

  useEffect(() => {
    if (enabledSpeechSynthesis) {
      start();
    } else {
      stop();
    }
    // oxlint-disable-next-line exhaustive-deps, react/exhaustive-effect-dependencies
  }, [enabledSpeechSynthesis]);

  if (!meetingNotesEnabled) {
    return null;
  }

  return (
    transcriptionFeatures &&
    transcriptionFeatures.isEnabled &&
    showLocalSubtitles && (
      <div className="speechService absolute bottom-0 start-0 end-0 z-20">
        <div className="wrap">
          <SpeechSettingsModal
            transcriptionFeatures={transcriptionFeatures}
            enabledSpeechSynthesis={enabledSpeechSynthesis}
            setEnabledSpeechSynthesis={setEnabledSpeechSynthesis}
          />
          <SubtitleTextsHistory isOpenPopover={setIsOpenPopover} />
        </div>
        {/* The live subtitle bar stays mounted at its bottom-4 anchor whether
            or not the history popover is open. */}
        <div>
          <LiveSubtitle />
        </div>
      </div>
    )
  );
};

export default TranslationTranscription;
