import React from 'react';
import { Menu, MenuButton, MenuItem, MenuItems } from '@headlessui/react';
import { useTranslation } from 'react-i18next';
import { LayoutGrid } from '@ricons/tabler';

import { useAppDispatch, useAppSelector } from '../../../store';
import {
  updateIsEnabledExtendedVerticalCamView,
  updateIsEnabledFloatSelfView,
} from '../../../store/slices/bottomIconsActivitySlice';
import {
  updateFocusActiveSpeakerWebcam,
  updatePinCamUserId,
} from '../../../store/slices/roomSettingsSlice';
import ToolbarButton from '../toolbarButton';

type LayoutMode = 'grid' | 'speaker' | 'sidebar' | 'float';

const LayoutMenu = () => {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const focusActiveSpeaker = useAppSelector((state) => state.roomSettings.focusActiveSpeakerWebcam);
  const pinCamUserId = useAppSelector((state) => state.roomSettings.pinCamUserId);
  const extendedStrip = useAppSelector(
    (state) => state.bottomIconsActivity.isEnabledExtendedVerticalCamView,
  );
  const floatSelfView = useAppSelector((state) => state.bottomIconsActivity.isEnabledFloatSelfView);

  const applyMode = (mode: LayoutMode) => {
    switch (mode) {
      case 'grid':
        dispatch(updatePinCamUserId(undefined));
        dispatch(updateFocusActiveSpeakerWebcam(false));
        dispatch(updateIsEnabledExtendedVerticalCamView(false));
        break;
      case 'speaker':
        dispatch(updatePinCamUserId(undefined));
        dispatch(updateFocusActiveSpeakerWebcam(true));
        dispatch(updateIsEnabledExtendedVerticalCamView(false));
        break;
      case 'sidebar':
        dispatch(updateIsEnabledExtendedVerticalCamView(!extendedStrip));
        break;
      case 'float':
        dispatch(updateIsEnabledFloatSelfView(!floatSelfView));
        break;
    }
  };

  const isSelected = (mode: LayoutMode) => {
    switch (mode) {
      case 'grid':
        return !focusActiveSpeaker && !extendedStrip && !pinCamUserId;
      case 'speaker':
        return focusActiveSpeaker && !pinCamUserId;
      case 'sidebar':
        return extendedStrip;
      case 'float':
        return floatSelfView;
    }
  };

  const options: Array<{ id: LayoutMode; label: string; hint: string }> = [
    { id: 'grid', label: t('productRoom.layout.grid'), hint: t('productRoom.layout.gridHint') },
    {
      id: 'speaker',
      label: t('productRoom.layout.speaker'),
      hint: t('productRoom.layout.speakerHint'),
    },
    {
      id: 'sidebar',
      label: t('productRoom.layout.sidebar'),
      hint: t('productRoom.layout.sidebarHint'),
    },
    { id: 'float', label: t('productRoom.layout.float'), hint: t('productRoom.layout.floatHint') },
  ];

  return (
    <Menu>
      {({ open }) => (
        <div className="relative">
          <MenuButton as="div">
            <ToolbarButton
              toolbarKey="layout"
              label={t('productRoom.toolbar.layout')}
              icon={<LayoutGrid width={18} height={18} aria-hidden="true" />}
              active={open || extendedStrip || (focusActiveSpeaker && !pinCamUserId)}
              ariaLabel={t('productRoom.layout.title')}
            />
          </MenuButton>
          <MenuItems
            anchor="top"
            transition
            className="z-9999 w-60 rounded-xl border border-Gray-100 bg-white p-1.5 shadow-dropdown-menu focus:outline-hidden dark:border-Gray-700 dark:bg-dark-primary [--anchor-gap:8px]"
          >
            <div className="px-2.5 py-1.5 text-xs font-semibold text-Gray-500 dark:text-Gray-400">
              {t('productRoom.layout.title')}
            </div>
            {options.map((opt) => (
              <MenuItem key={opt.id}>
                <button
                  type="button"
                  onClick={() => applyMode(opt.id)}
                  className="flex w-full cursor-pointer items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition hover:bg-Gray-50 data-[focus]:bg-Gray-50 dark:hover:bg-dark-secondary2 dark:data-[focus]:bg-dark-secondary2"
                >
                  <span
                    className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border text-[10px] ${
                      isSelected(opt.id)
                        ? 'border-[#1478F0] bg-[#1478F0] text-white dark:border-[#3B8DFF] dark:bg-[#3B8DFF]'
                        : 'border-Gray-300 text-transparent dark:border-Gray-600'
                    }`}
                  >
                    ✓
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-medium text-Gray-900 dark:text-white">
                      {opt.label}
                    </span>
                    <span className="mt-0.5 block text-xs text-Gray-500 dark:text-Gray-400">
                      {opt.hint}
                    </span>
                  </span>
                </button>
              </MenuItem>
            ))}
          </MenuItems>
        </div>
      )}
    </Menu>
  );
};

export default LayoutMenu;
