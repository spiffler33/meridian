/**
 * The five lights across the water.
 *
 * Always five, always in the same order, always tappable — at rest on the open
 * lake, and just above the paper when the journal is up. Colour says which
 * area it is and never how it is doing; the words in the accessible name do
 * that, and an area nothing is known about still has a light.
 */

import { memo } from 'react';

import { useLayer } from '../hooks/useLayer';
import type { LightVM } from './viewModel';

/** The layer a light's sheet opens on. */
export function lightLayer(area: LightVM['area']): string {
  return `sheet:light:${area}`;
}

const Light = memo(function Light({ light }: { light: LightVM }) {
  const sheet = useLayer(lightLayer(light.area));
  return (
    <button
      type="button"
      className="now-light"
      aria-label={light.ariaLabel}
      aria-haspopup="dialog"
      onClick={sheet.show}
      style={{ '--beam': light.color, '--tall': `${light.tall}%` } as React.CSSProperties}
    >
      <span className="now-water" aria-hidden="true">
        <span className="now-ring" />
        <span className="now-beam" />
        <span className="now-halo" />
      </span>
      <span className="now-light-label">{light.label}</span>
    </button>
  );
});

export const Lights = memo(function Lights({ lights }: { lights: LightVM[] }) {
  return (
    <div className="now-lights" role="group" aria-label="The five lights">
      {lights.map(light => (
        <Light key={light.area} light={light} />
      ))}
    </div>
  );
});
