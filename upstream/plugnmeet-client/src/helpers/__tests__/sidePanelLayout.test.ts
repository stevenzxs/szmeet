import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_DIMENSIONS, APP_LAYOUT_CLASSES } from '../dimensions';

const mainArea = readFileSync(
  new URL('../../components/main-area/index.tsx', import.meta.url),
  'utf8',
);
const resizeHook = readFileSync(
  new URL('../../components/main-area/hooks/useSidePanelResize.ts', import.meta.url),
  'utf8',
);
const toolbarButton = readFileSync(
  new URL('../../components/footer/toolbarButton.tsx', import.meta.url),
  'utf8',
);
const footer = readFileSync(new URL('../../components/footer/index.tsx', import.meta.url), 'utf8');
const micIcon = readFileSync(
  new URL('../../components/footer/icons/microphone.tsx', import.meta.url),
  'utf8',
);
const webcamIcon = readFileSync(
  new URL('../../components/footer/icons/webcam.tsx', import.meta.url),
  'utf8',
);
const minutesPanel = readFileSync(
  new URL('../../components/insights-ai/minutesPanel.tsx', import.meta.url),
  'utf8',
);
const meetingSummaryDownload = readFileSync(
  new URL('../../components/main-area/hooks/useMeetingSummaryDownload.ts', import.meta.url),
  'utf8',
);
const meetingMinutesButton = readFileSync(
  new URL('../../components/footer/icons/meetingMinutes.tsx', import.meta.url),
  'utf8',
);

describe('meeting room drawer widths & control bar contract', () => {
  it('uses 330px default drawers and a 450px minutes drawer within 280-480px resize bounds', () => {
    expect(APP_DIMENSIONS.sidePanel).toMatchObject({
      minWidth: 280,
      maxWidth: 480,
      defaultWidth: 330,
      minutesWidth: 450,
    });
    expect(APP_LAYOUT_CLASSES.sidePanel.leftWidth).toContain('--left-panel-width,330px');
    expect(APP_LAYOUT_CLASSES.sidePanel.rightWidth).toContain('--right-panel-width,330px');
    expect(APP_LAYOUT_CLASSES.middleAreaOpen).toContain('md:pe-[var(--right-panel-width,330px)]');
    expect(APP_LAYOUT_CLASSES.middleAreaLeftOpen).toContain(
      'md:ps-[var(--left-panel-width,330px)]',
    );
    expect(APP_LAYOUT_CLASSES.activeSpeakersOpen).toContain('var(--right-panel-width,330px)');
    expect(APP_LAYOUT_CLASSES.activeSpeakersLeftOpen).toContain('var(--left-panel-width,330px)');
  });

  it('wires independent CSS vars and storage keys per docked panel in MainArea', () => {
    expect(mainArea).toContain('isActive={minutesOpen}');
    expect(mainArea).toContain("isActive={activeSidePanel === 'POLLS'}");
    expect(mainArea).toContain('APP_LAYOUT_CLASSES.sidePanel.minutesWidth');
    expect(mainArea).toContain("cssVar: '--minutes-panel-width'");
    expect(mainArea).toContain("cssVar: '--utility-panel-width'");
    expect(mainArea).toContain("cssVar: '--chat-panel-width'");
    expect(mainArea).toContain("'pnm-sidePanel-width:right:minutes'");
    expect(mainArea).toContain("'pnm-sidePanel-width:left'");
    expect(resizeHook).toContain('el.style.setProperty(cssVar');
  });

  it('keeps the 108px control bar with >=12px labels and theme toggle in the 64px header', () => {
    expect(APP_LAYOUT_CLASSES.footerHeight).toBe('h-[108px]');
    expect(APP_LAYOUT_CLASSES.headerHeight).toContain('h-16');
    expect(toolbarButton).toContain('text-xs');
    expect(toolbarButton).not.toContain('text-[11px]');
    expect(micIcon).toContain('{currentRoom && (');
    expect(webcamIcon).toContain('{currentRoom && (');
    expect(footer).toContain('<MeetingMinutesButton key={key} />');
  });

  it('keeps the minutes drawer open alongside other tools and removes its sticky card and close X', () => {
    expect(mainArea).not.toContain("activeSidePanel === 'MINUTES'");
    expect(mainArea).toContain('const bothRightPanelsOpen = minutesOpen && anyRightPanelActive');
    expect(mainArea).toContain('const allDocksOpen = bothRightPanelsOpen && anyLeftPanelActive');
    expect(mainArea).toContain('max-md:pb-[calc(2*var(--mobile-dock-height))]!');
    expect(mainArea).toContain('max-md:pb-[calc(3*var(--mobile-dock-height))]!');
    expect(meetingMinutesButton).toContain('minutesOpen');
    expect(meetingMinutesButton).toContain('toggleMinutesPanel');
    expect(minutesPanel).not.toContain('data-minutes-document-card');
    expect(minutesPanel).not.toContain('关闭会议纪要');
    expect(minutesPanel).toContain('data-minutes-header-download');
    expect(minutesPanel).toContain('state.session.currentUser?.metadata?.isAdmin === true');
    expect(minutesPanel).toContain('{canDownloadMinutes && (');
    expect(meetingSummaryDownload).toContain(
      'store.getState().session.currentUser?.metadata?.isAdmin !== true',
    );
    expect(minutesPanel).toContain(
      'className="flex h-12 shrink-0 items-center justify-between gap-2',
    );
    expect(minutesPanel).toContain('正在生成会议总结…');
    expect(minutesPanel).toContain('disabled={summaryDownload.pending}');
  });
});
