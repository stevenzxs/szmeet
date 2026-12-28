import React, { type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { ToastContainer } from 'react-toastify';

import { APP_DIMENSIONS } from '../helpers/dimensions';
import { useAppSelector } from '../store';

const panelClearance = {
  '--meeting-panel-max-width': `${APP_DIMENSIONS.sidePanel.maxWidth}px`,
} as CSSProperties;

export default function MeetingToastContainer() {
  const { i18n } = useTranslation();
  const panelOpen = useAppSelector(
    ({ bottomIconsActivity }) =>
      bottomIconsActivity.minutesOpen || bottomIconsActivity.activeSidePanel !== null,
  );

  return (
    <ToastContainer
      rtl={i18n.dir() === 'rtl'}
      key={i18n.language}
      className={panelOpen ? 'meeting-toast-with-side-panel' : undefined}
      style={panelOpen ? panelClearance : undefined}
    />
  );
}
