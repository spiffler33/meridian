/**
 * Life Calendar - Core Type Definitions
 *
 * This file defines the data model for the entire app.
 * All data is stored in IndexedDB and persisted across sessions.
 */

// Unique identifier for habits
export type HabitId = string;

// Categories for organizing habits
export type HabitCategory = 'health' | 'work' | 'family' | 'learning' | 'other';

// Definition of a trackable habit, as the old checklist kept them
export interface HabitDefinition {
  id: HabitId;
  label: string;
  description?: string;
  category: HabitCategory;
  emoji?: string; // Optional emoji for visual flair
}

// A single todo/MIT item
export interface TodoItem {
  id: string;
  text: string;
  completed: boolean;
  firstStep?: string; // Tiny first action to reduce activation energy
}

// MIT categories - the three pillars
export type MitCategory = 'work' | 'self' | 'family';

// Structure for a single day's MITs
export interface MitData {
  work: TodoItem[];
  self: TodoItem[];
  family: TodoItem[];
}

// All data for a single day
export interface DailyData {
  date: string; // YYYY-MM-DD format
  focus?: string; // The ONE thing for today
  mit: MitData;
  habits: Record<HabitId, boolean>;
  reflection: string;
  isHoliday?: boolean; // Rest day - streaks don't break
}

// Year theme (optional motivational framing)
export interface YearTheme {
  year: number;
  theme: string;
}

// App-wide settings
export interface AppSettings {
  habits: HabitDefinition[];
  yearThemes: YearTheme[];
  weekStartsOn: 0 | 1; // 0 = Sunday, 1 = Monday
}

// Complete app state that gets persisted
export interface AppState {
  settings: AppSettings;
  dailyData: Record<string, DailyData>; // Keyed by YYYY-MM-DD
}

/**
 * What the app can show. Which address opens which is `lib/routes`.
 *
 * Five of them are destinations, or the page behind one: `now`, `direction`,
 * `read`, `year`, and Pulse, which is a sheet rather than a page — `pulse` here
 * is its history. `settings` is reached from Direction. `tower` and `habits` are
 * older records: kept, readable, and on no menu.
 */
export type ViewType =
  | 'now'
  | 'direction'
  | 'tower'
  | 'pulse'
  | 'habits'
  | 'year'
  | 'read'
  | 'settings';

// Surfaces inside the Read view. `raw` is a reader rather than a tab: it has
// no place on the rail, but it is a route from day one because citations land
// on it (docs/archive/PLAN_READING_PANE.md, phase 4).
export type ReadSurface = 'brief' | 'tape' | 'chart' | 'canon' | 'essay' | 'library' | 'raw';

// Tower item status
export type TowerStatus = 'active' | 'waiting' | 'someday' | 'done';

// Tower effort estimate
export type TowerEffort = 'quick' | 'medium' | 'deep';

// A single tower item (attention steering)
export interface TowerItem {
  id: string;
  text: string;
  status: TowerStatus;
  waitingOn?: string;
  expectsBy?: string;  // YYYY-MM-DD
  effort?: TowerEffort;
  isEvent: boolean;  // false = action (DO it), true = event (SHOW UP)
  lastTouched: string; // ISO timestamp
  createdAt: string;   // ISO timestamp
  doneAt?: string;     // ISO timestamp
}

// Pack - finite counter with sessions
export interface Pack {
  id: string;
  label: string;
  total: number;
  createdAt: string;
  archivedAt?: string;
}

// Pack Session - a single logged session within a pack
export interface PackSession {
  id: string;
  packId: string;
  date: string;
  note?: string;
  createdAt: string;
}

// Pack with session count (for UI)
export interface PackWithCount extends Pack {
  used: number;
}

/**
 * What the ten habits Meridian used to come with were called.
 *
 * Not a default. Nothing may put these in front of the owner as a list: an
 * empty list is a fresh device or a decision, and neither is a reason to hand
 * somebody ten obligations. They are here because a device whose owner never
 * changed them ticked them without ever storing them, so for those ticks this is
 * the only thing that still knows what they were for. It is read for a name and
 * a kind, and for nothing else.
 */
export const LEGACY_HABITS: readonly HabitDefinition[] = [
  { id: 'smoke-free', label: 'Smoke-free', category: 'health' },
  { id: 'no-salt', label: 'No salt', category: 'health' },
  { id: 'no-bread', label: 'No bread', category: 'health' },
  { id: 'no-sugar', label: 'No sugar', category: 'health' },
  { id: 'protein', label: 'Protein', category: 'health' },
  { id: 'greens', label: 'Greens', category: 'health' },
  { id: 'sleep', label: 'Slept 7+', category: 'health' },
  { id: 'strength', label: 'Strength', category: 'health' },
  { id: 'read', label: 'Read', category: 'learning' },
  { id: 'shipped', label: 'Shipped', category: 'work' },
];

// Create an empty day's data structure
export function createEmptyDailyData(date: string): DailyData {
  return {
    date,
    mit: {
      work: [],
      self: [],
      family: [],
    },
    habits: {},
    reflection: '',
  };
}
