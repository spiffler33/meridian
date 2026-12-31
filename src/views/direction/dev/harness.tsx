/**
 * The Direction screen on its own, against the in-memory gateway.
 *
 * Dev only: reached through dev/direction-harness.html, which nothing links to
 * and no build has as an entry. The gateway is on `window` so that a browser
 * script can move its clock or make a write fail.
 */

import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';

import '../../../index.css';
import '../../../styles/lakeside.css';
import type { ViewType } from '../../../types';
import { DirectionView } from '../../DirectionView';
import type { FakeGateway, FakeSeed } from '../fakeGateway';
import { createFakeGateway } from '../fakeGateway';
import { SEEDS } from './seeds';

declare global {
  interface Window {
    directionGateway?: FakeGateway;
  }
}

const params = new URLSearchParams(window.location.search);
const name = params.get('seed') ?? 'populated';
const seeds: Record<string, FakeSeed> = SEEDS;
const gateway = createFakeGateway({
  ...(seeds[name] ?? SEEDS.populated),
  exchangeReady: params.get('exchange') !== 'off',
});
window.directionGateway = gateway;
document.documentElement.style.setProperty('--lk-scale', params.get('scale') ?? '1');

/** Stands in for the shell: says where a route would have gone. */
function Harness() {
  const [left, setLeft] = useState<ViewType | null>(null);
  if (left !== null) {
    return (
      <p style={{ padding: 24 }}>
        harness: the app would now show “{left}”. <button onClick={() => setLeft(null)}>back to direction</button>
      </p>
    );
  }
  return <DirectionView onViewChange={setLeft} gateway={params.get('gateway') === 'off' ? undefined : gateway} />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Harness />
  </StrictMode>
);
