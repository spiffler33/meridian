/**
 * App State Management using React Context
 *
 * IndexedDB is the source of truth this renders from. First paint reads the
 * local store and never waits on the network; the GitHub sync runs in the
 * background afterwards and re-renders when it lands.
 */

import { createContext, useContext, useReducer, useEffect, useCallback, useRef, useState } from 'react';
import type {
  AppState,
  AppSettings,
  DailyData,
  TodoItem,
  HabitId,
  MitCategory,
  HabitDefinition,
  TowerItem,
  PackWithCount,
} from '../types';
import { createEmptyDailyData, LEGACY_HABITS } from '../types';

/**
 * What this device's own store has answered.
 *
 *  - `loading` — nothing yet. Nothing below is empty; it is not known;
 *  - `ready`   — it was read;
 *  - `behind`  — it was read before and could not be read this time. What is
 *    here is what it said then;
 *  - `failed`  — it has never been read, so there is nothing here to show.
 */
export type RecordsState = 'loading' | 'ready' | 'behind' | 'failed';

/**
 * Why the list of habits is what it is.
 *
 * An empty list has four different reasons, and they are four different things
 * to say. It used to have one answer for all of them — ten habits nobody had
 * asked for — which came back on a fresh device, after a sync that brought
 * nothing, after a store that could not be read, and after the owner had put
 * every habit away on purpose.
 *
 *  - `loading` / `failed` — see `RecordsState`. Nothing is known about the list;
 *  - `uninitialised` — read, and this journal has never held a habit, nor a
 *    tick for one;
 *  - `empty` — it has, and none is on the list now. Most often a decision: every
 *    one of them was put away;
 *  - `listed` — there are some.
 */
export type HabitList = 'loading' | 'failed' | 'uninitialised' | 'empty' | 'listed';

// Extended state with tower items and packs
interface ExtendedAppState extends AppState {
  /**
   * Every habit anything was ever recorded under, by id: the ones on the list,
   * the ones put away, and the names of the ten the app used to come with. What
   * an old day's ticks are called, whether or not they are on the list now.
   */
  knownHabits: Readonly<Record<HabitId, HabitDefinition>>;
  /** Whether the journal holds any habit at all, put away or not, or a tick for one that was never stored. */
  habitsRecorded: boolean;
  tower: TowerItem[];
  packs: PackWithCount[];
}

const byId = (habits: readonly HabitDefinition[]): Record<HabitId, HabitDefinition> =>
  Object.fromEntries(habits.map(habit => [habit.id, habit]));

// Create initial state with EMPTY habits (will load from the local store)
function createEmptyState(): ExtendedAppState {
  return {
    settings: {
      habits: [], // Start empty - will load from the local store
      yearThemes: [],
      weekStartsOn: 1,
    },
    dailyData: {},
    knownHabits: byId(LEGACY_HABITS),
    habitsRecorded: false,
    tower: [],
    packs: [],
  };
}
import { addDays, getToday } from '../utils/dates';
import {
  toggleCompletion,
  getCompletions,
  getHabits,
  upsertDailyEntry,
  getDailyDataRange,
  getAllYearThemes,
  setYearTheme as setYearThemeInDb,
  getTowerItems,
  createTowerItem,
  updateTowerItem,
  completeTowerItem,
  deleteTowerItem,
  getPacks,
  createPack,
  archivePack,
  createPackSession,
  deletePackSession,
  getProfile,
  updateProfile as updateProfileInStore,
  catchUpCoderRev,
} from '../services/data';
import type { Habit, TowerItemInput, PackInput, PackSessionInput, Profile } from '../services/data';
import { requestPersistence } from '../lib/db';
import { subscribeSession } from '../lib/entities';
import { installSyncTriggers, scheduleFlush, syncDown } from '../lib/sync';

