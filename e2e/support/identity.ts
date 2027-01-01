/**
 * The build under test is this checkout's build.
 *
 * The suite uses a preview server that is already running on its port, which
 * saves a start and is also a way to be wrong without noticing: with two
 * checkouts on one machine, the second run is served by the first one's server
 * and reports on the first one's build. So before anything is tested, the page
 * that is served is compared with the page that was built here. A build names
 * its script by its content, so the same page is the same build.
 */

import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { FullConfig } from '@playwright/test'

import { REPO_ROOT } from './origin'

export default async function ownBuild(config: FullConfig): Promise<void> {
  const address = config.projects[0]?.use.baseURL
  if (address === undefined) throw new Error('the suite has no address to test')
  const built = readFileSync(path.join(REPO_ROOT, 'dist/index.html'), 'utf8')
  const served = await (await fetch(address)).text()
  if (served !== built) {
    throw new Error(
      `${address} is serving another build, not the one in ${path.join(REPO_ROOT, 'dist')}. ` +
        'Another checkout has this port. Set E2E_PORT to a free one.'
    )
  }
}
