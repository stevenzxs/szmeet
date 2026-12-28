import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const header = readFileSync(new URL('../index.tsx', import.meta.url), 'utf8');
const editor = readFileSync(new URL('../meetingTitleEditor.tsx', import.meta.url), 'utf8');
const dialog = readFileSync(new URL('../meetingTitleDialog.tsx', import.meta.url), 'utf8');
const uiDialog = readFileSync(new URL('../../ui/dialog.tsx', import.meta.url), 'utf8');
const api = readFileSync(new URL('../../../helpers/api/roomTitleAPI.ts', import.meta.url), 'utf8');

describe('In-meeting title edit source contract (UI-20261228-01)', () => {
  it('places a 32x32 icon-only edit button before the truncated header title', () => {
    expect(header).toContain("import MeetingTitleEditor from './meetingTitleEditor'");
    expect(header).toContain('<MeetingTitleEditor />');
    const titleGroupIdx = header.indexOf('flex min-w-0 items-center gap-2');
    const editorIdx = header.indexOf('<MeetingTitleEditor />');
    const titleIdx = header.indexOf('<h2 className="header-title min-w-0 truncate');
    expect(titleGroupIdx).toBeGreaterThan(-1);
    expect(editorIdx).toBeGreaterThan(titleGroupIdx);
    expect(titleIdx).toBeGreaterThan(editorIdx);

    expect(editor).toContain('state.session.currentUser?.metadata?.isAdmin === true');
    expect(editor).toContain('if (!canEditTitle) return null');
    expect(editor).toContain('aria-label="编辑会议主题"');
    expect(editor).toContain('编辑会议主题');
    expect(editor).toContain('side="bottom"');
    expect(editor).toContain('size-8');
    expect(editor).toContain('shrink-0');
    expect(editor).toContain('rounded-[7px]');
    expect(editor).toContain('bg-suite-primary-soft');
    expect(editor).toContain('text-suite-primary');
    expect(editor).toContain('dark:bg-suite-primary-soft-dark');
    expect(editor).toContain('dark:text-suite-primary-dark');
    expect(editor).toContain('<Pencil width={16} height={16} aria-hidden="true" />');
    expect(editor).not.toContain('<span>编辑会议主题</span>');
    expect(editor).toContain("toast.success('会议主题已更新'");
    expect(editor).toContain('updateCurrentRoomTitle');
    expect(editor).toContain('document.title = result.title');
  });

  it('keeps the simplified dialog copy, validation, layout and feedback', () => {
    expect(dialog).toContain('编辑会议主题');
    expect(dialog).toContain('会议主题');
    expect(dialog).toContain('取消');
    expect(dialog).toContain('保存');
    expect(dialog).not.toContain('DialogDescription');
    expect(dialog).not.toContain(
      '修改本次主题；取消或关闭保留原主题，确认后需点击「快速会议」才创建房间。',
    );
    expect(dialog).not.toContain(
      '仅用于本次待创建会议，最多 200 个字符；留空时提示请输入会议主题。',
    );
    expect(dialog).toContain('max-w-[520px]');
    expect(dialog).toContain('gap-[18px]');
    expect(dialog).toContain('p-8');
    expect(dialog).toContain('maxLength={MAX_TITLE_LENGTH}');
    expect(dialog).toContain('const MAX_TITLE_LENGTH = 200');
    expect(dialog).toContain("setError('请输入会议主题')");
    expect(dialog).toContain("setError('会议主题更新失败，请重试')");
    expect(dialog).toContain('text-[#B42318]');
    expect(dialog).toContain('dark:text-[#FCA5A5]');
    expect(dialog).toContain('h-11 w-[88px]');
    expect(dialog).toContain('aria-busy={saving || undefined}');
    expect(dialog).toContain('disabled={saving}');
    expect(dialog).toContain('title === currentTitle.trim()');
    expect(dialog).toContain('保存中…');
    expect(dialog).toContain('hideClose');
    expect(dialog).not.toContain('DialogClose');
    expect(dialog).not.toContain('placeholder');
    expect(uiDialog).toContain('hideClose = false');
    expect(uiDialog).toContain('{!hideClose && (');
    expect(uiDialog).toContain('aria-label="关闭"');
  });

  it('uses the backend contract path, raw room token and {title} payload', () => {
    expect(api).toContain('/api/room/updateTitle');
    expect(api).toContain("method: 'POST'");
    expect(api).toContain('headers: { Authorization: token,');
    expect(api).not.toContain('Bearer');
    expect(api).toContain('JSON.stringify({ title })');
    expect(api).toContain('session.token || getAccessToken()');
  });
});
