/**
 * The Worker's entry point. Nothing deploys it and nothing in the app imports
 * it; see `relay.ts` for what it is and why it is switched off.
 */

import { handle } from './relay';
import type { Env } from './relay';

export default {
  fetch: (request: Request, env: Env): Promise<Response> => handle(request, env),
};
