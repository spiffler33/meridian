/**
 * Carrying out what a note only proposed.
 *
 * The morning, a stretch of days, something undertaken: none of these is a
 * habit check, so none is ever done because a note said so. Each is called from
 * the owner's own tap on a control that says what it will do, through the same
 * commands the rest of the app uses for the same thing, and each hands back the
 * way to undo exactly itself.
 *
 * Every record made here is named for the note and for the proposal, so a
 * second tap, a retry after a failure and a tap after an undo all arrive at one
 * record. What was accepted by hand stands by itself from then on: correcting
 * the note later takes back what the note recorded, not what the owner agreed to.
 */

import { instantAtMinute } from '../direction/time';
import type { Commitment } from '../direction/types';
import { WHOLE_MORNING } from '../interpret/contract';
import type { OpenCommitment, Proposal } from '../interpret/effects';
import type { SavedNote } from '../interpret/request';
import { dayKey } from '../lib/calendar';
import { readAreaLinkRows, readAreaReportRows, readExchangeRows } from '../lib/directionRows';
import { hydrate, readTowerItemRows } from '../lib/entities';
import { compareCodeUnits } from '../lib/order';
import { createTowerItem, deleteTowerItem, updateTowerItem } from './data';
import {
  addAreaReport,
  completeCommitment,
  getAreaLink,
  getLastCommand,
  removeAreaLink,
  removeAreaReport,
  removeContext,
  saveContext,
  setAreaLink,
  undoLastCommand,
} from './direction';
import { exchangeCommitments, towerCommitments } from './directionInput';

/** Takes back one thing that was carried out. Rejects when it no longer can, having changed nothing. */
export type Undo = () => Promise<void>;

/** The owner chose something that is no longer there to be changed. Carries no title: an error is the one string that ends up in a console. */
function gone(): Error {
  return new Error('that is no longer open, so nothing was changed');
}

// ============================================================================
// What a note could be about
// ============================================================================

/** Which of the open ones are worth offering. More than this is a list to manage, and there is a place for that. */
const MOST_CHOICES = 5;

const TOWER = 'tower:';

/** When something is due, for putting the nearest first. A day with no time on it counts as its end. */
function dueOrder(item: Commitment, zone: string): number {
  if (item.dueMs !== undefined) return item.dueMs;
  return item.dueDay === undefined ? Number.POSITIVE_INFINITY : instantAtMinute(item.dueDay, 24 * 60, zone);
}

/** What the owner has open and could be talking about: pinned first, then the soonest due. Read from this device and sent nowhere. */
export async function openCommitments(nowMs: number, zone: string): Promise<OpenCommitment[]> {
  await hydrate();
  const links = new Map(readAreaLinkRows().map((row) => [row.id, row]));
  return [
    ...exchangeCommitments(readExchangeRows(), links),
    ...towerCommitments(readTowerItemRows(), links, dayKey(nowMs, zone)),
  ]
    .filter((item) => item.status === 'open' && !item.isEvent)
    .sort(
      (a, b) =>
        Number(b.pinned) - Number(a.pinned) || dueOrder(a, zone) - dueOrder(b, zone) || compareCodeUnits(a.ref, b.ref)
    )
    .slice(0, MOST_CHOICES)
    .map(({ ref, title }) => ({ ref, title, movable: ref.startsWith(TOWER) }));
}

/** What has been said of any work morning so far. */
export async function coveredMornings(): Promise<{ day: string; part: string }[]> {
  await hydrate();
  return readAreaReportRows().flatMap(({ day, morningPart }) => (morningPart === null ? [] : [{ day, part: morningPart }]));
}

// ============================================================================
// Doing it
// ============================================================================

const recordFor = (note: SavedNote, proposal: Proposal): string => `${note.id}:${proposal.id}`;
const sourceOf = (note: SavedNote): string => `pulse:${note.id}`;

/**
 * Carry out one proposal. `ref` is which open commitment it is about, where the
 * proposal offered a choice. Resolves once it is durable on this device.
 */
