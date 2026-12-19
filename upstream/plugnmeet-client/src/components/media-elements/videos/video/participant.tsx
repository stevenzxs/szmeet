import React from 'react';

import RaisedHand from './raisedHand';
import { useTranslation } from 'react-i18next';

export interface IParticipantProps {
  userId: string;
  name: string;
  isLocal: boolean;
}

const Participant = ({ userId, name, isLocal }: IParticipantProps) => {
  const { t } = useTranslation();

  return (
    <div className="name w-full absolute bottom-3 start-0 px-4 text-xs font-medium text-white z-10 flex items-center gap-2 justify-between">
      <span className="truncate">
        {name}
        {isLocal && <span className="ml-0.5 opacity-90">{t('left-panel.me')}</span>}
      </span>
      <RaisedHand userId={userId} />
    </div>
  );
};

export default Participant;
