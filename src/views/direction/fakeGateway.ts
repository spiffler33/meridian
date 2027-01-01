/**
 * An in-memory `DirectionGateway` that behaves truthfully.
 *
 * For tests and the dev harness only; nothing the app ships imports it. A write
 * changes what the next `load()` returns and tells every subscriber, a refused
 * write changes nothing, a preview writes nothing, and an import can be taken
 * back exactly until something else touches the profile. Which contexts are in
 * force, what the sky says and why are the domain's own answers, asked for the
 * way the live gateway asks. Its lights are not: they are the smallest rule
 * that lets the screen be seen reacting.
 *
 * Everything a seed holds is fictional.
 */

import type {
  Area,
  Commitment,
  Context,
  Goal,
  LightState,
  Preferences,
  Profile,
  ProjectionInput,
  Scope,
  WorkMorning,
} from '../../direction/types';
import {
  activeContexts,
  addDays,
  endOfThroughDay,
  explain,
  isoWeekday,
  localDay,
  minuteOfDay,
  presentNow,
  project,
  startOfDayMs,
} from '../../direction';
import { AREAS, DEFAULT_AREA_LABELS, DEFAULT_OPEN_CONTEXT_FADE_DAYS, isArea } from '../../direction/types';
import { LIGHT_STATE_WORDS } from '../../now/viewModel';
import { formatDay, isDay, yearOf } from './days';
import type {
  ContextDraft,
  DirectionGateway,
  DirectionSnapshot,
  GoalDraft,
  HandoffDraft,
  HandoffRange,
  InboundItem,
  Influence,
  MorningState,
  ReportInput,
  ImportPlace,
  SettingChange,
  ShareOutcome,
} from './gateway';
import { asksWords } from './goalForm';
import { areaLabel, daysWords, spanWords, windowWords } from './words';

// ============================================================================
// Seeds
// ============================================================================

export interface FakeSeed {
  nowMs: number;
  timeZone: string;
  labels?: Partial<Record<Area, string>>;
  workMorning?: WorkMorning | null;
  oldHabits?: DirectionSnapshot['oldHabits'];
  openContextFadeDays?: number;
  goals?: Goal[];
  contexts?: Context[];
  lights?: Partial<Record<Area, LightState>>;
  /** What Tower would hold. A real one, due, outranks any context in the sky. */
  commitments?: Commitment[];
  /** In place of what the projection says, for a heading no profile leads to. */
  heading?: DirectionSnapshot['heading'];
  exchangeReady?: boolean;
  /** What a summary says. Built from the profile when absent. */
  handoff?: Partial<Record<HandoffRange, HandoffDraft>>;
  /** What the platform does when asked to share. */
  shareOutcome?: ShareOutcome;
}

/** The writes a test can count, or make fail. */
export type FakeMethod = Exclude<keyof DirectionGateway, 'subscribe'>;

export interface FakeControls {
  /** Move the clock. Nothing is announced: a clock never is. */
  setNow(nowMs: number): void;
  /** The next call to this method is refused, having changed nothing. */
  failNext(method: FakeMethod): void;
  /** Something changed elsewhere: a sync, another surface. */
  announce(): void;
  setShareOutcome(outcome: ShareOutcome): void;
  /** Every write that went through, oldest first. */
  writes(): readonly FakeMethod[];
  /** Every text handed to the share sheet or the clipboard, oldest first. */
  shared(): readonly string[];
  /** How many screens are listening. */
  listeners(): number;
}

export interface FakeGateway extends DirectionGateway {
  fake: FakeControls;
}

/** A context's instants, computed from its local days the way the service does. */
function instantsOf(
  days: Pick<Context, 'startDay' | 'endDay'>,
  zone: string
): { startMs: number; endMs: number | undefined } {
  return {
    startMs: startOfDayMs(days.startDay, zone),
    // Exclusive: the midnight after the last included day.
    endMs: days.endDay === undefined ? undefined : endOfThroughDay(days.endDay, zone),
  };
}

type SeedContext = Pick<Context, 'id' | 'label' | 'startDay' | 'zone'> &
  Partial<Omit<Context, 'id' | 'label' | 'startDay' | 'zone' | 'startMs' | 'endMs'>>;

