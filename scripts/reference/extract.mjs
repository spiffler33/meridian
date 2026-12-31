#!/usr/bin/env node
/**
 * Turns the review specimen in DESIGN.md into a page that can be measured.
 *
 * The specimen is the approved composition, drawn inside a simulated phone. To
 * compare the app with it, the phone has to go and nothing else may change, so
 * this copies the single fenced HTML block out verbatim and appends:
 *
 *   - Lucide from the local dev dependency, and the `createIcons` call the
 *     document asks for once the sample has made its controls;
 *   - a normalising style that makes `.m-face` exactly the viewport and hides
 *     the drawn status bar, island and home bar. It touches no property of
 *     anything inside the composition.
 *
 * The result is written to docs/meridian-2027/reference.local.html, which is
 * git-ignored and never enters a build. Serve the repo root over HTTP to use
 * it (`npx vite --port 5201`), or its relative font and painting paths will
 * not resolve.
 *
 *   node scripts/reference/extract.mjs
 */

import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const source = path.join(root, 'docs/meridian-2027/DESIGN.md')
const target = path.join(root, 'docs/meridian-2027/reference.local.html')

const NORMALISE = `
<style>
/* Presentation aids off. The composition itself is untouched. */
html,body{margin:0;padding:0;background:#fffaf0}
#mrdlake27 .m-scene{padding:0;display:block}
#mrdlake27 .m-device{max-width:none;padding:0;border-radius:0;box-shadow:none;background:none}
#mrdlake27 .m-rim{padding:0;border-radius:0;background:none}
#mrdlake27 .m-face{border-radius:0}
#mrdlake27 .m-status,#mrdlake27 .m-island,#mrdlake27 .m-home{display:none!important}
</style>`

/** The one fenced HTML block, or a complaint. */
export function specimenFrom(markdown) {
  const lines = markdown.split('\n')
  const blocks = []
  let start = -1
  for (let i = 0; i < lines.length; i += 1) {
    if (start === -1 && lines[i] === '```html') start = i + 1
    else if (start !== -1 && lines[i] === '```') {
      blocks.push(lines.slice(start, i).join('\n'))
      start = -1
    }
  }
  if (blocks.length !== 1) throw new Error(`expected one fenced HTML block in DESIGN.md, found ${blocks.length}`)
  return blocks[0]
}

export function referencePage(specimen) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Meridian 2027 reference (local)</title>
</head>
<body>
${specimen}
${NORMALISE}
<script src="../../node_modules/lucide/dist/umd/lucide.min.js"></script>
<script>lucide.createIcons();document.documentElement.dataset.referenceReady='true'</script>
</body>
</html>
`
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  writeFileSync(target, referencePage(specimenFrom(readFileSync(source, 'utf8'))))
  console.log(`wrote ${path.relative(root, target)}`)
}
