import React from 'react';

import { useMainAreaState } from '../main-area/hooks/useMainAreaState';
import VideosComponent from '../media-elements/videos';
import AudioElements from '../media-elements/audios';

/**
 * Pure audio/video-only stage for the cloud recorder bot when the join URL
 * carries `room_av_only=1` (or the legacy `recording_variant=media_only`).
 * Only the participant video grid and the room audio elements are mounted:
 * no header, footer, side panels, chat or toasts. LiveKit connection and
 * subscription logic stay intact because this stage reuses the exact same
 * state hook and media components as the normal main area.
 */
export const isRoomAvOnlyMode = (search: string): boolean => {
  const params = new URLSearchParams(search);
  return (
    params.get('room_av_only') === '1' || params.get('recording_variant') === 'media_only'
  );
};

const RoomAvOnlyStage = () => {
  const { hasVideoSubscribers } = useMainAreaState();

  return (
    <div
      id="main-area"
      data-room-av-only="true"
      className="room-av-only-stage relative h-full w-full overflow-hidden bg-black"
    >
      {hasVideoSubscribers ? <VideosComponent isVertical={false} /> : null}
      <AudioElements />
    </div>
  );
};

export default RoomAvOnlyStage;
