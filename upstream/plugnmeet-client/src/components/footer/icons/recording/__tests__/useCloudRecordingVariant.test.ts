import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { create, fromBinary, toBinary } from '@bufbuild/protobuf';
import {
  CloudRecordingVariants,
  CommonResponseSchema,
  RecordingReqSchema,
} from 'plugnmeet-protocol-js';

import useCloudRecording from '../useCloudRecording';

/*
 * UI-20261225-03: useCloudRecording must pass the chosen variant through to
 * the recording API request body for every deployment, including self-hosted
 * (isCloud = false). MEDIA_ONLY_CLOUD_RECORDING is no longer gated on isCloud.
 * The E2EE guards stay: isEnabled blocks media-only, enabledSelfInsertEncryptionKey
 * blocks cloud recording entirely.
 */

const capturedBodies: any[] = [];
const notifications: any[] = [];

vi.mock('../../../../../helpers/api/plugNmeetAPI', () => ({
  default: vi.fn(async (_path: string, body: ArrayBuffer) => {
    capturedBodies.push(fromBinary(RecordingReqSchema, new Uint8Array(body)));
    return toBinary(CommonResponseSchema, create(CommonResponseSchema, { status: true }));
  }),
}));

const mockEnv: any = {
  state: {
    session: {
      isCloud: false,
      isActiveRecording: false,
      currentRoom: {
        sid: 'sid-1',
        roomId: 'room-1',
        metadata: { roomFeatures: {} },
      },
    },
  },
};

vi.mock('../../../../../store', () => ({
  store: { getState: () => mockEnv.state },
  useAppDispatch: () => vi.fn(),
  useAppSelector: (selector: (state: unknown) => unknown) => selector(mockEnv.state),
}));

vi.mock('../../../../../store/slices/roomSettingsSlice', () => ({
  addUserNotification: vi.fn((n) => {
    notifications.push(n);
    return n;
  }),
}));

vi.mock('../../../../../helpers/utils', () => ({
  getConfigValue: () => undefined,
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

const captured: { start?: any } = {};
const Probe = () => {
  const hook = useCloudRecording();
  captured.start = hook.startRecording;
  return null;
};
const renderProbe = () => renderToStaticMarkup(React.createElement(Probe));
const startRecording = (variant?: any) => captured.start(variant);

describe('useCloudRecording variant passthrough (UI-20261225-03)', () => {
  beforeEach(() => {
    capturedBodies.length = 0;
    notifications.length = 0;
    mockEnv.state.session.isCloud = false;
    mockEnv.state.session.currentRoom.metadata.roomFeatures = {};
  });

  it('defaults to FULL_SCREEN_CLOUD_RECORDING when no variant is passed', async () => {
    renderProbe();
    await startRecording();

    expect(capturedBodies).toHaveLength(1);
    expect(capturedBodies[0].recordingVariant).toBe(
      CloudRecordingVariants.FULL_SCREEN_CLOUD_RECORDING,
    );
  });

  it('passes MEDIA_ONLY_CLOUD_RECORDING on self-hosted (isCloud = false)', async () => {
    renderProbe();
    await startRecording(CloudRecordingVariants.MEDIA_ONLY_CLOUD_RECORDING);

    expect(capturedBodies).toHaveLength(1);
    expect(capturedBodies[0].recordingVariant).toBe(
      CloudRecordingVariants.MEDIA_ONLY_CLOUD_RECORDING,
    );
  });

  it('still passes MEDIA_ONLY_CLOUD_RECORDING on cloud deployments', async () => {
    mockEnv.state.session.isCloud = true;
    renderProbe();
    await startRecording(CloudRecordingVariants.MEDIA_ONLY_CLOUD_RECORDING);

    expect(capturedBodies).toHaveLength(1);
    expect(capturedBodies[0].recordingVariant).toBe(
      CloudRecordingVariants.MEDIA_ONLY_CLOUD_RECORDING,
    );
  });

  it('blocks MEDIA_ONLY when E2EE is enabled and notifies instead of requesting', async () => {
    mockEnv.state.session.currentRoom.metadata.roomFeatures = {
      endToEndEncryptionFeatures: { isEnabled: true },
    };
    renderProbe();
    await startRecording(CloudRecordingVariants.MEDIA_ONLY_CLOUD_RECORDING);

    expect(capturedBodies).toHaveLength(0);
    expect(notifications).toHaveLength(1);
    expect(notifications[0].message).toBe('notifications.media-only-recording-not-support-e2ee');
  });

  it('blocks any cloud recording when self-insert encryption key is enabled', async () => {
    mockEnv.state.session.currentRoom.metadata.roomFeatures = {
      endToEndEncryptionFeatures: { enabledSelfInsertEncryptionKey: true },
    };
    renderProbe();
    await startRecording();

    expect(capturedBodies).toHaveLength(0);
    expect(notifications).toHaveLength(1);
    expect(notifications[0].message).toBe('notifications.cloud-recording-not-supported-self-key');
  });

  it('still allows FULL_SCREEN when E2EE is enabled (only media-only is blocked)', async () => {
    mockEnv.state.session.currentRoom.metadata.roomFeatures = {
      endToEndEncryptionFeatures: { isEnabled: true },
    };
    renderProbe();
    await startRecording(CloudRecordingVariants.FULL_SCREEN_CLOUD_RECORDING);

    expect(capturedBodies).toHaveLength(1);
    expect(capturedBodies[0].recordingVariant).toBe(
      CloudRecordingVariants.FULL_SCREEN_CLOUD_RECORDING,
    );
  });
});
