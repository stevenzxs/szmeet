import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { UserPlus } from '@ricons/tabler';

import InviteDialog from '../../invite';
import ToolbarButton from '../toolbarButton';

const InviteButton = () => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);

  return (
    <>
      <ToolbarButton
        toolbarKey="invite"
        label={t('productRoom.toolbar.invite')}
        icon={<UserPlus width={18} height={18} aria-hidden="true" />}
        active={open}
        onClick={() => setOpen(true)}
      />
      {open && <InviteDialog show={open} onClose={() => setOpen(false)} />}
    </>
  );
};

export default InviteButton;
