/**
 * The five lights across the water.
 *
 * Always five, always in the same order, always tappable — at rest on the open
 * lake, and just above the paper when the journal is up. Colour says which
 * area it is and never how it is doing; the words in the accessible name do
 * that, and an area nothing is known about still has a light.
 *
 * What a light is drawn at — its height, and how lit it is — waits while a
 * sheet is over the lake and settles as the sheet goes, with one ring on the
 * water if the owner has just confirmed something there. Otherwise the change
 * would have happened behind the paper, where nobody sees it. Only the drawing
 * waits. The name always says how things stand now.
 */

import { memo, useCallback, useEffect, useState } from 'react';

import type { Area } from '../direction/types';
import { useLayer, useLayers } from '../hooks/useLayer';
import { radiance } from './levels';
import { confirmed, coveredNow, played, stillWater, takenBack } from './rings';
import type { Ring } from './rings';
import { onRipple } from './ripple';
import type { LightVM } from './viewModel';

/** The layer a light's sheet opens on. */
export function lightLayer(area: LightVM['area']): string {
  return `sheet:light:${area}`;
}

/** How long one ring takes to go out and be gone. now.css draws it over the same time. */
export const RIPPLE_MS = 1600;

function prefersStillness(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

// ============================================================================
// Rings
// ============================================================================

/**
 * The rings to draw. They come only from `ripple.ts`, so a light that is drawn
 * again, mounted again or changed by anything else makes none. With reduced
 * motion there are none at all: the circle that was tapped has already said it.
 */
function useRings(covered: boolean): { rings: readonly Ring[]; gone: (id: number) => void } {
  const [water, setWater] = useState(() => stillWater(covered));
  // While rendering, as the sheets do it: the ring has to be there on the very
  // frame that takes the cover off.
  if (water.covered !== covered) setWater(coveredNow(water, covered));

  useEffect(
    () =>
      onRipple(({ area, what, standing }) => {
        if (!standing) setWater(now => takenBack(now, area, what));
        else if (!prefersStillness()) setWater(now => confirmed(now, area, what));
      }),
    []
  );

  const gone = useCallback((id: number) => setWater(now => played(now, id)), []);
  return { rings: water.rings, gone };
}

function Ripple({ id, gone }: { id: number; gone: (id: number) => void }) {
  useEffect(() => {
    const timer = window.setTimeout(() => gone(id), RIPPLE_MS);
    return () => window.clearTimeout(timer);
  }, [id, gone]);
  return <span className="now-ripple" />;
}

// ============================================================================
// Lights
// ============================================================================

interface LightProps {
  light: LightVM;
  tall: number;
  lit: number | undefined;
  /** The rings going out from it now, as their ids in one string, so that a light with none is not drawn again. */
  ringing: string;
  gone: (id: number) => void;
}

function drawing(light: LightVM, tall: number, lit: number | undefined): React.CSSProperties {
  const style: Record<string, string | number> = { '--beam': light.color, '--tall': `${tall}%` };
  if (lit !== undefined) {
    const { pale, bloom } = radiance(lit);
    style['--pale'] = `${(pale * 100).toFixed(1)}%`;
    style['--bloom'] = Number(bloom.toFixed(3));
  }
  return style as React.CSSProperties;
}

const Light = memo(function Light({ light, tall, lit, ringing, gone }: LightProps) {
  const sheet = useLayer(lightLayer(light.area));
  const ids = ringing === '' ? [] : ringing.split(' ').map(Number);
  return (
    <button
      type="button"
      className="now-light"
      aria-label={light.ariaLabel}
      aria-haspopup="dialog"
      data-lit={lit === undefined ? undefined : 'true'}
      data-answering={ids.length > 0 ? 'true' : undefined}
      onClick={sheet.show}
      style={drawing(light, tall, lit)}
    >
      <span className="now-water" aria-hidden="true">
        <span className="now-ring" />
        {ids.map(id => (
          <Ripple key={id} id={id} gone={gone} />
        ))}
        <span className="now-beam" />
        <span className="now-halo" />
      </span>
      <span className="now-light-label">{light.label}</span>
    </button>
  );
});

export interface LightsProps {
  lights: LightVM[];
  /** False until the first projection. What is drawn before it is not something to hold on to. */
  ready: boolean;
}

export const Lights = memo(function Lights({ lights, ready }: LightsProps) {
  const covered = useLayers().some(id => id === 'pulse' || id.startsWith('sheet:'));
  const { rings, gone } = useRings(covered);

  const [seen, setSeen] = useState({ lights, ready });
  const waits = covered && seen.ready;
  if (!waits && (seen.lights !== lights || seen.ready !== ready)) setSeen({ lights, ready });
  const drawn = waits ? seen.lights : lights;

  const ringing = (area: Area) =>
    rings
      .filter(ring => ring.area === area && !ring.waiting)
      .map(ring => ring.id)
      .join(' ');

  return (
    <div className="now-lights" role="group" aria-label="The five lights">
      {lights.map((light, index) => (
        <Light
          key={light.area}
          light={light}
          tall={drawn[index].tall}
          lit={drawn[index].lit}
          ringing={ringing(light.area)}
          gone={gone}
        />
      ))}
    </div>
  );
});
