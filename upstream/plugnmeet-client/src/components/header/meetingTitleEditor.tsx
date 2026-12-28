import React, { useCallback, useEffect, useRef, useState } from 'react';
import { clone } from '@bufbuild/protobuf';
import { RoomMetadataSchema } from 'plugnmeet-protocol-js';
import { Pencil } from '@ricons/tabler';
import { toast } from 'react-toastify';

import { updateRoomTitle } from '../../helpers/api/roomTitleAPI';
import { useAppDispatch, useAppSelector } from '../../store';
import { updateCurrentRoomMetadata } from '../../store/slices/sessionSlice';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../ui/tooltip';
import MeetingTitleDialog from './meetingTitleDialog';

const MeetingTitleEditor: React.FC = () => {
  const dispatch = useAppDispatch();
  const canEditTitle = useAppSelector(
    (state) => state.session.currentUser?.metadata?.isAdmin === true,
  );
  const currentTitle = useAppSelector(
    (state) => state.session.currentRoom.metadata?.roomTitle ?? '',
  );
  const metadata = useAppSelector((state) => state.session.currentRoom.metadata);
  const [dialogOpen, setDialogOpen] = useState(false);

  const canEditRef = useRef(canEditTitle);
  canEditRef.current = canEditTitle;
  const metadataRef = useRef(metadata);
  metadataRef.current = metadata;

  useEffect(() => {
    if (!canEditTitle && dialogOpen) setDialogOpen(false);
  }, [canEditTitle, dialogOpen]);

  const handleSave = useCallback(
    async (title: string, signal: AbortSignal) => {
      const result = await updateRoomTitle(title, signal);
      if (signal.aborted || !canEditRef.current) return;
      const latestMetadata = metadataRef.current;
      if (latestMetadata) {
        const next = clone(RoomMetadataSchema, latestMetadata);
        next.roomTitle = result.title;
        dispatch(updateCurrentRoomMetadata(next));
      }
      if (typeof document !== 'undefined') {
        document.title = result.title;
      }
      toast.success('会议主题已更新', { autoClose: 2500 });
    },
    [dispatch],
  );

  if (!canEditTitle) return null;

  return (
    <>
      <TooltipProvider delayDuration={200}>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-label="编辑会议主题"
              onClick={() => setDialogOpen(true)}
              className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-[7px] bg-suite-primary-soft text-suite-primary transition-colors hover:bg-[#dce9ff] focus-visible:ring-2 focus-visible:ring-suite-primary/40 focus-visible:outline-none dark:bg-suite-primary-soft-dark dark:text-suite-primary-dark dark:hover:bg-[#26476e]"
            >
              <Pencil width={16} height={16} aria-hidden="true" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="bottom" collisionPadding={8}>
            编辑会议主题
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
      <MeetingTitleDialog
        open={dialogOpen}
        currentTitle={currentTitle}
        onClose={() => setDialogOpen(false)}
        onSave={handleSave}
      />
    </>
  );
};

export default MeetingTitleEditor;
