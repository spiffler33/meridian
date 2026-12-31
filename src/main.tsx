import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './styles/lakeside.css'
import App from './App.tsx'
import { openLayers, subscribeLayers } from './lib/layers'
import { registerSW } from 'virtual:pwa-register'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

/**
 * Offline shell: precached app assets, updated in the background.
 *
 * `registerType: 'autoUpdate'` updates the WORKER — it does not re-execute a
 * page that is already open, and an installed PWA that is backgrounded and
 * resumed never reloads on its own. Measured the hard way: a fix deployed,
 * verified live, and the owner's phone kept running the old build for hours
 * while the number on screen stayed wrong. So when a new worker takes over,
 * the page reloads onto the build it serves.
 *
 * That reload arrives a second or two after launch, whatever is on screen,
 * and until Meridian 2027 that was safe unannounced: every write was durable
 * before it could happen. A voice note being recorded, or a sentence half
 * typed into a sheet, is not durable yet. So the reload WAITS while the owner
 * is in the middle of something — capture open, a sheet up, a field in use —
 * and happens the moment they are not, or the moment the app is put away.
 * (`onNeedReload` is the hook for this; in auto-update mode the plugin never
 * calls `onNeedRefresh`, which is what this file used to pass.)
 *
 * Guarded so one bad worker cannot put the page in a reload loop: a refresh
 * only ever happens once per load.
 */
let reloadWanted = false
let refreshing = false

function inTheMiddleOfSomething(): boolean {
  const active = document.activeElement
  const typing =
    active instanceof HTMLElement &&
    (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable)
  if (typing) return true
  return openLayers().some(id => id === 'pulse' || id.startsWith('sheet:'))
}

function reloadWhenQuiet(): void {
  if (!reloadWanted || refreshing) return
  // Hidden is always quiet enough: capture keeps what it has when the page is
  // put away, and there is nobody watching for the flash.
  if (document.visibilityState === 'visible' && inTheMiddleOfSomething()) return
  refreshing = true
  window.location.reload()
}

document.addEventListener('visibilitychange', reloadWhenQuiet)
// `focusout` fires before the next element takes focus; ask again once it has.
window.addEventListener('focusout', () => window.setTimeout(reloadWhenQuiet, 0))
subscribeLayers(reloadWhenQuiet)

registerSW({
  immediate: true,
  onNeedReload() {
    reloadWanted = true
    reloadWhenQuiet()
  },
})
