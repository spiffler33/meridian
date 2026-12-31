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
  id: string;
  scope: Scope;
  /** Say it even when it is the ordinary case. */
  always?: boolean;
}

export function Keeping({ kind, id, scope, always = false }: KeepingProps) {
  const { gateway } = useDirection();
  const { failed, run } = useWrite();
  if (scope === 'journal' && !always) return null;

  const target: Scope = scope === 'device' ? 'journal' : 'device';
  return (
    <div className="lkd-keeping">
      <span className="lk-small">
        {scope === 'device' ? 'Only on this device.' : 'In your journal, on all your devices.'}
      </span>
      <button
        type="button"
        className="lk-link"
        onClick={() => void run(() => gateway.keep(kind, id, target))}
      >
        {scope === 'device' ? 'Keep on all my devices' : 'Keep on this device only'}
      </button>
      {failed ? <Problem>It was not moved. It is still where it was; try again.</Problem> : null}
    </div>
  );
}
