import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type Theme = 'system' | 'light' | 'dark';

interface Preferences {
  theme: Theme;
  /** The organization opened last. It may no longer be valid: AppShell checks it. */
  organizationId: string | null;
}

export const usePreferences = create<Preferences>()(
  persist((): Preferences => ({ theme: 'system', organizationId: null }), { name: 'preferences' }),
);

const systemDark = matchMedia('(prefers-color-scheme: dark)');

export function applyTheme() {
  const { theme } = usePreferences.getState();
  const dark = theme === 'dark' || (theme === 'system' && systemDark.matches);
  document.documentElement.classList.toggle('dark', dark);
}

export function followTheme() {
  applyTheme();
  usePreferences.subscribe(applyTheme);
  systemDark.addEventListener('change', applyTheme);
}
