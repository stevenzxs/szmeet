export type AdminView = 'table' | 'cards';
export type AdminViewSection = 'users' | 'scheduled' | 'permissions' | 'menus' | 'history';

const STORAGE_PREFIX = 'pnm.admin-view.v1.';

const preferenceKey = (section: AdminViewSection) => `${STORAGE_PREFIX}${section}`;

export const getDefaultAdminView = (matchesNarrow: boolean): AdminView =>
  matchesNarrow ? 'cards' : 'table';

export const readAdminViewPreference = (
  section: AdminViewSection,
  storage: Storage,
): AdminView | null => {
  try {
    const value = storage.getItem(preferenceKey(section));
    return value === 'table' || value === 'cards' ? value : null;
  } catch {
    return null;
  }
};

export const writeAdminViewPreference = (
  section: AdminViewSection,
  view: AdminView,
  storage: Storage,
): void => {
  try {
    storage.setItem(preferenceKey(section), view);
  } catch {
    // Storage may be unavailable in private browsing or restricted contexts.
  }
};
