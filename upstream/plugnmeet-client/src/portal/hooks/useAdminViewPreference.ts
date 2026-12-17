import { useCallback, useEffect, useState } from 'react';
import {
  AdminView,
  AdminViewSection,
  getDefaultAdminView,
  readAdminViewPreference,
  writeAdminViewPreference,
} from '../viewPreference';

const NARROW_QUERY = '(max-width: 767px)';

const matchesNarrowViewport = () =>
  typeof window !== 'undefined' && (window.matchMedia?.(NARROW_QUERY).matches ?? false);

export const useAdminViewPreference = (section: AdminViewSection) => {
  const [view, setViewState] = useState<AdminView>(() => {
    if (typeof window === 'undefined') return 'table';
    try {
      return (
        readAdminViewPreference(section, window.localStorage) ??
        getDefaultAdminView(matchesNarrowViewport())
      );
    } catch {
      return getDefaultAdminView(matchesNarrowViewport());
    }
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const media = window.matchMedia?.(NARROW_QUERY);
    if (!media) return;

    const updateDefault = (event: MediaQueryListEvent | MediaQueryList) => {
      let hasPreference = false;
      try {
        hasPreference = readAdminViewPreference(section, window.localStorage) !== null;
      } catch {
        // Treat inaccessible storage as an unset preference.
      }
      if (!hasPreference) {
        setViewState(getDefaultAdminView(event.matches));
      }
    };

    media.addEventListener?.('change', updateDefault);
    return () => media.removeEventListener?.('change', updateDefault);
  }, [section]);

  const setView = useCallback(
    (nextView: AdminView) => {
      setViewState(nextView);
      if (typeof window !== 'undefined') {
        try {
          writeAdminViewPreference(section, nextView, window.localStorage);
        } catch {
          // Keep the in-memory choice even if local storage is restricted.
        }
      }
    },
    [section],
  );

  return { view, setView };
};
