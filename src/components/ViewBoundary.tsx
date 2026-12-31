/**
 * The one thing standing between a render-time throw and a blank app.
 *
 * Without it a throw anywhere inside a view unmounts the whole tree — nav rail,
 * backup line and all — and the owner is left with a white screen on the site
 * that runs their day. With it the shell survives, the dead view says it is
 * dead, and every other view is one tap away.
 *
 * A class, because only a class can catch a render error; a plain constructor,
 * because `erasableSyntaxOnly` forbids parameter properties.
 *
 * The fallback never renders the error. Anything thrown near a token could
 * carry one, and the secrets fence does not make an exception for a message
 * that happens to be convenient. In development the real thing goes to the
 * console, which is where the boot catch in AppContext already puts it.
 */

import { Component, type ErrorInfo, type ReactNode } from 'react';

/**
 * The ways out of a dead view, as addresses the router already answers.
 *
 * Links rather than calls into the shell, because the shell may not be there:
 * Now and Direction draw their own frame, with no rail around them, and Now is
 * what a plain launch opens. A fallback that only offered "reload" there would
 * reload into the same crash, with every other view out of reach of a thumb.
 */
const WAYS_OUT: readonly { view: string; href: string }[] = [
  { view: 'now', href: '#' },
  { view: 'tower', href: '#view=tower' },
  { view: 'pulse', href: '#view=pulse' },
  { view: 'habits', href: '#view=habits' },
  { view: 'year', href: '#view=year' },
  { view: 'settings', href: '#view=settings' },
];

interface ViewBoundaryProps {
  /** What died, in the owner's words — the nav label of the view. */
  view: string;
  children: ReactNode;
}

interface ViewBoundaryState {
  failed: boolean;
}

export class ViewBoundary extends Component<ViewBoundaryProps, ViewBoundaryState> {
  constructor(props: ViewBoundaryProps) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError(): ViewBoundaryState {
    return { failed: true };
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    if (import.meta.env.DEV) console.error('View crashed:', error, info.componentStack);
  }

  render(): ReactNode {
    if (!this.state.failed) return this.props.children;

    return (
      <div
        className="m-3 rounded border border-border bg-bg-card px-4 py-3 font-mono text-sm text-text"
        // Clear of the status bar when this is all there is on the screen.
        style={{ marginTop: 'calc(0.75rem + env(safe-area-inset-top, 0px))' }}
      >
        <div className="text-error">the {this.props.view} view stopped working</div>
        <div className="mt-1 text-text-muted">
          nothing was lost — every change is already in the journal. another view is one tap away.
        </div>
        <nav aria-label="other views" className="mt-3 flex flex-wrap gap-x-4 gap-y-2">
          {WAYS_OUT.filter((way) => way.view !== this.props.view).map((way) => (
            <a
              key={way.view}
              href={way.href}
              className="py-1 text-accent underline underline-offset-2"
            >
              {way.view}
            </a>
          ))}
        </nav>
        <button
          onClick={() => window.location.reload()}
          className="mt-3 text-text-muted underline underline-offset-2 transition-colors hover:text-accent"
        >
          reload
        </button>
      </div>
    );
  }
}
