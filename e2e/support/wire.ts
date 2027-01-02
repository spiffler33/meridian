/**
 * The wire: the only way out of a test browser, and it ends here.
 *
 * Every context a test opens is given this as its HTTP proxy. Loopback (the
 * app's own origin) bypasses it; anything addressed to any other host arrives
 * here, is written down, and goes no further. There is no upstream. A request
 * to GitHub is either answered by the in-memory stand-in below or dropped, so
 * a test cannot reach a real host by accident — not through a forgotten route,
 * and not through the service worker.
 *
 * Why not `context.route`: it was tried first and it leaks. Once the app's
 * service worker controls the page, WebKit sends the page's cross-origin
 * requests past Playwright's interception and onto the network (measured on
 * Playwright 1.63 / WebKit 26.6, see docs/meridian-2027/review/QA.md).
 * On a machine whose environment carries a credential-injecting proxy that is
 * a synthetic journal event written to a real repository. A proxy is below the
 * worker, so it sees everything, identically in both engines.
 *
 * The same fact makes the log evidence rather than bookkeeping: "nothing left
 * the origin" is `wire.log` being empty, whoever would have sent it.
 */

import http from 'node:http'
import https from 'node:https'
import type { AddressInfo, Socket } from 'node:net'

import { mintCertificate } from './cert'
import { FakeGitHub } from './github'

export const GITHUB_HOST = 'api.github.com'
export const ANTHROPIC_HOST = 'api.anthropic.com'
/** Where a recording goes to be turned into words, once the owner has switched that on. */
export const OPENAI_HOST = 'api.openai.com'

export interface WireRequest {
  host: string
  method: string
  /** Path and query. */
  path: string
  headers: http.IncomingHttpHeaders
  body: string
}

export interface WireAnswer {
  status: number
  body?: unknown
  /** Raw event stream, including any terminal frame. */
  events?: string
  headers?: Record<string, string>
  /** Accept the request, act on it, then lose the answer: the connection drops instead of replying. */
  lose?: boolean
}

export type WireHandler = (request: WireRequest) => WireAnswer | Promise<WireAnswer>

export interface WireLine {
  host: string
  method: string
  path: string
  /** The status answered, or `dropped` when nothing was. */
  outcome: number | 'dropped'
}

/** What GitHub, Anthropic and OpenAI all answer to a browser: any origin may read, and these headers are exposed. */
const CORS: Record<string, string> = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
  'access-control-allow-headers':
    'accept, authorization, content-type, x-github-api-version, x-api-key, anthropic-version, anthropic-dangerous-direct-browser-access',
  'access-control-expose-headers': 'retry-after, x-ratelimit-limit, x-ratelimit-remaining, x-ratelimit-reset',
  'access-control-max-age': '0',
}

let certificate: ReturnType<typeof mintCertificate> | null = null

/** The whole body, or null for a request that was cut off part way through. */
export async function readBody(request: http.IncomingMessage): Promise<string | null> {
  const chunks: Buffer[] = []
  try {
    for await (const chunk of request) chunks.push(chunk as Buffer)
  } catch {
    return null
  }
  return request.complete ? Buffer.concat(chunks).toString('utf8') : null
}

export class Wire {
  /** Everything that tried to leave the origin, in order. Preflights included. */
  readonly log: WireLine[] = []
  /** The in-memory data repositories. Answers nothing until `connectGitHub`. */
  readonly github = new FakeGitHub()

  private readonly handlers = new Map<string, WireHandler>()
  private readonly sockets = new Set<Socket>()
  private readonly proxy: http.Server
  private readonly secure: https.Server
  private down = false

  constructor() {
    certificate ??= mintCertificate([GITHUB_HOST, ANTHROPIC_HOST, OPENAI_HOST])
    this.secure = https.createServer(certificate, (request, response) => {
      void this.answer(request, response, request.headers.host ?? 'unknown')
    })
    // A plain-http request to a foreign host arrives with an absolute URL.
    this.proxy = http.createServer((request, response) => {
      void this.answer(request, response, request.headers.host ?? 'unknown')
    })
    // A TLS one arrives as CONNECT: take the tunnel and terminate it here.
    this.proxy.on('connect', (_request: http.IncomingMessage, socket: Socket, head: Buffer) => {
      this.sockets.add(socket)
      socket.on('close', () => this.sockets.delete(socket))
      socket.on('error', () => undefined)
      socket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
      if (head.length > 0) socket.unshift(head)
      this.secure.emit('connection', socket)
    })
    // A browser that gives up on a handshake is not a failure of the test.
    this.secure.on('tlsClientError', () => undefined)
  }

  async open(): Promise<void> {
    await new Promise<void>(resolve => this.proxy.listen(0, '127.0.0.1', resolve))
  }

  async close(): Promise<void> {
    for (const socket of this.sockets) socket.destroy()
    this.proxy.closeAllConnections()
    await new Promise<void>(resolve => this.proxy.close(() => resolve()))
    this.secure.close()
  }

  /** For the `proxy` option of a browser context. */
  get server(): string {
    return `http://127.0.0.1:${(this.proxy.address() as AddressInfo).port}`
  }

  /** Answer one host's requests. Without a handler every request to it is dropped. */
  on(host: string, handler: WireHandler): void {
    this.handlers.set(host, handler)
  }

  /** Let GitHub answer, from `wire.github`. */
  connectGitHub(): FakeGitHub {
    this.on(GITHUB_HOST, request => this.github.handle(request))
    return this.github
  }

  /**
   * Cut every host off, or put them back. The browser's own idea of being
   * online is `context.setOffline`, which a caller sets beside this when the
   * app is meant to notice.
   */
  setDown(down: boolean): void {
    this.down = down
  }

  /** The requests that carried work, without the preflights CORS adds in front of them. */
  calls(host?: string): WireLine[] {
    return this.log.filter(line => line.method !== 'OPTIONS' && (host === undefined || line.host === host))
  }

  private async answer(
    request: http.IncomingMessage,
    response: http.ServerResponse,
    host: string
  ): Promise<void> {
    const method = request.method ?? 'GET'
    const path = request.url ?? '/'
    const line: WireLine = { host, method, path, outcome: 'dropped' }
    this.log.push(line)
    const body = await readBody(request)

    // A page that goes away mid-upload leaves half a request. Nobody would act on it.
    const handler = this.handlers.get(host)
    if (body === null || this.down || handler === undefined) {
      request.socket.destroy()
      return
    }
    if (method === 'OPTIONS') {
      line.outcome = 204
      response.writeHead(204, { ...CORS, connection: 'close' }).end()
      return
    }

    const answer = await handler({ host, method, path, headers: request.headers, body })
    if (answer.lose) {
      request.socket.destroy()
      return
    }
    line.outcome = answer.status
    response
      .writeHead(answer.status, {
        ...CORS,
        'content-type': 'application/json; charset=utf-8',
        // One request per connection: a browser silently re-sends a request that
        // dies on a reused one, and that would read as the app pushing twice.
        connection: 'close',
        ...answer.headers,
      })
      .end(answer.events ?? (answer.body === undefined ? '' : JSON.stringify(answer.body)))
  }
}
