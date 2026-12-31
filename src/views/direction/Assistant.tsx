/**
 * The manual hand-off to an assistant of the owner's choosing.
 *
 * Out: a summary they can read line by line, take lines out of, and pass on
 * themselves. In: something they paste, judged item by item, of which only what
 * they tick is taken. Nothing leaves or arrives on its own, and no outcome is
 * claimed that the platform did not report — there is no "sent".
 */

import { useEffect, useState } from 'react';

import { Sheet } from '../../components/lake/Sheet';
import { useLayer } from '../../hooks/useLayer';
import type { HandoffDraft, HandoffRange, InboundItem, InboundPreview, ShareOutcome } from './gateway';
import { Field, Outcome, Pill, PillGroup, Problem, Section, Tick } from './parts';
import { useDirection, useWrite } from './useDirection';
import { SHARE_WORDS, VERDICT_WORDS, sentence } from './words';

// ============================================================================
// Out
// ============================================================================

/** Exactly what is handed over: the lines still in, then the question. Nothing the preview did not show. */
function wordsOf(draft: HandoffDraft, isIn: (id: string) => boolean, question: string): string {
  const lines = draft.lines.filter(line => isIn(line.id)).map(line => line.text);
  const asked = question.trim();
  return [lines.join('\n'), asked].filter(part => part !== '').join('\n\n');
}

function HandoffFlow({ onDone }: { onDone: () => void }) {
  const { gateway } = useDirection();
  const [range, setRange] = useState<HandoffRange>('day');
  const [draft, setDraft] = useState<{ range: HandoffRange; value: HandoffDraft | null } | null>(null);
  const [changed, setChanged] = useState<Readonly<Record<string, boolean>>>({});
  // Null until the owner touches it, so a suggested question can follow the range and theirs never does.
  const [asked, setAsked] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<ShareOutcome | 'nothing' | null>(null);
  const [sharing, setSharing] = useState(false);

  useEffect(() => {
    let live = true;
    gateway.buildHandoff(range).then(
      value => {
        if (live) setDraft({ range, value });
      },
      () => {
        if (live) setDraft({ range, value: null });
      }
    );
    return () => {
      live = false;
    };
  }, [gateway, range]);

  const current = draft?.range === range ? draft.value : undefined;
  const isIn = (id: string) => changed[id] ?? current?.lines.find(line => line.id === id)?.included ?? false;
  const question = asked ?? current?.question ?? '';
  const words = current ? wordsOf(current, isIn, question) : '';

  const share = () => {
    if (sharing) return;
    if (words === '') {
      setOutcome('nothing');
      return;
    }
    setOutcome(null);
    setSharing(true);
    // Called in the tap itself: a share sheet does not open without one.
    gateway.shareHandoff(words).then(
      result => {
        setSharing(false);
        setOutcome(result);
      },
      () => {
        setSharing(false);
        setOutcome('failed');
      }
    );
  };

  const pick = (next: HandoffRange) => {
    setRange(next);
    setChanged({});
    setOutcome(null);
  };

  return (
    <div className="lkd-editor">
      <PillGroup legend="Covering">
        <Pill type="radio" name="handoff-range" checked={range === 'day'} onChange={() => pick('day')}>
          Today
        </Pill>
        <Pill type="radio" name="handoff-range" checked={range === 'week'} onChange={() => pick('week')}>
          This week
        </Pill>
      </PillGroup>

      {current === null ? <Problem>The summary could not be made. Nothing was shared; close this and try again.</Problem> : null}
      {current ? (
        <>
          <fieldset className="lkd-field lkd-lines">
            <legend className="lkd-label">What would be shared, word for word</legend>
            {current.lines.map(line => (
              <Tick
                key={line.id}
                checked={isIn(line.id)}
                onChange={included => {
                  setChanged({ ...changed, [line.id]: included });
                  setOutcome(null);
                }}
              >
                {line.text}
              </Tick>
            ))}
          </fieldset>
          <Field label="A question to go with it" hint="Optional. It goes last.">
            {wiring => (
              <textarea
                {...wiring}
                className="lk-field"
                rows={2}
                value={question}
                onChange={event => {
                  setAsked(event.target.value);
                  setOutcome(null);
                }}
              />
            )}
          </Field>
          {outcome === 'nothing' ? <Problem>Every line is out, so there is nothing to share.</Problem> : null}
          {outcome === 'failed' ? <Problem>{SHARE_WORDS.failed}</Problem> : null}
          {outcome === 'failed' ? (
            <Field label="The text">
              {wiring => (
                <textarea {...wiring} className="lk-field" rows={6} readOnly value={words} onFocus={event => event.target.select()} />
              )}
            </Field>
          ) : null}
          <Outcome>
            {outcome === 'shared' || outcome === 'copied' || outcome === 'cancelled' ? SHARE_WORDS[outcome] : null}
          </Outcome>
          <div className="lkd-buttons">
            <button type="button" className="lk-option lk-primary" onClick={share}>
              Share
            </button>
            <button type="button" className="lk-link" onClick={onDone}>
              {outcome === 'shared' || outcome === 'copied' ? 'Done' : 'Cancel'}
            </button>
          </div>
        </>
      ) : null}
    </div>
  );
}

// ============================================================================
// In
// ============================================================================

/** These can never be ticked, whatever the gateway says about them. */
const NEVER: readonly InboundItem['verdict'][] = ['duplicate', 'stale', 'expired', 'echo', 'unreadable'];

function canAccept(item: InboundItem): boolean {
  return item.acceptable && !NEVER.includes(item.verdict);
}