/**
 * What a caller may change on the profile.
 *
 * Its id and creation date are not theirs, and neither is `claude_api_key`:
 * a profile write becomes a journal event, so permitting the key here would
 * type-check a path that carries a live credential into the data repo. The key
 * lives in the IndexedDB `meta` store, which is never journalled.
 */
export type ProfileUpdates = Partial<Omit<Profile, 'id' | 'created_at' | 'claude_api_key'>>;

/**
 * Every day there is, both ways. The records are on this device and already in
 * memory, so there is nothing to save by reading two weeks of them: a day from
 * January used to open blank, as if nothing had been recorded on it.
 */
const FIRST_DAY = '0000-01-01';
const LAST_DAY = '9999-12-31';

/** A stored habit as the views know one. */
function toDefinition(habit: Habit): HabitDefinition {
  return {
    id: habit.id,
    label: habit.label,
    description: habit.description || undefined,
    category: habit.category as HabitDefinition['category'],
    emoji: habit.emoji || undefined,
  };
}

// Action types for the reducer
type Action =
  /** `away` are the ones put away. Left out where only the list itself changed. */
  | { type: 'SET_HABITS'; payload: { listed: HabitDefinition[]; away?: HabitDefinition[]; recorded: boolean } }
  | { type: 'SET_COMPLETIONS'; payload: Record<string, Record<string, boolean>> }
  | { type: 'SET_DAILY_ENTRIES'; payload: Record<string, { focus?: string; reflection?: string; isHoliday?: boolean }> }
  | { type: 'SET_TASKS'; payload: { date: string; category: MitCategory; tasks: TodoItem[] }[] }
  | { type: 'SET_YEAR_THEMES'; payload: { year: number; theme: string }[] }
  | { type: 'TOGGLE_HABIT'; payload: { date: string; habitId: HabitId } }
  /** Every day's note, and nothing else about the days. */
  | { type: 'SET_NOTES'; payload: Record<string, string> }
  | { type: 'SET_HOLIDAY'; payload: { date: string; isHoliday: boolean } }
  | { type: 'UPDATE_SETTINGS'; payload: Partial<AppSettings> }
  | { type: 'SET_YEAR_THEME'; payload: { year: number; theme: string } }
  | { type: 'SET_TOWER_ITEMS'; payload: TowerItem[] }
  | { type: 'ADD_TOWER_ITEM'; payload: TowerItem }
  | { type: 'UPDATE_TOWER_ITEM'; payload: TowerItem }
  | { type: 'DELETE_TOWER_ITEM'; payload: string }
  | { type: 'SET_PACKS'; payload: PackWithCount[] }
  | { type: 'ADD_PACK'; payload: PackWithCount }
  | { type: 'UPDATE_PACK_COUNT'; payload: { id: string; delta: number } }
  | { type: 'DELETE_PACK'; payload: string };

