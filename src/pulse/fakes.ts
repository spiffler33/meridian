/**
 * Hand-written stand-ins for the microphone, the recorder and the browser's
 * recogniser. Tests only; nothing in the app imports this.
 *
 * They follow the specifications where it matters to what is being tested — a
 * recorder hands over its last piece in a task of its own after `stop`, throws
 * when stopped twice, and a track stopped by the page does not report itself
 * ended — and nowhere else. They prove what this code does with a browser that
 * behaves like that. They are not evidence about any real one.
 */

/** The next turn of the event loop, where the real things deliver their events. */
const later = (work: () => void): void => void setTimeout(work, 0);

export class FakeTrack {
  readonly kind = 'audio';
  readyState: 'live' | 'ended' = 'live';
  onended: (() => void) | null = null;
  onmute: (() => void) | null = null;
  onunmute: (() => void) | null = null;

  /** The page letting go. No event: the page already knows. */
  stop(): void {
    this.readyState = 'ended';
  }

  /** The device went away. */
  end(): void {
    this.readyState = 'ended';
    this.onended?.();
  }

  /** Something else took the microphone: a call, another app. */
  mute(): void {
    this.onmute?.();
  }

  /** And gave it back. */
  unmute(): void {
    this.onunmute?.();
  }
}

export class FakeStream {
  readonly track = new FakeTrack();
  getTracks = () => [this.track];
  getAudioTracks = () => [this.track];
}

type Bytes = readonly number[];

export class FakeMediaRecorder {
  static supported: readonly string[] = [];
  static made: FakeMediaRecorder[] = [];
  static failToMake: Error | null = null;
  static failToStart: Error | null = null;
  /** A recorder that is told to stop and never says it has. */
  static neverStops = false;

  static isTypeSupported(type: string): boolean {
    return FakeMediaRecorder.supported.includes(type);
  }

  state: 'inactive' | 'recording' = 'inactive';
  timeslice: number | null = null;
  readonly mimeType: string;
  readonly stream: FakeStream;
  /** What `stop` will hand over as the last piece. */
  lastPiece: Bytes = [];
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: (() => void) | null = null;

  constructor(stream: FakeStream, options: { mimeType: string }) {
    if (FakeMediaRecorder.failToMake !== null) throw FakeMediaRecorder.failToMake;
    this.stream = stream;
    this.mimeType = options.mimeType;
    FakeMediaRecorder.made.push(this);
  }

  start(timeslice: number): void {
    if (FakeMediaRecorder.failToStart !== null) throw FakeMediaRecorder.failToStart;
    this.state = 'recording';
    this.timeslice = timeslice;
  }

  /** A timeslice has gone by with this much in it. */
  hear(...bytes: Bytes): void {
    this.ondataavailable?.({ data: new Blob([new Uint8Array(bytes)], { type: this.mimeType }) });
  }

  stop(): void {
    if (this.state === 'inactive') throw new DOMException('already stopped', 'InvalidStateError');
    this.state = 'inactive';
    if (FakeMediaRecorder.neverStops) return;
    later(() => {
      this.hear(...this.lastPiece);
      this.onstop?.();
    });
  }

  /** It broke. The specification has it stop as well. */
  fail(): void {
    this.onerror?.();
  }

  /** Every track went away and the browser ended the recording itself. */
  endByItself(): void {
    this.state = 'inactive';
    later(() => {
      this.hear(...this.lastPiece);
      this.onstop?.();
    });
  }
}

export interface Microphone {
  /** How many times the page has asked for it. */
  asked: () => number;
  /** Every stream handed out, oldest first. */
  streams: FakeStream[];
  /** The recorder most recently made. */
  recorder: () => FakeMediaRecorder;
  /** Answer the next request with this instead of a stream. */
  refuse: (name: string) => void;
  /** Leave the browser's prompt on the screen. Returns the ways to answer it. */
  holdPrompt: () => { allow: () => void; refuse: (name: string) => void };
  /** True when no track handed out is still live. */
  released: () => boolean;
  uninstall: () => void;
}

export interface MicrophoneOptions {
  secure?: boolean;
  supported?: readonly string[];
  /** What the browser says about the permission, or nothing if it will not say. */
  permission?: 'granted' | 'denied' | 'prompt';
}

function define(target: object, name: string, value: unknown): () => void {
  const before = Object.getOwnPropertyDescriptor(target, name);
  Object.defineProperty(target, name, { value, configurable: true, writable: true });
  return () => {
    if (before === undefined) Reflect.deleteProperty(target, name);
    else Object.defineProperty(target, name, before);
  };
}

