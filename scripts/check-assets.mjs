#!/usr/bin/env node
/**
 * The artwork gate (docs/meridian-2027/ACCEPTANCE.md, "Artwork is a release gate").
 *
 * Two questions, both answered from bytes rather than from file names:
 *
 *   1. Are the locked source files still exactly the approved ones?
 *   2. Did the production build emit those same bytes — found by content hash,
 *      wherever the bundler put them and whatever it called them — and does
 *      the built stylesheet actually point at them? A matching file nothing
 *      uses does not pass.
 *
 * Run after `npm run build`. With `--source-only` it answers (1) alone, which
 * is all that can be asked before there is a build.
 *
 * The expected values are read from ASSETS.sha256 and are never written by
 * anything in this repository. A mismatch is a failed gate, not a reason to
 * update the manifest.
 */

import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const manifestPath = path.join(root, 'docs/meridian-2027/ASSETS.sha256')
const dist = path.join(root, 'dist')
const sourceOnly = process.argv.includes('--source-only')

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

/** `<hash>  <path>` per line — a machine-defined format, split on its separator. */
const locked = readFileSync(manifestPath, 'utf8')
  .split('\n')
  .map((line) => line.trim())
  .filter((line) => line.length > 0)
  .map((line) => {
    const gap = line.indexOf('  ')
    return { hash: line.slice(0, gap), file: line.slice(gap + 2) }
  })

let failed = false
const fail = (message) => {
  failed = true
  console.error(`FAIL  ${message}`)
}

for (const { hash, file } of locked) {
  const actual = sha256(readFileSync(path.join(root, file)))
  if (actual === hash) console.log(`ok    source  ${file}`)
  else fail(`source  ${file}\n      expected ${hash}\n      actual   ${actual}`)
}

if (!sourceOnly) {
  if (!existsSync(dist)) {
    fail('dist/ does not exist — run `npm run build` first')
  } else {
    const emitted = []
    const walk = (dir) => {
      for (const name of readdirSync(dir)) {
        const full = path.join(dir, name)
        if (statSync(full).isDirectory()) walk(full)
        else emitted.push(full)
      }
    }
    walk(dist)

    const byHash = new Map()
    for (const full of emitted) {
      const hash = sha256(readFileSync(full))
      if (!byHash.has(hash)) byHash.set(hash, [])
      byHash.get(hash).push(path.relative(dist, full))
    }

    const styles = emitted.filter((full) => full.endsWith('.css')).map((full) => readFileSync(full, 'utf8'))
    const scripts = emitted.filter((full) => full.endsWith('.js')).map((full) => readFileSync(full, 'utf8'))
    const precache = existsSync(path.join(dist, 'sw.js')) ? readFileSync(path.join(dist, 'sw.js'), 'utf8') : ''

    for (const { hash, file } of locked) {
      const matches = byHash.get(hash) ?? []
      if (matches.length === 0) {
        fail(`build   ${file} — no emitted file has these bytes`)
        continue
      }
      for (const built of matches) {
        const name = path.basename(built)
        const used = styles.some((css) => css.includes(name)) || scripts.some((js) => js.includes(name))
        const cached = precache.includes(name)
        if (!used) fail(`build   ${built} carries the locked bytes of ${file} but nothing in the build references it`)
        else if (!cached) fail(`build   ${built} is used but is not in the service worker's precache — it will be missing offline`)
        else console.log(`ok    build   ${built}  ←  ${file}  (referenced, precached)`)
      }
    }
  }
}

if (failed) {
  console.error('\nThe artwork gate failed. Do not update ASSETS.sha256 to make it pass.')
  process.exit(1)
}
console.log(sourceOnly ? '\nLocked sources intact.' : '\nLocked sources intact and present, referenced and precached in the build.')
