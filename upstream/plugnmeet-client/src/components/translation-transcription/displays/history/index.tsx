import React, { useEffect, useState } from 'react';
import { Popover } from '@headlessui/react';
import { useTranslation } from 'react-i18next';
import { ChatHistoryIconSVG } from '../../../../assets/Icons/ChatHistoryIconSVG';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '../../../../components/ui/tooltip';

import SubtitleHistoryPanel from './subtitleHistoryPanel';

interface SubtitleTextsHistoryProps {
  isOpenPopover: (open: boolean) => void;
}

const SubtitleTextsHistory = ({ isOpenPopover }: SubtitleTextsHistoryProps) => {
  const { t } = useTranslation();
  // The history popover stays closed by default; it only opens when the
  // user explicitly clicks the subtitle-history icon button.
  const [showPopover, setShowPopover] = useState<boolean>(false);

  useEffect(() => {
    isOpenPopover(showPopover);
    //eslint-disable-next-line
  }, [showPopover]);

  return (
    <Popover className="subtitleTextsHistory relative">
      <TooltipProvider delayDuration={200}>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              aria-label={t('speech-services.subtitle-history-modal-title')}
              className="focus-ring absolute start-5 bottom-14"
              onClick={() => setShowPopover(!showPopover)}
            >
              <div className="chat-history-icon relative h-11 w-11 rounded-full bg-Gray-950/70 cursor-pointer border-4 border-white/5 dark:border-Gray-700 shadow-virtual-item flex items-center justify-center">
                <ChatHistoryIconSVG />
              </div>
            </button>
          </TooltipTrigger>
          <TooltipContent side="top" collisionPadding={8}>
            {t('speech-services.subtitle-history-modal-title')}
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
      {showPopover && (
        <SubtitleHistoryPanel setShowPopover={setShowPopover} showPopover={showPopover} />
      )}
    </Popover>
  );
};

export default SubtitleTextsHistory;
