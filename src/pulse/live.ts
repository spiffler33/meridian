/**
 * Which captures are being worked on right now, in this tab or any other.
 *
 * The pending store is shared by every tab, and a recording under way in one of
 * them looks, to the others, exactly like one that was cut off by a crash. A
 * second tab must not offer to discard it, or to type it out, while it is still
 * being spoken.
 *
 * Web Locks answer that precisely: a lock is held for as long as its tab is
 * alive and let go by the browser the moment it is not, so a crash needs no
 * timeout to be recognised. Where they are missing only this tab's own captures
 * are known, which is the whole answer on a phone.
 */

const PREFIX = 'meridian-pulse-capture:';

const here = new Set<string>();

function lockManager(): LockManager | null {
  const locks: LockManager | undefined = navigator.locks;
  return locks ?? null;
}

/** Mark one capture as being worked on. Returns the way to say it no longer is; safe to call twice. */
export function holdLive(id: string): () => void {
  here.add(id);
  let release: () => void = () => undefined;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  lockManager()
    ?.request(PREFIX + id, () => released)
    .catch(() => undefined);
  return () => {
    here.delete(id);
    release();
  };
}

/** The ids being worked on, everywhere this browser can see. */
export async function liveCaptures(): Promise<ReadonlySet<string>> {
  const live = new Set(here);
  try {
    const held = (await lockManager()?.query())?.held ?? [];
    for (const { name } of held) {
      if (name !== undefined && name.startsWith(PREFIX)) live.add(name.slice(PREFIX.length));
    }
  } catch {
    // Not answered. This tab's own are still known.
  }
  return live;
}

/**
 * Whether anything is being captured in this tab at this moment.
 *
 * For whoever is about to do something abrupt to the page — the service worker
 * reloading it for a new build, above all. What has been recorded so far would
 * survive that, but the owner would be talking to a page that has gone.
 */
export function captureInProgress(): boolean {
  return here.size > 0;
}
