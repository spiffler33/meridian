/**
 * Renders its children into the Layout's slot for them — the strip directly
 * above the destinations. See `useDock` for why that beats a `fixed` bar.
 */

import { createPortal } from 'react-dom';

import { useDock } from '../hooks/useDock';

export function Dock({ children }: { children: React.ReactNode }) {
  const node = useDock();
  if (node === undefined) return <>{children}</>;
  if (node === null) return null;
  return createPortal(children, node);
}