/** A whole context from the parts a seed cares about. Affirmed on the day it begins unless said otherwise. */
export function seedContext(parts: SeedContext): Context {
  const { startMs, endMs } = instantsOf(parts, parts.zone);
  return {
    areas: [],
    effect: 'protect',
    strength: 'soft',
    pinned: false,
    affirmedAtMs: startMs,
    scope: 'journal',
    provenance: { source: 'direction', atMs: startMs },
    ...parts,
    startMs,
    ...(endMs === undefined ? {} : { endMs }),
  };
}

type SeedGoal = Pick<Goal, 'id' | 'area' | 'text'> & Partial<Goal>;

export function seedGoal(parts: SeedGoal): Goal {
  return {
    kind: 'commitment',
    active: true,
    scope: 'journal',
    provenance: { source: 'direction', atMs: 0 },
    ...parts,
  };
}

// ============================================================================
// The settings file the fake reads and writes
// ============================================================================

const FILE_FORMAT = 'meridian-settings';
const FILE_VERSION = 1;

/** Everything the fake's file may hold. Anything else is reported as ignored. */
const FILE_FIELDS: readonly string[] = [
  'format',
  'version',
  'labels',
  'openContextFadeDays',
  'workMorning',
  'goals',
  'contexts',
];

type Json = Record<string, unknown>;

