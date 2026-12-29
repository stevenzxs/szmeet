import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSettingsWriteQueue, sendSmtpTest, updateMeetingNotes } from '../systemSettings';

afterEach(() => vi.unstubAllGlobals());

describe('system settings writes', () => {
  it('waits for a slow write, and continues after a rejected write', async () => {
    const queue = createSettingsWriteQueue();
    const sequence: string[] = [];
    let finish!: () => void;
    const first = queue(async () => {
      sequence.push('first');
      await new Promise<void>((resolve) => {
        finish = resolve;
      });
      throw new Error('not saved');
    });
    const second = queue(() => {
      sequence.push('second');
      return Promise.resolve('saved');
    });

    await Promise.resolve();
    expect(sequence).toEqual(['first']);
    finish();
    await expect(first).rejects.toThrow('not saved');
    await expect(second).resolves.toBe('saved');
    expect(sequence).toEqual(['first', 'second']);
  });

  it('edits only the named provider configuration without activating it', async () => {
    vi.stubGlobal('window', { location: { origin: 'http://localhost:8080' } });
    const fetch = vi.fn().mockResolvedValue(Response.json({ success: true }));
    vi.stubGlobal('fetch', fetch);
    await updateMeetingNotes({ configProvider: 'bailian', config: { llmModelId: 'qwen-plus' } });
    expect(fetch).toHaveBeenCalledWith(
      'http://localhost:8080/api/v1/admin/system-settings/meeting-notes',
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: '{"configProvider":"bailian","config":{"llmModelId":"qwen-plus"}}',
      },
    );
  });

  it('rejects a test response without server confirmation and sends only the recipient', async () => {
    vi.stubGlobal('window', { location: { origin: 'http://localhost:8080' } });
    const fetch = vi.fn().mockResolvedValue(Response.json({ success: false }));
    vi.stubGlobal('fetch', fetch);
    await expect(sendSmtpTest('recipient@example.test')).rejects.toThrow();
    expect(fetch).toHaveBeenCalledWith(
      'http://localhost:8080/api/v1/admin/system-settings/smtp/test',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{"toEmail":"recipient@example.test"}',
      },
    );
  });
});
