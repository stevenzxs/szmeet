import { describe, expect, it } from 'vitest';

import { buildSpeechUserOptions } from '../speechUserOptions';

describe('buildSpeechUserOptions', () => {
  it('includes the current user when the participant store has not delivered them yet', () => {
    expect(buildSpeechUserOptions([], { userId: 'u-1', name: 'Host' })).toEqual([
      { value: 'u-1', text: 'Host' },
    ]);
  });

  it('does not duplicate the current user when they are already present', () => {
    const participants = [{ userId: 'u-1', name: 'Host' }];
    expect(buildSpeechUserOptions(participants, { userId: 'u-1', name: 'Host' })).toEqual([
      { value: 'u-1', text: 'Host' },
    ]);
  });

  it('excludes recorder and RTMP bot entries', () => {
    const participants = [
      { userId: 'RECORDER_BOT', name: 'Recorder' },
      { userId: 'RTMP_BOT', name: 'RTMP' },
      { userId: 'u-2', name: 'Guest' },
    ];
    expect(buildSpeechUserOptions(participants)).toEqual([{ value: 'u-2', text: 'Guest' }]);
  });
});
