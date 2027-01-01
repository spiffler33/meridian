/**
 * What stands between the local store and a page that is drawn from it.
 *
 * A page of records with nothing in it is a statement: nothing needs attention,
 * nothing was recorded that year. Until the store has answered, and when it
 * cannot, that statement is not true, so the page is not drawn and this says
 * which of the two it is. Only a store that has been read and holds nothing is
 * an empty page.
 */

import { useApp } from '../store/AppContext';

export function Records({ children }: { children: React.ReactNode }) {
  const { records, rereadRecords } = useApp();

  if (records === 'loading') {
    // Almost never seen: the store answers in a few milliseconds, and the line
    // keeps itself back for longer than that (shell.css).
    return (
      <p role="status" className="shell-wait text-sm text-text-muted">
        reading what is on this device.
      </p>
    );
  }

  return (
    <>
      {records === 'ready' ? null : (
        <div role="alert" className="mb-6 text-sm text-text">
          {records === 'failed'
            ? 'this device’s records could not be read. nothing has been changed.'
            : 'this device’s records could not be read again just now, so this page may be a little behind.'}{' '}
          <button type="button" onClick={() => void rereadRecords()} className="text-accent underline underline-offset-2">
            try again
          </button>
        </div>
      )}
      {records === 'failed' ? null : children}
    </>
  );
}
