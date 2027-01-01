/**
 * A production preview the test can switch off.
 *
 * `vite preview` over `dist/`, exactly as `npm run preview` serves it, on a
 * free loopback port that belongs to one test. Four things the shared server
 * in playwright.config.ts cannot do:
 *
 *  - **stop.** "Offline" is claimed here by there being no server left to
 *    answer, not by asking the browser to pretend. WebKit's emulation refuses a
 *    navigation before the service worker is consulted, so under it an app that
 *    works offline looks like one that does not;
 *  - **say what it served**, which is how "nothing needed the network" is known
 *    from the network's side;
 *  - **hold a file back**, so the page can be looked at before its script, its
 *    painting or its faces have arrived;
 *  - **answer a path itself**, as a service the owner runs beside the app would.
 *    The page's policy lets a note be sent to this origin and to no other, and a
 *    real path on a real server is the same thing to both engines, where
 *    `page.route` is not once a service worker is in charge (`wire.ts`).
 */

import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import type http from 'node:http'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { preview } from 'vite'
import type { PreviewServer } from 'vite'

import { readBody } from './wire'
import type { WireHandler } from './wire'

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = net.createServer()
    probe.on('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as net.AddressInfo
      probe.close(() => resolve(port))
    })
  })
}

export class Origin {
  /** `GET /assets/…` in the order the server saw them, across restarts. */
  readonly served: string[] = []

  private port = 0
  private build = path.join(REPO_ROOT, 'dist')
  private server: PreviewServer | null = null
  private readonly holds = new Map<string, { gate: Promise<void>; open: () => void }>()
  private readonly services = new Map<string, WireHandler>()

  get url(): string {
    return `http://127.0.0.1:${this.port}`
  }

  /** Have this test answer one path. It goes on answering across restarts and deployments, and not while the server is stopped. */
  on(path: string, handler: WireHandler): void {
    this.services.set(path, handler)
  }

  async start(): Promise<void> {
    if (this.server !== null) return
    if (this.port === 0) this.port = await freePort()
    this.server = await preview({
      root: REPO_ROOT,
      // The preview needs `dist/` and nothing from the build's configuration.
      configFile: false,
      logLevel: 'silent',
      build: { outDir: this.build },
      preview: { host: '127.0.0.1', port: this.port, strictPort: true },
      plugins: [
        {
          name: 'meridian-e2e-origin',
          configurePreviewServer: server => {
            server.middlewares.use((request, response, next) => {
              this.served.push(`${request.method} ${request.url}`)
              // One request per connection where somebody counts them: a browser
              // silently re-sends one that dies on a connection it used before.
              if (this.services.size > 0) response.setHeader('connection', 'close')
              const service = this.services.get(request.url ?? '')
              if (service === undefined) void this.held(request.url ?? '').then(() => next())
              else void this.serve(service, request, response)
            })
          },
        },
      ],
    })
  }

  /** The server is gone. Every open connection is cut, not drained. */
  async stop(): Promise<void> {
    const server = this.server
    if (server === null) return
    this.server = null
    for (const hold of this.holds.values()) hold.open()
    this.holds.clear()
    const listening = server.httpServer as net.Server & { closeAllConnections?: () => void }
    const closed = new Promise<void>(resolve => listening.close(() => resolve()))
    listening.closeAllConnections?.()
    await closed
  }

  /** Replace what is being served, as a deployment does: same address, another build. */
  async deploy(build: string): Promise<void> {
    await this.stop()
    this.build = build
    await this.start()
  }

  /**
   * Hold back every file whose URL ends with one of these, until the returned
   * function is called.
   */
  hold(...endings: string[]): () => void {
    let open: () => void = () => undefined
    const gate = new Promise<void>(resolve => {
      open = resolve
    })
    for (const ending of endings) this.holds.set(ending, { gate, open })
    return () => {
      for (const ending of endings) this.holds.delete(ending)
      open()
    }
  }

  private async serve(service: WireHandler, request: http.IncomingMessage, response: http.ServerResponse): Promise<void> {
    const body = await readBody(request)
    if (body === null) return
    const { method = 'GET', url: path = '/', headers } = request
    const answer = await service({ host: headers.host ?? '', method, path, headers, body })
    // Given up on, or the server stopped, while the answer was being thought about.
    if (answer.lose || response.destroyed) {
      request.socket.destroy()
      return
    }
    response
      .writeHead(answer.status, { 'content-type': 'application/json; charset=utf-8', ...answer.headers })
      .end(answer.body === undefined ? '' : JSON.stringify(answer.body))
  }

  private async held(url: string): Promise<void> {
    const file = url.split('?')[0]
    for (const [ending, { gate }] of this.holds) {
      if (file.endsWith(ending)) await gate
    }
  }
}

/**
 * The current build with a mark on its page, under a worker that knows its page
 * has changed. What a deployment looks like to a device that has the old one.
 */
export function nextBuild(): string {
  const next = path.join(REPO_ROOT, 'e2e/.artifacts/next-build')
  rmSync(next, { recursive: true, force: true })
  cpSync(path.join(REPO_ROOT, 'dist'), next, { recursive: true })
  const page = path.join(next, 'index.html')
  writeFileSync(page, readFileSync(page, 'utf8').replace('</head>', '<meta name="e2e-build" content="next"></head>'))
  const worker = path.join(next, 'sw.js')
  const source = readFileSync(worker, 'utf8')
  const marker = '{url:"index.html",revision:"'
  const at = source.indexOf(marker) + marker.length
  if (at < marker.length) throw new Error('the worker no longer lists index.html the way this reads it')
  writeFileSync(worker, `${source.slice(0, at)}00000000${source.slice(at + 8)}`)
  return next
}

/** Deploy it, and keep its worker from finishing its install until the returned function is called. */
export async function deployBehind(origin: Origin): Promise<() => void> {
  await origin.deploy(nextBuild())
  return origin.hold('/index.html')
}
