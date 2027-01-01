/**
 * Now — Lakeside, and the Field Journal.
 *
 * One view in two positions over one painting (docs/meridian-2027/DESIGN.md is
 * the decision). At rest the lake fills the screen and says one thing; open,
 * the same scene lifts and the same direction becomes the first line on paper.
 * Nothing is swapped on the way: the painting is mounted once and moved, and
 * so are the five lights.
 *
 * Purely presentational. It draws a `NowModel` and calls its commands; it does
 * not know what time it is, what is next, or where any of it came from.
 *
 *
 * How the composition meets a real screen
 * ---------------------------------------
 * The approved composition is 393 × 852 with the painting full width. It is
 * always drawn at the width of the frame, never stretched, never scaled to
 * fill, and when a screen is a different shape the scene gives way in a fixed
 * order (the arithmetic is "The measures" in now.css):
 *
 *   1. SHORTER: THE SKY GOES FIRST. The composition is anchored to the bottom
 *      of the screen and the top of the sky slides out of view. An installed
 *      iPhone is this case — its system bar covers exactly the strip of sky
 *      the specimen drew a system bar on — so there every landmark, light and
 *      control lands where the design has it on the glass. The mark is held
 *      whole, and its press area reaches down instead of up.
 *   2. SHORTER STILL: THE WATER DRAWS IN. In a browser with its toolbars
 *      showing, once the sky holds only the mark and a two-line heading, the
 *      gaps between the shore, the lights, the pill and the microphone close
 *      in proportion. The truck and the cabin keep their place on the
 *      painting, everything keeps its size, and the paper is a little shorter
 *      and scrolls.
 *   3. VERY SHORT (about 5:8 and under): the pill and the microphone share a
 *      row.
 *   4. TALLER: more of the painting's own sky colour above it.
 *   5. WIDE: the same portrait, fitted to the height and centred on a calm
 *      ground. Never a lake cropped across a monitor.
 *   6. A PHONE ON ITS SIDE: the painting keeps the truck, the cabin and the
 *      lights on one side; the words, and the paper, take the other.
 */

import { useCallback, useId, useLayoutEffect, useRef, useState } from 'react';

import lake from '../assets/lakeside/lake.webp';
import { SheetBoundaryContext } from '../components/lake/Sheet';
import { Icon } from '../components/lake/icons';
import { useLayer } from '../hooks/useLayer';
import { isLayerOpen } from '../lib/layers';
import './habits.css';
import { GoalSheet } from './GoalSheet';
import { HabitSheet } from './HabitSheet';
import { Journal } from './Journal';
import { Lights } from './Lights';
import './now.css';
import { BackupSheet, LightSheet, WhySheet } from './sheets';
import { GatewayContext } from './morning';
import { createTravel } from './travel';
import { useHabits } from './useHabits';
import { usePaperFit } from './usePaperFit';
import type { DirectionGateway } from '../views/direction/gateway';
import type { NowModel } from './viewModel';

export interface NowViewProps {
  model: NowModel;
  /**
   * Rendered inside the scene's sheet boundary. The shell passes the Pulse
   * capture sheet here, so that it rises inside the same frame as the lake.
   */
  children?: React.ReactNode;
  /** Direction's door to the store, for changing a habit from inside its light. Without one, that is done in Direction. */
  gateway?: DirectionGateway;
}

const PAINTING: React.CSSProperties = { backgroundImage: `url(${lake})` };

/**
 * What to say aloud when the heading changes while the owner is here: once,
 * whichever position is showing. Both positions carry the words, so neither of
 * them is a live region. Only the heading counts — a supporting line with a
 * countdown in it changes every minute, and nobody asked to hear that.
 */
function useHeadingNews(ready: boolean, headline: string, caption: string | null): string {
  const heading = ready ? headline : null;
  const [heard, setHeard] = useState(heading);
  const [news, setNews] = useState('');
  if (heading !== heard) {
    setHeard(heading);
    setNews(heard === null || heading === null ? '' : [heading, caption].filter(Boolean).join('. '));
  }
  return news;
}

