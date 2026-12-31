import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './styles/lakeside.css'
import App from './App.tsx'
import { queuedWork, whenQueuesIdle } from './lib/async'
import { openLayers, subscribeLayers } from './lib/layers'
import { createQuietReload, pageIsBusy } from './lib/quietReload'
import { captureInProgress } from './pulse/live'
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
 * and a reload destroys whatever is not yet durable: a voice note being
 * recorded, a sentence half typed into a sheet — and a write that has been
 * started and has not landed. So the reload WAITS until it is quiet, and what
 * quiet means is in `lib/quietReload.ts`: a calm second, nothing queued or
 * being written anywhere, nothing in the owner's hands. Being hidden is not an
 * exception. (`onNeedReload` is the hook for this; in auto-update mode the
 * plugin never calls `onNeedRefresh`, which is what this file used to pass.)
 *
 * One bad worker cannot put the page in a reload loop: the reload is asked for
 * at most once per load.
 */
const quiet = createQuietReload({
  reload: () => window.location.reload(),
  // A capture can be in hand with nothing on the page to show for it: a
  // recording still being written down after its sheet closed, or one that is
  // out being turned into words. A reload then would lose the answer to a
  // request that has already been sent, and charged for.
  isBusy: () => pageIsBusy(document, openLayers) || captureInProgress(),
  queuedWork,
  whenQueuesIdle,
})

// Every one of these is a moment after which the page may have become quiet.
// Each restarts the calm second; none of them reloads anything by itself.
document.addEventListener('visibilitychange', quiet.nudge)
window.addEventListener('focusout', quiet.nudge)
window.addEventListener('pointerdown', quiet.nudge, { capture: true, passive: true })
window.addEventListener('keydown', quiet.nudge, { capture: true, passive: true })
window.addEventListener('popstate', quiet.nudge)
window.addEventListener('hashchange', quiet.nudge)
subscribeLayers(quiet.nudge)

registerSW({
  immediate: true,
  onNeedReload() {
    quiet.want()
  },
})
