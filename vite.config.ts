import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      // main.tsx registers the worker; no injected inline script, which the CSP forbids.
      injectRegister: null,
      manifest: {
        name: 'Meridian',
        short_name: 'Meridian',
        description:
          'Meridian - a pocket compass: what deserves attention, what is next, and room for the rest',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        // The sky at the top of the Lakeside painting. The installed app
        // opens on this before the first paint, and the first paint is the
        // lake: a dark value here would be a dark flash on every cold start.
        theme_color: '#9dd7f4',
        background_color: '#9dd7f4',
        icons: [
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
        ],
      },
      // The globs below already cover the icons; re-adding them here would
      // put duplicate entries in the precache manifest.
      includeManifestIcons: false,
      workbox: {
        // webp and woff are the locked Lakeside painting and faces
        // (docs/meridian-2027/ASSETS.sha256). Without them here the offline
        // app opens on a blank sky in fallback type.
        globPatterns: ['**/*.{js,css,html,png,svg,webp,woff}'],
        navigateFallback: 'index.html',
        // The font and icon licences are plain files at their own addresses.
        // Without this the installed worker answered them with the app, and a
        // notice that cannot be read is not a notice. A machine-defined path
        // prefix, not a rule about anybody's words.
        navigateFallbackDenylist: [/^\/licenses\//],
      },
    }),
  ],
  // Served from a custom domain (meridian.spiffler.xyz), so the app is at
  // the root rather than under a repo-name path.
  base: '/',
})
