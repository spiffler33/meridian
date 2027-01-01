/**
 * The live gateway: the Direction screen's one door onto the real app.
 *
 * `views/direction/gateway.ts` says what the screen needs, in domain types;
 * this is that, against the journal, the device profile, the projection and
 * the calendar mirror. The screen imports none of them — which is why the same
 * screen runs unchanged against the in-memory fake in its tests.
 *
 * Everything here is local. `load` reads IndexedDB and computes; no method
 * waits on the network, and the only thing that ever leaves the device is what
 * the owner explicitly shares through the platform's own share sheet.
 */

import { explain, localDay, minuteOfDay, isoWeekday, presentNow, project } from '../direction';
import { AREAS } from '../direction/types';
import type { Area, Goal, LightState, ProjectionInput, Scope } from '../direction/types';
import { readMergedHabitCompletions, subscribeSession } from '../lib/entities';
import type { Habit } from '../lib/entities';
import { scheduleFlush } from '../lib/sync';
import { LIGHT_STATE_WORDS } from '../now/viewModel';
import { LEGACY_HABITS } from '../types';
import type {
  ContextDraft,
  DirectionGateway,
  DirectionSnapshot,
  GoalDraft,
  ImportPlace,
  ImportPreview,
  MorningState,
  ReportInput,
  ShareOutcome,
} from '../views/direction/gateway';
import {
  addAreaReport,
  affirmContext,
  endContext,
  getAreaReports,
  getProfile,
  moveContext,
  moveGoal,
  readDeviceTier,
  morningReportId,
  removeAreaReport,
  removeContext,
  removeGoal,
  reviveContext,
  saveContext,
  saveGoal,
  savePreferences,
} from './direction';
import { getHabits } from './data';
import type { PreferencesPatch } from './direction';
import { buildProjectionInput } from './directionInput';
import type { CalendarSnapshot } from './directionInput';
import type { ManualExchange } from './exchangeBridge';
import {
  applySettings,
  exportSettings,
  getLastImport,
  parseSettingsFile,
  previewSettings,
  settingsHold,
  undoLastImport,
} from './settingsImport';
import type { SettingsChange, SettingsFile } from './settingsImport';

export interface LiveGatewayDeps {
  /**
   * The assistant exchange, when this build has one wired. Absent, the screen
   * says so in one sentence and offers no dead buttons.
   *
   * A factory, because the exchange reads the same facts the screen does: it
   * is handed the gateway's own reader, calendar included, and so can never
   * summarise a different day from the one on screen.
   */
  exchange?: (ports: { input: () => Promise<ProjectionInput> }) => ManualExchange;
}

/**
 * The habits of the old checklist that were ever ticked, by name. Several of
 * the ones the app came with were ticked and never stored, and those are still
 * called what they were called.
 */
function oldHabitsOf(stored: readonly Habit[]): { id: string; label: string }[] {
  const ticked = new Set(readMergedHabitCompletions().map(completion => completion.habit_id));
  const names = new Map([...LEGACY_HABITS, ...stored].map(({ id, label }) => [id, label]));
  return [...names].filter(([id]) => ticked.has(id)).map(([id, label]) => ({ id, label }));
}

/** What a goal counts, with these old habits in place of the ones it had. Whatever else it counts is kept. */
async function countsWith(goalId: string | undefined, habits: string[]): Promise<Goal['counts'] | null> {
  const { goals } = await getProfile();
  const counts = { ...goals.find(goal => goal.id === goalId)?.counts };
  delete counts.habits;
  if (habits.length > 0) counts.habits = habits;
  return Object.keys(counts).length === 0 ? null : counts;
}

/** How many previews are remembered. A token older than that no longer names anything. */
const KEPT_PREVIEWS = 4;

export interface LiveGateway {
  gateway: DirectionGateway;
  /**
   * Hand over the calendar mirror as the app shell holds it. The shell calls
   * this whenever the mirror or its freshness changes; the screen is told, and
   * re-reads.
   */
  setCalendar: (calendar: CalendarSnapshot) => void;
}

/** Until the shell has said otherwise: no mirror, and nothing known about one. */
const NO_CALENDAR: CalendarSnapshot = { mirror: null, loaded: false, configured: false, error: null, stale: false };

const isBlocked = (change: SettingsChange): boolean => change.blocked !== undefined;

/** One place's rows, with what it cannot take told apart from what it would do. */
function placeOf(planned: readonly SettingsChange[]): ImportPlace {
  const changes = planned.filter(change => !isBlocked(change));
  const goals = changes.filter(isGoal);
  const added = goals.filter(change => change.before === null).length;
  return {
    changes: changes.map(({ label, before, after }) => ({ path: label, before, after })),
    keptInJournal: planned.filter(isBlocked).map(change => change.label),
    goals: { added, changed: goals.length - added, kept: planned.filter(change => isBlocked(change) && isGoal(change)).length },
  };
}

const isGoal = ({ path }: SettingsChange): boolean => path.startsWith('goals.');