export function NowView({ model, children, gateway }: NowViewProps) {
  const { view, commands } = model;
  const { ready } = view;

  const journal = useLayer('journal');
  const why = useLayer('sheet:why');
  const backup = useLayer('sheet:backup');
  const { open, show, hide } = journal;

  const paperId = useId();
  const news = useHeadingNews(ready, view.headline, view.caption);
  // One of these for the scene: a circle tapped in a sheet, in a habit's month
  // and on the paper is the same circle.
  const habits = useHabits(model.habits);

  // The frame, held in state because the sheets draw inside it and need the
  // element itself.
  const [frame, setFrame] = useState<HTMLElement | null>(null);

  const pillRef = useRef<HTMLButtonElement>(null);
  const paperRef = useRef<HTMLElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const foldRef = useRef<HTMLButtonElement>(null);

  // The engine, and the position it starts from. A scene mounted with the
  // journal already open — a reload, or coming Back from another view — is
  // painted open: the first frame has it at 1 and nothing travels.
  const [travel] = useState(() => createTravel(open));
  const [firstTravel] = useState(() => (open ? 1 : 0));

  useLayoutEffect(() => {
    const pill = pillRef.current;
    const paper = paperRef.current;
    const page = pageRef.current;
    if (!frame || !pill || !paper || !page) return;
    return travel.attach({ frame, pill, paper, page }, { show, hide, isOpen: () => isLayerOpen('journal') });
  }, [travel, frame, show, hide]);

  // True when the last Back came with a transition of the browser's own.
  const browserMoved = useRef(false);

  useLayoutEffect(() => {
    travel.follow(open, browserMoved.current);
    browserMoved.current = false;
  }, [travel, open]);

  usePaperFit(frame, pageRef, view, open);

  // ── Focus ────────────────────────────────────────────────────────────────
  //
  // A key that opens the journal goes with it, to the fold; a key that closes
  // it goes back to whatever opened it. A finger is left where it is. The
  // close can come from anywhere — Escape is the shell's, Back is the
  // browser's — so what is remembered is the last thing touched, not who asked.

  const byKey = useRef(false);
  const opener = useRef<HTMLButtonElement | null>(null);

  useLayoutEffect(() => {
    const listening = new AbortController();
    const { signal } = listening;
    const by = (keys: boolean) => () => {
      byKey.current = keys;
      // A light shows that it has the keyboard only to somebody using one. The
      // browser's own rule is not enough: it can show a ring for focus that was
      // handed back to a light by a sheet closed with a finger.
      frame?.toggleAttribute('data-keys', keys);
    };
    window.addEventListener('keydown', by(true), { signal, capture: true });
    window.addEventListener('pointerdown', by(false), { signal, capture: true });
    // Captured, so that it is known before the layers hear the same event.
    window.addEventListener('popstate', event => (browserMoved.current = event.hasUAVisualTransition === true), {
      signal,
      capture: true,
    });
    return () => listening.abort();
  }, [frame]);

  const wasOpen = useRef(open);
  useLayoutEffect(() => {
    if (wasOpen.current === open) return;
    wasOpen.current = open;
    if (!byKey.current) return;
    const target = open ? foldRef.current : (opener.current ?? pillRef.current);
    target?.focus({ preventScroll: true });
  }, [open]);

  const openJournal = useCallback(
    (event: React.MouseEvent<HTMLButtonElement>) => {
      opener.current = event.currentTarget;
      // A click with no count came from a key or from assistive technology.
      if (event.detail === 0) byKey.current = true;
      show();
    },
    [show]
  );
  const foldJournal = useCallback(
    (event: React.MouseEvent<HTMLButtonElement>) => {
      if (event.detail === 0) byKey.current = true;
      hide();
    },
    [hide]
  );

  return (
    <div className="now-stage">
      <main
        ref={setFrame}
        className="lk now-frame"
        aria-label="Now"
        data-open={open ? 'true' : undefined}
        style={{ '--travel': firstTravel } as React.CSSProperties}
      >
        <div className="now-comp">
          <div className="now-backdrop" style={PAINTING} />

          <button
            type="button"
            className="now-brand"
            aria-label="Meridian, open Direction"
            onClick={() => commands.goDirection()}
          >
            <span className="now-mark" aria-hidden="true" />
            MERIDIAN
          </button>

          <div className="now-overview" inert={open}>
            {ready ? (
              <div className="now-hero">
                <div className="now-kicker">{view.dateLabel}</div>
                <h1>
                  <button type="button" className="now-sky-action" aria-haspopup="dialog" onClick={why.show}>
                    <span className="now-headline">{view.headline}</span>
                    {view.caption ? <span className="now-caption">{view.caption}</span> : null}
                    <span className="now-sr">Why now?</span>
                  </button>
                </h1>
              </div>
            ) : null}

            <button
              type="button"
              className="now-place now-place-day"
              aria-label="Today, open Field Journal"
              aria-expanded={open}
              aria-controls={paperId}
              onClick={openJournal}
            >
              <span className="now-tag">
                <Icon name="calendar-days" />
                Today
              </span>
              <span className="now-stem" />
            </button>
            <button
              type="button"
              className="now-place"
              aria-label="Read at the cabin"
              onClick={() => commands.goRead()}
            >
              <span className="now-tag">
                <Icon name="book-open" />
                Read
              </span>
              <span className="now-stem" />
            </button>
          </div>

          <Lights lights={view.lights} ready={ready} />

          <div className="now-overview" inert={open}>
            <div className="now-later-row">
              <button
                ref={pillRef}
                type="button"
                className="now-later"
                aria-label={view.pill.ariaLabel}
                aria-expanded={open}
                aria-controls={paperId}
                onClick={openJournal}
              >
                {/* The control is there from the first frame. What is on it comes
                    once, with the rest of the words, rather than as "Today" and
                    then something else. */}
                {ready ? (
                  <>
                    {view.pill.time ? <span className="now-later-time">{view.pill.time}</span> : null}
                    <span className="now-later-text">{view.pill.text}</span>
                    <Icon name="chevron-up" />
                  </>
                ) : null}
              </button>
            </div>
            <button
              type="button"
              className="now-pulse"
              aria-label="Pulse, capture a note"
              onClick={() => commands.capture()}
            >
              <Icon name="mic" strokeWidth={2.05} />
            </button>
          </div>

          {view.backupFailing ? (
            <button
              type="button"
              className="now-backup"
              aria-label="Not everything is backed up"
              aria-haspopup="dialog"
              onClick={backup.show}
            >
              <span className="now-backup-tag">
                <Icon name="cloud-off" />
              </span>
            </button>
          ) : null}
        </div>

        <Journal
          id={paperId}
          view={view}
          commands={commands}
          habits={habits}
          open={open}
          onFold={foldJournal}
          paperRef={paperRef}
          pageRef={pageRef}
          foldRef={foldRef}
        />

        <div className="now-sr" role="status">
          {news}
        </div>

        {/* Not before the frame exists: a sheet that is already open on the
            first render would otherwise draw outside it and then move in. */}
        {frame ? (
          <SheetBoundaryContext.Provider value={frame}>
          <GatewayContext.Provider value={gateway ?? null}>
            <WhySheet model={model} />
            {view.lights.map(light => (
              <LightSheet key={light.area} model={model} light={light} habits={habits} editable={gateway !== undefined} />
            ))}
            {/* After the lights' own, because it opens over them. */}
            <HabitSheet
              habits={habits}
              lights={view.lights}
              ready={ready}
              goDirection={commands.goDirection}
              editable={gateway !== undefined}
            />
            {/* And this over either of them. */}
            {gateway === undefined ? null : <GoalSheet gateway={gateway} lights={view.lights} />}
            <BackupSheet />
            {children}
          </GatewayContext.Provider>
          </SheetBoundaryContext.Provider>
        ) : null}
      </main>
    </div>
  );
}