// Reducer function
function appReducer(state: ExtendedAppState, action: Action): ExtendedAppState {
  switch (action.type) {
    case 'SET_HABITS': {
      const { listed, away = [], recorded } = action.payload;
      return {
        ...state,
        settings: {
          ...state.settings,
          habits: listed,
        },
        // Added to, never replaced: a habit taken off the list a moment ago is
        // still what its old days were ticked for.
        knownHabits: { ...state.knownHabits, ...byId(away), ...byId(listed) },
        habitsRecorded: recorded,
      };
    }

    case 'SET_COMPLETIONS': {
      const newDailyData = { ...state.dailyData };
      // A reload REPLACES what was here rather than merging into it. The payload
      // only carries what still exists, so a day whose last tick was removed on
      // another device is not in it at all, and merging kept rendering that tick
      // until the page was reloaded. So every day is cleared first.
      for (const [date, dayData] of Object.entries(newDailyData)) {
        newDailyData[date] = { ...dayData, habits: {} };
      }
      for (const [date, habits] of Object.entries(action.payload)) {
        newDailyData[date] = {
          ...(newDailyData[date] || createEmptyDailyData(date)),
          habits,
        };
      }
      return {
        ...state,
        dailyData: newDailyData,
      };
    }

    case 'SET_DAILY_ENTRIES': {
      const newDailyData = { ...state.dailyData };
      for (const [date, entry] of Object.entries(action.payload)) {
        newDailyData[date] = {
          ...(newDailyData[date] || createEmptyDailyData(date)),
          focus: entry.focus || '',
          reflection: entry.reflection || '',
          isHoliday: entry.isHoliday || false,
        };
      }
      return {
        ...state,
        dailyData: newDailyData,
      };
    }

    case 'SET_TASKS': {
      const newDailyData = { ...state.dailyData };
      // Same replacement rule as SET_COMPLETIONS: a date+category whose last
      // MIT was deleted elsewhere has no entry in the payload at all.
      for (const [date, dayData] of Object.entries(newDailyData)) {
        newDailyData[date] = { ...dayData, mit: createEmptyDailyData(date).mit };
      }
      for (const { date, category, tasks } of action.payload) {
        const dayData = newDailyData[date] || createEmptyDailyData(date);
        newDailyData[date] = {
          ...dayData,
          mit: {
            ...dayData.mit,
            [category]: tasks,
          },
        };
      }
      return {
        ...state,
        dailyData: newDailyData,
      };
    }

    case 'SET_YEAR_THEMES': {
      return {
        ...state,
        settings: {
          ...state.settings,
          yearThemes: action.payload,
        },
      };
    }

    case 'TOGGLE_HABIT': {
      const { date, habitId } = action.payload;
      const dayData = state.dailyData[date] || createEmptyDailyData(date);
      return {
        ...state,
        dailyData: {
          ...state.dailyData,
          [date]: {
            ...dayData,
            habits: {
              ...dayData.habits,
              [habitId]: !dayData.habits[habitId],
            },
          },
        },
      };
    }

    case 'SET_NOTES': {
      const dailyData = { ...state.dailyData };
      for (const date of new Set([...Object.keys(dailyData), ...Object.keys(action.payload)])) {
        const reflection = action.payload[date] ?? '';
        const day = dailyData[date] ?? createEmptyDailyData(date);
        if (day.reflection !== reflection) dailyData[date] = { ...day, reflection };
      }
      return { ...state, dailyData };
    }

    case 'SET_HOLIDAY': {
      const { date, isHoliday } = action.payload;
      const dayData = state.dailyData[date] || createEmptyDailyData(date);
      return {
        ...state,
        dailyData: {
          ...state.dailyData,
          [date]: {
            ...dayData,
            isHoliday,
          },
        },
      };
    }

    case 'UPDATE_SETTINGS': {
      return {
        ...state,
        settings: {
          ...state.settings,
          ...action.payload,
        },
      };
    }

    case 'SET_YEAR_THEME': {
      const { year, theme } = action.payload;
      const existingThemes = state.settings.yearThemes.filter(t => t.year !== year);
      return {
        ...state,
        settings: {
          ...state.settings,
          yearThemes: [...existingThemes, { year, theme }],
        },
      };
    }

    case 'SET_TOWER_ITEMS': {
      return { ...state, tower: action.payload };
    }

    case 'ADD_TOWER_ITEM': {
      // By id, not by append. The list is also re-read whenever the session
      // folds (see the effect below), and that re-read can land BEFORE this
      // dispatch with the new item already in it — appending then draws the
      // item twice until the next reload. One id, one row, whichever arrives
      // first.
      const at = state.tower.findIndex(item => item.id === action.payload.id);
      if (at === -1) return { ...state, tower: [...state.tower, action.payload] };
      const tower = state.tower.slice();
      tower[at] = action.payload;
      return { ...state, tower };
    }

    case 'UPDATE_TOWER_ITEM': {
      return {
        ...state,
        tower: state.tower.map(item =>
          item.id === action.payload.id ? action.payload : item
        ),
      };
    }

    case 'DELETE_TOWER_ITEM': {
      return {
        ...state,
        tower: state.tower.filter(item => item.id !== action.payload),
      };
    }

    case 'SET_PACKS': {
      return { ...state, packs: action.payload };
    }

    case 'ADD_PACK': {
      return { ...state, packs: [action.payload, ...state.packs] };
    }

    case 'UPDATE_PACK_COUNT': {
      return {
        ...state,
        packs: state.packs.map(pack =>
          pack.id === action.payload.id
            ? { ...pack, used: pack.used + action.payload.delta }
            : pack
        ),
      };
    }

    case 'DELETE_PACK': {
      return {
        ...state,
        packs: state.packs.filter(pack => pack.id !== action.payload),
      };
    }

    default:
      return state;
  }
}

