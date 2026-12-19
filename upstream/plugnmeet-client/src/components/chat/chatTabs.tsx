import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { ChevronDown, Refresh, X } from '@ricons/tabler';
import { createSelector } from '@reduxjs/toolkit';

import { RootState, useAppDispatch, useAppSelector } from '../../store';
import { selectChatKeys, selectMessagesByKeyValue } from '../../store/slices/chatMessagesSlice';
import Messages from './messages';
import { participantsSelector } from '../../store/slices/participantSlice';
import {
  updateSelectedChatOption,
  updateUnreadMsgFrom,
} from '../../store/slices/roomSettingsSlice';
import { setActiveSidePanel } from '../../store/slices/bottomIconsActivitySlice';
import i18n from '../../helpers/i18n';
import { getNatsConn } from '../../helpers/nats';
import ChatTranslation from './chatTranslation';
import { usePip } from '../pip/pipProvider';
import { Badge } from '../ui/badge';
import { cn } from '../../lib/utils';

interface IChatOption {
  id: string;
  title: string;
  hasUnread: boolean;
}

const selectChatTabsData = createSelector(
  [
    selectChatKeys,
    participantsSelector.selectEntities,
    (state: RootState) => state.roomSettings.initiatePrivateChat,
    (state: RootState) => state.roomSettings.unreadMsgFrom,
    (state: RootState) => state.roomSettings.selectedChatOption,
  ],
  (chatKeys, participantEntities, initiatePrivateChat, unreadMsgFrom, selectedChatOption) => {
    const allKeys = [...chatKeys];
    if (initiatePrivateChat.userId && !allKeys.includes(initiatePrivateChat.userId)) {
      allKeys.push(initiatePrivateChat.userId);
    }

    const options: IChatOption[] = [];
    allKeys.forEach((k) => {
      if (k === 'public') {
        options.push({
          id: 'public',
          title: i18n.t('productRoom.chat.everyone', '所有人'),
          hasUnread: unreadMsgFrom.includes('public'),
        });
      } else {
        const participant = participantEntities[k];
        let title = k;
        if (participant) {
          title = participant.name;
        } else if (initiatePrivateChat.userId === k) {
          title = initiatePrivateChat.name;
        }

        options.push({
          id: k,
          title,
          hasUnread: unreadMsgFrom.includes(k),
        });
      }
    });

    const selected = options.find((o) => o.id === selectedChatOption);
    const selectedTitle = selected?.title ?? i18n.t('productRoom.chat.everyone', '所有人');

    return {
      chatOptions: options,
      selectedChatOption,
      selectedTitle,
      hasUnreadMessages: unreadMsgFrom.length > 0,
      unreadTotal: unreadMsgFrom.length,
    };
  },
);

interface ChatTabsProps {
  isRecorder: boolean;
}

