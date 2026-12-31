/**
 * Where Meridian is pointing, and why.
 *
 * The one headline on the page, then "Why now?" and its answer: the reason,
 * and under it whatever contexts are acting on this moment. They are not a
 * banner and ask for nothing: each can be ended or changed where it stands,
 * and ending one leaves its undo in the same place.
 */

import { useId, useState } from 'react';

import { ContextEditor } from './ContextEditor';
import type { Influence } from './gateway';
import { Problem } from './parts';
import { useDirection, useInlineEditor, useWrite } from './useDirection';
import { SOURCE_WORDS, sentence, throughWords } from './words';

/** One ended from here, kept in its place until the owner moves on. */
interface Ended {
  id: string;
  label: string;
  at: number;
}

function InfluenceRow({ influence, onEnded }: { influence: Influence; onEnded: () => void }) {
  const { gateway, snapshot } = useDirection();
  const { failed, run } = useWrite();
  const { open, show, hide, opener } = useInlineEditor();
  const context = snapshot.profile.contexts.find(entry => entry.id === influence.contextId);

  return (
    <li>
      <div className="lkd-why">
        <div className="lkd-why-words">
          <p className="lkd-name">{influence.label}</p>
          <p className="lk-small">
            {sentence(throughWords(influence.through, snapshot.localDay))} · {SOURCE_WORDS[influence.source]}
          </p>
        </div>
        {open ? null : (
          <span className="lkd-beside">
            {context ? (
              <button
                ref={opener}
                type="button"
                className="lk-link"
                aria-label={`Edit ${influence.label}`}
                onClick={show}
              >
                Edit
              </button>
            ) : null}
            <button
              type="button"
              className="lk-link"
              aria-label={`End ${influence.label}`}
              onClick={() => {
                // Told before the write, so the undo is already waiting in
                // place when the influence leaves the list.
                void run(async () => {
                  await gateway.endContext(influence.contextId);
                  onEnded();
                });
              }}
            >
              End
            </button>
          </span>
        )}
      </div>
      {failed ? <Problem>It was not ended. Nothing has changed; try again.</Problem> : null}
      {open && context ? <ContextEditor context={context} onDone={hide} /> : null}
    </li>
  );
}

function EndedRow({ ended, onRevived }: { ended: Ended; onRevived: () => void }) {
  const { gateway } = useDirection();
  const { failed, run } = useWrite();
  return (
    <li>
      <div className="lkd-why">
        <div className="lkd-why-words" role="status">
          <p className="lkd-name">{ended.label}</p>
          <p className="lk-small">Ended</p>
        </div>
        <span className="lkd-beside">
          <button
            type="button"
            className="lk-link"
            aria-label={`Undo ending ${ended.label}`}
            autoFocus
            onClick={() =>
              void run(async () => {
                await gateway.reviveContext(ended.id);
                onRevived();
              })
            }
          >
            Undo
          </button>
        </span>
      </div>
      {failed ? <Problem>It is still ended. Try again.</Problem> : null}
    </li>
  );
}

export function ThisWeek() {
  const { snapshot } = useDirection();
  const { heading, influences } = snapshot;
  const kicker = useId();
  const [ended, setEnded] = useState<Ended[]>([]);

  // An ended one holds the place it had for as long as it is still ended: it
  // may have been brought back, or removed, further down the page.
  const gone = ended.filter(
    entry => snapshot.profile.contexts.find(context => context.id === entry.id)?.endedAtMs !== undefined
  );
  const rows: (Influence | Ended)[] = [...influences];
  for (const entry of [...gone].sort((a, b) => a.at - b.at)) rows.splice(Math.min(entry.at, rows.length), 0, entry);

  return (
    <section className="lkd-first" aria-labelledby={kicker}>
      <p id={kicker} className="lk-kicker">
        This week
      </p>
      <h1 className="lk-title">{heading.title}</h1>
      {heading.detail ? <p className="lk-text">{heading.detail}</p> : null}

      <h2 className="lk-kicker lkd-sub" tabIndex={-1} data-focus-home>
        Why now?
      </h2>
      {/* The reason is the answer. Beside it, "no context" would read as "no
          reason", so that is said only when there is neither. */}
      {heading.reason ? <p className="lk-text">{heading.reason}</p> : null}
      {!heading.reason && rows.length === 0 ? <p className="lk-text">No context is in force.</p> : null}
      {rows.length > 0 ? (
        <ul className="lkd-list">
          {rows.map((row, index) =>
            'contextId' in row ? (
              <InfluenceRow
                key={row.contextId}
                influence={row}
                onEnded={() =>
                  setEnded(list => [
                    ...list.filter(entry => entry.id !== row.contextId),
                    { id: row.contextId, label: row.label, at: index },
                  ])
                }
              />
            ) : (
              <EndedRow
                key={`ended-${row.id}`}
                ended={row}
                onRevived={() => setEnded(list => list.filter(entry => entry.id !== row.id))}
              />
            )
          )}
        </ul>
      ) : null}
    </section>
  );
}