// Context type
interface AppContextType {
  state: ExtendedAppState;
  /** What the local store has answered. Everything below is only as true as this. */
  records: RecordsState;
  /** Ask it again. Resolves once it has answered, either way. */
  rereadRecords: () => Promise<void>;
  /** Why `state.settings.habits` is what it is. */
  habitList: HabitList;
  /** What a habit is called, on the list or not. Its own id, when nothing here ever knew it. */
  getHabitLabel: (habitId: HabitId) => string;
  profile: Profile | null;
  updateProfile: (updates: ProfileUpdates) => Promise<void>;
  getDailyData: (date: string) => DailyData;
  toggleHabit: (date: string, habitId: HabitId) => void;
  toggleHoliday: (date: string) => void;
  updateSettings: (settings: Partial<AppSettings>) => void;
  updateHabits: (habits: HabitDefinition[]) => void;
  setYearTheme: (year: number, theme: string) => void;
  getYearTheme: (year: number) => string;
  getHabitCount: (date: string) => number;
  getHabitStreak: (habitId: HabitId, fromDate?: string) => number;
  // Tower methods
  addTowerItem: (input: TowerItemInput) => Promise<void>;
  updateTowerItemById: (id: string, updates: Partial<TowerItemInput>) => Promise<void>;
  completeTowerItemById: (id: string) => Promise<void>;
  deleteTowerItemById: (id: string) => Promise<void>;
  // Packs methods
  addPack: (input: PackInput) => Promise<void>;
  archivePackById: (id: string) => Promise<void>;
  logPackSession: (input: PackSessionInput) => Promise<void>;
  removePackSession: (packId: string, sessionId: string) => Promise<void>;
}

