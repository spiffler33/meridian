/**
 * A look over whatever is on screen for the things that go wrong between one
 * size of screen and the next.
 *
 * It asks the browser what a finger would reach, not what the stylesheet says:
 * a control's size is how far from its middle a press still belongs to it, so
 * an enlarged hit area counts and one that a neighbour lies over does not.
 *
 * It scrolls, because a control below the fold of a scrolling page is fine. It
 * only scrolls what a person could, and says so when nothing would bring a
 * control into view. Everything is put back afterwards.
 *
 * What it cannot see: whether the result is any good. Look at the pictures.
 */

import type { Locator, Page } from '@playwright/test'

import { luminance, photograph } from './pixels'

export interface Audit {
  /** How far the page itself can be pushed sideways, in pixels. */
  sideways: number
  /** Controls with less than 44 px to press, either way. What is off the screen does not count. */
  small: string[]
  /** Controls that no scrolling brings into view. */
  unreachable: string[]
  /** Controls whose middle belongs to something else, and to what. */
  covered: string[]
  /** Pairs of controls whose boxes lie over one another. */
  crowded: string[]
  /** Text under 11 px. */
  tiny: string[]
  /** Text its own box cuts short. */
  cutOff: string[]
  /** Pairs of texts printed over one another. */
  overprinted: string[]
}

export const CLEAN: Audit = {
  sideways: 0,
  small: [],
  unreachable: [],
  covered: [],
  crowded: [],
  tiny: [],
  cutOff: [],
  overprinted: [],
}

