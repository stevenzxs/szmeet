import React, { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { FileText } from '@ricons/tabler';

import { useAppDispatch, useAppSelector } from '../../../store';
import { setActiveSidePanel } from '../../../store/slices/bottomIconsActivitySlice';
import ToolbarButton from '../toolbarButton';

const MeetingMinutesButton = () => {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const isActive = useAppSelector(
    (state) => state.bottomIconsActivity.activeSidePanel === 'MINUTES',
  );

  const toggle = useCallback(() => {
    dispatch(setActiveSidePanel('MINUTES'));
  }, [dispatch]);

  return (
    <ToolbarButton
      toolbarKey="minutes"
      label={t('productRoom.toolbar.minutes')}
      icon={<FileText width={18} height={18} aria-hidden="true" />}
      active={isActive}
      onClick={toggle}
    />
  );
};

export default MeetingMinutesButton;
