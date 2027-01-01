/**
 * The `test` for a spec in which a note is read by a service.
 *
 * The app may send a note to its own address and to no other, so each of these
 * runs against a server of its own that answers there (`support/origin`), with
 * somebody in place to answer (`support/interpreter`). A spec still has to
 * switch it on, with `service.switchedOn` in its scenario's `meta`: nothing is
 * read by default, here or in the app.
 */

import { FakeInterpreter } from './interpreter'
import { relay } from './protocol'
import { test as base } from './test'

export const withService = base.extend<{ service: FakeInterpreter }>({
  baseURL: async ({ origin }, provide) => {
    await provide(origin.url)
  },
  service: async ({ origin }, provide) => {
    await provide(new FakeInterpreter(relay(origin)))
  },
})
