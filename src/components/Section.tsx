/**
 * One section of an older part of the app, in the hand the rest of it has: a
 * kicker with a hairline running out from it. The same look as `Section` in
 * `views/direction/parts`, for what is drawn outside that kit.
 *
 * `aside` is the right-hand end of the label row: a stepper, a way to add one.
 */

import type { ReactNode } from 'react';

interface SectionProps {
  label: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
}

export function Section({ label, aside, children }: SectionProps) {
  return (
    <section className="lkd-section space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="lk-kicker lkd-head flex-1">{label}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}
