import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import useVirtual from 'react-cool-virtual';
import { ArrowsShuffle, Dots, MicrophoneOff, Plus, Search, UserPlus, X } from '@ricons/tabler';

import ParticipantComponent from './participant';
import RemoveParticipantAlertModal, {
  IRemoveParticipantAlertModalData,
} from './removeParticipantAlertModal';
import RandomPickerModal from './randomPickerModal';
import InviteDialog from '../invite';
import useMuteAll from '../footer/icons/menus/hooks/useMuteAll';

import { store, useAppDispatch, useAppSelector } from '../../store';
import { selectVisibleParticipants } from '../../store/slices/participantSlice';
import { setActiveSidePanel } from '../../store/slices/bottomIconsActivitySlice';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';

const ParticipantsComponent = () => {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const [searchParticipant, setSearchParticipant] = useState<string>('');
  const [removeParticipantData, setRemoveParticipantData] =
    useState<IRemoveParticipantAlertModalData>();
  const [showRandomPicker, setShowRandomPicker] = useState<boolean>(false);
  const [showInvite, setShowInvite] = useState<boolean>(false);
  const [highlightedUserId, setHighlightedUserId] = useState<string>();
  const { muteAllUsers } = useMuteAll();

  const { currentUser, currentIsAdmin, currentUserUserId, allowViewOtherUsers, breakoutAllowed } =
    useMemo(() => {
      const session = store.getState().session;
      const currentUser = session.currentUser;
      const breakout = session.currentRoom.metadata?.roomFeatures?.breakoutRoomFeatures;
      return {
        currentUser,
        currentIsAdmin: !!currentUser?.metadata?.isAdmin,
        currentUserUserId: currentUser?.userId,
        allowViewOtherUsers: !!session.currentRoom.metadata?.roomFeatures?.allowViewOtherUsersList,
        breakoutAllowed: !!(breakout?.isAllow || breakout?.isActive),
      };
    }, []);

  const participants = useAppSelector((state) =>
    selectVisibleParticipants(
      state,
      currentIsAdmin,
      searchParticipant,
      allowViewOtherUsers,
      currentUserUserId,
    ),
  );
  const waitingCount = useMemo(
    () => participants.filter((p) => p.waitForApproval).length,
    [participants],
  );

  const { outerRef, innerRef, items } = useVirtual({
    itemCount: participants.length,
  });

  const onOpenRemoveParticipantAlert = useCallback(
    (name: string, user_id: string, type: string) => {
      setRemoveParticipantData({
        name,
        userId: user_id,
        removeType: type,
      });
    },
    [],
  );

  const closePanel = () => {
    dispatch(setActiveSidePanel(null));
  };

  const closeRandomPicker = useCallback(() => {
    setShowRandomPicker(false);
    setHighlightedUserId(undefined);
  }, []);

  const closeBtnRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const timer = setTimeout(() => {
      closeBtnRef.current?.focus();
    }, 350);
    return () => clearTimeout(timer);
  }, []);

  const renderParticipant = useCallback(
    (index: number) => {
      if (!participants.length || typeof participants[index] === 'undefined') {
        return null;
      }
      const participant = participants[index];
      const isRemoteParticipant = currentUser?.userId !== participant.userId;

      return (
        <ParticipantComponent
          key={participant.userId}
          participant={participant}
          isRemoteParticipant={isRemoteParticipant}
          isHighlighted={participant.userId === highlightedUserId}
          openRemoveParticipantAlert={onOpenRemoveParticipantAlert}
          currentUser={currentUser}
        />
      );
    },
    [participants, currentUser, highlightedUserId, onOpenRemoveParticipantAlert],
  );

  return (
    <div className="side-panel-bg-color relative z-10 flex h-full w-full flex-col gap-3.5 border-l border-suite-border bg-suite-surface p-[18px] dark:border-suite-border-dark dark:bg-suite-surface-dark">
      <div className="flex h-8 shrink-0 items-center justify-between gap-2">
        <p className="min-w-0 truncate text-sm text-suite-text dark:text-suite-text-dark">
          {t('productRoom.participants.title', '参会者（{{total}}）', {
            total: participants.length,
          })}
        </p>
        <div className="flex items-center gap-1">
          {currentIsAdmin && (
            <button
              type="button"
              aria-label={t('left-panel.picker.open').toString()}
              title={t('left-panel.picker.open').toString()}
              className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-suite-muted transition-colors hover:bg-suite-subtle dark:text-suite-muted-dark dark:hover:bg-suite-subtle-dark"
              onClick={() => setShowRandomPicker(true)}
            >
              <ArrowsShuffle width={15} height={15} aria-hidden="true" />
            </button>
          )}
          <button
            ref={closeBtnRef}
            type="button"
            aria-label={t('close').toString()}
            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-suite-muted transition-colors hover:bg-suite-subtle dark:text-suite-muted-dark dark:hover:bg-suite-subtle-dark"
            onClick={closePanel}
          >
            <X width={16} height={16} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="relative h-[42px] w-full shrink-0">
        <Search
          width={15}
          height={15}
          className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-suite-muted dark:text-suite-muted-dark"
          aria-hidden="true"
        />
        <input
          dir="auto"
          type="text"
          name="search-participants"
          id="search-participants"
          aria-label={t('left-panel.search-participant').toString()}
          placeholder={t('left-panel.search-participant')}
          className="h-[42px] w-full rounded-lg border border-suite-border bg-suite-surface ps-9 pe-3 text-xs text-suite-text outline-none placeholder:text-suite-muted focus:border-suite-primary dark:border-suite-border-dark dark:bg-suite-bg-dark dark:text-suite-text-dark dark:placeholder:text-suite-muted-dark"
          onChange={(e) => setSearchParticipant(e.target.value)}
        />
      </div>

      <div ref={outerRef as any} className="scrollBar min-h-0 flex-1 overflow-auto">
        <ul ref={innerRef as any} className="all-participants-wrap flex list-none flex-col gap-2.5">
          {items.map(({ index, measureRef }) => (
            <li key={index} ref={measureRef} className="w-full list-none">
              {renderParticipant(index)}
            </li>
          ))}
        </ul>
      </div>

      {currentIsAdmin && waitingCount > 0 && (
        <div className="flex min-h-[54px] shrink-0 items-center justify-between rounded-lg bg-suite-subtle px-3 dark:bg-suite-subtle-dark">
          <div className="flex flex-col gap-1">
            <span className="text-xs font-medium text-suite-text dark:text-suite-text-dark">
              {t('productRoom.participants.waitingRoom', '等候室（{{count}}）', {
                count: waitingCount,
              })}
            </span>
            <span className="text-xs text-suite-muted dark:text-suite-muted-dark">
              {t('productRoom.participants.waitingHint', '请在列表中批准入会')}
            </span>
          </div>
        </div>
      )}

      {currentIsAdmin && (
        <div className="mt-auto flex shrink-0 flex-col items-stretch gap-2.5">
          <button
            type="button"
            onClick={() => void muteAllUsers()}
            className="flex h-10 cursor-pointer items-center gap-2 rounded-lg bg-suite-subtle px-4 text-xs text-suite-text transition-colors hover:bg-slate-100 dark:bg-suite-subtle-dark dark:text-suite-text-dark dark:hover:bg-slate-800"
          >
            <MicrophoneOff width={15} height={15} aria-hidden="true" />
            {t('productRoom.participants.muteAll', '全体静音')}
          </button>
          {breakoutAllowed && (
            <button
              type="button"
              onClick={() => dispatch(setActiveSidePanel('BREAKOUT_ROOMS'))}
              className="flex h-10 cursor-pointer items-center gap-2 rounded-lg bg-suite-subtle px-4 text-xs text-suite-text transition-colors hover:bg-slate-100 dark:bg-suite-subtle-dark dark:text-suite-text-dark dark:hover:bg-slate-800"
            >
              <Plus width={15} height={15} aria-hidden="true" />
              {t('productRoom.participants.addBreakout', '添加分组讨论室')}
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowInvite(true)}
            className="flex h-10 cursor-pointer items-center gap-2 rounded-lg bg-suite-primary px-4 text-xs text-white transition-colors hover:bg-suite-primary-hover"
          >
            <UserPlus width={15} height={15} aria-hidden="true" />
            {t('productRoom.participants.inviteMember', '邀请成员')}
          </button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="flex h-8 cursor-pointer items-center justify-center gap-1 rounded-lg text-xs text-suite-muted hover:bg-suite-subtle dark:text-suite-muted-dark dark:hover:bg-suite-subtle-dark"
              >
                {t('productRoom.participants.moreActions', '更多参会者操作')}
                <Dots width={15} height={15} aria-hidden="true" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="center" side="top">
              <DropdownMenuItem onClick={() => setShowRandomPicker(true)}>
                {t('left-panel.picker.open')}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => void muteAllUsers()}>
                {t('productRoom.participants.muteAll', '全体静音')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}

      {removeParticipantData && (
        <RemoveParticipantAlertModal
          name={removeParticipantData.name}
          userId={removeParticipantData.userId}
          removeType={removeParticipantData.removeType}
          closeAlertModal={() => setRemoveParticipantData(undefined)}
        />
      )}

      {currentIsAdmin && showRandomPicker && (
        <RandomPickerModal
          excludeUserId={currentUserUserId}
          onResult={setHighlightedUserId}
          onClose={closeRandomPicker}
        />
      )}
      {showInvite && <InviteDialog show={showInvite} onClose={() => setShowInvite(false)} />}
    </div>
  );
};

export default ParticipantsComponent;