function aboutItem(item: InboundItem): string {
  return [sentence(VERDICT_WORDS[item.verdict]), item.detail].filter(part => part !== null).join(' · ');
}

function InboundFlow({ onAccepted, onCancel }: { onAccepted: (count: number) => void; onCancel: () => void }) {
  const { gateway } = useDirection();
  const { failed, run } = useWrite();
  const [text, setText] = useState('');
  const [preview, setPreview] = useState<InboundPreview | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [ticked, setTicked] = useState<readonly string[]>([]);

  const look = async () => {
    if (text.trim() === '') {
      setProblem('Paste what the assistant gave you first.');
      return;
    }
    setProblem(null);
    try {
      const next = await gateway.previewInbound(text);
      setPreview(next);
      // Kept across a second look, for whatever is still there to be ticked.
      const offered = next.ok ? next.items.filter(canAccept).map(item => item.id) : [];
      setTicked(ids => ids.filter(id => offered.includes(id)));
      if (!next.ok) setProblem(next.error);
    } catch {
      setPreview(null);
      setProblem('It could not be read just now. Nothing was taken in; try again.');
    }
  };

  if (preview?.ok) {
    const open = preview.items.filter(canAccept);
    const closed = preview.items.filter(item => !canAccept(item));
    const accept = async () => {
      if (ticked.length === 0) {
        setProblem('Tick what you want to accept first.');
        return;
      }
      setProblem(null);
      if (await run(() => gateway.applyInbound(preview.token, [...ticked]))) onAccepted(ticked.length);
      // Refused whole. The list may have been overtaken — by the other device,
      // by the clock — so what is on screen is judged again before a second try.
      else await look();
    };
    return (
      <div className="lkd-editor">
        {open.length > 0 ? (
          <fieldset className="lkd-field">
            <legend className="lkd-label">Tick what to accept</legend>
            {open.map(item => (
              <Tick
                key={item.id}
                checked={ticked.includes(item.id)}
                hint={aboutItem(item)}
                onChange={on => {
                  setTicked(on ? [...ticked, item.id] : ticked.filter(id => id !== item.id));
                  setProblem(null);
                }}
              >
                {item.summary}
              </Tick>
            ))}
          </fieldset>
        ) : null}
        {closed.length > 0 ? (
          <div>
            <p className="lkd-label">{open.length > 0 ? 'Nothing to do with these' : 'Nothing here needs accepting'}</p>
            <ul className="lkd-list lkd-closed">
              {closed.map(item => (
                <li key={item.id}>
                  <p className="lk-text">{item.summary}</p>
                  <p className="lk-small">{aboutItem(item)}</p>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {problem === null ? null : <Problem>{problem}</Problem>}
        {failed ? (
          <Problem>
            Nothing was accepted. A correction needs the item it corrects: if that is in the list, tick it too. This is
            the list as it stands now.
          </Problem>
        ) : null}
        <div className="lkd-buttons">
          {open.length > 0 ? (
            <button type="button" className="lk-option lk-primary" onClick={() => void accept()}>
              Apply
            </button>
          ) : null}
          <button type="button" className="lk-link" onClick={onCancel}>
            {open.length > 0 ? 'Cancel' : 'Close'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <form
      className="lkd-editor"
      aria-label="Bring something in"
      noValidate
      onSubmit={event => {
        event.preventDefault();
        void look();
      }}
    >
      <Field
        label="Paste what the assistant gave you"
        hint="You will see each item, and choose, before anything is taken in."
        error={problem}
      >
        {wiring => (
          <textarea
            {...wiring}
            className="lk-field"
            rows={5}
            autoCapitalize="off"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            value={text}
            onChange={event => setText(event.target.value)}
          />
        )}
      </Field>
      <div className="lkd-buttons">
        <button type="submit" className="lk-option lk-primary">
          Preview
        </button>
        <button type="button" className="lk-link" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

// ============================================================================
// The section
// ============================================================================

function Exchange() {
  const handoff = useLayer('sheet:direction:handoff');
  const inbound = useLayer('sheet:direction:inbound');
  const [accepted, setAccepted] = useState<number | null>(null);

  return (
    <>
      <p className="lk-small">You choose what is shared and with whom. Nothing comes in without your say.</p>
      <div className="lkd-actions">
        <button type="button" className="lk-link" onClick={handoff.show}>
          Share a summary
        </button>
        <button
          type="button"
          className="lk-link"
          onClick={() => {
            setAccepted(null);
            inbound.show();
          }}
        >
          Bring something in
        </button>
      </div>
      <Outcome>
        {accepted === null ? null : accepted === 1 ? 'One item accepted.' : `${accepted} items accepted.`}
      </Outcome>

      <Sheet
        open={handoff.open}
        onClose={handoff.hide}
        label="Share a summary"
        kicker="Assistant"
        title="Share a summary"
      >
        <HandoffFlow onDone={handoff.hide} />
      </Sheet>
      <Sheet
        open={inbound.open}
        onClose={inbound.hide}
        label="Bring something in"
        kicker="Assistant"
        title="Bring something in"
      >
        <InboundFlow
          onCancel={inbound.hide}
          onAccepted={count => {
            setAccepted(count);
            inbound.hide();
          }}
        />
      </Sheet>
    </>
  );
}

export function Assistant() {
  const { snapshot } = useDirection();
  return (
    <Section title="Assistant">
      {snapshot.exchangeReady ? (
        <Exchange />
      ) : (
        <p className="lk-small">The exchange with an assistant is not set up on this build.</p>
      )}
    </Section>
  );
}
