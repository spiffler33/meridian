/**
 * Whose day it is.
 *
 * The owner says in Direction which time zone they live by, and after a flight
 * the phone says something else. There were two answers to "what is today": the
 * lights went by the owner's zone and every older view by the phone's, so for
 * some hours of the day the two halves of the app were on different dates. This
 * is the one answer, and `getToday` is made from it.
 *
 * The zone is read from the profile (`services/ownerZone`), which takes a moment
 * on a launch. Until then, and for a profile that names none, it is the device's.
 */

import { dayKey, deviceTimeZone } from './calendar';

let zone: string | null = null;
const listeners = new Set<() => void>();

export function ownerZone(): string {
  return zone ?? deviceTimeZone();
}

/** The local day an instant falls on, for the owner. */
export function ownerDay(atMs: number): string {
  return dayKey(atMs, ownerZone());
}

/** Null goes back to the device's. */
export function setOwnerZone(next: string | null): void {
  if (next === zone) return;
  const before = ownerZone();
  zone = next;
  if (ownerZone() === before) return;
  for (const listener of [...listeners]) listener();
}

/** Be told when the answer changes: today may be another day. */
export function subscribeZone(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
