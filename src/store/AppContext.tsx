/**
 * App State Management using React Context
 *
 * IndexedDB is the source of truth this renders from. First paint reads the
 * local store and never waits on the network; the GitHub sync runs in the
 * background afterwards and re-renders when it lands.
 */

import { createContext, useContext, useReducer, useEffect, useCallback, useRef, useState } from 'react';
import type { TowerItem, PackWithCount } from '../types';
import {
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
import type { TowerItemInput, PackInput, PackSessionInput, Profile } from '../services/data';
import { followOwnerZone } from '../services/ownerZone';
import { requestPersistence } from '../lib/db';
import { subscribeSession } from '../lib/entities';
import { installSyncTriggers, scheduleFlush, syncDown } from '../lib/sync';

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

interface AppState {
  tower: TowerItem[];
  packs: PackWithCount[];
}

/**
 * What a caller may change on the profile.
 *
 * Its id and creation date are not theirs, and neither is `claude_api_key`:
 * a profile write becomes a journal event, so permitting the key here would
 * type-check a path that carries a live credential into the data repo. The key
 * lives in the IndexedDB `meta` store, which is never journalled.
 */
export type ProfileUpdates = Partial<Omit<Profile, 'id' | 'created_at' | 'claude_api_key'>>;

// Action types for the reducer
type Action =
  | { type: 'SET_TOWER_ITEMS'; payload: TowerItem[] }
  | { type: 'ADD_TOWER_ITEM'; payload: TowerItem }
  | { type: 'UPDATE_TOWER_ITEM'; payload: TowerItem }
  | { type: 'DELETE_TOWER_ITEM'; payload: string }
  | { type: 'SET_PACKS'; payload: PackWithCount[] }
  | { type: 'ADD_PACK'; payload: PackWithCount }
  | { type: 'UPDATE_PACK_COUNT'; payload: { id: string; delta: number } }
  | { type: 'DELETE_PACK'; payload: string };

// Reducer function
function appReducer(state: AppState, action: Action): AppState {
  switch (action.type) {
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
  state: AppState;
  /** What the local store has answered. Everything below is only as true as this. */
  records: RecordsState;
  /** Ask it again. Resolves once it has answered, either way. */
  rereadRecords: () => Promise<void>;
  profile: Profile | null;
  updateProfile: (updates: ProfileUpdates) => Promise<void>;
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
  const [state, dispatch] = useReducer(appReducer, { tower: [], packs: [] });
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

  // Whose day it is, for everything that asks (`lib/zone`).
  useEffect(() => followOwnerZone(), []);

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
   * Tower's list, kept true when something outside this provider changes it.
   *
   * Until Meridian 2027 every Tower write went through the methods below, each
   * of which dispatches its own result. Now completes — and un-completes — an
   * item from the lake, through the direction service, and a pull can land the
   * same change from the other device. Either way the list held here would go
   * on showing the item as it was until the next full reload.
   *
   * Only Tower is re-read: it is the one slice of this state that another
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
    profile,
    updateProfile: updateProfileFn,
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
