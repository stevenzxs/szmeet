import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const homePage = readFileSync(new URL('../pages/HomePage.tsx', import.meta.url), 'utf8');
const portalRail = readFileSync(new URL('../components/PortalRail.tsx', import.meta.url), 'utf8');
const tooltipUi = readFileSync(new URL('../../components/ui/tooltip.tsx', import.meta.url), 'utf8');

describe('Portal home design contract (meeting-suite-20261219)', () => {
  it('renders a 72px icon-only rail with no middle nav group (UI-20261224-03)', () => {
    expect(portalRail).toContain('w-[72px]');
    expect(portalRail).not.toContain('RAIL_ITEMS');
    expect(portalRail).not.toContain("label: '会议'");
    expect(portalRail).not.toContain("label: '历史'");
    expect(portalRail).not.toContain("label: '纪要'");
    expect(portalRail).not.toContain('<TooltipContent side="right">{item.label}</TooltipContent>');
    expect(tooltipUi).toContain('z-[99999]');
  });

  it('keeps an icon-only theme toggle and confirmed logout at the rail bottom', () => {
    expect(portalRail).toContain('<ThemeToggle iconOnly');
    expect(portalRail).toContain('aria-label="退出登录"');
    expect(portalRail).not.toContain('<span>登出</span>');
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

  it('opens the minutes detail dialog from history cards', () => {
    expect(homePage).toContain('查看纪要');
    expect(homePage).toContain('MinutesDetailDialog');
    expect(homePage).toContain('setMinutesTarget(h)');
  });
});
