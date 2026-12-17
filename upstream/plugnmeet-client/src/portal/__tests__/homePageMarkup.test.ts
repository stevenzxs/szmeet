import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const homePage = readFileSync(new URL('../pages/HomePage.tsx', import.meta.url), 'utf8');
const portalRail = readFileSync(new URL('../components/PortalRail.tsx', import.meta.url), 'utf8');

describe('Portal home design contract', () => {
  it('does not expose meeting, history, or admin as separate rail links', () => {
    expect(portalRail).not.toContain("label: '会议'");
    expect(portalRail).not.toContain("label: '历史'");
    expect(portalRail).not.toContain("label: '后台'");
    expect(portalRail).toContain('aria-label="切换主题"');
    expect(portalRail).toContain('aria-label="退出登录"');
  });

  it('uses the home artboard heading', () => {
    expect(homePage).toContain('我的会议');
  });

  it('keeps the rail width and height aligned to the home artboard', () => {
    expect(portalRail).toContain('w-[88px]');
    expect(homePage).toContain('<PortalRail className="min-h-screen" />');
  });

  it('points the empty scheduled state at the schedule quick action', () => {
    expect(homePage).toContain('点击快捷操作区“预定会议”创建一场会议');
  });

  it('provides the existing history summary notice action', () => {
    expect(homePage).toContain('查看纪要');
    expect(homePage).toContain('可在会议室“会议纪要”面板查看');
  });
});
