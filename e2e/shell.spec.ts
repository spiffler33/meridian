/**
 * The fences around the app: its policy, its origin, its storage, its manifest.
 *
 * Proves: the served page carries the policy main carried, to the byte, with
 * the one host added since and nothing else; with nothing configured, opening
 * every view sends nothing anywhere; the source
 * names no browser storage but IndexedDB; what the manifest promises exists.
 * Does not prove: how iOS uses any of it on a home screen.
 */

import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'

import { REPO_ROOT } from './support/origin'
import { appReady, launch } from './support/seed'
import { expect, test } from './support/test'

/** The commit this branch started from, whose page is the policy of record. */
const BASELINE = '91771e8'

/**
 * The one change to that policy since, made on the owner's instruction: a
 * recording may be sent to OpenAI to be turned into words (CLAUDE.md, "A
 * recording leaves the device only on the owner's stop or tap"). Written as the
 * line it was and the line it became, so that this test still fails for any
 * other difference — a second host, a wildcard, a directive loosened.
 */
const CONNECT_WAS = "connect-src 'self' https://api.github.com https://api.anthropic.com;"
const CONNECT_IS = "connect-src 'self' https://api.github.com https://api.anthropic.com https://api.openai.com;"

const VIEWS = ['now', 'direction', 'tower', 'pulse', 'habits', 'year', 'read', 'settings']

/** The policy's own bytes, cut out of a page between its attribute's quotes. */
function policyIn(html: string): string[] {
  return html
    .split('http-equiv="Content-Security-Policy"')
    .slice(1)
    .map(rest => {
      const value = rest.slice(rest.indexOf('content="') + 'content="'.length)
      return value.slice(0, value.indexOf('"'))
    })
}

function filesUnder(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(directory, entry.name)
    return entry.isDirectory() ? filesUnder(full) : [full]
  })
}

test('the content security policy is the one main had, byte for byte, plus one host', async ({ page, request }) => {
  const main = policyIn(
    execFileSync('git', ['show', `${BASELINE}:index.html`], { cwd: REPO_ROOT, encoding: 'utf8' })
  )
  expect(main).toHaveLength(1)
  // The baseline had exactly the line the addition was made to, once.
  expect(main[0].split(CONNECT_WAS)).toHaveLength(2)
  const policy = main[0].replace(CONNECT_WAS, CONNECT_IS)
  expect(policyIn(await (await request.get('/')).text())).toEqual([policy])

  // And the one the document ended up with, which is what is enforced.
  await page.goto('/')
  const live = page.locator('meta[http-equiv="Content-Security-Policy"]')
  await expect(live).toHaveCount(1)
  expect(await live.getAttribute('content')).toBe(policy)
})

test('the policy is enforced: a request to anywhere else is refused by the page', async ({ page, wire, problems }) => {
  await page.goto('/')
  await appReady(page)
  const outcome = await page.evaluate(() =>
    fetch('https://elsewhere.invalid/').then(
      () => 'allowed',
      () => 'refused'
    )
  )
  expect(outcome).toBe('refused')
  // Refused by the policy, not by there being no network: it never reached the wire.
  expect(wire.log).toEqual([])
  await expect.poll(() => problems.policy.length).toBeGreaterThan(0)
  // This test asked for the refusal, so it is not a finding.
  problems.policy.length = 0
})

test('with nothing configured, no view sends anything anywhere', async ({ context, page, wire, baseURL }) => {
  const foreign: string[] = []
  context.on('request', request => {
    const url = request.url()
    if (!url.startsWith(`${baseURL}/`) && !url.startsWith('data:')) foreign.push(url)
  })
  await page.clock.install()
  await page.goto('/')
  await appReady(page)
  for (const view of VIEWS) await launch(page, `/#view=${view}`)
  // Past the push debounce, the status line's poll and the foreground sweep.
  await page.clock.runFor(60_000)
  await page.evaluate(() => {
    window.dispatchEvent(new Event('focus'))
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await page.clock.runFor(10_000)

  expect(foreign, 'requests the browser reported').toEqual([])
  expect(wire.log, 'requests that reached the proxy').toEqual([])
})

test('the source names no browser storage but IndexedDB', () => {
  const forbidden = ['local', 'Storage'].join('')
  const named = filesUnder(path.join(REPO_ROOT, 'src')).filter(file => readFileSync(file).includes(forbidden))
  expect(named.map(file => path.relative(REPO_ROOT, file))).toEqual([])
})

test('the build carries no key, and points at no host it may not call', () => {
  const built = filesUnder(path.join(REPO_ROOT, 'dist')).filter(file =>
    ['.js', '.css', '.html', '.webmanifest'].includes(path.extname(file))
  )
  expect(built.length).toBeGreaterThan(3)
  // The placeholders in Settings stop where a real one would start.
  const keys = [/github_pat_[A-Za-z0-9]{4,}/, /gh[pousr]_[A-Za-z0-9]{20,}/, /sk-ant-[A-Za-z0-9]{4,}/]
  for (const file of built) {
    const text = readFileSync(file, 'utf8')
    for (const key of keys) expect(text, `${path.basename(file)} against ${key}`).not.toMatch(key)
  }
  // Styles and the page may only name this origin: a face or a picture from
  // anywhere else would be blank offline and refused online.
  for (const file of built.filter(name => name.endsWith('.css'))) {
    expect(readFileSync(file, 'utf8')).not.toContain('url(http')
  }
})

test('the manifest resolves, opens in daylight, and its icons are the size it says', async ({ page, request }) => {
  await page.goto('/')
  const href = await page.locator('link[rel="manifest"]').getAttribute('href')
  const answer = await request.get(href!)
  expect(answer.ok()).toBe(true)
  const manifest = (await answer.json()) as {
    name: string
    start_url: string
    scope: string
    display: string
    theme_color: string
    background_color: string
    icons: { src: string; sizes: string; type: string }[]
  }
  expect(manifest).toMatchObject({ name: 'Meridian', start_url: '/', scope: '/', display: 'standalone' })
  // The installed app's splash and bar: the sky at the top of the painting.
  const bar = await page.locator('meta[name="theme-color"]').getAttribute('content')
  expect([manifest.theme_color, manifest.background_color, bar]).toEqual(['#9dd7f4', '#9dd7f4', '#9dd7f4'])

  const home = await page.locator('link[rel="apple-touch-icon"]').getAttribute('href')
  const icons = [...manifest.icons.map(icon => ({ src: `/${icon.src}`, sizes: icon.sizes })), { src: home!, sizes: '180x180' }]
  expect(manifest.icons.map(icon => icon.sizes)).toEqual(['192x192', '512x512'])
  for (const icon of icons) {
    const file = await request.get(icon.src)
    expect(file.headers()['content-type'], icon.src).toContain('image/png')
    const body = await file.body()
    expect(`${body.readUInt32BE(16)}x${body.readUInt32BE(20)}`, icon.src).toBe(icon.sizes)
  }
})

test('the licences of the bundled faces and glyphs are served beside them', async ({ request }) => {
  const names = readdirSync(path.join(REPO_ROOT, 'dist/licenses'))
  expect(names.sort()).toEqual(['DMSans-OFL.txt', 'Fraunces-OFL.txt', 'lucide-ISC.txt'])
  for (const name of names) {
    const text = await (await request.get(`/licenses/${name}`)).text()
    expect(text).toMatch(/Copyright/)
  }
})
