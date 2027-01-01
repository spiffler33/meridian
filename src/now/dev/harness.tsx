/**
 * The Now harness: the scene on its own, with fictional data.
 *
 *   /dev/now-harness.html?scenario=reference&scale=1.3
 *
 * `wait=400` holds the not-ready frame for that long before the words arrive,
 * as the first moments of a real launch do.
 *
 *   /dev/now-harness.html?scenario=habits&slow=800&refuse=1&today=2027-01-16
 *
 * `habits` and `habit-states` have habits in them, kept in memory, and
 * `habits=ordinary` or `habits=states` puts the same ones in any other, and
 * `habits=morning` those with a work morning, asked about at `at=10:15`. `slow`
 * is how long each write takes to land, `refuse` turns every one of them away,
 * `today` moves the day they are asked about and `week` the day a week starts
 * on. `levels=0.3,0.5,0.65,0.8,1` draws the five lights at those brightnesses,
 * whatever is in them.
 *
 * It stands in for the parts of the shell the scene leans on — Escape closes
 * the topmost layer, another view replaces this one and Back brings it back —
 * and records every command the scene issues on `window.nowHarness`, so a
 * browser test can ask what a gesture actually asked for.
 *
 * Development only. The app never imports it.
 */

import { StrictMode, useEffect, useMemo, useReducer, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';

import '../../index.css';
import '../../styles/lakeside.css';
import { Sheet } from '../../components/lake/Sheet';
import { useLayer } from '../../hooks/useLayer';
import { closeTopLayer, openLayer } from '../../lib/layers';
import { atLevel } from '../levels';
import { NowView } from '../NowView';
import { rippleArea, stillArea } from '../ripple';
import { CommitmentSheets } from '../../views/tower/Commitments';
import { NO_HABITS } from '../viewModel';
import type { NowModel, NowViewModel } from '../viewModel';
import { FIXTURES, isScenario } from './fixtures';
import type { Fixture } from './fixtures';
import { createHabitFixture } from './habitFixture';
import type { HabitFixture } from './habitFixture';
import { createHabitGateway } from './habitGateway';
import { EVERY_STATE, ORDINARY, WITH_MORNING } from './habitScenarios';

declare global {
  interface Window {
    /**
     * Every command the scene has issued, in order; the habits behind it, where
     * the scenario has any; and the ripple, for asking what a receipt would do.
     */
    nowHarness?: {
      calls: string[];
      habits?: HabitFixture;
      rippleArea?: typeof rippleArea;
      stillArea?: typeof stillArea;
    };
  }
}

const calls: string[] = [];

const query = new URLSearchParams(window.location.search);
const asked = query.get('scenario');
const fixture: Fixture = FIXTURES[isScenario(asked) ? asked : 'reference'];
const scale = query.get('scale');
if (scale) document.documentElement.style.setProperty('--lk-scale', scale);
const waitMs = Number(query.get('wait') ?? 0);

const lent = { ordinary: ORDINARY, states: EVERY_STATE, morning: WITH_MORNING }[query.get('habits') ?? ''] ?? fixture.habits;
const habits: HabitFixture | undefined =
  lent === undefined
    ? undefined
    : createHabitFixture({
        ...lent,
        today: query.get('today') ?? lent.today,
        weekStart: Number(query.get('week') ?? 1),
        delayMs: Number(query.get('slow') ?? 0),
        failing: query.has('refuse'),
      });
const gateway = habits === undefined || lent === undefined ? undefined : createHabitGateway(habits, { ...lent, today: query.get('today') ?? lent.today }, query.get('at') ?? undefined);
window.nowHarness = { calls, habits, rippleArea, stillArea };

const asLevels = query.get('levels')?.split(',').map(Number);

/** The lights at their levels: the ones asked for, else what the habits come to, else as the scenario drew them. */
function lit(view: NowViewModel): NowViewModel {
  if (asLevels === undefined && habits === undefined) return view;
  return {
    ...view,
    lights: view.lights.map((light, index) => {
      const asked = asLevels?.[index];
      if (asked !== undefined) {
        return atLevel(light, { brightness: asked, height: (asked - 0.3) / 0.7, weighted: true, contributions: [] });
      }
      const level = habits?.level(light.area);
      return level?.weighted ? atLevel(light, level) : light;
    }),
  };
}

function subscribeHash(listener: () => void): () => void {
  window.addEventListener('hashchange', listener);
  window.addEventListener('popstate', listener);
  return () => {
    window.removeEventListener('hashchange', listener);
    window.removeEventListener('popstate', listener);
  };
}

/** Another view, as the shell does it: a new entry in the history with no layers in it. */
function go(view: string) {
  return () => {
    calls.push(view);
    window.location.hash = `view=${view}`;
  };
}

/** Where the lead's capture sheet goes: a child of the scene, inside its frame. */
function StandInCapture() {
  const layer = useLayer('pulse');
  return (
    <Sheet open={layer.open} onClose={layer.hide} label="Pulse" kicker="Pulse" title="Stand-in capture sheet">
      <p className="lk-text">The real one arrives as a child of the scene.</p>
    </Sheet>
  );
}

function Harness() {
  const hash = useSyncExternalStore(subscribeHash, () => window.location.hash);
  const [acted, setActed] = useState(false);
  const [takenBack, setTakenBack] = useState(false);
  const [ready, setReady] = useState(waitMs === 0);
  const [asOf, changed] = useReducer((count: number) => count + 1, 0);
  useEffect(() => habits?.subscribe(changed), []);

  useEffect(() => {
    if (waitMs === 0) return;
    const timer = window.setTimeout(() => setReady(true), waitMs);
    return () => window.clearTimeout(timer);
  }, []);

  // The shell's Escape, as App.tsx has it.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (closeTopLayer()) event.preventDefault();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const shown = !ready
    ? FIXTURES.waiting.view
    : takenBack && fixture.takenBack
      ? fixture.takenBack
      : acted && fixture.after
        ? fixture.after
        : fixture.view;
  const view = useMemo(() => ({ ...lit(shown), asOf }), [shown, asOf]);

  const model = useMemo<NowModel>(
    () => ({
      view,
      commands: {
        act: () => {
          calls.push('act');
          setActed(was => !was);
        },
        undo: () => {
          calls.push('undo');
          setTakenBack(true);
        },
        choose: ref => calls.push(`choose ${ref}`),
        goDirection: go('direction'),
        goRead: go('read'),
        goYear: go('year'),
        capture: () => {
          // Whether the browser still counts this as the owner's own gesture,
          // which is what a microphone prompt will ask.
          calls.push(navigator.userActivation?.isActive ? 'capture in gesture' : 'capture');
          openLayer('pulse');
        },
      },
      lightDetail: fixture.lightDetail,
      explain: () => fixture.explain,
      habits: habits ?? NO_HABITS,
    }),
    [view]
  );

  if (hash.startsWith('#view=')) {
    return (
      <main className="lk" style={{ minHeight: '100dvh', background: 'var(--lk-paper)', padding: 24 }}>
        <h1 className="lk-title">{hash.slice('#view='.length)}</h1>
        <button type="button" className="lk-option" onClick={() => window.history.back()}>
          Back
        </button>
      </main>
    );
  }
  return (
    <NowView model={model} gateway={gateway}>
      <CommitmentSheets />
      <StandInCapture />
    </NowView>
  );
}

const container = document.getElementById('root');
if (container) {
  createRoot(container).render(
    <StrictMode>
      <Harness />
    </StrictMode>
  );
}
