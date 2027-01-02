import React, { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import clsx from 'clsx';

import { SpeechIconSVG } from '../../../assets/Icons/SpeechIconSVG';
import { store, useAppDispatch, useAppSelector } from '../../../store';
import { updateDisplaySpeechSettingOptionsModal } from '../../../store/slices/bottomIconsActivitySlice';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../../ui/tooltip';
import { isMeetingNotesEnabled } from '../../../helpers/meetingNotes';

const Translation = () => {
  const dispatch = useAppDispatch();
  const { t } = useTranslation();

  const { showTooltip } = useMemo(() => {
    const session = store.getState().session;
    return {
      showTooltip: session.userDeviceType === 'desktop',
    };
  }, []);

  const isActiveDisplaySpeechSettingOptionsModal = useAppSelector(
    (state) => state.bottomIconsActivity.showSpeechSettingOptionsModal,
  );
  const isEnabled = useAppSelector(
    (state) =>
      isMeetingNotesEnabled(state.session.currentRoom.metadata) &&
      !!state.session.currentRoom.metadata?.roomFeatures?.insightsFeatures?.transcriptionFeatures
        ?.isEnabled,
  );

  const toggleModal = useCallback(() => {
    dispatch(updateDisplaySpeechSettingOptionsModal(!isActiveDisplaySpeechSettingOptionsModal));
  }, [dispatch, isActiveDisplaySpeechSettingOptionsModal]);

  const tooltipText = isActiveDisplaySpeechSettingOptionsModal
    ? t('footer.icons.hide-translation-settings')
    : t('footer.icons.show-translation-settings');

  if (!isEnabled) {
    return null;
  }

  const wrapperClasses = clsx(
    'translationIcon hidden md:block relative footer-icon cursor-pointer w-11 3xl:w-[52px] h-11 3xl:h-[52px] rounded-[15px] 3xl:rounded-[18px] border-[3px] 3xl:border-4',
    {
      'border-[rgba(124,206,247,0.25)] dark:border-Gray-800':
        isActiveDisplaySpeechSettingOptionsModal,
      'border-transparent': !isActiveDisplaySpeechSettingOptionsModal,
      'focus-ring': true,
    },
  );

  const innerDivClasses = clsx(
    'footer-icon-bg h-full w-full flex items-center justify-center rounded-[12px] 3xl:rounded-[15px] border border-Gray-300 dark:border-Gray-700 shadow-sm transition-all duration-300 hover:bg-gray-100 dark:hover:bg-Gray-700 text-Gray-950 dark:text-white bg-white dark:bg-Gray-800',
    {
      'bg-gray-100 dark:bg-Gray-700': isActiveDisplaySpeechSettingOptionsModal,
      'bg-white dark:bg-Gray-800': !isActiveDisplaySpeechSettingOptionsModal,
    },
  );

  const button = (
    <button
      type="button"
      className={wrapperClasses}
      onClick={toggleModal}
      aria-label={tooltipText.toString()}
    >
      <div className={innerDivClasses}>
        <SpeechIconSVG classes="h-5 w-auto" />
      </div>
    </button>
  );

  return showTooltip ? (
    <TooltipProvider delayDuration={200}>
      <Tooltip>
        <TooltipTrigger asChild>{button}</TooltipTrigger>
        <TooltipContent collisionPadding={8}>{tooltipText}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  ) : (
    button
  );
};

export default Translation;
