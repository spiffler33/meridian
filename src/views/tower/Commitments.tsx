/**
 * Commitments: a small sheet of paper from the Field Journal, with what the
 * owner has said they will do.
 *
 * It does not say what is next. One thing in the app does that, and it is the
 * sky. This is where something is written down, given a time, put first, left
 * waiting on somebody, or finished; and a quiet way on to what was finished
 * before. There is no count of any of it, and nothing in it is late.
 */

import { useId, useRef, useState } from 'react';

import { Icon } from '../../components/lake/icons';
import { Sheet } from '../../components/lake/Sheet';
import { useLayers } from '../../hooks/useLayer';
import { closeLayer, openLayer } from '../../lib/layers';
import type { TowerItem } from '../../types';
import '../direction/direction.css';
import { Problem } from '../direction/parts';
import { sentence } from '../direction/words';
import { CommitSheet } from './CommitSheet';
import './commitments.css';
import { COMMITMENTS_LAYER, OLDER_LAYER, commitLayer } from './commitment';
import { useCommitments } from './useCommitments';
import type { Commitment, Commitments as Held } from './useCommitments';

// ============================================================================
// One of them
// ============================================================================

function Facts({ facts }: { facts: string[] }) {
  return facts.length === 0 ? null : <span className="cmt-facts">{sentence(facts.join(' · '))}</span>;
}

function Row({ commitment, held }: { commitment: Commitment; held: Held }) {
  const { item, pinned, facts } = commitment;
  const done = item.status === 'done';
  return (
    <li className="cmt-row">
      <button
        type="button"
        className="cmt-open"
        aria-haspopup="dialog"
        // Finished, there is nothing to change but that, and the circle does it.
        disabled={done}
        onClick={() => openLayer(commitLayer(item.id))}
      >
        <span className="cmt-text">
          {pinned ? <Icon name="pin" /> : null}
          {item.text}
        </span>
        <Facts facts={done ? ['done'] : facts} />
      </button>
      {item.isEvent ? null : (
        <button
          type="button"
          role="checkbox"
          aria-checked={done}
          aria-label={item.text}
          className="cmt-check"
          onClick={() => held.tap(item)}
        >
          <span data-done={done ? 'true' : undefined} data-held={held.held(item.id) ? 'true' : undefined} aria-hidden="true">
            <Icon name="check" strokeWidth={2.7} />
          </span>
        </button>
      )}
      <p role="alert" className="lk-small cmt-problem">
        {held.problem(item.id)}
      </p>
    </li>
  );
}

function Rows({ title, rows, held }: { title: string | null; rows: Commitment[]; held: Held }) {
  const heading = useId();
  if (rows.length === 0) return null;
  return (
    <section>
      {title === null ? null : (
        <h3 id={heading} className="lk-kicker cmt-head">
          {title}
        </h3>
      )}
      <ul className="cmt-list" aria-label={title === null ? 'To do' : undefined} aria-labelledby={title === null ? undefined : heading}>
        {rows.map(row => (
          <Row key={row.item.id} commitment={row} held={held} />
        ))}
      </ul>
    </section>
  );
}

// ============================================================================
// Writing one down
// ============================================================================

function Add({ held }: { held: Held }) {
  const [text, setText] = useState('');
  /** The words that were not saved, when the box no longer holds them; '' when it still does. */
  const [failed, setFailed] = useState<string | null>(null);
  /** What the box holds now. A line that had to wait its turn is read from here when the turn comes, not from when Enter was pressed. */
  const latest = useRef('');
  const saving = useRef(false);
  /** Enter was pressed while the line before was still being written. */
  const waiting = useRef(false);
  const field = useRef<HTMLInputElement>(null);

  const write = (value: string) => {
    latest.current = value;
    setText(value);
  };

  const save = async () => {
    const words = latest.current.trim();
    if (words === '') {
      field.current?.focus();
      return;
    }
    // A second line sent while the first is being written is not dropped: it goes as soon as the first has landed,
    // whether or not the sheet is still open by then.
    if (saving.current) {
      waiting.current = true;
      return;
    }
    saving.current = true;
    setFailed(null);
    const added = await held.add(words);
    saving.current = false;
    const still = latest.current.trim() === words;
    if (!added) setFailed(still ? '' : words);
    // Only what was saved is cleared, and only if nothing has been typed after it.
    if (added && still) write('');
    const next = waiting.current;
    waiting.current = false;
    // After a failure nothing more is sent by itself: the line in the box stays there, under what is said about the one before.
    if (next && added) void save();
  };

  return (
    <form
      className="cmt-add"
      onSubmit={event => {
        event.preventDefault();
        void save();
      }}
    >
      <input
        ref={field}
        type="text"
        className="lk-field"
        aria-label="Something to do"
        placeholder="Something to do"
        autoComplete="off"
        enterKeyHint="done"
        value={text}
        onChange={event => write(event.target.value)}
      />
      <button type="submit" className="lk-option lk-primary">
        Add
      </button>
      {failed === null ? null : (
        <Problem>
          {failed === ''
            ? 'That was not saved. What you typed is still here; try again.'
            : `“${failed}” was not saved, and is no longer in the box. Type it again.`}
        </Problem>
      )}
    </form>
  );
}

