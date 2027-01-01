/**
 * The build that was live before this one, made from this repository's history.
 *
 * Going back has to be safe: the same device, the same address, the same
 * storage, yesterday's app. Saying so is worth little without yesterday's app
 * to open, so it is built here, once, from the commit that was deployed.
 */

import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, symlinkSync } from 'node:fs'
import path from 'node:path'

import { REPO_ROOT } from './origin'

/** What is live, and what this build replaces: the release before it with the fix for a day's note. */
export const LIVE_BEFORE = '3cd21c2'

/** The directory of the built app, or null on a clone whose history does not reach that far. */
export function previousBuild(): string | null {
  const source = path.join(REPO_ROOT, 'e2e/.artifacts', `previous-${LIVE_BEFORE}`)
  const built = path.join(source, 'dist')
  if (existsSync(path.join(built, 'index.html'))) return built
  let archive: Buffer
  try {
    archive = execFileSync('git', ['archive', LIVE_BEFORE], { cwd: REPO_ROOT, maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'ignore'] })
  } catch {
    return null
  }
  mkdirSync(source, { recursive: true })
  execFileSync('tar', ['-x', '-C', source], { input: archive })
  if (!existsSync(path.join(source, 'node_modules'))) symlinkSync(path.join(REPO_ROOT, 'node_modules'), path.join(source, 'node_modules'))
  execFileSync('npx', ['vite', 'build'], { cwd: source, stdio: 'ignore' })
  return built
}

/** The script a built page runs. A build names it by its content, so it names the build. */
export function scriptOf(build: string): string {
  const page = readFileSync(path.join(build, 'index.html'), 'utf8')
  const found = /<script type="module"[^>]* src="([^"]+)"/.exec(page)
  if (found === null) throw new Error(`no script in ${build}/index.html`)
  return found[1]
}
