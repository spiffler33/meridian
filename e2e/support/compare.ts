/**
 * Two pictures, laid beside each other, laid over each other, and measured.
 *
 * ImageMagick does the work, so what is measured here is what anyone can
 * measure again from the same two files. Nothing is resampled: pictures of
 * different sizes are refused, because a difference made by scaling says
 * nothing about the thing that was drawn.
 */

import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import path from 'node:path'

export interface Difference {
  side: string
  overlay: string
  heat: string
  /** Root mean square over every channel, 0 to 1. */
  rmse: number
  /** Share of pixels further apart than 4% of a channel's range. */
  over4: number
}

function measure(metric: string, fuzz: string, a: string, b: string, out: string): string {
  // `compare` answers on stderr, and exits 1 when the pictures differ at all.
  const run = spawnSync('compare', ['-metric', metric, '-fuzz', fuzz, a, b, out], { encoding: 'utf8' })
  if (run.status === 2) throw new Error(run.stderr.trim())
  return run.stderr
}

export function comparePictures(a: string, b: string, directory: string, name: string): Difference {
  const size = (file: string) => execFileSync('identify', ['-format', '%wx%h', file], { encoding: 'utf8' })
  const [sizeA, sizeB] = [size(a), size(b)]
  if (sizeA !== sizeB) throw new Error(`the two pictures are not the same size: ${sizeA} and ${sizeB}`)
  mkdirSync(directory, { recursive: true })
  const at = (kind: string) => path.join(directory, `${name}-${kind}.png`)

  execFileSync('convert', [a, b, '+append', at('side')])
  execFileSync('convert', [a, b, '-evaluate-sequence', 'mean', at('overlay')])
  const rmse = measure('RMSE', '0%', a, b, at('heat'))
  const over = measure('AE', '4%', a, b, 'null:')
  const [width, height] = sizeA.split('x').map(Number)
  return {
    side: at('side'),
    overlay: at('overlay'),
    heat: at('heat'),
    // `1234.5 (0.0188)`: the second is the share of full range.
    rmse: Number(rmse.slice(rmse.indexOf('(') + 1, rmse.indexOf(')'))),
    over4: Number.parseFloat(over) / (width * height),
  }
}
