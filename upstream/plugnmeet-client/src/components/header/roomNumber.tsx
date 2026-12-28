import { Copy } from '@ricons/tabler';
import copy from 'copy-text-to-clipboard';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';
import { formatRoomIdDisplay } from '../invite';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip';

export default function RoomNumber({ roomId }: { roomId: string }) {
  const { t } = useTranslation();
  const label = t('productRoom.invite.copyId', '复制会议号');
  return (
    <span className="mr-1 hidden h-8 items-center gap-1 rounded-xl bg-suite-primary-soft pr-2 text-xs font-medium whitespace-nowrap text-suite-primary sm:inline-flex dark:bg-suite-primary-soft-dark dark:text-suite-primary-dark">
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label={label}
            className="focus-ring inline-flex size-8 cursor-pointer items-center justify-center rounded-xl hover:bg-suite-primary/10"
            onClick={() => {
              if (copy(String(roomId).replace(/\s+/g, ''))) {
                toast.success(t('productRoom.invite.copiedRoomId'), { autoClose: 2000 });
              } else {
                toast.error(t('productRoom.invite.copyFailed', '复制失败，请手动复制'));
              }
            }}
          >
            <Copy width={15} height={15} aria-hidden="true" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="bottom" collisionPadding={8}>
          {label}
        </TooltipContent>
      </Tooltip>
      {formatRoomIdDisplay(roomId)}
    </span>
  );
}
