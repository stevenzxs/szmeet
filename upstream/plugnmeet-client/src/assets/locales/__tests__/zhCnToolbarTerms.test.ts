import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * UI-20261225-01 (TC-MR-003): the bottom toolbar labels change from
 * 「电子屏」→「白板」and 「轮询」→「投票」. Only the zh-CN values of
 * productRoom.toolbar.whiteboard / productRoom.toolbar.polls change; keys,
 * data-toolbar-key, icons, click behavior and every other locale stay as-is.
 */

const zhCnPath = join(import.meta.dirname, '../zh-CN/translation.json');
const zhCnRaw = readFileSync(zhCnPath, 'utf8');
const zhCn = JSON.parse(zhCnRaw);

describe('zh-CN toolbar terms (UI-20261225-01)', () => {
  it('whiteboard is 白板 and polls is 投票', () => {
    expect(zhCn.productRoom.toolbar.whiteboard).toBe('白板');
    expect(zhCn.productRoom.toolbar.polls).toBe('投票');
  });

  it('no stale 电子屏 / 轮询 wording remains anywhere in zh-CN', () => {
    expect(zhCnRaw).not.toContain('电子屏');
    expect(zhCnRaw).not.toContain('轮询');
  });

  it('keeps neighbouring toolbar keys and the chat placeholder unchanged', () => {
    expect(zhCn.productRoom.toolbar.minutes).toBe('会议纪要');
    expect(zhCn.productRoom.toolbar.chat).toBe('聊天');
    expect(zhCn.productRoom.chat.inputPlaceholder).toBe('输入消息，@ 可提及成员');
  });
});