export async function carryOut(
  note: SavedNote,
  proposal: Proposal,
  { ref, zone }: { ref: string | null; zone: string }
): Promise<Undo> {
  switch (proposal.kind) {
    case 'morning':
      return coverMorning(note, proposal);
    case 'context':
      return addContext(note, proposal);
    case 'commitment':
      return changeCommitment(note, proposal, ref, zone);
  }
}

async function coverMorning(note: SavedNote, { day, parts, whole }: Extract<Proposal, { kind: 'morning' }>): Promise<Undo> {
  const ids: string[] = [];
  for (const part of whole ? [WHOLE_MORNING] : parts.map((one) => one.id)) {
    // The same name the chips picked by hand give it, so doing both is one report.
    const id = `${note.id}:morning:${part}`;
    await addAreaReport({
      id,
      areas: ['work'],
      stance: null,
      morningPart: part,
      day,
      atMs: Date.now(),
      sourceRef: sourceOf(note),
    });
    ids.push(id);
  }
  return async () => {
    for (const id of ids) await removeAreaReport(id);
  };
}

async function addContext(note: SavedNote, proposal: Extract<Proposal, { kind: 'context' }>): Promise<Undo> {
  const { label, from, to, areas, effect } = proposal.context;
  const id = recordFor(note, proposal);
  await saveContext(
    {
      id,
      label,
      startDay: from,
      endDay: to,
      areas,
      effect,
      strength: 'soft',
      provenance: { source: 'pulse', ref: sourceOf(note) },
    },
    'journal'
  );
  return () => removeContext(id);
}

async function changeCommitment(
  note: SavedNote,
  proposal: Extract<Proposal, { kind: 'commitment' }>,
  ref: string | null,
  zone: string
): Promise<Undo> {
  const { change, title, dueDay, dueMinute } = proposal.commitment;
  const dueAtMs = dueDay === null || dueMinute === null ? null : instantAtMinute(dueDay, dueMinute, zone);

  if (change === 'new') {
    const id = recordFor(note, proposal);
    await createTowerItem({ text: title, expectsBy: dueDay }, { id });
    // A time was said out loud and has just been agreed to, so it is a real one.
    if (dueAtMs !== null) await setAreaLink(TOWER + id, { dueAtMs });
    return async () => {
      await deleteTowerItem(id);
      await removeAreaLink(TOWER + id);
    };
  }

  if (ref === null || !proposal.choices.some((choice) => choice.ref === ref)) throw gone();
  if (change === 'finished') return finish(ref);
  return move(ref, dueDay, dueAtMs);
}

async function finish(ref: string): Promise<Undo> {
  const command = await completeCommitment(ref, Date.now());
  if (command === null) throw gone();
  return async () => {
    // Only this completion. Something finished since is not this line's to take back.
    if ((await getLastCommand())?.id !== command.id) throw gone();
    if ((await undoLastCommand()) !== 'undone') throw gone();
  };
}

/**
 * To another day, and to the time on it if one was said. Said without a time it
 * loses the one it had: five o'clock on the old day was never five o'clock on
 * the new one.
 */
async function move(ref: string, dueDay: string | null, dueAtMs: number | null): Promise<Undo> {
  await hydrate();
  const id = ref.slice(TOWER.length);
  const item = ref.startsWith(TOWER) ? readTowerItemRows().find((row) => row.id === id) : undefined;
  // A deadline an assistant sent is the sender's to move: it would only move back.
  if (item === undefined || item.status === 'done') throw gone();
  const link = await getAreaLink(ref);
  const was = { expectsBy: item.expects_by, dueAtMs: link === null || link.dueAt === null ? null : Date.parse(link.dueAt) };
  await updateTowerItem(id, { expectsBy: dueDay });
  await setAreaLink(ref, { dueAtMs });
  return async () => {
    await updateTowerItem(id, { expectsBy: was.expectsBy });
    await setAreaLink(ref, { dueAtMs: was.dueAtMs });
  };
}
