/**
 * What was understood in the note just saved, and what has been done about it.
 *
 * A receipt first. Each thing that was clear is a line that says what it is and
 * which days it was put on, with its own way back, and nothing on it has to be
 * read, confirmed or cleared: closing the sheet is a complete answer. Under
 * that, and only when there is one, the single question worth asking, and then
 * whatever needs the owner's own yes.
 *
 * It draws. What a line may do next is `understood.ts`'s to say, what it says
 * is `receiptCopy.ts`'s, and the doing is `capture.ts`'s.
 *
 * Every control here stays the same element through what it does, so a key or a
 * screen reader that was on "Check off" is on "Undo" afterwards and not
 * somewhere behind the sheet.
 */

import { useId, useState } from 'react';

import { Icon } from '../components/lake/icons';
import { AREA_COLORS } from '../direction/types';
import type { Area } from '../direction/types';
import type { HabitEffect, Proposal, Question } from '../interpret/effects';
import { dayKey } from '../lib/calendar';
import type { Capture } from './capture';
import type { Mark, Understood } from './contract';
import {
  answeredWords,
  answersTo,
  asideWords,
  canReadAgain,
  carriedOutWords,
  detailWords,
  leaveWords,
  MARK_WORDS,
  NOT_DONE_TEXT,
  offerWords,
  proposalWords,
  questionWords,
  READING_TEXT,
  readWords,
  UNREAD_TEXT,
} from './receiptCopy';
import { habitLines, QUESTION } from './understood';
import type { Line, Reading } from './understood';

type Acts = Pick<Capture, 'readAgain' | 'toggle' | 'answer' | 'accept' | 'undo'>;

function wordsFor(reading: Reading): string {
  switch (reading.phase) {
    case 'out':
      return READING_TEXT;
    case 'back':
      return readWords(reading.came, Object.values(reading.lines));
    case 'unread':
      return reading.why === 'off' ? '' : UNREAD_TEXT[reading.why];
  }
}

export function Receipt({ reading, acts }: { reading: Reading; acts: Acts }) {
  return (
    <section className="pc-receipt" aria-label="What was understood">
      {/* There from the first moment, so that what it turns into is read out. */}
      <p role="status" className="lk-small pc-line">
        {wordsFor(reading)}
      </p>
      {reading.phase === 'unread' && canReadAgain(reading.why) ? (
        <button type="button" className="lk-option pc-act-wide" onClick={acts.readAgain}>
          Try again
        </button>
      ) : null}
      {reading.phase === 'back' ? <Lines came={reading.came} lines={reading.lines} acts={acts} /> : null}
    </section>
  );
}