// ============================================================================
// The list, and what is not on it any more
// ============================================================================

const UNREAD = 'These could not be read just now. Nothing has changed; close this and try again.';

export function CommitmentList() {
  const held = useCommitments();
  const { lists, unread } = held;
  return (
    <div className="lkd-kit cmt">
      <Add held={held} />
      {unread ? <Problem>{UNREAD}</Problem> : null}
      {lists === null ? null : (
        <>
          <Rows title={null} rows={lists.open} held={held} />
          <Rows title="Waiting" rows={lists.waiting} held={held} />
          <Rows title="To be at" rows={lists.events} held={held} />
          {lists.someday.length + lists.done.length === 0 ? null : (
            <button type="button" className="lk-link cmt-older" aria-haspopup="dialog" onClick={() => openLayer(OLDER_LAYER)}>
              Older records
              <Icon name="chevron-right" />
            </button>
          )}
        </>
      )}
    </div>
  );
}

/** How many of the done are drawn before they are asked for. */
const PAGE = 30;

function Older({ title, rows, held }: { title: string; rows: Commitment[]; held: Held }) {
  const heading = useId();
  const [upTo, setUpTo] = useState(PAGE);
  if (rows.length === 0) return null;
  const back = (item: TowerItem) => () => held.bringBack(item);
  return (
    <section>
      <h3 id={heading} className="lk-kicker cmt-head">
        {title}
      </h3>
      <ul className="cmt-list" aria-labelledby={heading}>
        {rows.slice(0, upTo).map(({ item, facts }) => (
          <li key={item.id} className="cmt-row">
            <div className="cmt-open">
              <span className="cmt-text">{item.text}</span>
              <Facts facts={facts} />
            </div>
            <button type="button" className="lk-link" aria-label={`Bring back ${item.text}`} onClick={back(item)}>
              Bring back
            </button>
            <p role="alert" className="lk-small cmt-problem">
              {held.problem(item.id)}
            </p>
          </li>
        ))}
      </ul>
      {rows.length > upTo ? (
        <button type="button" className="lk-link cmt-older" onClick={() => setUpTo(upTo + PAGE)}>
          Earlier ones
        </button>
      ) : null}
    </section>
  );
}

export function OlderList() {
  const held = useCommitments();
  const { lists, unread } = held;
  return (
    <div className="lkd-kit cmt">
      {unread ? <Problem>{UNREAD}</Problem> : null}
      {lists === null ? null : (
        <>
          {lists.someday.length + lists.done.length === 0 ? <p className="lk-small">Nothing here.</p> : null}
          <Older title="Someday" rows={lists.someday} held={held} />
          <Older title="Done" rows={lists.done} held={held} />
        </>
      )}
    </div>
  );
}

// ============================================================================
// The sheets
// ============================================================================

function useSheet(layer: string) {
  const layers = useLayers();
  const open = layers.includes(layer);
  return { open, behind: open && layers.at(-1) !== layer, onClose: () => closeLayer(layer) };
}

export function OlderSheet() {
  return (
    <Sheet {...useSheet(OLDER_LAYER)} label="Older records" title="Older records" tall>
      <OlderList />
    </Sheet>
  );
}

/** All three: the list, the older records over it, and one commitment over either. */
export function CommitmentSheets() {
  return (
    <>
      <Sheet {...useSheet(COMMITMENTS_LAYER)} label="Commitments" title="Commitments" tall>
        <CommitmentList />
      </Sheet>
      <OlderSheet />
      <CommitSheet />
    </>
  );
}
