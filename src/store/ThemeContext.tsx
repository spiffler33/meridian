/**
 * Theme.
 *
 * Lakeside daylight is the default (docs/meridian-2027/PLAN.md §2). Now itself
 * is always daylight — the painting has one weather — so this preference only
 * decides what the views that existed before it wear: the Lakeside paper and
 * ink, or the earlier day and night palettes, which stay available to a device
 * whose owner deliberately chose one.
 *
 * The preference is stored; the *resolved* value is what reaches the document.
 * `auto` is resolved here rather than in CSS so that each palette is written
 * exactly once in index.css — a media query would need a second copy of the
 * night block, and two copies drift.
 */

import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { getMeta, setMeta } from '../lib/db';

/** What the owner chose. `auto` follows the OS between lakeside and night. */
export type ThemePreference = 'lakeside' | 'day' | 'night' | 'auto';

/** What the document is actually wearing. */
type Resolved = 'lakeside' | 'day' | 'night';

export const THEMES: { name: ThemePreference; label: string }[] = [
  { name: 'lakeside', label: 'lakeside' },
  { name: 'day', label: 'day' },
  { name: 'night', label: 'night' },
  { name: 'auto', label: 'system' },
];

const NAMES = THEMES.map(t => t.name);

/**
 * Devices carry a theme chosen before this existed. A stored value is mapped
 * rather than discarded — the three dark palettes land on night, the two light
 * ones on day — so nobody re-picks a theme because the names changed.
 *
 * `system` is the exception, and deliberately. It was what every device stored
 * when its owner had never chosen anything, so it is not evidence of a choice,
 * and a device holding it gets the new default like a device holding nothing.
 * Following the OS is still offered — it is stored as `auto` from here on, a
 * value only an actual tap can write. `night` and `day` were only ever written
 * by a tap, so they are intentional and they stay.
 */
const LEGACY: Record<string, ThemePreference> = {
  dark: 'night',
  matrix: 'night',
  midnight: 'night',
  paper: 'day',
  mono: 'day',
  system: 'lakeside',
};

export const DEFAULT_THEME: ThemePreference = 'lakeside';

export function readPreference(value: unknown): ThemePreference {
  if (typeof value !== 'string') return DEFAULT_THEME;
  if ((NAMES as string[]).includes(value)) return value as ThemePreference;
  return LEGACY[value] ?? DEFAULT_THEME;
}

function prefersDark(): boolean {
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
}

/**
 * The installed app's status bar reads `theme-color`. index.html declares the
 * painting's sky, which is right for a launch into Now; the resolved palette
 * overwrites it for every other view — the literals are the measured
 * backgrounds of the three blocks in index.css. The app shell repaints the sky
 * whenever Now is what is showing (see `paintStatusBar` callers).
 */
const BAR: Record<Resolved, string> = { lakeside: '#fffaf0', night: '#0d0b08', day: '#f6f3ec' };

/** The top of the painting under its daylight veil. Matches `--lk-sky`. */
export const SKY_BAR = '#9dd7f4';

export function paintStatusBar(color: string): void {
  for (const tag of document.querySelectorAll('meta[name="theme-color"]')) {
    tag.setAttribute('content', color);
    tag.removeAttribute('media');
  }
}

function resolve(theme: ThemePreference): Resolved {
  if (theme === 'auto') return prefersDark() ? 'night' : 'lakeside';
  return theme;
}

/** The status-bar colour the current palette calls for on a view that is not Now. */
export function barColorFor(theme: ThemePreference): string {
  return BAR[resolve(theme)];
}

interface ThemeContextType {
  theme: ThemePreference;
  setTheme: (theme: ThemePreference) => void;
}

const ThemeContext = createContext<ThemeContextType | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  // Null until the stored preference has been read. The store is asynchronous,
  // so rendering before the answer arrives would paint one palette and then
  // swap it. Behind this gate index.css paints its two-property holding colour,
  // which follows the OS — the best guess available before the answer lands.
  const [theme, setThemeState] = useState<ThemePreference | null>(null);

  useEffect(() => {
    let live = true;
    const settle = (value: unknown) => {
      if (live) setThemeState(readPreference(value));
    };
    // A store that cannot be read is not a reason to show nothing at all.
    getMeta<unknown>('theme').then(settle, () => settle(null));
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (theme === null) return;

    const apply = (resolved: Resolved) => {
      document.documentElement.setAttribute('data-theme', resolved);
      // Now owns the status bar while it is showing; the shell repaints the
      // sky there, and this must not paint the paper over it.
      if (document.documentElement.getAttribute('data-surface') !== 'now') {
        paintStatusBar(BAR[resolved]);
      }
    };

    apply(resolve(theme));

    // The applied theme is what matters; failing to remember it for next time
    // is not worth interrupting the owner over.
    void setMeta('theme', theme).catch(() => undefined);

    if (theme !== 'auto') return;
    // Only `auto` listens: an explicit choice must not move when the OS does.
    const query = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!query) return;
    const onChange = (e: MediaQueryListEvent) => apply(e.matches ? 'night' : 'lakeside');
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, [theme]);

  const setTheme = useCallback((next: ThemePreference) => setThemeState(next), []);

  if (theme === null) return null;

  return <ThemeContext.Provider value={{ theme, setTheme }}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextType {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
}
