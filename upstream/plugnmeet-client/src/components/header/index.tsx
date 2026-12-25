import React, { useCallback, useEffect, useState } from 'react';
import { Menu, MenuButton } from '@headlessui/react';
import { useTranslation } from 'react-i18next';

import { store, useAppSelector } from '../../store';
import HeaderMenus from './menus';
import RoomSettings from './room-settings';
import KeyboardShortcuts from './keyboardShortcuts';
import ExportHub from '../export-hub';
import VolumeControl from './volumeControl';
import DurationView from './durationView';
import DarkThemeSwitcher from './darkThemeSwitcher';
import HeaderLogo from './headerLogo';
import ReactionsIcon from '../footer/icons/reactions';
import RecordingIcon from '../footer/icons/recording';
import { getNatsConn } from '../../helpers/nats';
import { HeaderMenuIcon } from '../../assets/Icons/HeaderMenuIcon';
import UserNotifications from '../user-notifications';
import ConnectionStatus from './connectionStatus';
import MediaDegradationBanner from './mediaDegradationBanner';
import ConfirmationModal from '../../helpers/ui/confirmationModal';
import BackToMainBtn from '../breakout-room/backToMainBtn';
import { APP_LAYOUT_CLASSES } from '../../helpers/dimensions';

const Header = () => {
  const roomTitle = useAppSelector((state) => state.session.currentRoom.metadata?.roomTitle);
  const roomId = useAppSelector((state) => state.session.currentRoom.roomId);
  const isRecorder = store.getState().session.currentUser?.isRecorder;
  const formattedRoomId = roomId ? String(roomId).replace(/(\d{3})(?=\d)/g, '$1 ') : '';

  const { t } = useTranslation();
  const [title, setTitle] = useState<string>('');
  const [showModal, setShowModal] = useState<boolean>(false);
  const [modalText, setModalText] = useState('');
  const [onConfirm, setOnConfirm] = useState<() => void>(() => () => {});
  const [showExportHub, setShowExportHub] = useState<boolean>(false);

  useEffect(() => {
    if (roomTitle) {
      setTitle(roomTitle);
    }
  }, [roomTitle]);

  const handleLogout = useCallback(() => {
    const confirm = async () => {
      const conn = getNatsConn();
      await conn.endSession('notifications.user-logged-out');
    };
    setModalText(t('header.menus.alert.logout'));
    setOnConfirm(() => confirm);
    setShowModal(true);
  }, [t]);

  return (
    !isRecorder && (
      <>
        <header
          id="main-header"
          aria-label={t('header.aria-label').toString()}
          className={`relative z-99999 px-3 md:px-6 ${APP_LAYOUT_CLASSES.headerHeight} flex flex-nowrap items-center justify-between border-b border-suite-border bg-suite-surface transition-transform dark:border-suite-border-dark dark:bg-suite-surface-dark`}
        >
          <div className="left relative z-20 flex min-w-0 shrink items-center justify-start gap-2 md:gap-3">
            <HeaderLogo />
            <h2 className="header-title min-w-0 truncate text-sm leading-tight font-normal text-suite-text dark:text-suite-text-dark">
              {title}
            </h2>
          </div>
          <div className="right relative z-30 order-3 flex shrink-0 items-center justify-end gap-1">
            {formattedRoomId && (
              <span className="mr-1 hidden h-6 items-center rounded-xl bg-suite-primary-soft px-[9px] text-xs font-medium whitespace-nowrap text-suite-primary sm:inline-flex dark:bg-suite-primary-soft-dark dark:text-suite-primary-dark">
                {formattedRoomId}
              </span>
            )}
            <DarkThemeSwitcher />
            <BackToMainBtn />
            <div className="hidden sm:flex items-center gap-1 [&_.footer-icon]:!h-8 [&_.footer-icon]:!w-8 [&_.footer-icon]:!min-w-8 [&_.footer-icon]:!rounded-[10px] [&_.footer-icon]:!border-0 [&_.footer-icon]:!shadow-none [&_.footer-icon-bg]:!h-8 [&_.footer-icon-bg]:!w-8 [&_.footer-icon-bg]:!rounded-[8px] [&_.footer-icon-bg]:!shadow-none">
              <ReactionsIcon surface="header" />
              <RecordingIcon tooltipPlacement="bottom" />
            </div>
            <DurationView />
            <UserNotifications />
            <div className="hidden md:block">
              <ConnectionStatus />
            </div>
            <div className="hidden md:block">
              <VolumeControl />
            </div>
            <Menu>
              {({ open }) => (
                <div>
                  <MenuButton
                    className={`relative shrink-0 w-7 md:w-8 h-7 md:h-8 flex items-center justify-center rounded-[10px] cursor-pointer focus-ring ${open ? 'bg-Gray-50 dark:bg-Gray-800' : ''}`}
                    aria-label={t('header.menus.menu').toString()}
                  >
                    <div className="text-gray-700 dark:text-white cursor-pointer">
                      <HeaderMenuIcon />
                    </div>
                  </MenuButton>

                  <HeaderMenus
                    onOpenAlert={() => handleLogout()}
                    onOpenExportHub={() => setShowExportHub(true)}
                  />
                </div>
              )}
            </Menu>
          </div>
        </header>
        <MediaDegradationBanner />
        <ConfirmationModal
          show={showModal}
          onClose={() => setShowModal(false)}
          onConfirm={() => {
            onConfirm();
            setShowModal(false);
          }}
          title={t('header.menus.alert.confirm')}
          text={modalText}
        />
        <RoomSettings />
        <KeyboardShortcuts />
        <ExportHub show={showExportHub} onClose={() => setShowExportHub(false)} />
      </>
    )
  );
};

export default React.memo(Header);