export function createLiveGateway(deps: LiveGatewayDeps = {}): LiveGateway {
  let calendar: CalendarSnapshot = NO_CALENDAR;
  const exchange = deps.exchange?.({ input: () => buildProjectionInput({ nowMs: Date.now(), calendar }) });
  const listeners = new Set<() => void>();
  const tell = () => {
    for (const listener of Array.from(listeners)) listener();
  };

  // A device-only write changes nothing in the journal, so the session has
  // nothing to announce. Every write here tells the screen itself.
  const wrote = () => {
    scheduleFlush();
    tell();
  };

  /**
   * Preferences live wherever the owner already keeps them. If this device
   * holds a device-only profile — a private import that was never saved to the
   * journal — a rename or a changed window stays private too, rather than
   * quietly becoming a journal event. Otherwise they are ordinary durable
   * settings, and the other device gets them.
   */
  const preferencesScope = async (): Promise<Scope> => {
    const device = await readDeviceTier();
    return Object.keys(device.prefs).length > 0 ? 'device' : 'journal';
  };

  const savePrefs = async (patch: PreferencesPatch) => {
    await savePreferences(patch, await preferencesScope());
    wrote();
  };

  /** Where a goal or context already lives; null when it is new. */
  const scopeOf = async (kind: 'goal' | 'context', id: string | undefined): Promise<Scope | null> => {
    if (id === undefined) return null;
    const profile = await getProfile();
    const record = kind === 'goal' ? profile.goals.find(goal => goal.id === id) : profile.contexts.find(context => context.id === id);
    return record?.scope ?? null;
  };

  const previews = new Map<string, SettingsFile>();
  let previewSeq = 0;

  const gateway: DirectionGateway = {
    async load(): Promise<DirectionSnapshot> {
      const nowMs = Date.now();
      const [input, reports, lastImport, habits] = await Promise.all([
        buildProjectionInput({ nowMs, calendar }),
        getAreaReports(),
        getLastImport(),
        getHabits(true),
      ]);
      const projection = project(input);
      const present = presentNow(input, projection);
      const why = explain(input, projection);
      const { preferences } = input.profile;
      const zone = preferences.timeZone;
      const today = localDay(nowMs, zone);

      const lights = {} as Record<Area, { state: LightState; words: string }>;
      for (const area of AREAS) {
        const { state } = projection.lights[area];
        lights[area] = { state, words: LIGHT_STATE_WORDS[state] };
      }

      let morning: MorningState | null = null;
      const lens = preferences.workMorning;
      if (lens !== null && lens.enabled) {
        const minute = minuteOfDay(nowMs, zone);
        const onDay = lens.window.days === undefined || lens.window.days.includes(isoWeekday(today));
        const mine = reports.filter(report => report.day === today && report.morningPart !== null);
        const covered = new Set<string>();
        for (const fact of input.evidence) {
          if (fact.morningPart !== undefined && localDay(fact.observedAt, zone) === today) covered.add(fact.morningPart);
        }
        morning = {
          inWindow: onDay && minute >= lens.window.startMin && minute < lens.window.endMin,
          covered: Array.from(covered),
          reports: mine.map(report => ({ id: report.id, part: report.morningPart as string })),
        };
      }

      return {
        nowMs,
        timeZone: zone,
        localDay: today,
        profile: input.profile,
        heading: { title: present.headline, detail: present.caption, reason: why.reason },
        influences: why.influences.map(influence => ({
          contextId: influence.contextId,
          label: influence.label,
          // The screen words the day itself; it is given the day, not a phrase.
          through: input.profile.contexts.find(context => context.id === influence.contextId)?.endDay ?? null,
          source: influence.source,
        })),
        lights,
        morning,
        canUndoImport: lastImport !== null,
        oldHabits: oldHabitsOf(habits),
        exchangeReady: exchange !== undefined,
      };
    },

    subscribe(listener) {
      listeners.add(listener);
      const offSession = subscribeSession(listener);
      return () => {
        listeners.delete(listener);
        offSession();
      };
    },

    // ── Areas ──────────────────────────────────────────────────────────────

    async rename(area, label) {
      const trimmed = label.trim();
      await savePrefs({ labels: { [area]: trimmed.length === 0 ? null : trimmed } });
    },

    async saveGoal(draft: GoalDraft) {
      const existing = await scopeOf('goal', draft.id);
      const { scope, oldHabits, ...fields } = draft;
      const counts = oldHabits === undefined ? undefined : await countsWith(draft.id, oldHabits);
      const saved = await saveGoal(
        { ...fields, ...(counts === undefined ? {} : { counts }), provenance: { source: 'direction' } },
        existing ?? scope
      );
      // The editor can also say where it should live. Moving is its own
      // explicit step, never a side effect of rewriting the sentence.
      if (existing !== null && existing !== scope) await moveGoal(saved.id, scope);
      wrote();
    },

    async removeGoal(id) {
      await removeGoal(id);
      wrote();
    },

    // ── Contexts ───────────────────────────────────────────────────────────

    async saveContext(draft: ContextDraft) {
      const existing = await scopeOf('context', draft.id);
      const saved = await saveContext(
        {
          id: draft.id,
          label: draft.label,
          heading: draft.heading,
          startDay: draft.startDay,
          endDay: draft.endDay,
          zone: draft.zone,
          areas: draft.areas,
          window: draft.window,
          effect: draft.effect,
          strength: draft.strength,
          pinned: draft.pinned,
          provenance: { source: 'direction' },
        },
        existing ?? draft.scope
      );
      if (existing !== null && existing !== draft.scope) await moveContext(saved.id, draft.scope);
      wrote();
    },

    async endContext(id) {
      await endContext(id, Date.now());
      wrote();
    },

    async reviveContext(id) {
      await reviveContext(id);
      wrote();
    },

    async affirmContext(id) {
      await affirmContext(id, Date.now());
      wrote();
    },

    async removeContext(id) {
      await removeContext(id);
      wrote();
    },

    async saveFadeDays(days) {
      await savePrefs({ openContextFadeDays: days });
    },

    // ── The work morning ───────────────────────────────────────────────────

    async saveWorkMorning(value) {
      await savePrefs({ workMorning: value });
    },

    // ── Reports ────────────────────────────────────────────────────────────

    async report(input: ReportInput) {
      const nowMs = Date.now();
      const profile = await getProfile();
      const today = localDay(nowMs, profile.preferences.timeZone);
      const report = await addAreaReport({
        // A part of today's morning is one fact however many times it is
        // tapped: named for the day and the part, a repeat writes nothing new.
        // A stance is something said, and two things said are two reports.
        id: input.morningPart !== undefined ? morningReportId(today, input.morningPart) : undefined,
        areas: input.areas,
        stance: input.stance ?? null,
        morningPart: input.morningPart ?? null,
        day: today,
        atMs: nowMs,
        note: input.note ?? null,
        sourceRef: null,
      });
      wrote();
      return report.id;
    },

    async retractReport(id) {
      await removeAreaReport(id);
      wrote();
    },

    // ── Where a record lives ───────────────────────────────────────────────

    async keep(kind, id, scope) {
      if (kind === 'goal') await moveGoal(id, scope);
      else await moveContext(id, scope);
      wrote();
    },

    // ── The settings file ──────────────────────────────────────────────────

    async previewImport(text): Promise<ImportPreview> {
      const parsed = parseSettingsFile(text);
      if (!parsed.ok) {
        const reasons = parsed.errors.map(issue => (issue.path.length > 0 ? `${issue.path}: ${issue.message}` : issue.message));
        return { ok: false, error: reasons.join('\n') };
      }
      // Planned for both places, because they do different things: what is
      // already in the journal can only be changed there. What is applied is
      // planned again at that moment, so this can never apply something stale.
      const [device, journal] = await Promise.all(
        (['device', 'journal'] as const).map(async scope => placeOf(await previewSettings(parsed.settings, scope)))
      );
      const inFile = new Set(parsed.settings.goals?.map(goal => goal.id));
      const others = inFile.size === 0 ? [] : (await getProfile()).goals.filter(goal => !inFile.has(goal.id));
      previewSeq += 1;
      const token = `preview-${previewSeq}`;
      previews.set(token, parsed.settings);
      for (const old of Array.from(previews.keys())) {
        if (previews.size <= KEPT_PREVIEWS) break;
        previews.delete(old);
      }
      return {
        ok: true,
        token,
        places: { device, journal },
        opensOn: device.keptInJournal.length > 0 ? 'journal' : 'device',
        holds: settingsHold(parsed.settings),
        unmentioned: others.map(goal => goal.name ?? goal.text),
        ignored: parsed.ignored,
      };
    },

    async applyImport(token, scope) {
      const settings = previews.get(token);
      if (settings === undefined) throw new Error('that preview is no longer the current one');
      const { skipped } = await applySettings(settings, scope);
      previews.delete(token);
      wrote();
      return { keptInJournal: skipped.filter(isBlocked).map(change => change.label) };
    },

    async undoImport() {
      const outcome = await undoLastImport();
      wrote();
      return outcome.status === 'undone' || outcome.status === 'partial';
    },

    exportSettings,

    // ── The assistant ──────────────────────────────────────────────────────

    async buildHandoff(range) {
      if (exchange === undefined) throw new Error('the exchange is not set up on this build');
      return exchange.buildHandoff(range);
    },

    shareHandoff(text) {
      // Not async, and nothing awaited before the call: a share sheet will not
      // open unless it is reached synchronously from the owner's tap.
      if (exchange === undefined) return Promise.resolve<ShareOutcome>('failed');
      return exchange.shareHandoff(text);
    },

    async previewInbound(text) {
      if (exchange === undefined) return { ok: false, error: 'The exchange is not set up on this build.' };
      return exchange.previewInbound(text);
    },

    async applyInbound(token, acceptedIds) {
      if (exchange === undefined) throw new Error('the exchange is not set up on this build');
      await exchange.applyInbound(token, acceptedIds);
      wrote();
    },
  };

  return {
    gateway,
    setCalendar(next) {
      calendar = next;
      tell();
    },
  };
}