/** Audit everything live inside `within`. */
export async function audit(page: Page, within: Locator = page.locator('body')): Promise<Audit> {
  return within.evaluate(async root => {
    const twoFrames = () => new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done())))
    const words = (element: Element) =>
      (element.getAttribute('aria-label') ?? ((element as HTMLElement).innerText || element.tagName))
        .trim()
        .replace(/\s+/g, ' ')
        .slice(0, 60)
    const shown = (element: Element) =>
      element.closest('[inert]') === null &&
      element.checkVisibility({ opacityProperty: true, visibilityProperty: true })

    /** What a press on the control actually lands on: a drawn-over checkbox is its label. */
    const targetOf = (control: Element): Element => {
      const boxed = control instanceof HTMLInputElement && ['checkbox', 'radio', 'file'].includes(control.type)
      return (boxed ? control.closest('label') : null) ?? control
    }
    const scrollerOf = (element: Element): Element | null => {
      for (let at = element.parentElement; at !== null; at = at.parentElement) {
        const { overflowY } = getComputedStyle(at)
        if (['auto', 'scroll'].includes(overflowY) && at.scrollHeight > at.clientHeight + 1) return at
      }
      const page = document.scrollingElement
      if (page === null || page.scrollHeight <= innerHeight + 1) return null
      return getComputedStyle(page).overflowY === 'hidden' ? null : page
    }
    const inView = (box: DOMRect) =>
      box.top >= -0.5 && box.left >= -0.5 && box.bottom <= innerHeight + 0.5 && box.right <= innerWidth + 0.5

    const scrolled = new Map<Element, number>()
    const bring = (target: Element) => {
      const scroller = scrollerOf(target)
      if (scroller === null) return
      if (!scrolled.has(scroller)) scrolled.set(scroller, scroller.scrollTop)
      const box = target.getBoundingClientRect()
      const frame = scroller === document.scrollingElement ? new DOMRect(0, 0, innerWidth, innerHeight) : scroller.getBoundingClientRect()
      scroller.scrollTop += box.top + box.height / 2 - (frame.top + frame.height / 2)
    }

    const controls = [
      ...root.querySelectorAll('button, a[href], input:not([type="hidden"]), select, textarea, [role="button"]'),
    ].filter(control => shown(targetOf(control)) && !(control as HTMLButtonElement).disabled)
    // The page behind a sheet is a control too, for closing it; it is meant to lie under everything.
    const real = controls.filter(control => control.getAttribute('tabindex') !== '-1')

    const small: string[] = []
    const unreachable: string[] = []
    const covered: string[] = []
    for (const control of real) {
      const target = targetOf(control)
      // In view is not enough: it may be half under a header that stays put.
      const first = target.getBoundingClientRect()
      const under = [first.top + 1, first.bottom - 1].some(edge => {
        const hit = document.elementFromPoint(first.left + first.width / 2, edge)
        return hit !== null && !target.contains(hit) && hit.closest('label') !== target
      })
      if (!inView(first) || under) {
        bring(target)
        // WebKit answers for where things were until it has drawn them where they are.
        await twoFrames()
      }
      const box = target.getBoundingClientRect()
      const left = Math.max(box.left, 0)
      const right = Math.min(box.right, innerWidth)
      const top = Math.max(box.top, 0)
      const bottom = Math.min(box.bottom, innerHeight)
      if (right - left < 1 || bottom - top < 1) {
        unreachable.push(`${words(control)} at ${Math.round(box.left)},${Math.round(box.top)}`)
        continue
      }
      const x = (left + right) / 2
      const y = (top + bottom) / 2
      const belongs = (px: number, py: number) => {
        const hit = document.elementFromPoint(px, py)
        return hit !== null && (target.contains(hit) || targetOf(hit) === target || hit.closest('label') === target)
      }
      if (!belongs(x, y)) {
        const over = document.elementFromPoint(x, y)
        covered.push(`${words(control)} under ${over === null ? 'nothing' : words(over)}`)
        continue
      }
      // How far a press can stray from the middle and still count, both ways.
      const reach = (dx: number, dy: number) => {
        let far = 0
        while (far < 60 && belongs(x + dx * (far + 1), y + dy * (far + 1))) far += 1
        return far
      }
      const wide = reach(-1, 0) + reach(1, 0) + 1
      const tall = reach(0, -1) + reach(0, 1) + 1
      // Counted in whole pixels from a middle that may lie between two: up to two are lost.
      if (wide < 42 || tall < 42) small.push(`${words(control)} ${wide}x${tall}`)
    }
    for (const [scroller, top] of scrolled) scroller.scrollTop = top

    /** The part of an element's box that its scroller lets be seen. */
    const seen = (element: Element, box: DOMRect): DOMRect => {
      const scroller = scrollerOf(element)
      if (scroller === null || scroller === document.scrollingElement) return box
      const frame = scroller.getBoundingClientRect()
      const top = Math.max(box.top, frame.top)
      return new DOMRect(box.left, top, box.width, Math.max(0, Math.min(box.bottom, frame.bottom) - top))
    }
    /** The bar or header an element belongs to, if it is one that stays put while the page moves under it. */
    const pinned = (element: Element): Element | null => {
      for (let at: Element | null = element; at !== null && at !== root; at = at.parentElement) {
        if (['sticky', 'fixed'].includes(getComputedStyle(at).position)) return at
      }
      return null
    }
    const meet = (a: DOMRect, b: DOMRect, by: number) =>
      Math.min(a.right, b.right) - Math.max(a.left, b.left) > by && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > by

    const crowded: string[] = []
    const boxes = real.map(control => {
      const target = targetOf(control)
      return { target, box: seen(target, target.getBoundingClientRect()), name: words(control) }
    })
    boxes.forEach((a, at) => {
      for (const b of boxes.slice(at + 1)) {
        if (a.target.contains(b.target) || b.target.contains(a.target)) continue
        if (pinned(a.target) !== pinned(b.target)) continue
        if (meet(a.box, b.box, 1.5)) crowded.push(`${a.name} and ${b.name}`)
      }
    })

    const tiny: string[] = []
    const cutOff: string[] = []
    const texts: { box: DOMRect; text: string; parent: Element }[] = []
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      const text = (node.textContent ?? '').trim()
      const parent = node.parentElement
      if (text === '' || parent === null || !shown(parent)) continue
      const range = document.createRange()
      range.selectNodeContents(node)
      const lines = [...range.getClientRects()].filter(box => box.width > 1 && box.height > 1)
      if (lines.length === 0) continue
      const style = getComputedStyle(parent)
      // Text kept for a screen reader is clipped to nothing on purpose.
      const spoken = parent.closest('.now-sr, .pc-hidden, .lkd-aside, .sr-only') !== null
      if (spoken) continue
      if (parseFloat(style.fontSize) < 10.99) tiny.push(`${parseFloat(style.fontSize).toFixed(1)}px ${text.slice(0, 40)}`)
      for (let box: Element | null = parent; box !== null && box !== root.parentElement; box = box.parentElement) {
        const { overflowX, overflowY } = getComputedStyle(box)
        if (overflowX === 'visible' && overflowY === 'visible') continue
        const wide = !['auto', 'scroll'].includes(overflowX) && lines.some(line => line.right > box.getBoundingClientRect().right + 1)
        const deep =
          !['auto', 'scroll'].includes(overflowY) && lines.some(line => line.top + line.height / 2 > box.getBoundingClientRect().bottom)
        if (wide || deep) cutOff.push(text.slice(0, 60))
        break
      }
      for (const line of lines) texts.push({ box: seen(parent, line), text: text.slice(0, 40), parent })
    }
    const overprinted: string[] = []
    texts.forEach((a, at) => {
      for (const b of texts.slice(at + 1)) {
        if (a.parent === b.parent || pinned(a.parent) !== pinned(b.parent)) continue
        if (meet(a.box, b.box, 3)) overprinted.push(`${a.text} / ${b.text}`)
      }
    })

    const page = document.scrollingElement ?? document.documentElement
    return {
      sideways: Math.max(0, page.scrollWidth - innerWidth),
      small,
      unreachable,
      covered,
      crowded,
      tiny,
      cutOff,
      overprinted,
    }
  })
}

