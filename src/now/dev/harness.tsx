/**
 * The Now harness: the scene on its own, with fictional data.
 *
 *   /dev/now-harness.html?scenario=reference&scale=1.3
 *
 * `wait=400` holds the not-ready frame for that long before the words arrive,
 * as the first moments of a real launch do.
 *
 * It stands in for the parts of the shell the scene leans on — Escape closes
 * the topmost layer, another view replaces this one and Back brings it back —
 * and records every command the scene issues on `window.nowHarness`, so a
 * browser test can ask what a gesture actually asked for.
 *
 * Development only. The app never imports it.
 */

import { StrictMode, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';

import '../../index.css';
import '../../styles/lakeside.css';
import { Sheet } from '../../components/lake/Sheet';
import { useLayer } from '../../hooks/useLayer';
import { closeTopLayer, openLayer } from '../../lib/layers';
import { NowView } from '../NowView';
import type { NowModel } from '../viewModel';
import { FIXTURES, isScenario } from './fixtures';
import type { Fixture } from './fixtures';

declare global {
  interface Window {
    /** Every command the scene has issued, in order. */
    nowHarness?: { calls: string[] };
  }
}

const calls: string[] = [];
window.nowHarness = { calls };

const query = new URLSearchParams(window.location.search);
const asked = query.get('scenario');
const fixture: Fixture = FIXTURES[isScenario(asked) ? asked : 'reference'];
const scale = query.get('scale');
if (scale) document.documentElement.style.setProperty('--lk-scale', scale);
const waitMs = Number(query.get('wait') ?? 0);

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

  const model = useMemo<NowModel>(
    () => ({
      view: !ready
        ? FIXTURES.waiting.view
        : takenBack && fixture.takenBack
          ? fixture.takenBack
          : acted && fixture.after
            ? fixture.after
            : fixture.view,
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
    }),
    [acted, ready, takenBack]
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
    <NowView model={model}>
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
