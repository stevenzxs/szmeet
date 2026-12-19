import React from 'react';

import { generateAvatarInitial } from '../../../helpers/utils';
import { IVisibleParticipantInfo } from '../../../store/slices/interfaces/participant';

interface IAvatarProps {
  participant: IVisibleParticipantInfo;
}
const Avatar = ({ participant }: IAvatarProps) => {
  const initials = generateAvatarInitial(participant.name);

  return (
    <div className="thumb flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-suite-primary-soft text-xs font-medium text-suite-primary dark:bg-suite-primary-soft-dark dark:text-suite-primary-dark">
      {participant.profilePic ? (
        <img
          src={participant.profilePic}
          alt={participant.name}
          className="h-full w-full object-cover"
        />
      ) : (
        initials
      )}
    </div>
  );
};

export default React.memo(Avatar);