function isRecord(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readJson(text: string): Json | null {
  try {
    const value: unknown = JSON.parse(text);
    return isRecord(value) ? value : null;
  } catch {
    return null;
  }
}

function rows(value: unknown): Json[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

// ============================================================================
// The gateway
// ============================================================================

interface Report extends ReportInput {
  id: string;
  day: string;
  atMs: number;
}

interface Import {
  profile: Profile;
  revision: number;
}

const goalsIn = (changes: readonly SettingChange[]) => changes.filter(change => change.path.startsWith('Goal')).length;
const whole = (changes: SettingChange[]): ImportPlace => ({
  changes,
  keptInJournal: [],
  goals: { added: goalsIn(changes), changed: 0, kept: 0 },
});

export function createFakeGateway(seed: FakeSeed): FakeGateway {
  const { timeZone } = seed;
  let nowMs = seed.nowMs;
  let shareOutcome: ShareOutcome = seed.shareOutcome ?? 'copied';

  const preferences: Preferences = {
    timeZone,
    labels: { ...DEFAULT_AREA_LABELS, ...seed.labels },
    mappings: { domains: {}, activities: {}, calendars: {}, habits: {} },
    workMorning: seed.workMorning ?? null,
    openContextFadeDays: seed.openContextFadeDays ?? DEFAULT_OPEN_CONTEXT_FADE_DAYS,
  };
  let profile: Profile = structuredClone({
    preferences,
    goals: seed.goals ?? [],
    contexts: seed.contexts ?? [],
  });

  let reports: Report[] = [];
  /** Moves on every change to the profile, and only then. */
  let revision = 0;
  let minted = 0;
  let lastImport: Import | null = null;
  /** Previews still waiting for an answer, by token. */
  const imports = new Map<string, { revision: number; next: (scope: Scope) => Profile }>();
  const inbounds = new Map<string, InboundItem[]>();
  /** What has been accepted from an assistant: id → revision, and whether it was withdrawn. */
  const accepted = new Map<string, { rev: number; withdrawn: boolean }>();
  const arrivals = new Map<string, { rev: number; withdrawn: boolean }>();

  const listeners = new Set<() => void>();
  const refusals = new Set<FakeMethod>();
  const done: FakeMethod[] = [];
  const handedOver: string[] = [];

  const mint = (kind: string) => {
    minted += 1;
    return `${kind}-${minted}`;
  };
  const today = () => localDay(nowMs, timeZone);
  const announce = () => {
    for (const listener of [...listeners]) listener();
  };

  /** Refuse if told to, before anything has been touched. */
  async function gate(method: FakeMethod): Promise<void> {
    await Promise.resolve();
    if (refusals.delete(method)) throw new Error(`fake: ${method} was told to fail`);
  }

  /** One write: refused whole, or applied whole and then announced. */
  async function write(method: FakeMethod, change: () => void): Promise<void> {
    await gate(method);
    change();
    done.push(method);
    announce();
  }

  function writeProfile(method: FakeMethod, change: (draft: Profile) => void): Promise<void> {
    return write(method, () => {
      const next = structuredClone(profile);
      change(next);
      profile = next;
      revision += 1;
    });
  }

  // ── What the moment looks like ───────────────────────────────────────────

  const influencing = () => activeContexts(profile, nowMs).map(active => active.context);

  function sky(): DirectionSnapshot['heading'] {
    if (seed.heading) return { ...seed.heading };
    const input: ProjectionInput = {
      nowMs,
      profile,
      evidence: reports.map(({ id, areas, stance, morningPart, atMs }) => ({
        ref: `report:${id}`,
        areas,
        observedAt: atMs,
        kind: 'reported',
        ...(stance === undefined ? {} : { stance }),
        ...(morningPart === undefined ? {} : { morningPart }),
      })),
      commitments: seed.commitments ?? [],
      // There is no calendar here, which is not the same as an empty one.
      calendar: { status: 'unavailable', reason: 'not-connected', events: [], allDay: [] },
      lastCommand: null,
    };
    const projection = project(input);
    const { headline, caption } = presentNow(input, projection);
    return { title: headline, detail: caption, reason: explain(input, projection).reason };
  }

  function lights(): DirectionSnapshot['lights'] {
    const entries = AREAS.map(area => {
      const report = reports
        .filter(entry => entry.stance !== undefined && entry.day === today() && entry.areas.includes(area))
        .at(-1);
      const base = seed.lights?.[area] ?? 'unknown';
      let state: LightState = base;
      let words = LIGHT_STATE_WORDS[base];
      if (report?.stance === 'enough' || report?.stance === 'attention') {
        state = report.stance;
        words = LIGHT_STATE_WORDS[state];
      } else if (report?.stance === 'ease') {
        state = base === 'attention' ? 'some' : base;
        words = 'going easy for now';
      }
      return [area, { state, words }] as const;
    });
    return Object.fromEntries(entries) as DirectionSnapshot['lights'];
  }

  function morning(): MorningState | null {
    const lens = profile.preferences.workMorning;
    if (lens === null || !lens.enabled) return null;
    const made = reports.filter(entry => entry.morningPart !== undefined && entry.day === today());
    const parts = made.map(entry => entry.morningPart ?? '');
    const minute = minuteOfDay(nowMs, timeZone);
    const { startMin, endMin, days } = lens.window;
    return {
      inWindow: (days?.includes(isoWeekday(today())) ?? true) && minute >= startMin && minute < endMin,
      covered: parts.includes('all') ? ['all', ...lens.parts.map(part => part.id)] : [...new Set(parts)],
      reports: made.map(entry => ({ id: entry.id, part: entry.morningPart ?? '' })),
    };
  }

  // ── The settings file ────────────────────────────────────────────────────

  function readImport(file: Json): { changes: SettingChange[]; next: (scope: Scope) => Profile } {
    const changes: SettingChange[] = [];
    const steps: ((draft: Profile, scope: Scope) => void)[] = [];
    const { labels } = profile.preferences;

    const wantedLabels = isRecord(file.labels) ? file.labels : {};
    for (const area of AREAS) {
      const label = textOf(wantedLabels[area]);
      if (label === '' || label === labels[area]) continue;
      changes.push({ path: `Area name, ${DEFAULT_AREA_LABELS[area]}`, before: labels[area], after: label });
      steps.push(draft => {
        draft.preferences.labels[area] = label;
      });
    }

    const fade = file.openContextFadeDays;
    if (typeof fade === 'number' && Number.isInteger(fade) && fade > 0) {
      const before = profile.preferences.openContextFadeDays;
      if (fade !== before) {
        changes.push({ path: 'Open-ended contexts fade after', before: daysWords(before), after: daysWords(fade) });
        steps.push(draft => {
          draft.preferences.openContextFadeDays = fade;
        });
      }
    }

    if (isRecord(file.workMorning) && isRecord(file.workMorning.window)) {
      const lens = file.workMorning as unknown as WorkMorning;
      const before = profile.preferences.workMorning;
      if (JSON.stringify(before) !== JSON.stringify(lens)) {
        changes.push({
          path: 'Work morning',
          before: before === null ? null : windowWords(before.window),
          after: windowWords(lens.window),
        });
        steps.push(draft => {
          draft.preferences.workMorning = structuredClone(lens);
        });
      }
    }

    for (const row of rows(file.goals)) {
      const text = textOf(row.text);
      if (text === '' || !isArea(row.area)) continue;
      const { area } = row;
      if (profile.goals.some(goal => goal.area === area && goal.text === text)) continue;
      const goal = seedGoal({
        ...(row as Partial<Goal>),
        id: mint('goal'),
        area,
        text,
        provenance: { source: 'import', atMs: nowMs },
      });
      const count = asksWords(goal);
      changes.push({
        path: `Goal, ${areaLabel(labels, area)}`,
        before: null,
        after: count === null ? text : `${text} (${count})`,
      });
      steps.push((draft, scope) => {
        draft.goals.push({ ...goal, scope });
      });
    }

    for (const row of rows(file.contexts)) {
      const label = textOf(row.label);
      const startDay = textOf(row.startDay);
      if (label === '' || !isDay(startDay)) continue;
      if (profile.contexts.some(context => context.label === label && context.startDay === startDay)) continue;
      const context = seedContext({
        ...(row as Partial<Context>),
        id: mint('context'),
        label,
        startDay,
        zone: textOf(row.zone) || timeZone,
        affirmedAtMs: nowMs,
        provenance: { source: 'import', atMs: nowMs },
      });
      changes.push({ path: 'Context', before: null, after: `${label}, ${spanWords(context, today())}` });
      steps.push((draft, scope) => {
        draft.contexts.push({ ...context, scope });
      });
    }

    return {
      changes,
      next: scope => {
        const draft = structuredClone(profile);
        for (const step of steps) step(draft, scope);
        return draft;
      },
    };
  }

  // ── The assistant ────────────────────────────────────────────────────────

  function summary(range: HandoffRange): HandoffDraft {
    const given = seed.handoff?.[range];
    if (given) return structuredClone(given);
    const day = today();
    const monday = addDays(day, 1 - isoWeekday(day));
    const long: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long' };
    const lines = [
      range === 'day'
        ? { id: 'range', text: `${formatDay(day, long)} ${yearOf(day)}, ${timeZone}` }
        : {
            id: 'range',
            text: `The week of ${formatDay(monday, long)} ${yearOf(monday)}, ${timeZone}`,
          },
      { id: 'heading', text: `Direction: ${sky().title}` },
      ...influencing().map(context => ({
        id: `context:${context.id}`,
        // Shared as plain text: the page's unbreakable spaces stay on the page.
        text: `${context.label}, ${spanWords(context, day)}`.split('\u00a0').join(' '),
      })),
      ...AREAS.map(area => ({
        id: `area:${area}`,
        text: `${areaLabel(profile.preferences.labels, area)}: ${lights()[area].words}`,
      })),
      { id: 'unknown', text: 'The calendar is not included, so this does not say what is free.' },
    ];
    return { lines: lines.map(line => ({ ...line, included: true })), question: '' };
  }

  /** `{ "items": [{ "id", "rev", "summary", "detail", "origin", "expires", "withdrawn", "unclear" }] }` */
  function judge(row: Json, position: number): InboundItem {
    const id = textOf(row.id);
    // Entry by entry: one that is not an item says which field is missing, and loses only itself.
    const missing = ['id', 'summary'].find(field => textOf(row[field]) === '');
    if (missing !== undefined) {
      return {
        id: `entry-${position + 1}`,
        summary: `Entry ${position + 1}`,
        detail: `${missing} is missing.`,
        verdict: 'unreadable',
        acceptable: false,
      };
    }
    const rev = typeof row.rev === 'number' ? row.rev : 1;
    const withdrawn = row.withdrawn === true;
    const known = accepted.get(id);
    const item = { id, summary: textOf(row.summary), detail: textOf(row.detail) || null };
    arrivals.set(id, { rev, withdrawn });
    if (textOf(row.origin) === 'meridian') return { ...item, verdict: 'echo', acceptable: false };
    if (known?.withdrawn) return { ...item, verdict: 'cancelled', acceptable: false };
    if (known?.rev === rev) return { ...item, verdict: 'duplicate', acceptable: false };
    if (known !== undefined && known.rev > rev) return { ...item, verdict: 'stale', acceptable: false };
    if (isDay(textOf(row.expires)) && textOf(row.expires) < today()) {
      return { ...item, verdict: 'expired', acceptable: false };
    }
    if (withdrawn) return { ...item, verdict: 'cancelled', acceptable: known !== undefined };
    if (row.unclear === true) return { ...item, verdict: 'ambiguous', acceptable: true };
    return { ...item, verdict: 'new', acceptable: true };
  }

  // ── The contract ─────────────────────────────────────────────────────────

  return {
    async load() {
      await gate('load');
      return structuredClone<DirectionSnapshot>({
        nowMs,
        timeZone,
        localDay: today(),
        profile,
        heading: sky(),
        influences: influencing().map(
          (context): Influence => ({
            contextId: context.id,
            label: context.label,
            through: context.endDay ?? null,
            source: context.provenance.source,
          })
        ),
        lights: lights(),
        morning: morning(),
        oldHabits: seed.oldHabits ?? [],
        canUndoImport: lastImport !== null && lastImport.revision === revision,
        exchangeReady: seed.exchangeReady ?? true,
      });
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    rename: (area, label) =>
      writeProfile('rename', draft => {
        draft.preferences.labels[area] = label.trim() || DEFAULT_AREA_LABELS[area];
      }),

    saveGoal: (goal: GoalDraft) =>
      writeProfile('saveGoal', draft => {
        const { id, area, kind, text, scope, cadence, limit, oldHabits, ...parts } = goal;
        const prior = draft.goals.find(entry => entry.id === id);
        const next: Goal = {
          ...(prior ?? { active: true, provenance: { source: 'direction', atMs: nowMs } }),
          area,
          kind,
          text,
          scope,
          id: id ?? mint('goal'),
        };
        // Left out is unchanged, null is none, and a limit has no cadence.
        const settle = (key: keyof Goal, value: unknown) => {
          if (value === undefined) return;
          if (value === null) delete next[key];
          else Object.assign(next, { [key]: value });
        };
        for (const [key, value] of Object.entries(parts)) settle(key as keyof Goal, value);
        const rate = <T extends { unit?: string | null }>(given: T | null | undefined) =>
          given ? Object.fromEntries(Object.entries(given).filter(([, value]) => value !== null)) : given;
        settle('cadence', kind === 'limit' ? null : rate(cadence));
        settle('limit', kind === 'limit' ? rate(limit) : null);
        if (oldHabits !== undefined) {
          settle('counts', { ...next.counts, habits: oldHabits });
        }
        if (prior) draft.goals[draft.goals.indexOf(prior)] = next;
        else draft.goals.push(next);
      }),

    removeGoal: id =>
      writeProfile('removeGoal', draft => {
        draft.goals = draft.goals.filter(goal => goal.id !== id);
      }),

    saveContext: (context: ContextDraft) =>
      writeProfile('saveContext', draft => {
        const { id, heading, endDay, window, ...rest } = context;
        const prior = draft.contexts.find(entry => entry.id === id);
        const days = { startDay: rest.startDay, ...(endDay === null ? {} : { endDay }) };
        const { startMs, endMs } = instantsOf(days, rest.zone);
        const next: Context = {
          ...rest,
          ...days,
          id: id ?? mint('context'),
          startMs,
          ...(endMs === undefined ? {} : { endMs }),
          ...(heading === null ? {} : { heading }),
          ...(window === null ? {} : { window }),
          affirmedAtMs: nowMs,
          ...(prior?.endedAtMs === undefined ? {} : { endedAtMs: prior.endedAtMs }),
          provenance: prior?.provenance ?? { source: 'direction', atMs: nowMs },
        };
        if (prior) draft.contexts[draft.contexts.indexOf(prior)] = next;
        else draft.contexts.push(next);
      }),

    endContext: id =>
      writeProfile('endContext', draft => {
        const context = draft.contexts.find(entry => entry.id === id);
        if (context) context.endedAtMs = nowMs;
      }),

    reviveContext: id =>
      writeProfile('reviveContext', draft => {
        const context = draft.contexts.find(entry => entry.id === id);
        if (context) delete context.endedAtMs;
      }),

    affirmContext: id =>
      writeProfile('affirmContext', draft => {
        const context = draft.contexts.find(entry => entry.id === id);
        if (context) context.affirmedAtMs = nowMs;
      }),

    removeContext: id =>
      writeProfile('removeContext', draft => {
        draft.contexts = draft.contexts.filter(context => context.id !== id);
      }),

    saveFadeDays: days =>
      writeProfile('saveFadeDays', draft => {
        draft.preferences.openContextFadeDays = days;
      }),

    saveWorkMorning: value =>
      writeProfile('saveWorkMorning', draft => {
        draft.preferences.workMorning = structuredClone(value);
      }),

    async report(input) {
      const id = mint('report');
      await write('report', () => {
        reports = [...reports, { ...structuredClone(input), id, day: today(), atMs: nowMs }];
      });
      return id;
    },

    retractReport: id =>
      write('retractReport', () => {
        reports = reports.filter(report => report.id !== id);
      }),

    keep: (kind, id, scope) =>
      writeProfile('keep', draft => {
        const record = (kind === 'goal' ? draft.goals : draft.contexts).find(entry => entry.id === id);
        if (record) record.scope = scope;
      }),

    async previewImport(text) {
      await gate('previewImport');
      const file = readJson(text);
      if (file === null || file.format !== FILE_FORMAT) {
        return { ok: false, error: 'This is not a Meridian settings file.' };
      }
      if (file.version !== FILE_VERSION) {
        return {
          ok: false,
          error: `This settings file is version ${String(file.version)}. This build reads version ${FILE_VERSION}.`,
        };
      }
      const { changes, next } = readImport(file);
      const token = mint('import');
      imports.set(token, { revision, next });
      return {
        ok: true,
        token,
        // Nothing here is ever matched to what it already holds, so nothing is held back.
        places: { device: whole(changes), journal: whole(changes) },
        opensOn: 'device',
        holds: { goals: goalsIn(changes), habits: goalsIn(changes), intentions: 0 },
        unmentioned:
          goalsIn(changes) === 0
            ? []
            : profile.goals
                .filter(goal => !rows(file.goals).some(row => row.area === goal.area && textOf(row.text) === goal.text))
                .map(goal => goal.name ?? goal.text),
        ignored: Object.keys(file).filter(field => !FILE_FIELDS.includes(field)),
      };
    },

    async applyImport(token, scope) {
      await gate('applyImport');
      const preview = imports.get(token);
      if (preview === undefined || preview.revision !== revision) {
        throw new Error('fake: the profile moved since this preview');
      }
      imports.delete(token);
      const before = profile;
      profile = preview.next(scope);
      revision += 1;
      lastImport = { profile: before, revision };
      done.push('applyImport');
      announce();
      return { keptInJournal: [] };
    },

    async undoImport() {
      await gate('undoImport');
      if (lastImport === null || lastImport.revision !== revision) return false;
      profile = lastImport.profile;
      lastImport = null;
      revision += 1;
      done.push('undoImport');
      announce();
      return true;
    },

    async exportSettings() {
      await gate('exportSettings');
      const { labels, openContextFadeDays, workMorning } = profile.preferences;
      return JSON.stringify(
        {
          format: FILE_FORMAT,
          version: FILE_VERSION,
          labels,
          openContextFadeDays,
          workMorning,
          goals: profile.goals,
          contexts: profile.contexts,
        },
        null,
        2
      );
    },

    async buildHandoff(range) {
      await gate('buildHandoff');
      return summary(range);
    },

    async shareHandoff(text) {
      await gate('shareHandoff');
      if (shareOutcome === 'shared' || shareOutcome === 'copied') handedOver.push(text);
      return shareOutcome;
    },

    async previewInbound(text) {
      await gate('previewInbound');
      const file = readJson(text);
      const items = file === null ? [] : rows(file.items);
      if (items.length === 0) {
        return { ok: false, error: 'There is nothing here Meridian can read. It expects the assistant’s exchange format.' };
      }
      const token = mint('inbound');
      const judged = items.map(judge);
      inbounds.set(token, judged);
      return { ok: true, token, items: structuredClone(judged) };
    },

    applyInbound: (token, acceptedIds) =>
      write('applyInbound', () => {
        for (const item of inbounds.get(token) ?? []) {
          const arrival = arrivals.get(item.id);
          if (item.acceptable && acceptedIds.includes(item.id) && arrival) accepted.set(item.id, arrival);
        }
      }),

    fake: {
      setNow(next) {
        nowMs = next;
      },
      failNext(method) {
        refusals.add(method);
      },
      announce,
      setShareOutcome(outcome) {
        shareOutcome = outcome;
      },
      writes: () => done,
      shared: () => handedOver,
      listeners: () => listeners.size,
    },
  };
}
