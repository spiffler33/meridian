/** Keeps `lib/zone` in step with what the profile says, for as long as the app is up. */

import { subscribeSession } from '../lib/entities';
import { setOwnerZone } from '../lib/zone';
import { getProfile, subscribeDeviceTier } from './direction';

export function followOwnerZone(): () => void {
  let live = true;
  const read = () => {
    void getProfile().then(
      ({ preferences }) => {
        if (live) setOwnerZone(preferences.timeZone);
      },
      // Not known is not another answer. Whatever it was stands.
      () => undefined
    );
  };
  read();
  const stops = [subscribeSession(read), subscribeDeviceTier(read)];
  return () => {
    live = false;
    for (const stop of stops) stop();
  };
}
