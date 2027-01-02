import { useEffect } from 'react';

import {
  readMinutesCards,
  readMinutesStatus,
  writeMinutesSession,
} from '../../../helpers/api/minutesAPI';
import { store, useAppSelector } from '../../../store';
import {
  addMinutesCards,
  setActualMinutesFlags,
  setOptimisticMinutesFlags,
  settleMinutesIntent,
} from '../../../store/slices/minutesPanelSlice';
import { setMinutesPanelOpen } from '../../../store/slices/bottomIconsActivitySlice';
import { isMeetingNotesEnabled } from '../../../helpers/meetingNotes';
import { MinutesSessionController } from './minutesSessionController';

const getFlags = () => {
  const { actual, optimistic } = store.getState().minutesPanel;
  return optimistic ?? actual;
};

const controller = new MinutesSessionController({
  write: writeMinutesSession,
  readStatus: readMinutesStatus,
  readCards: readMinutesCards,
  getCursor: () => store.getState().minutesPanel.lastCardSeq,
  getFlags,
  optimistic: (flags) => store.dispatch(setOptimisticMinutesFlags(flags)),
  settle: (flags, error) => store.dispatch(settleMinutesIntent({ flags, error })),
  actual: (flags) => store.dispatch(setActualMinutesFlags(flags)),
  appendCards: (cards) => store.dispatch(addMinutesCards(cards)),
});

const toggleSummary = () => controller.setSummary(!getFlags().summarization_enabled);

export function useMinutesSessionSync() {
  const blocked = useAppSelector(
    (state) =>
      !!state.session.currentRoom.metadata?.roomFeatures?.endToEndEncryptionFeatures
        ?.enabledSelfInsertEncryptionKey,
  );
  const isAdmin = useAppSelector((state) => state.session.currentUser?.metadata?.isAdmin === true);
  const notesEnabled = useAppSelector((state) =>
    isMeetingNotesEnabled(state.session.currentRoom.metadata),
  );

  useEffect(() => {
    if (!notesEnabled) {
      store.dispatch(setMinutesPanelOpen(false));
    }
  }, [notesEnabled]);

  useEffect(() => {
    // Read transitions from Redux so React batching cannot drop a toolbar or close action.
    const sync = () => {
      const { bottomIconsActivity, minutesPanel, session } = store.getState();
      const features = session.currentRoom.metadata?.roomFeatures;
      const canRead =
        !!session.currentRoom.sid &&
        isMeetingNotesEnabled(session.currentRoom.metadata) &&
        !minutesPanel.ended &&
        !features?.endToEndEncryptionFeatures?.enabledSelfInsertEncryptionKey;
      controller.sync({
        generation: minutesPanel.generation,
        open: bottomIconsActivity.minutesOpen,
        canRead,
        canControl: canRead && session.currentUser?.metadata?.isAdmin === true,
      });
    };
    const unsubscribe = store.subscribe(sync);
    sync();
    return () => {
      unsubscribe();
      controller.detach();
    };
  }, []);

  return {
    blocked,
    canControl: isAdmin && !blocked,
    onToggleSummary: toggleSummary,
  };
}