const AppContext = createContext<AppContextType | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [state, dispatch] = useReducer(appReducer, createEmptyState());
  const [records, setRecords] = useState<RecordsState>('loading');
  const [profile, setProfile] = useState<Profile | null>(null);
  const initializedRef = useRef(false);

  /**
   * Read everything the UI needs out of the local store.
   *
   * Every call below is served from IndexedDB, so this never waits on the
   * network. It is safe to repeat: the background sync calls it again once
   * newly fetched events have landed.
   */
  const loadLocalData = useCallback(async () => {
    try {
      const [stored, completions, dailyData] = await Promise.all([
        // The ones put away as well: an old day still has to say what it was.
        getHabits(true),
        getCompletions(FIRST_DAY, LAST_DAY),
        getDailyDataRange(FIRST_DAY, LAST_DAY),
      ]);

      // Nothing stored is nothing listed. What that means is `habitList`'s to say.
      const listed = stored.filter(habit => habit.archived_at === null);
      const away = stored.filter(habit => habit.archived_at !== null);
      dispatch({
        type: 'SET_HABITS',
        payload: {
          listed: listed.map(toDefinition),
          away: away.map(toDefinition),
          recorded: stored.length > 0 || completions.length > 0,
        },
      });

      // Load year themes
      const yearThemes = await getAllYearThemes();
      if (yearThemes.length > 0) {
        dispatch({
          type: 'SET_YEAR_THEMES',
          payload: yearThemes.map(t => ({ year: t.year, theme: t.theme })),
        });
      }

      // Convert completions to date -> habitId -> true map
      const completionMap: Record<string, Record<string, boolean>> = {};
      for (const c of completions) {
        if (!completionMap[c.date]) {
          completionMap[c.date] = {};
        }
        completionMap[c.date][c.habit_id] = true;
      }

      // Unguarded on purpose: clearing every tick on another device has to
      // clear them here too, and that payload is empty.
      dispatch({ type: 'SET_COMPLETIONS', payload: completionMap });

      // Convert daily entries to date -> { focus, reflection, isHoliday } map
      const entriesMap: Record<string, { focus?: string; reflection?: string; isHoliday?: boolean }> = {};
      for (const entry of dailyData.entries) {
        entriesMap[entry.date] = {
          focus: entry.focus || undefined,
          reflection: entry.reflection || undefined,
          isHoliday: entry.is_holiday || false,
        };
      }

      if (Object.keys(entriesMap).length > 0) {
        dispatch({ type: 'SET_DAILY_ENTRIES', payload: entriesMap });
      }

      // Convert tasks to grouped format
      const taskGroups: { date: string; category: MitCategory; tasks: TodoItem[] }[] = [];
      const tasksByDateCategory: Record<string, Record<string, TodoItem[]>> = {};

      for (const task of dailyData.tasks) {
        const date = task.date;
        const category = task.category as MitCategory;
        if (!tasksByDateCategory[date]) {
          tasksByDateCategory[date] = {};
        }
        if (!tasksByDateCategory[date][category]) {
          tasksByDateCategory[date][category] = [];
        }
        tasksByDateCategory[date][category].push({
          id: task.id,
          text: task.text,
          completed: task.completed,
          firstStep: task.first_step || undefined,
        });
      }

      for (const [date, categories] of Object.entries(tasksByDateCategory)) {
        for (const [category, tasks] of Object.entries(categories)) {
          taskGroups.push({ date, category: category as MitCategory, tasks });
        }
      }

      dispatch({ type: 'SET_TASKS', payload: taskGroups });

      // Load tower items, packs and the profile in parallel
      const [towerItems, packs, storedProfile] = await Promise.all([
        getTowerItems(),
        getPacks(),
        getProfile(),
      ]);
      dispatch({ type: 'SET_TOWER_ITEMS', payload: towerItems });
      dispatch({ type: 'SET_PACKS', payload: packs });
      setProfile(storedProfile);
      setRecords('ready');
    } catch (err) {
      if (import.meta.env.DEV) console.error('Failed to load local data:', err);
      // Nothing is put in its place. What was read before stays, and the views
      // say that this was not an answer (`components/Records`).
      setRecords(was => (was === 'ready' || was === 'behind' ? 'behind' : 'failed'));
    }
  }, []);

  // First paint comes from the local store. Everything that touches the
  // network happens strictly after it, so an offline cold open shows data.
  useEffect(() => {
    if (initializedRef.current) return;
    initializedRef.current = true;

    void (async () => {
      await loadLocalData();

      // Ask the browser to keep this origin's storage. Settings queries the
      // live answer itself, so nothing is recorded here.
      try {
        await requestPersistence();
      } catch (err) {
        if (import.meta.env.DEV) console.error('Failed to request storage persistence:', err);
      }

      try {
        const result = await syncDown();
        // Only a pull that actually changed the cache is worth re-reading for.
        if (result !== null && result.fetched > 0) await loadLocalData();
      } catch (err) {
        if (import.meta.env.DEV) console.error('Background sync failed:', err);
      }
    })();
  }, [loadLocalData]);

  /**
   * Bring pulses up to the current `CODER_REV`, from the app shell.
   *
   * Here rather than in `usePulses` because that hook's sweeper aborts when the
   * Pulse view unmounts, so the catch-up only ran while the owner sat on one
   * screen — twenty-seven pulses at a paid call each is about six minutes of
   * doing nothing else. It ran on foreground too, so the owner reopened, saw no
   * change, and was right.
   *
   * Fired and not awaited: nothing renders behind this, and it is bounded and
   * self-marking (`catchUpCoderRev` short-circuits on `codedAtRev`, so a device
   * already current costs one IndexedDB read).
   */
  useEffect(() => {
    const run = () => {
      if (document.visibilityState !== 'visible') return;
      void catchUpCoderRev().then(
        recoded => {
          if (recoded) void loadLocalData();
        },
        () => undefined
      );
    };
    run();
    document.addEventListener('visibilitychange', run);
    return () => document.removeEventListener('visibilitychange', run);
  }, [loadLocalData]);

  // Push and pull triggers. Installed in their own effect, with symmetric
  // teardown, so React's development double-mount leaves them wired.
  useEffect(() => {
    return installSyncTriggers({
      onSynced: () => {
        void loadLocalData();
      },
    });
  }, [loadLocalData]);

  /**
   * Tower's list and the days' notes, kept true when something outside this
   * provider changes them.
   *
   * Until Meridian 2027 every Tower write went through the methods below, each
   * of which dispatches its own result. Now completes — and un-completes — an
   * item from the lake, through the direction service, and a pull can land the
   * same change from the other device. Either way the list held here would go
   * on showing the item as it was until the next full reload. A day's note is
   * written the same way, by `services/dayNote`.
   *
   * Only those two are re-read: they are the slices of this state that another
   * surface writes. The session announces every fold, so a burst (a commit,
   * then the fold after a pull) is coalesced into one read on the next task.
   */
  useEffect(() => {
    let live = true;
    let queued = false;
    const reread = () => {
      queued = false;
      if (!live) return;
      void getTowerItems().then(
        items => {
          if (live) dispatch({ type: 'SET_TOWER_ITEMS', payload: items });
        },
        () => undefined
      );
      void getDailyDataRange(FIRST_DAY, LAST_DAY).then(
        ({ entries }) => {
          if (!live) return;
          dispatch({
            type: 'SET_NOTES',
            payload: Object.fromEntries(entries.map(entry => [entry.date, entry.reflection ?? ''])),
          });
        },
        () => undefined
      );
    };
    const unsubscribe = subscribeSession(() => {
      if (queued) return;
      queued = true;
      window.setTimeout(reread, 0);
    });
    return () => {
      live = false;
      unsubscribe();
    };
  }, []);

  // Any change to rendered state or to the profile may have queued events —
  // including writes made outside this provider. The debounce inside
  // collapses a burst of edits into one push.
  useEffect(() => {
    scheduleFlush();
  }, [state, profile]);

  const habitList: HabitList =
    state.settings.habits.length > 0
      ? 'listed'
      : records === 'loading' || records === 'failed'
        ? records
        : state.habitsRecorded
          ? 'empty'
          : 'uninitialised';

  const getHabitLabel = useCallback(
    (habitId: HabitId): string => state.knownHabits[habitId]?.label || habitId,
    [state.knownHabits]
  );

  // Helper to get daily data (with fallback to empty)
  const getDailyData = useCallback(
    (date: string): DailyData => {
      return state.dailyData[date] || createEmptyDailyData(date);
    },
    [state.dailyData]
  );

  // Count completed habits for a given day
  const getHabitCount = useCallback(
    (date: string): number => {
      const dayData = state.dailyData[date];
      if (!dayData) return 0;
      return Object.values(dayData.habits).filter(Boolean).length;
    },
    [state.dailyData]
  );

  // Get year theme
  const getYearTheme = useCallback(
    (year: number): string => {
      const theme = state.settings.yearThemes.find(t => t.year === year);
      return theme?.theme || '';
    },
    [state.settings.yearThemes]
  );

  // Calculate habit streak (skips holiday days)
  const getHabitStreak = useCallback(
    (habitId: HabitId, fromDate: string = getToday()): number => {
      let streak = 0;
      let currentDate = fromDate;

      const todayData = state.dailyData[currentDate];
      if (!todayData?.habits[habitId]) {
        currentDate = addDays(currentDate, -1);
      }

      while (true) {
        const dayData = state.dailyData[currentDate];

        // Skip holiday days (they don't break or extend streaks)
        if (dayData?.isHoliday) {
          currentDate = addDays(currentDate, -1);
          continue;
        }

        if (dayData?.habits[habitId]) {
          streak++;
          currentDate = addDays(currentDate, -1);
        } else {
          break;
        }
      }

      return streak;
    },
    [state.dailyData]
  );

  // Toggle habit, recorded to the local journal
  const toggleHabit = useCallback(
    async (date: string, habitId: HabitId) => {
      const dayData = state.dailyData[date] || createEmptyDailyData(date);
      const currentValue = dayData.habits[habitId] || false;
      const newValue = !currentValue;

      // Update local state immediately
      dispatch({ type: 'TOGGLE_HABIT', payload: { date, habitId } });

      // Record the change
      try {
        await toggleCompletion(habitId, date, newValue);
      } catch (err) {
        if (import.meta.env.DEV) console.error('Failed to record habit toggle:', err);
        // Revert on error
        dispatch({ type: 'TOGGLE_HABIT', payload: { date, habitId } });
      }
    },
    [state.dailyData]
  );

  // Toggle holiday mode, recorded to the local journal
  const toggleHoliday = useCallback(
    async (date: string) => {
      const dayData = state.dailyData[date] || createEmptyDailyData(date);
      const newValue = !dayData.isHoliday;

      // Update local state immediately
      dispatch({ type: 'SET_HOLIDAY', payload: { date, isHoliday: newValue } });

      try {
        await upsertDailyEntry(date, { isHoliday: newValue });
      } catch (err) {
        if (import.meta.env.DEV) console.error('Failed to save holiday status:', err);
        // Revert on error
        dispatch({ type: 'SET_HOLIDAY', payload: { date, isHoliday: !newValue } });
      }
    },
    [state.dailyData]
  );

  // Set year theme, recorded to the local journal
  const setYearTheme = useCallback(
    async (year: number, theme: string) => {
      // Update local state immediately
      dispatch({ type: 'SET_YEAR_THEME', payload: { year, theme } });

      try {
        await setYearThemeInDb(year, theme);
      } catch (err) {
        if (import.meta.env.DEV) console.error('Failed to save year theme:', err);
      }
    },
    []
  );

  // Update the profile. The store returns the merged singleton, which is what
  // the next read would say, so it is what the UI is given.
  const updateProfileFn = useCallback(async (updates: ProfileUpdates) => {
    try {
      setProfile(await updateProfileInStore(updates));
    } catch (err) {
      if (import.meta.env.DEV) console.error('Failed to update profile:', err);
    }
  }, []);

  // ============================================================================
  // Tower Methods
  // ============================================================================

  /**
   * Rethrows, unlike its siblings here. Tower's capture box hands the owner's
   * text back when the write failed, and it can only do that if it is told —
   * a swallowed error made that fallback unreachable, so a lost sentence read
   * exactly like a saved one.
   */
  const addTowerItemFn = useCallback(
    async (input: TowerItemInput) => {
      try {
        const item = await createTowerItem(input);
        dispatch({ type: 'ADD_TOWER_ITEM', payload: item });
      } catch (err) {
        if (import.meta.env.DEV) console.error('Failed to create tower item:', err);
        throw err;
      }
    },
    []
  );

  const updateTowerItemByIdFn = useCallback(
    async (id: string, updates: Partial<TowerItemInput>) => {
      try {
        const item = await updateTowerItem(id, updates);
        dispatch({ type: 'UPDATE_TOWER_ITEM', payload: item });
      } catch (err) {
        if (import.meta.env.DEV) console.error('Failed to update tower item:', err);
      }
    },
    []
  );

  const completeTowerItemByIdFn = useCallback(
    async (id: string) => {
      try {
        const item = await completeTowerItem(id);
        dispatch({ type: 'UPDATE_TOWER_ITEM', payload: item });
      } catch (err) {
        if (import.meta.env.DEV) console.error('Failed to complete tower item:', err);
      }
    },
    []
  );

  const deleteTowerItemByIdFn = useCallback(
    async (id: string) => {
      // Optimistic update
      dispatch({ type: 'DELETE_TOWER_ITEM', payload: id });

      try {
        await deleteTowerItem(id);
      } catch (err) {
        if (import.meta.env.DEV) console.error('Failed to delete tower item:', err);
        // Reload tower items on error
        const items = await getTowerItems();
        dispatch({ type: 'SET_TOWER_ITEMS', payload: items });
      }
    },
    []
  );

  // ============================================================================
  // Packs Methods
  // ============================================================================

  const addPackFn = useCallback(
    async (input: PackInput) => {
      try {
        const pack = await createPack(input);
        dispatch({ type: 'ADD_PACK', payload: { ...pack, used: 0 } });
      } catch (err) {
        if (import.meta.env.DEV) console.error('Failed to create pack:', err);
      }
    },
    []
  );

  const archivePackByIdFn = useCallback(
    async (id: string) => {
      // Optimistic update
      dispatch({ type: 'DELETE_PACK', payload: id });

      try {
        await archivePack(id);
      } catch (err) {
        if (import.meta.env.DEV) console.error('Failed to archive pack:', err);
        // Reload packs on error
        const packs = await getPacks();
        dispatch({ type: 'SET_PACKS', payload: packs });
      }
    },
    []
  );

  const logPackSessionFn = useCallback(
    async (input: PackSessionInput) => {
      try {
        await createPackSession(input);
        // Optimistic update: increment the used count
        dispatch({ type: 'UPDATE_PACK_COUNT', payload: { id: input.packId, delta: 1 } });
      } catch (err) {
        if (import.meta.env.DEV) console.error('Failed to log pack session:', err);
      }
    },
    []
  );

  const removePackSessionFn = useCallback(
    async (packId: string, sessionId: string) => {
      try {
        await deletePackSession(sessionId);
        // Optimistic update: decrement the used count
        dispatch({ type: 'UPDATE_PACK_COUNT', payload: { id: packId, delta: -1 } });
      } catch (err) {
        if (import.meta.env.DEV) console.error('Failed to delete pack session:', err);
      }
    },
    []
  );

  const value: AppContextType = {
    state,
    records,
    rereadRecords: loadLocalData,
    habitList,
    getHabitLabel,
    profile,
    updateProfile: updateProfileFn,
    getDailyData,
    toggleHabit,
    toggleHoliday,
    updateSettings: settings => dispatch({ type: 'UPDATE_SETTINGS', payload: settings }),
    // Called once a habit has been stored, changed or put away, so there is one on record.
    updateHabits: habits => dispatch({ type: 'SET_HABITS', payload: { listed: habits, recorded: true } }),
    setYearTheme,
    getYearTheme,
    getHabitCount,
    getHabitStreak,
    // Tower
    addTowerItem: addTowerItemFn,
    updateTowerItemById: updateTowerItemByIdFn,
    completeTowerItemById: completeTowerItemByIdFn,
    deleteTowerItemById: deleteTowerItemByIdFn,
    // Packs
    addPack: addPackFn,
    archivePackById: archivePackByIdFn,
    logPackSession: logPackSessionFn,
    removePackSession: removePackSessionFn,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

// Custom hook to use the app context
export function useApp(): AppContextType {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
}
