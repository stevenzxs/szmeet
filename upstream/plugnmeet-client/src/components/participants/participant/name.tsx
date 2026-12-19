import React from 'react';
import { useTranslation } from 'react-i18next';

interface IParticipantNameProps {
  name: string;
  isCurrentUser: boolean;
}
const ParticipantName = ({ name, isCurrentUser }: IParticipantNameProps) => {
  const { t } = useTranslation();
  return (
    <p
      title={`${name}${isCurrentUser ? t('left-panel.me') : ''}`}
      className="truncate text-xs leading-tight font-medium text-suite-text dark:text-suite-text-dark"
    >
      {name}
      {isCurrentUser ? <span className="ml-0.5 font-normal">{t('left-panel.me')}</span> : null}
    </p>
  );
};

export default ParticipantName;
