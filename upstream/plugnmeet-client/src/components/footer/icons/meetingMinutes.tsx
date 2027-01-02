import React, { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { FileText } from '@ricons/tabler';

import { useAppDispatch, useAppSelector } from '../../../store';
import {
  setMinutesPanelOpen,
  toggleMinutesPanel,
} from '../../../store/slices/bottomIconsActivitySlice';
import { isMeetingNotesEnabled } from '../../../helpers/meetingNotes';
import { showMeetingNotesDisabledToast } from '../../../helpers/meetingToast';
import ToolbarButton from '../toolbarButton';

const MeetingMinutesButton = () => {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const isActive = useAppSelector((state) => state.bottomIconsActivity.minutesOpen);
  const notesEnabled = useAppSelector((state) =>
    isMeetingNotesEnabled(state.session.currentRoom.metadata),
  );

  const toggle = useCallback(() => {
    if (!notesEnabled) {
      // Disabled rooms never open the panel or start a minutes request; if the
      // panel was already open when the setting changed, make sure it closes.
      if (isActive) dispatch(setMinutesPanelOpen(false));
      showMeetingNotesDisabledToast();
      return;
    }
    dispatch(toggleMinutesPanel());
  }, [dispatch, isActive, notesEnabled]);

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
