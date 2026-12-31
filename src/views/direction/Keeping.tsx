/**
 * Where a goal or a context lives, in words, and the way to move it.
 *
 * Something only on this device says so wherever it is shown, because that is
 * the case with a consequence: lose the phone and it is gone. Something in the
 * journal is the ordinary case and says so only while it is being edited.
 */

import type { Scope } from '../../direction/types';
import { Problem } from './parts';
import { useDirection, useWrite } from './useDirection';

interface KeepingProps {
  kind: 'goal' | 'context';
  record: { id: string; scope: Scope };
  /** What it is called, so that one of these can be told from the next by ear. */
  name: string;
  /** Say it even when it is the ordinary case. */
  always?: boolean;
}

export function Keeping({ kind, record, name, always = false }: KeepingProps) {
  const { gateway } = useDirection();
  const { failed, run } = useWrite();
  const { id, scope } = record;
  if (scope === 'journal' && !always) return null;

  const target: Scope = scope === 'device' ? 'journal' : 'device';
  const move = scope === 'device' ? 'Keep on all my devices' : 'Keep on this device only';
  return (
    <div className="lkd-keeping">
      <span className="lk-small">
        {scope === 'device' ? 'Only on this device.' : 'In your journal, on all your devices.'}
      </span>
      <button
        type="button"
        className="lk-link"
        aria-label={`${move}: ${name}`}
        onClick={() => void run(() => gateway.keep(kind, id, target))}
      >
        {move}
      </button>
      {failed ? <Problem>It was not moved. It is still where it was; try again.</Problem> : null}
    </div>
  );
}
