import { describe, expect, it } from 'vitest';

import {
  resolveSpokenLang,
  shouldAutoStartUserSession,
  userSessionAutoStartState,
} from '../userSessionAutoStart';

describe('shouldAutoStartUserSession', () => {
  it('auto-starts for an allowed user with an inactive session', () => {
    expect(
      shouldAutoStartUserSession({
        isEnabled: true,
        isAllowedUser: true,
        isSessionActive: false,
        userStopped: false,
      }),
    ).toBe(true);
  });

  it('never auto-starts users without speech permission', () => {
    expect(
      shouldAutoStartUserSession({
        isEnabled: true,
        isAllowedUser: false,
        isSessionActive: false,
        userStopped: false,
      }),
    ).toBe(false);
  });

  it('does not auto-start when the room-level service is disabled', () => {
    expect(
      shouldAutoStartUserSession({
        isEnabled: false,
        isAllowedUser: true,
        isSessionActive: false,
        userStopped: false,
      }),
    ).toBe(false);
  });

  it('does not auto-start when the session is already active', () => {
    expect(
      shouldAutoStartUserSession({
        isEnabled: true,
        isAllowedUser: true,
        isSessionActive: true,
        userStopped: false,
      }),
    ).toBe(false);
  });

  it('respects an explicit user stop for the rest of the enable cycle', () => {
    expect(
      shouldAutoStartUserSession({
        isEnabled: true,
        isAllowedUser: true,
        isSessionActive: false,
        userStopped: true,
      }),
    ).toBe(false);
  });
});

describe('resolveSpokenLang', () => {
  it('prefers the user-selected / last used language', () => {
    expect(resolveSpokenLang('en', ['zh', 'en'])).toBe('en');
  });

  it('falls back to the first allowed spoken language', () => {
    expect(resolveSpokenLang('', ['zh', 'en'])).toBe('zh');
    expect(resolveSpokenLang(undefined, ['zh'])).toBe('zh');
  });

  it('never returns an empty spoken language when any allowed language exists', () => {
    expect(resolveSpokenLang('   ', ['zh'])).toBe('zh');
    expect(resolveSpokenLang('', [])).toBe('');
  });
});

describe('userSessionAutoStartState', () => {
  it('is reset per enable cycle by the translation-transcription component', () => {
    // default state must allow the very first auto start
    expect(userSessionAutoStartState.userStopped).toBe(false);
  });
});