function Lines({ came, lines, acts }: { came: Understood; lines: Readonly<Record<string, Line>>; acts: Acts }) {
  // The day it is now, where the owner's days are counted. A note can be about
  // Monday and be finished on Thursday, and "today" on a receipt is Thursday.
  const [today] = useState(() => dayKey(Date.now(), came.zone));
  const { effects } = came;
  const { question, proposals, asides } = effects;
  const habits = habitLines(effects);
  return (
    <>
      {habits.length + proposals.length > 0 || question !== null ? (
        <ul className="pc-entries">
          {habits.map((effect) => (
            <HabitEntry key={effect.id} effect={effect} line={lines[effect.id]} today={today} onPress={() => acts.toggle(effect.id)} />
          ))}
          {question === null ? null : <QuestionEntry question={question} line={lines[QUESTION]} today={today} acts={acts} />}
          {proposals.map((proposal) => (
            <ProposalEntry key={proposal.id} proposal={proposal} line={lines[proposal.id]} came={came} today={today} acts={acts} />
          ))}
        </ul>
      ) : null}
      {asides.length > 0 ? (
        <ul className="pc-asides">
          {[...new Set(asides.map((aside) => asideWords(aside, today)))].map((words) => (
            <li key={words} className="lk-small">
              {words}
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}

// ============================================================================
// One line
// ============================================================================

/** A shape before it is a colour: a check, a point for something on record, a bar for not done, an open ring for not yet. */
function MarkOf({ mark, area }: { mark: Mark | null; area: Area | null }) {
  const words = mark === null ? null : MARK_WORDS[mark];
  const color = area === null ? undefined : ({ '--beam': AREA_COLORS[area] } as React.CSSProperties);
  return (
    <span className="pc-mark" data-mark={mark ?? 'open'} data-area={area ?? undefined} style={color}>
      {mark === 'check' ? <Icon name="check" strokeWidth={2.7} /> : null}
      {mark === 'noted' ? <span className="pc-point" /> : null}
      {mark === 'miss' ? <span className="pc-bar" /> : null}
      {words === null ? null : <span className="pc-hidden">{words}.</span>}
    </span>
  );
}

interface EntryProps {
  mark: Mark | null;
  area: Area | null;
  title: string;
  detail: string;
  line: Line;
  /** What the control at the end of the line says, or null for a line with none. */
  control: string | null;
  onPress: () => void;
  children?: React.ReactNode;
}

function Entry({ mark, area, title, detail, line, control, onPress, children }: EntryProps) {
  return (
    <li className="pc-entry">
      <MarkOf mark={mark} area={area} />
      <span className="pc-entry-words">
        <span className="pc-entry-title">{title}</span>
        <span className="lk-small pc-entry-detail">{detail}</span>
      </span>
      {control === null ? null : (
        // Not `disabled` while it is busy: a control that is switched off under
        // a finger or a key drops the focus that was on it.
        <button
          type="button"
          className="lk-link pc-entry-act"
          aria-label={`${control} ${title}, ${detail}`}
          aria-disabled={line.busy}
          onClick={onPress}
        >
          {control}
        </button>
      )}
      {children}
      {line.failed ? (
        <span role="alert" className="lk-small pc-entry-more">
          {NOT_DONE_TEXT}
        </span>
      ) : null}
    </li>
  );
}

function HabitEntry({ effect, line, today, onPress }: { effect: HabitEffect; line: Line; today: string; onPress: () => void }) {
  const done = line.standing === 'done';
  return (
    <Entry
      mark={done ? line.mark : null}
      area={effect.area}
      title={effect.title}
      detail={detailWords(effect, today)}
      line={line}
      control={done ? 'Undo' : offerWords(effect)}
      onPress={onPress}
    />
  );
}

/** Several answers, one of which changes nothing. The same for a question and for which commitment it was. */
function Choices({ line, labelledBy, options, children }: {
  line: Line;
  labelledBy: string;
  options: readonly { id: string; label: string; onPress: () => void }[];
  children?: React.ReactNode;
}) {
  return (
    <span role="group" aria-labelledby={labelledBy} className="pc-chips pc-entry-more">
      {options.map((option) => (
        <button key={option.id} type="button" className="pc-chip" aria-disabled={line.busy} onClick={option.onPress}>
          {option.label}
        </button>
      ))}
      {children}
    </span>
  );
}

function QuestionEntry({ question, line, today, acts }: { question: Question; line: Line; today: string; acts: Acts }) {
  const asked = useId();
  if (line.standing === 'declined') return null;
  if (line.standing === 'done') {
    const { title, detail } = answeredWords(question, line.chose, today);
    const effects = question.kind === 'contradiction' ? question.claims : question.choices.filter((one) => one.id === line.chose);
    return (
      <Entry
        mark={line.mark}
        area={effects[0]?.area ?? null}
        title={title}
        detail={detail}
        line={line}
        control={line.undoable ? 'Undo' : null}
        onPress={() => acts.undo(QUESTION)}
      />
    );
  }
  return (
    <li className="pc-entry pc-entry-asks">
      <span className="pc-entry-words pc-entry-wide">
        <span id={asked} className="pc-entry-title">
          {questionWords(question, today)}
        </span>
        <span className="lk-small pc-entry-detail">“{question.wording}”</span>
      </span>
      <Choices
        line={line}
        labelledBy={asked}
        options={answersTo(question, today).map(({ id, label }) => ({ id, label, onPress: () => acts.answer(id) }))}
      >
        <button type="button" className="pc-chip" aria-disabled={line.busy} onClick={() => acts.answer(null)}>
          {leaveWords(question)}
        </button>
      </Choices>
      {line.failed ? (
        <span role="alert" className="lk-small pc-entry-more">
          {NOT_DONE_TEXT}
        </span>
      ) : null}
    </li>
  );
}

function ProposalEntry({ proposal, line, came, today, acts }: {
  proposal: Proposal;
  line: Line;
  came: Understood;
  today: string;
  acts: Acts;
}) {
  const asked = useId();
  const area = proposal.kind === 'morning' ? 'work' : null;
  if (line.standing === 'done') {
    const { title, detail } = carriedOutWords(proposal, line.chose, came, today);
    return (
      <Entry mark="check" area={area} title={title} detail={detail} line={line} control="Undo" onPress={() => acts.undo(proposal.id)} />
    );
  }
  const { title, detail, act } = proposalWords(proposal, came, today);
  if (act !== null || proposal.kind !== 'commitment') {
    return (
      <Entry mark={null} area={area} title={title} detail={detail} line={line} control={act} onPress={() => acts.accept(proposal.id, null)} />
    );
  }
  return (
    <li className="pc-entry pc-entry-asks">
      <span className="pc-entry-words pc-entry-wide">
        <span id={asked} className="pc-entry-title">
          {title}
        </span>
        <span className="lk-small pc-entry-detail">{detail}</span>
      </span>
      <Choices
        line={line}
        labelledBy={asked}
        options={proposal.choices.map((choice) => ({
          id: choice.ref,
          label: choice.title,
          onPress: () => acts.accept(proposal.id, choice.ref),
        }))}
      />
      {line.failed ? (
        <span role="alert" className="lk-small pc-entry-more">
          {NOT_DONE_TEXT}
        </span>
      ) : null}
    </li>
  );
}
