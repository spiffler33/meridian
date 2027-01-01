/**
 * Every address Meridian has ever had, and where each one lands now.
 *
 * This is the one place the mapping is written down. `hooks/useNavigation` owns
 * the history and reads and writes every address through here; the crash
 * screen's ways out are checked against it; routes.test.ts asks the whole table.
 *
 * The app has been rearranged more than once under the same addresses, and a
 * link somebody kept is theirs. So an address is never refused. What it names is
 * opened wherever that lives today, with its day, its year and its record still
 * on it, and one the app never gave out opens Now.
 *
 *   address                         lands on
 *   ------------------------------  --------------------------------------------
 *   nothing, #view=now              Now
 *   #view=direction                 Direction
 *   #view=year&year=Y&date=D        Year, on Y
 *   #/read/<surface>/<item…>        Read, on exactly that item
 *   #view=read                      Read, where it was left
 *   #view=settings                  Settings
 *   #view=pulse                     Pulse history
 *   #view=tower                     Now, with the commitments open over it
 *   #view=habits&date=D             Year, with the sheet for D open over it
 *   #view=today&date=D              the same. The first builds called a day this
 *   #view=habits                    older records: the checklist, as a record
 *   #view=records                   the same
 *   #view=week&date=D               Year, on D's year. A week was a page once
 *   anything else                   Now
 *
 * Two grammars. Read addresses itself with a path, because citations resolve to
 * those addresses and have to keep resolving; everything else is a query. Both
 * are machine-written, so they are split on their separators and never guessed
 * at: a part that is not what it should be is left out, not repaired.
 *
 * Pure. It is handed the text after the `#` and hands text back; it has no
 * clock, so what an address leaves out comes back as null for the caller to
 * fill in with today.
 */

import type { ReadSurface, ViewType } from '../types';
import { formatDate, parseDate } from '../utils/dates';

/** Where the Read view is pointed: a surface, plus the item path inside it. */
export interface ReadRoute {
  surface: ReadSurface;
  item: string[];
}

/** What an address says, in the app's own terms. Null is "it does not say". */
export interface Address {
  view: ViewType;
  /** `YYYY-MM-DD`, and always a day that exists. */
  date: string | null;
  year: number | null;
  read: ReadRoute | null;
  /**
   * What is opened over the page the address lands on. A day used to be a page,
   * and so did Tower; both are sheets now, so each is asked for once, on
   * arriving.
   */
  opens: { day: string } | 'commitments' | null;
}

/** Where a launch with nothing in the address lands, and what `0` returns to. */
export const HOME: ViewType = 'now';

export const READ_SURFACES: readonly ReadSurface[] = ['brief', 'tape', 'chart', 'canon', 'essay', 'library', 'raw'];

/** Where Read opens when nothing says otherwise. */
export const READ_HOME: ReadRoute = { surface: 'tape', item: [] };

/** What a view is called in an address, and the view that is today. */
const NAMED: Readonly<Record<string, ViewType>> = {
  now: 'now',
  direction: 'direction',
  year: 'year',
  read: 'read',
  settings: 'settings',
  pulse: 'pulse',
  records: 'records',
  // Retired names. Nothing writes these any more.
  tower: 'now',
  habits: 'records',
  today: 'records',
  week: 'year',
};

// ============================================================================
// Reading an address
// ============================================================================

/** A segment that is not valid percent-encoding is a segment, not a crash. */
function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/**
 * `/read/canon/<doc>/<day>` → that item. Null for anything that is not a Read
 * path at all.
 *
 * An item belongs to the surface it was named on. When the surface is one this
 * build does not have, the item is dropped with it: carried over to another
 * surface it would be an address for something nobody cited.
 */
function readPath(hash: string): ReadRoute | null {
  if (hash !== '/read' && !hash.startsWith('/read/')) return null;
  const [, , name, ...rest] = hash.split('/');
  const surface = READ_SURFACES.find(known => known === name);
  if (surface === undefined) return { ...READ_HOME };
  return { surface, item: rest.filter(segment => segment.length > 0).map(decodeSegment) };
}

/**
 * A day that exists, or null. The round trip is the whole check: it refuses 30
 * February, `2027-1-5`, and a word, each of which would otherwise become the
 * key some record is written under.
 */
function dayOf(value: string | null): string | null {
  return value !== null && formatDate(parseDate(value)) === value ? value : null;
}

function yearOf(value: string | null): number | null {
  const year = Number(value ?? '');
  return Number.isInteger(year) && year >= 1000 && year <= 9999 ? year : null;
}

/** What an address means. Takes the hash with or without its `#`; never throws and never refuses. */
export function parseAddress(hash: string): Address {
  const text = hash.startsWith('#') ? hash.slice(1) : hash;

  const read = readPath(text);
  // A read address carries no day and no year, and says so.
  if (read !== null) return { view: 'read', date: null, year: null, read, opens: null };

  const params = new URLSearchParams(text);
  const name = params.get('view') ?? '';
  const view = Object.hasOwn(NAMED, name) ? NAMED[name] : HOME;
  const date = dayOf(params.get('date'));
  const said = yearOf(params.get('year'));
  // A day is in a year, so a dated address with no year has still said which.
  const implied = date === null ? null : Number(date.slice(0, 4));
  // On an old week address the year was the Year page's, left over from the
  // last visit to it. The week it shows is the day's.
  const year = name === 'week' ? (implied ?? said) : (said ?? implied);
  // A day's own page, from either of the builds that had one.
  if (date !== null && (name === 'habits' || name === 'today')) return { view: 'year', date, year: implied, read: null, opens: { day: date } };
  // What is to be done was never a day's, whatever day the address was left showing.
  if (name === 'tower') return { view, date: null, year: null, read: null, opens: 'commitments' };
  return { view, date, year, read: null, opens: null };
}

// ============================================================================
// Writing one
// ============================================================================

/** The address of a Read item. Every segment is encoded: a cited span is prose, slashes and quotes included. */
export function readAddress({ surface, item }: ReadRoute): string {
  return `#/${['read', surface, ...item.map(encodeURIComponent)].join('/')}`;
}

/** The address of any other view, with the day and year the session is on. */
export function viewAddress(view: Exclude<ViewType, 'read'>, date: string, year: number): string {
  return `#${new URLSearchParams({ view, date, year: String(year) }).toString()}`;
}
