/**
 * Node adapter: Express, Connect, Fastify (via middie) or a bare `http` server.
 *
 *   app.set('trust proxy', 1)          // behind Traefik/Coolify, so req.ip is the visitor
 *   app.use(fleekSiteMiddleware({ appPaths: ['/dashboard', '/api'] }))
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import { Readable } from 'node:stream'
import type { ReadableStream as NodeWebStream } from 'node:stream/web'
import { createFleekSiteProxy, type FleekSiteProxy, type FleekSiteProxyOptions } from './index.js'

export interface NodeMiddlewareOptions extends FleekSiteProxyOptions {
  /**
   * The visitor's IP. Default: Express's `req.ip` (which honours its
   * 'trust proxy' setting), else the socket address.
   */
  clientIp?: (req: IncomingMessage) => string | undefined
}

type NodeRequest = IncomingMessage & { originalUrl?: string; ip?: string }
type Next = (error?: unknown) => void

export function fleekSiteMiddleware(
  options: NodeMiddlewareOptions = {},
): (req: IncomingMessage, res: ServerResponse, next?: Next) => void {
  const proxy = createFleekSiteProxy(options)
  const clientIp = options.clientIp ?? ((req: NodeRequest) => req.ip ?? req.socket.remoteAddress)
  return (req, res, next) => {
    const request = toFetchRequest(req as NodeRequest)
    if (proxy.owns(new URL(request.url).pathname, request)) {
      if (next) next()
      else {
        res.statusCode = 404
        res.end()
      }
      return
    }
    send(proxy, request, clientIp(req), res).catch((error: unknown) => {
      if (next) next(error)
      else if (!res.headersSent) {
        res.statusCode = 502
        res.end()
      } else res.destroy()
    })
  }
}

export function toFetchRequest(req: NodeRequest): Request {
  const secure = 'encrypted' in req.socket && Boolean((req.socket as { encrypted?: boolean }).encrypted)
  const host = req.headers.host ?? 'localhost'
  const url = new URL(req.originalUrl ?? req.url ?? '/', `${secure ? 'https' : 'http'}://${host}`)
  const headers = new Headers()
  for (const [name, value] of Object.entries(req.headers)) {
    if (value === undefined) continue
    headers.set(name, Array.isArray(value) ? value.join(', ') : value)
  }
  const method = req.method ?? 'GET'
  const hasBody = method !== 'GET' && method !== 'HEAD'
  return new Request(url, {
    method,
    headers,
    body: hasBody ? (Readable.toWeb(req) as unknown as ReadableStream<Uint8Array>) : undefined,
    ...(hasBody ? { duplex: 'half' } : {}),
  } as RequestInit)
}

async function send(proxy: FleekSiteProxy, request: Request, ip: string | undefined, res: ServerResponse): Promise<void> {
  const response = await proxy.forward(request, { clientIp: ip })
  res.statusCode = response.status
  res.statusMessage = response.statusText
  const cookies = response.headers.getSetCookie()
  response.headers.forEach((value, name) => {
    if (name !== 'set-cookie') res.setHeader(name, value)
  })
  if (cookies.length) res.setHeader('set-cookie', cookies)
  if (!response.body) {
    res.end()
    return
  }
  await new Promise<void>((resolve, reject) => {
    Readable.fromWeb(response.body as unknown as NodeWebStream<Uint8Array>)
      .on('error', reject)
      .pipe(res)
      .on('finish', resolve)
      .on('error', reject)
  })
}
