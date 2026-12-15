import React, { useCallback } from 'react';
import { useTranslation } from 'react-i18next';

import { useAppDispatch, useAppSelector } from '../../../store';
import { setActiveSidePanel } from '../../../store/slices/bottomIconsActivitySlice';
import ToolbarButton from '../toolbarButton';

export const MeetingMinutesIconSVG = () => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className="h-5 w-auto 3xl:h-6"
    aria-hidden="true"
  >
    <path
      d="M14 3H6.5C5.67157 3 5 3.67157 5 4.5V19.5C5 20.3284 5.67157 21 6.5 21H17.5C18.3284 21 19 20.3284 19 19.5V8L14 3Z"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinejoin="round"
    />
    <path
      d="M14 3V8H19M8.5 12H15.5M8.5 16H13.5"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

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
      icon={<MeetingMinutesIconSVG />}
      active={isActive}
      onClick={toggle}
    />
  );
};

export default MeetingMinutesButton;