export function installMicrophone({
  secure = true,
  supported = ['audio/webm;codecs=opus', 'audio/webm'],
  permission,
}: MicrophoneOptions = {}): Microphone {
  FakeMediaRecorder.supported = supported;
  FakeMediaRecorder.made = [];
  FakeMediaRecorder.failToMake = null;
  FakeMediaRecorder.failToStart = null;
  FakeMediaRecorder.neverStops = false;

  const streams: FakeStream[] = [];
  let asked = 0;
  let answer: () => Promise<FakeStream> = async () => grant();
  const grant = () => {
    const stream = new FakeStream();
    streams.push(stream);
    return stream;
  };
  const refusal = (name: string) => new DOMException('worded for a person, and differently in each browser', name);

  const undo = [
    define(window, 'isSecureContext', secure),
    define(navigator, 'mediaDevices', {
      getUserMedia: () => {
        asked += 1;
        return answer();
      },
    }),
    define(window, 'MediaRecorder', FakeMediaRecorder),
    define(
      navigator,
      'permissions',
      permission === undefined
        ? undefined
        : {
            query: async () => ({ state: permission }),
          }
    ),
  ];

  return {
    asked: () => asked,
    streams,
    recorder: () => {
      const made = FakeMediaRecorder.made.at(-1);
      if (made === undefined) throw new Error('nothing is being recorded');
      return made;
    },
    refuse: (name) => {
      answer = async () => {
        throw refusal(name);
      };
    },
    holdPrompt: () => {
      let allow: () => void = () => undefined;
      let refuse: (name: string) => void = () => undefined;
      const held = new Promise<FakeStream>((resolve, reject) => {
        allow = () => resolve(grant());
        refuse = (name) => reject(refusal(name));
      });
      answer = () => held;
      return { allow: () => allow(), refuse: (name) => refuse(name) };
    },
    released: () => streams.every((stream) => stream.track.readyState === 'ended'),
    uninstall: () => {
      for (const restore of undo) restore();
    },
  };
}

/** Put the page on or off the screen, the way a phone does. */
export function setVisible(visible: boolean): void {
  Object.defineProperty(document, 'visibilityState', {
    value: visible ? 'visible' : 'hidden',
    configurable: true,
  });
  document.dispatchEvent(new Event('visibilitychange'));
}

/**
 * Web Locks, as far as this app asks: a lock is held until the promise its
 * holder returned settles, and is gone only in a later turn. That gap is the
 * part worth having here.
 */
export function installLocks(): { hold: (name: string) => () => void; uninstall: () => void } {
  const held = new Map<string, number>();
  const take = (name: string) => held.set(name, (held.get(name) ?? 0) + 1);
  const drop = (name: string) => {
    const left = (held.get(name) ?? 1) - 1;
    if (left === 0) held.delete(name);
    else held.set(name, left);
  };
  const undo = define(navigator, 'locks', {
    request: async (name: string, work: () => Promise<unknown>) => {
      take(name);
      try {
        return await work();
      } finally {
        await new Promise<void>((resolve) => later(resolve));
        drop(name);
      }
    },
    query: async () => ({ held: Array.from(held.keys()).map((name) => ({ name })) }),
  });
  return {
    /** Another tab, holding one. */
    hold: (name) => {
      take(name);
      return () => drop(name);
    },
    uninstall: undo,
  };
}

// ============================================================================
// The browser's recogniser
// ============================================================================

export class FakeRecogniser {
  static made: FakeRecogniser[] = [];
  static failToStart: Error | null = null;

  lang = '';
  continuous = false;
  interimResults = true;
  running = false;
  stopped = 0;
  aborted = 0;
  onresult: ((event: { results: ArrayLike<{ isFinal: boolean } & ArrayLike<{ transcript: string }>> }) => void) | null =
    null;
  onerror: ((event: { error: string }) => void) | null = null;
  onend: (() => void) | null = null;

  constructor() {
    FakeRecogniser.made.push(this);
  }

  start(): void {
    if (FakeRecogniser.failToStart !== null) throw FakeRecogniser.failToStart;
    this.running = true;
  }

  stop(): void {
    this.stopped += 1;
  }

  abort(): void {
    this.aborted += 1;
    this.running = false;
  }

  /** Everything it has settled on so far, and optionally a guess it has not. */
  settle(transcripts: readonly string[], guess?: string): void {
    const results = transcripts.map((transcript) => Object.assign([{ transcript }], { isFinal: true }));
    if (guess !== undefined) results.push(Object.assign([{ transcript: guess }], { isFinal: false }));
    this.onresult?.({ results });
  }

  fail(error: string): void {
    this.onerror?.({ error });
  }

  end(): void {
    this.running = false;
    this.onend?.();
  }
}

/** Returns the way to take it off the page again. */
export function installRecogniser(): () => void {
  FakeRecogniser.made = [];
  FakeRecogniser.failToStart = null;
  return define(window, 'webkitSpeechRecognition', FakeRecogniser);
}
