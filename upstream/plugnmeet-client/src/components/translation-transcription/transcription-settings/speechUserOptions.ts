export interface SpeechUserOptionSource {
  userId: string;
  name: string;
}

export interface SpeechUserOption {
  value: string;
  text: string;
}

export const buildSpeechUserOptions = (
  participants: SpeechUserOptionSource[],
  currentUser?: SpeechUserOptionSource,
): SpeechUserOption[] => {
  const options = participants
    .filter(
      (participant) =>
        participant.name !== '' &&
        participant.userId !== 'RECORDER_BOT' &&
        participant.userId !== 'RTMP_BOT',
    )
    .map((participant) => ({ value: participant.userId, text: participant.name }));

  if (
    currentUser?.userId &&
    currentUser.name &&
    !options.some((option) => option.value === currentUser.userId)
  ) {
    options.unshift({ value: currentUser.userId, text: currentUser.name });
  }

  return options;
};
