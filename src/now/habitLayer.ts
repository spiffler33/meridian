/**
 * The layer a habit's own sheet opens on, and back again.
 *
 * It sits above whatever it was opened from — a light's sheet, or the journal —
 * so Back closes it and leaves that as it was. It begins with `sheet:` like
 * every other, which is what keeps a waiting update from reloading the page
 * under it (lib/quietReload.ts).
 */

const PREFIX = 'sheet:habit:';

export function habitLayer(goalId: string): string {
  return `${PREFIX}${goalId}`;
}

/** The habit whose sheet is open, if one is. */
export function openHabit(layers: readonly string[]): string | null {
  const layer = layers.find(id => id.startsWith(PREFIX));
  return layer === undefined ? null : layer.slice(PREFIX.length);
}
