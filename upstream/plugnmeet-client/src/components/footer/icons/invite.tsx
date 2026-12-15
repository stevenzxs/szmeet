import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';

import InviteDialog from '../../invite';
import ToolbarButton from '../toolbarButton';

export const InviteIconSVG = () => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className="h-5 w-auto 3xl:h-6"
    aria-hidden="true"
  >
    <path
      d="M15.5 21V19C15.5 17.1362 14.2252 15.5701 12.5 15.126M9 13H7C5.13623 13 4.20435 13 3.46927 13.3045C2.48915 13.7105 1.71046 14.4892 1.30448 15.4693C1 16.2044 1 17.1362 1 19V21M13 7C13 9.20914 11.2091 11 9 11C6.79086 11 5 9.20914 5 7C5 4.79086 6.79086 3 9 3C11.2091 3 13 4.79086 13 7ZM19 8V14M16 11H22"
      stroke="currentColor"
      strokeWidth="1.67"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const InviteButton = () => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);

  return (
    <>
      <ToolbarButton
        toolbarKey="invite"
        label={t('productRoom.toolbar.invite')}
        icon={<InviteIconSVG />}
        active={open}
        onClick={() => setOpen(true)}
      />
      {open && <InviteDialog show={open} onClose={() => setOpen(false)} />}
    </>
  );
};

export default InviteButton;