const ChatTabs = ({ isRecorder }: ChatTabsProps) => {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const { isSupported: isPipSupported, openPip } = usePip();
  const [view, setView] = useState<'messages' | 'notices'>('messages');

  const { chatOptions, selectedChatOption, selectedTitle, unreadTotal } =
    useAppSelector(selectChatTabsData);
  const publicMessages = useAppSelector((state) => selectMessagesByKeyValue(state, 'public'));
  const noticeCount = publicMessages.filter((m) => m.fromUserId === 'system').length;

  const onChange = (id: string) => {
    dispatch(updateSelectedChatOption(id));
    dispatch(
      updateUnreadMsgFrom({
        task: 'DEL',
        id,
      }),
    );
  };

  const closePanel = () => {
    dispatch(setActiveSidePanel(null));
  };

  const [isSyncing, setIsSyncing] = useState(false);
  const syncChat = useCallback(async () => {
    if (isSyncing) {
      return;
    }
    const conn = getNatsConn();
    if (!conn) {
      return;
    }
    setIsSyncing(true);
    try {
      await conn.requestPublicChatSync();
    } finally {
      setTimeout(() => setIsSyncing(false), 800);
    }
  }, [isSyncing]);

  const closeBtnRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const timer = setTimeout(() => {
      closeBtnRef.current?.focus();
    }, 350);
    return () => clearTimeout(timer);
  }, []);

  if (isRecorder) {
    return (
      <div className="h-full">
        <div className="chat-messages-container h-full">
          <Messages messageKey={selectedChatOption} isRecorder={isRecorder} />
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col gap-3.5 p-[18px]">
      <div className="top-chat-header flex h-8 shrink-0 items-center justify-between gap-2">
        <div className="left flex items-center gap-2">
          <p className="text-sm text-suite-text dark:text-suite-text-dark">
            {t('productRoom.chat.title', '聊天')}
          </p>
          <ChatTranslation />
        </div>
        <div className="flex items-center gap-1">
          {selectedChatOption === 'public' && isPipSupported && (
            <button
              type="button"
              aria-label={t('right-panel.public-chat-pip').toString()}
              title={t('right-panel.public-chat-pip').toString()}
              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-suite-muted hover:bg-suite-subtle dark:text-suite-muted-dark dark:hover:bg-suite-subtle-dark"
              onClick={() => openPip('chat')}
            >
              <i className="icon pnm-pip text-[14px]" />
            </button>
          )}
          {selectedChatOption === 'public' && (
            <button
              type="button"
              aria-label={t('right-panel.sync-chat').toString()}
              title={t('right-panel.sync-chat').toString()}
              disabled={isSyncing}
              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-suite-muted hover:bg-suite-subtle disabled:opacity-50 dark:text-suite-muted-dark dark:hover:bg-suite-subtle-dark"
              onClick={() => void syncChat()}
            >
              <Refresh
                width={15}
                height={15}
                className={isSyncing ? 'animate-spin' : ''}
                aria-hidden="true"
              />
            </button>
          )}
          <button
            ref={closeBtnRef}
            type="button"
            aria-label={t('close').toString()}
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-suite-muted hover:bg-suite-subtle dark:text-suite-muted-dark dark:hover:bg-suite-subtle-dark"
            onClick={closePanel}
          >
            <X width={16} height={16} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div
        role="tablist"
        aria-label={t('productRoom.chat.tabsLabel', '聊天内容')}
        className="flex h-9 shrink-0 items-center gap-1 rounded-lg bg-suite-subtle p-1 dark:bg-suite-subtle-dark"
      >
        {(
          [
            [
              'messages',
              `${t('productRoom.chat.messagesTab', '消息')}  ${publicMessages.length || ''}`.trim(),
            ],
            ['notices', t('productRoom.chat.noticesTab', '公告')],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={view === key}
            onClick={() => setView(key)}
            className={cn(
              'flex h-full flex-1 cursor-pointer items-center justify-center rounded-md text-xs transition-colors',
              view === key
                ? 'bg-suite-surface text-suite-text shadow-sm dark:bg-suite-surface-dark dark:text-suite-text-dark'
                : 'text-suite-muted dark:text-suite-muted-dark',
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {unreadTotal > 0 && view === 'messages' && (
        <div className="shrink-0">
          <Badge>
            {t('productRoom.chat.unreadCount', '{{count}} 条未读消息', { count: unreadTotal })}
          </Badge>
        </div>
      )}

      <div className="chat-messages-container min-h-0 flex-1">
        {view === 'messages' ? (
          <Messages messageKey={selectedChatOption} isRecorder={isRecorder} />
        ) : noticeCount > 0 ? (
          <Messages messageKey="public" isRecorder={isRecorder} onlySystem />
        ) : (
          <div className="flex h-full items-center justify-center rounded-lg border border-dashed border-suite-border text-xs text-suite-muted dark:border-suite-border-dark dark:text-suite-muted-dark">
            {t('productRoom.chat.noNotices', '暂无公告')}
          </div>
        )}
      </div>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="flex h-9 w-full shrink-0 cursor-pointer items-center justify-between rounded-md bg-suite-subtle px-2.5 text-xs text-suite-text outline-none dark:bg-suite-subtle-dark dark:text-suite-text-dark"
          >
            <span className="truncate">
              {t('productRoom.chat.sendTo', '发送到：{{name}}', { name: selectedTitle })}
            </span>
            <ChevronDown
              width={14}
              height={14}
              className="shrink-0 text-suite-muted dark:text-suite-muted-dark"
              aria-hidden="true"
            />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-[var(--radix-dropdown-menu-trigger-width)]">
          <DropdownMenuLabel>{t('left-panel.select-chat-conversation-title')}</DropdownMenuLabel>
          {chatOptions.map((option) => (
            <DropdownMenuItem key={option.id} onClick={() => onChange(option.id)}>
              <span className="flex-1 truncate">{option.title}</span>
              {option.id === selectedChatOption && (
                <span className="text-suite-primary dark:text-suite-primary-dark">✓</span>
              )}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
};

export default React.memo(ChatTabs);
