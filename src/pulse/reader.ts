/**
 * What reads a finished recording on this device, if the owner switched
 * anything on.
 *
 * Asked at the moment it matters — a sheet coming up, the list of waiting
 * recordings being shown — and never remembered across them, because the answer
 * changes in Settings, on another view, between one look and the next.
 */

import { useEffect, useState } from 'react';

import { chosenProvider } from './settings';
import { readsRecordings } from './transcription';
import type { RecordingReader } from './transcription';

/** The provider that can be handed a recording right now, or null. Rejects only if this device cannot be asked. */
export async function recordingReader(): Promise<RecordingReader | null> {
  const provider = await chosenProvider();
  if (!readsRecordings(provider)) return null;
  return (await provider.availability()).available ? provider : null;
}

/** The same, for a view: null until it is known, and looked up again when the app comes back to the screen. */
export function useRecordingReader(): RecordingReader | null {
  const [reader, setReader] = useState<RecordingReader | null>(null);

  useEffect(() => {
    let live = true;
    const look = () => {
      recordingReader().then(
        (found) => {
          if (live) setReader(found);
        },
        () => {
          // Not answered. Nothing is offered that might not be there.
          if (live) setReader(null);
        }
      );
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') look();
    };
    look();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      live = false;
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  return reader;
}
