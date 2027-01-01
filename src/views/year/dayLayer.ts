/**
 * The layer one day opens on, and back again. A `sheet:` like every other, which
 * is what keeps a waiting update from reloading the page under it
 * (`lib/quietReload`).
 */

const PREFIX = 'sheet:day:';

export function dayLayer(day: string): string {
  return `${PREFIX}${day}`;
}

/** The day whose sheet is open, if one is. */
export function openDay(layers: readonly string[]): string | null {
  return layers.find(layer => layer.startsWith(PREFIX))?.slice(PREFIX.length) ?? null;
}
