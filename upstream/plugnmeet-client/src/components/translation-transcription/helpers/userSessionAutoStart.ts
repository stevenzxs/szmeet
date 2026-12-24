export interface UserSessionAutoStartInput {
  /** room-level transcription service enabled */
  isEnabled: boolean;
  /** current user is in transcriptionFeatures.allowedSpeechUsers */
  isAllowedUser: boolean;
  /** personal user transcription session already active (getUserTaskStatus) */
  isSessionActive: boolean;
  /** user explicitly stopped the personal session during this enable cycle */
  userStopped: boolean;
}

/**
 * Decides whether the client should automatically start the personal
 * transcription user session after the room-level service was enabled.
 * Only users granted speech permission are ever auto-started, and an explicit
 * user stop always wins for the rest of the enable cycle.
 */
export const shouldAutoStartUserSession = ({
  isEnabled,
  isAllowedUser,
  isSessionActive,
  userStopped,
}: UserSessionAutoStartInput): boolean => {
  return isEnabled && isAllowedUser && !isSessionActive && !userStopped;
};

/**
 * Resolves the spoken language to send with the user session START request.
 * Prefers the user's already selected / last used value; when unset falls
 * back to the first room-allowed spoken language so the request never goes
 * out with an empty language.
 */
export const resolveSpokenLang = (
  preferred: string | undefined,
  allowedSpokenLangs: string[] | undefined,
): string => {
  const p = preferred?.trim() ?? '';
  if (p !== '') {
    return p;
  }
  return allowedSpokenLangs?.[0] ?? '';
};

/**
 * Shared, module-level state for one room-enable cycle. Set to true when the
 * user explicitly stops their personal transcription session; reset when the
 * room-level service transitions from disabled to enabled again.
 */
export const userSessionAutoStartState = {
  userStopped: false,
};

/**
 * Whether the personal modal should show the session controls (start/stop
 * button and related options). The controls stay visible while the service
 * is running even if the user toggled the "enable transcription" switch off,
 * so the running session can always be stopped.
 */
export const shouldShowSessionControls = (
  enableSpeech: boolean,
  isServiceActive: boolean,
): boolean => enableSpeech || isServiceActive;
