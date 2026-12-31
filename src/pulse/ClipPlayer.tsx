/**
 * One recording, playable: a control and how far along it is.
 *
 * It looks like whatever it sits in — the capture sheet's paper or the Pulse
 * page's palette — because its classes take their colours from the surroundings
 * (see `capture.css`). See `playback.ts` for why it is not an `<audio>`.
 */

import { useEffect, useRef, useState } from 'react';

import { Icon } from '../components/lake/icons';
import { play } from './playback';
import type { Playback } from './playback';
import { clock } from './time';

type Standing = 'still' | 'loading' | 'playing' | 'paused' | 'unplayable';

const LABEL: Readonly<Record<Standing, string>> = {
  still: 'Play',
  loading: 'Play',
  playing: 'Pause',
  paused: 'Play',
  unplayable: 'Play',
};

export function ClipPlayer({
  load,
  durationMs,
  name,
}: {
  load: () => Promise<ArrayBuffer>;
  durationMs: number;
  /** What is being played, for whoever cannot see it: "the recording from 14:15". */
  name: string;
}) {
  const [standing, setStanding] = useState<Standing>('still');
  const [position, setPosition] = useState(0);
  const playback = useRef<Playback | null>(null);
  const loading = useRef<AbortController | null>(null);

  // Sound does not outlive the thing it came from: closing the sheet, leaving
  // the page and throwing the recording away all end here.
  useEffect(
    () => () => {
      loading.current?.abort();
      playback.current?.stop();
      playback.current = null;
    },
    []
  );

  useEffect(() => {
    if (standing !== 'playing') return;
    const timer = window.setInterval(() => setPosition(playback.current?.position() ?? 0), 250);
    return () => window.clearInterval(timer);
  }, [standing]);

  const start = async () => {
    const attempt = new AbortController();
    loading.current = attempt;
    setPosition(0);
    setStanding('loading');
    try {
      const started = await play(
        load,
        () => {
          playback.current = null;
          setPosition(0);
          setStanding('still');
        },
        attempt.signal
      );
      if (started === null) return;
      playback.current = started;
      setStanding('playing');
    } catch (error) {
      if (attempt.signal.aborted) return;
      if (import.meta.env.DEV) console.error('Failed to play a recording:', error);
      setStanding('unplayable');
    }
  };

  const press = () => {
    if (standing === 'loading') return;
    if (standing === 'playing') {
      playback.current?.pause();
      setStanding('paused');
    } else if (standing === 'paused') {
      playback.current?.resume();
      setStanding('playing');
    } else {
      void start();
    }
  };

  const running = standing === 'playing' || standing === 'paused';
  return (
    <span className="pc-player">
      <button type="button" className="pc-play" aria-label={`${LABEL[standing]} ${name}`} onClick={press}>
        <Icon name={standing === 'playing' ? 'pause' : 'play'} size="1.25em" />
      </button>
      <span className="pc-time">
        {running ? `${clock(position)} of ${clock(durationMs)}` : clock(durationMs)}
      </span>
      {standing === 'unplayable' ? (
        <span role="alert">This browser cannot play it. It is still here.</span>
      ) : null}
    </span>
  );
}