export interface Legibility {
  text: string
  /** WCAG contrast that nine tenths of the background behind the words reaches. */
  contrast: number
  /** 24 px, or 18.66 and bold: WCAG AA asks 3 of it, and 4.5 of anything smaller. */
  large: boolean
}

/**
 * The contrast of every line of text against what is really behind it.
 *
 * Over a painting no stylesheet can say. The ink is made transparent, shadows
 * and veils stay, the page is photographed, and each line's own pixels are
 * measured. One dark twig behind a letter does not fail a line; a tenth of the
 * line in the dark does.
 */
export async function legibility(page: Page, within: Locator): Promise<Legibility[]> {
  const lines = await within.evaluate(root => {
    const found: { text: string; size: number; bold: boolean; ink: string; box: { x: number; y: number; width: number; height: number } }[] = []
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      const parent = node.parentElement
      const text = (node.textContent ?? '').trim()
      if (text === '' || parent === null || parent.closest('[inert], :disabled') !== null) continue
      if (!parent.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
      // Said to a screen reader, and clipped to a pixel.
      if (parent.clientWidth <= 1 && getComputedStyle(parent).overflow === 'hidden') continue
      const style = getComputedStyle(parent)
      const range = document.createRange()
      range.selectNodeContents(node)
      for (const box of range.getClientRects()) {
        if (box.width < 4 || box.height < 4 || box.bottom < 0 || box.top > innerHeight) continue
        // Only the words that are on top; the rest is behind a sheet.
        const over = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
        if (over !== null && !parent.contains(over) && !over.contains(parent)) continue
        found.push({
          text: text.slice(0, 40),
          size: parseFloat(style.fontSize),
          bold: Number(style.fontWeight) >= 700,
          ink: style.color,
          box: { x: box.x, y: box.y, width: box.width, height: box.height },
        })
      }
    }
    return found
  })
  const style = await page.addStyleTag({
    content: '*, *::before, *::after { color: transparent !important; -webkit-text-fill-color: transparent !important; caret-color: transparent !important }',
  })
  const picture = await photograph(page)
  await style.evaluate(node => (node as HTMLElement).remove())

  const dpr = picture.width / (page.viewportSize()?.width ?? picture.width)
  return lines.map(({ text, size, bold, ink, box }) => {
    const [r, g, b] = (ink.match(/[\d.]+/g) ?? []).map(Number)
    const inkLight = luminance(r, g, b)
    const ratios: number[] = []
    const right = Math.min(picture.width, Math.round((box.x + box.width) * dpr))
    const bottom = Math.min(picture.height, Math.round((box.y + box.height) * dpr))
    for (let y = Math.max(0, Math.round(box.y * dpr)); y < bottom; y += 1) {
      for (let x = Math.max(0, Math.round(box.x * dpr)); x < right; x += 1) {
        const at = (y * picture.width + x) * 4
        const light = luminance(picture.data[at], picture.data[at + 1], picture.data[at + 2])
        ratios.push((Math.max(light, inkLight) + 0.05) / (Math.min(light, inkLight) + 0.05))
      }
    }
    ratios.sort((one, other) => one - other)
    const contrast = Math.round((ratios[Math.floor(ratios.length / 10)] ?? 21) * 100) / 100
    return { text, contrast, large: size >= 24 || (bold && size >= 18.66) }
  })
}
