/**
 * The Field Journal: the paper that rises over the water.
 *
 * It says what the sky says — the same date, the same direction, the same
 * supporting line, from the same model — and then what follows today. Nothing
 * on it asserts that anything happened: an agenda row can be opened to read
 * its whole title, and that is all it can do.
 */

import { memo, useEffect, useState } from 'react';

import { Icon } from '../components/lake/icons';
import type { IconName } from '../components/lake/icons';
import type { Area } from '../direction/types';
import type { AgendaRowVM, NowCommands, NowViewModel } from './viewModel';

/**
 * An agenda icon wears its area's colour, deepened to be read on paper. The
 * first three are the specimen's; the other two are taken down by the same
 * amount. A row with no area is ink.
 */
const ICON_TINT: Readonly<Record<Area, string>> = {
  health: '#32805f',
  work: '#317caa',
  family: '#b96c29',
  build: '#b9552a',
  self: '#b4504a',
};
const NO_AREA_TINT = '#637878';

/** At a glance, three. Past that the page shows a fourth begin, and scrolls. */
const AT_A_GLANCE = 3;

function AgendaRow({ row }: { row: AgendaRowVM }) {
  const [whole, setWhole] = useState(false);
  const shortened = row.fullTitle !== row.title;
  const words = (
    <>
      <time>{row.time}</time>
      <Icon name={row.icon} style={{ color: row.area ? ICON_TINT[row.area] : NO_AREA_TINT }} />
      <span className="now-event-title">{whole ? row.fullTitle : row.title}</span>
      {row.interval ? <span className="now-interval">{row.interval}</span> : null}
    </>
  );
  return (
    <li className="now-row" data-next={row.isNext ? 'true' : undefined}>
      {shortened ? (
        <button type="button" className="now-event" aria-expanded={whole} onClick={() => setWhole(was => !was)}>
          {words}
        </button>
      ) : (
        <div className="now-event">{words}</div>
      )}
    </li>
  );
}

function DockItem({
  icon,
  label,
  current = false,
  onClick,
}: {
  icon: IconName;
  label: string;
  current?: boolean;
  onClick: (event: React.MouseEvent<HTMLButtonElement>) => void;
}) {
  return (
    <button type="button" className="now-dock-item" aria-current={current ? 'page' : undefined} onClick={onClick}>
      <Icon name={icon} />
      {label}
    </button>
  );
}

export interface JournalProps {
  id: string;
  view: NowViewModel;
  commands: NowCommands;
  open: boolean;
  /** Fold it: the header, and the dock's own Now. */
  onFold: (event: React.MouseEvent<HTMLButtonElement>) => void;
  paperRef: React.RefObject<HTMLElement | null>;
  pageRef: React.RefObject<HTMLDivElement | null>;
  foldRef: React.RefObject<HTMLButtonElement | null>;
}

export const Journal = memo(function Journal({
  id,
  view,
  commands,
  open,
  onFold,
  paperRef,
  pageRef,
  foldRef,
}: JournalProps) {
  const { action, agenda, allDay, calendarNote, choices, ready } = view;

  // Whether there is more below the last line on screen. Kept on the element
  // rather than in state: it changes with every scroll, and nothing in the
  // tree depends on it.
  useEffect(() => {
    const page = pageRef.current;
    if (!page) return;
    const mark = () => {
      const below = page.scrollHeight - page.clientHeight - page.scrollTop;
      page.dataset.more = below > 2 ? 'true' : 'false';
    };
    mark();
    page.addEventListener('scroll', mark, { passive: true });
    if (typeof ResizeObserver === 'undefined') return () => page.removeEventListener('scroll', mark);
    const sizes = new ResizeObserver(mark);
    sizes.observe(page);
    for (const child of page.children) sizes.observe(child);
    return () => {
      page.removeEventListener('scroll', mark);
      sizes.disconnect();
    };
  }, [pageRef, agenda.length, choices.length, ready]);

  // Folding puts the page back to its top, once it is out of sight, so the
  // next opening starts at the direction rather than wherever this one ended.
  useEffect(() => {
    if (open) return;
    const timer = window.setTimeout(() => pageRef.current?.scrollTo?.(0, 0), 450);
    return () => window.clearTimeout(timer);
  }, [open, pageRef]);

  const long = agenda.length > AT_A_GLANCE;

  return (
    <section ref={paperRef} id={id} className="now-paper" aria-label="Field Journal" inert={!open}>
      <button ref={foldRef} type="button" className="now-fold" onClick={onFold}>
        <span className="now-kicker now-date">{ready ? view.dateLabel : ''}</span>
        <span className="now-fold-text">
          <span className="now-sr">Collapse Field Journal and return to </span>
          Lakeside
          <Icon name="chevron-down" />
        </span>
      </button>

      <div ref={pageRef} className="now-page" data-long={long ? 'true' : undefined}>
        {ready ? (
          <>
            <div className="now-lead" data-action={action ? 'true' : undefined}>
              <div className="now-lead-words">
                <h1>
                  <span className="now-headline">{view.headline}</span>
                </h1>
                {view.caption ? <span className="now-caption">{view.caption}</span> : null}
              </div>
              {action ? (
                <button type="button" className="now-act" aria-label={action.ariaLabel} onClick={() => commands.act()}>
                  <Icon name={action.kind === 'complete' ? 'check' : 'undo-2'} />
                </button>
              ) : null}
            </div>

            {choices.length === 2 ? (
              <div className="now-choices" role="group" aria-label={view.headline}>
                {choices.map(choice => (
                  <button
                    key={choice.ref}
                    type="button"
                    className="now-choice"
                    onClick={() => commands.choose(choice.ref)}
                  >
                    {choice.title}
                  </button>
                ))}
              </div>
            ) : null}

            <div className="now-gap" />

            <div className="now-agenda">
              <div className="now-agenda-head">
                <h2 className="now-kicker">Later today</h2>
                {calendarNote ? <p className="now-quiet">{calendarNote}</p> : null}
              </div>
              {allDay.length > 0 ? <p className="now-quiet now-allday">All day · {allDay.join(' · ')}</p> : null}
              {agenda.length > 0 ? (
                <ol className="now-rows">
                  {agenda.map(row => (
                    <AgendaRow key={row.ref} row={row} />
                  ))}
                </ol>
              ) : calendarNote ? null : (
                <p className="now-quiet now-allday">Nothing else scheduled.</p>
              )}
            </div>
          </>
        ) : null}
      </div>

      <nav className="now-dock" aria-label="Meridian">
        <DockItem icon="compass" label="Now" current onClick={onFold} />
        <DockItem icon="signpost" label="Direction" onClick={() => commands.goDirection()} />
        <button
          type="button"
          className="now-pulse"
          aria-label="Pulse, capture a note"
          onClick={() => commands.capture()}
        >
          <Icon name="mic" strokeWidth={2.05} />
        </button>
        <DockItem icon="book-open" label="Read" onClick={() => commands.goRead()} />
        <DockItem icon="calendar-days" label="Year" onClick={() => commands.goYear()} />
      </nav>
    </section>
  );
});
