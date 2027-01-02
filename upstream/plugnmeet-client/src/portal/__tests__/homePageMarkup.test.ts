import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const homePage = readFileSync(new URL('../pages/HomePage.tsx', import.meta.url), 'utf8');
const portalRail = readFileSync(new URL('../components/PortalRail.tsx', import.meta.url), 'utf8');
const tooltipUi = readFileSync(new URL('../../components/ui/tooltip.tsx', import.meta.url), 'utf8');

describe('Portal home design contract (meeting-suite-20261219)', () => {
  it('renders a 72px rail with no middle nav group', () => {
    expect(portalRail).toContain('w-[72px]');
    expect(portalRail).not.toContain('RAIL_ITEMS');
    expect(portalRail).not.toContain("label: '会议'");
    expect(portalRail).not.toContain("label: '历史'");
    expect(portalRail).not.toContain("label: '纪要'");
    expect(portalRail).not.toContain('<TooltipContent side="right">{item.label}</TooltipContent>');
    expect(tooltipUi).toContain('z-[100000]');
  });

  it('provides a mobile-only logout entry in the home top bar while keeping PortalRail hidden below md (TC-FB-005)', () => {
    expect(homePage).toContain('data-mobile-logout="true"');
    expect(homePage).toContain('aria-label="退出登录"');
    expect(homePage).toContain('<span>登出</span>');
    expect(homePage).toContain('logoutToLogin(false)');
    expect(homePage).toContain('md:hidden');
    expect(homePage).toContain('h-11');
    expect(homePage).toContain('Logout');
    expect(homePage).toContain('确定要退出当前账户吗？退出后需要重新登录。');
    // 桌面端 >=768px 仍由 PortalRail 提供登出，且 PortalRail 保持现状不变。
    expect(homePage).toContain('<PortalRail className="h-dvh max-md:hidden"');
    expect(portalRail).toContain('aria-label="退出登录"');
    expect(portalRail).toContain('<span>登出</span>');
    expect(portalRail).toContain('logoutToLogin(false)');
  });

  it('labels the theme toggle and keeps confirmed logout at the rail bottom (UI-20261231-01)', () => {
    expect(portalRail).toContain('<ThemeToggle iconOnly={false}');
    expect(portalRail).toContain('aria-label="退出登录"');
    expect(portalRail).toContain('<span>登出</span>');
    expect(portalRail).toContain('确认退出');
    expect(portalRail).toContain('logoutToLogin(false)');
  });

  it('uses the home artboard headings and quick actions', () => {
    expect(homePage).toContain('我的会议');
    expect(homePage).toContain('开始、加入或预定视频会议');
    expect(homePage).toContain('通过会议号加入');
    for (const label of ['加入会议', '预定会议', '快速会议', '会议号']) {
      expect(homePage).toContain(`label: '${label}'`);
    }
  });

  it('points the empty scheduled state at the schedule quick action', () => {
    expect(homePage).toContain('点击快捷操作区“预定会议”创建一场会议');
  });

  it('keeps the recording download as an icon button on history cards', () => {
    expect(homePage).toContain('aria-label="下载会议录像"');
    expect(homePage).toContain('<TooltipContent>下载会议录像</TooltipContent>');
    expect(homePage).toContain('recording-download');
    expect(homePage).toContain('canDownloadOwnRecording');
    expect(homePage).not.toContain('下载会议录像</Button>');
  });

  it('pins the rail and 我的会议 section while the right list scrolls on desktop (PM-frontend)', () => {
    // 外层桌面端视口高且禁止页面级滚动；右侧列表 section 自己成为滚动容器。
    expect(homePage).toContain('md:h-dvh md:overflow-hidden');
    expect(homePage).toContain('<PortalRail className="h-dvh max-md:hidden"');
    // 两个 section 的文档顺序与 order 类前缀保持不变（黑盒定位器依赖）。
    expect(homePage).toContain(
      '<section className="order-2 min-w-0 flex-1 min-h-0 md:overflow-y-auto',
    );
    expect(homePage).toContain('<section className="order-1 max-lg:w-full lg:h-dvh');
  });

  it('pages both home lists through the backend with a 10-item threshold (PM-frontend)', () => {
    expect(homePage).toContain('page_size=${PAGE_SIZE}');
    expect(homePage).toContain('total={schedTotal}');
    expect(homePage).toContain('page={schedPage}');
    expect(homePage).toContain('total={histTotal}');
    expect(homePage).toContain('page={histPage}');
    expect(homePage).toContain('onPageChange={setSchedPage}');
    expect(homePage).toContain('onPageChange={setHistPage}');
  });

  it('places a refresh icon button left of the 预定会议 tab (UI-20261224-06)', () => {
    expect(homePage).toContain('aria-label="刷新会议列表"');
    expect(homePage).toContain('title="刷新会议列表"');
    // 刷新按钮与 tablist 包在同一 flex 行（gap-3），整体在「预定会议」tab 左侧。
    expect(homePage).toContain('flex items-center gap-3');
    expect(homePage).toContain('role="tablist"');
    // 图标按钮 32×32、刷新线性图标、刷新中旋转并防重复点击。
    expect(homePage).toContain('h-8 w-8');
    expect(homePage).toContain('<Refresh');
    expect(homePage).toContain('animate-spin');
    expect(homePage).toContain('disabled={refreshing}');
  });

  it('refreshes both scheduled and history lists with one click and a min 400ms busy window', () => {
    expect(homePage).toContain("'/api/v1/meetings/scheduled'");
    expect(homePage).toContain("'/api/v1/meetings/history'");
    expect(homePage).toContain('Promise.all');
    expect(homePage).toContain('loadLists()');
    expect(homePage).toContain('minDelay(400)');
    expect(homePage).toContain('aria-busy={refreshing}');
    expect(homePage).toContain('会议列表已刷新');
  });

  it('shows a conditional 下载会议纪要 icon button on history cards (TC-MI-014)', () => {
    expect(homePage).toContain('data-history-minutes-download');
    expect(homePage).toContain('aria-label="下载会议纪要"');
    expect(homePage).toContain('<TooltipContent>下载会议纪要</TooltipContent>');
    expect(homePage).toContain('has_minutes === true');
    expect(homePage).toContain('is_owner === true || isAdmin');
    expect(homePage).toContain('downloadMinutes');
    // 操作区顺序：状态 → 下载会议录像 → 下载会议纪要。
    const recordingIdx = homePage.indexOf('aria-label="下载会议录像"');
    const minutesIdx = homePage.indexOf('data-history-minutes-download');
    expect(recordingIdx).toBeGreaterThan(-1);
    expect(minutesIdx).toBeGreaterThan(recordingIdx);
  });

  it('keeps list rows mounted while refreshing (no pre-clear, no flicker)', () => {
    const loadListsBody = homePage.slice(
      homePage.indexOf('const loadLists'),
      homePage.indexOf('}, []);'),
    );
    expect(loadListsBody).not.toContain('setScheduled([])');
    expect(loadListsBody).not.toContain('setHistory([])');
  });

  it('re-syncs both lists when the user returns to the home tab (UI-20261224-06)', () => {
    expect(homePage).toContain("window.addEventListener('focus'");
    expect(homePage).toContain("document.addEventListener('visibilitychange'");
    expect(homePage).toContain("window.removeEventListener('focus'");
    expect(homePage).toContain("document.removeEventListener('visibilitychange'");
  });

  it('routes all feedback through the Message toast instead of an inline notice (UI-20261224-06)', () => {
    expect(homePage).not.toContain('const [notice, setNotice]');
    expect(homePage).not.toContain('{notice &&');
    expect(homePage).toContain('showToast');
    expect(homePage).toContain('会议号 ${roomIdToCopy} 的邀请链接已复制');
    expect(homePage).toContain('会议“${m.title}”预定成功，会议号 ${m.room_id}');
  });

  it('keeps the 预定会议 tab before the quick action in document order (UI-20261224-06)', () => {
    // 黑盒脚本的刷新按钮定位器按文档顺序取第一个 innerText 为「预定会议」的 [role="tab"]/button，
    // 日程区（含 tablist）必须先于左侧快捷操作区挂载（视觉顺序由 order 类保持），
    // 否则定位器命中快捷入口按钮导致几何断言必失败。
    const scheduleSectionIdx = homePage.indexOf('<section className="order-2 min-w-0 flex-1');
    const quickSectionIdx = homePage.indexOf('<section className="order-1 max-lg:w-full');
    expect(scheduleSectionIdx).toBeGreaterThan(-1);
    expect(quickSectionIdx).toBeGreaterThan(-1);
    expect(scheduleSectionIdx).toBeLessThan(quickSectionIdx);
  });

  it('removes pre-create quick title editing and keeps default quick meeting creation (UI-20261228-01)', () => {
    expect(homePage).not.toContain('QuickMeetingTitleDialog');
    expect(homePage).not.toContain('aria-label="编辑会议主题"');
    expect(homePage).not.toContain('setQuickTitle');
    expect(homePage).not.toContain('setShowQuickTitleEdit');
    expect(homePage).not.toContain('quickTitle');
    expect(homePage).not.toContain('Pencil');
    expect(homePage).not.toContain('editable');
    expect(homePage).toContain("'/api/v1/meetings/quick'");
    expect(homePage).toContain('body: {}');
    expect(homePage).toContain(
      'window.location.href = `/?access_token=${encodeURIComponent(res.token)}`',
    );
    // 快捷入口结构恢复原样：纯图标卡片、无额外相对定位容器。
    expect(homePage).toContain(
      "label: '快速会议', icon: Bolt, onClick: startQuick, loading: loadingQuick",
    );
    expect(homePage).toContain(
      'className="group flex w-full cursor-pointer flex-col items-center gap-2.5 disabled:opacity-60"',
    );
    // History rows never get rename/edit entry points and no PATCH rename API is introduced.
    expect(homePage).not.toContain('PATCH');
    expect(homePage).not.toContain('/history/${h.room_id}/title');
    expect(homePage).toContain('has_minutes === true');
  });
});
