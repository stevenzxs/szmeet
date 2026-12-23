import React, { Dispatch, useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import { useAppSelector } from '../../../store';
import { selectBasicParticipants } from '../../../store/slices/participantSlice';
import Dropdown, { ISelectOption } from '../../../helpers/ui/dropdown';
import { buildSpeechUserOptions } from './speechUserOptions';

interface SpeechUsersSelectorProps {
  selectedSpeechUsers: Array<string>;
  setSelectedSpeechUsers: Dispatch<Array<string>>;
}

const SpeechUsersSelector = ({
  selectedSpeechUsers,
  setSelectedSpeechUsers,
}: SpeechUsersSelectorProps) => {
  const { t } = useTranslation();
  const participants = useAppSelector(selectBasicParticipants);
  const currentUser = useAppSelector((state) => state.session.currentUser);

  return useMemo(() => {
    const userOptions: ISelectOption[] = buildSpeechUserOptions(participants, currentUser);

    return (
      <div className="">
        <Dropdown
          id="speech-users"
          label={t('speech-services.speech-users-label')}
          value={selectedSpeechUsers}
          onChange={setSelectedSpeechUsers}
          multiple={true}
          options={userOptions}
        />
      </div>
    );
  }, [participants, currentUser, selectedSpeechUsers, t, setSelectedSpeechUsers]);
};

export default SpeechUsersSelector;
