/**
 * The Direction screen on its own, against the in-memory gateway.
 *
 * Dev only: reached through dev/direction-harness.html, which nothing links to
 * and no build has as an entry. The gateway is on `window` so that a browser
 * script can move its clock or make a write fail.
 */

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import '../../../index.css';
import '../../../styles/lakeside.css';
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

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <DirectionView gateway={gateway} />
  </StrictMode>
);
