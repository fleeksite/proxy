/**
 * Serve a FleekSite site under your own app's domain: every path your app
 * does not own is forwarded to FleekSite, which renders the site registered
 * for that domain. No Caddy, nginx or CDN rule in front.
 *
 * Works anywhere the Fetch API does (Node 20+, Bun, Deno, Cloudflare
 * Workers, Next.js middleware). For Express/Connect see `@fleeksite/proxy/node`.
 */
import { ResponseCache } from './cache.js'
import { rewriteLocation, rewriteSetCookie } from './rewrite.js'

/** FleekSite's rendering origin. It picks the site from the X-Request-Host header. */
export const DEFAULT_ORIGIN = 'https://fs-web-hono.webapps.host'

export interface FleekSiteProxyOptions {
  /**
   * Paths your app serves itself; everything else goes to FleekSite. A string
   * matches that path and everything under it: "/dashboard" matches
   * "/dashboard" and "/dashboard/x" but not "/dashboards". A RegExp is tested
   * against the pathname.
   */
  appPaths?: ReadonlyArray<string | RegExp>
  /** Decide per request instead of `appPaths`. Return true when your app serves it. */
  isAppPath?: (pathname: string, request: Request) => boolean
  /**
   * The public domain, as registered on your FleekSite site (e.g. "example.com").
   * Default: the host the request arrived on.
   */
  domain?: string
  /** Scheme visitors use. Default "https". */
  protocol?: 'https' | 'http'
  /** FleekSite origin. Default {@link DEFAULT_ORIGIN}. */
  origin?: string
  /** Give up on FleekSite after this long and answer 504. Default 15000 ms. */
  timeoutMs?: number
  /**
   * Cache anonymous GET pages for this many seconds (no cookie, no
   * Authorization, 200, public). Default 0: no cache.
   */
  cacheSeconds?: number
  /** Most cached pages kept in memory. Default 500. */
  maxCacheEntries?: number
  /**
   * Which request cookies FleekSite may see. Default: all. Use it to keep
   * your app's own session cookie away from FleekSite.
   */
  forwardCookie?: (name: string) => boolean
  /** Fetch implementation, for tests or custom agents. Default: global fetch. */
  fetch?: typeof fetch
}

export interface ProxyRequestContext {
  /** The visitor's IP, sent to FleekSite as X-Forwarded-For for rate limits and analytics. */
  clientIp?: string | null
}

export interface FleekSiteProxy {
  /** True when your app serves this path (the proxy leaves it alone). */
  owns(pathname: string, request?: Request): boolean
  /** Forward to FleekSite regardless of `appPaths`. */
  forward(request: Request, context?: ProxyRequestContext): Promise<Response>
  /** `null` when your app owns the path, otherwise FleekSite's response. */
  handle(request: Request, context?: ProxyRequestContext): Promise<Response | null>
}

/** Headers that describe one connection and must not be forwarded (RFC 9110 §7.6.1). */
const HOP_BY_HOP = new Set([
  'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'proxy-connection',
  'te', 'trailer', 'transfer-encoding', 'upgrade',
])
/** Request headers the proxy sets itself. */
const REQUEST_REPLACED = new Set([
  'host', 'content-length', 'accept-encoding', 'forwarded',
  'x-request-host', 'x-forwarded-host', 'x-forwarded-proto', 'x-forwarded-port', 'x-real-ip',
])
/** fetch already decoded the body, so the length and encoding no longer apply. */
const RESPONSE_DROPPED = new Set(['content-encoding', 'content-length', 'set-cookie'])

export function createFleekSiteProxy(options: FleekSiteProxyOptions = {}): FleekSiteProxy {
  const origin = new URL(options.origin ?? DEFAULT_ORIGIN)
  const protocol = options.protocol ?? 'https'
  const timeoutMs = options.timeoutMs ?? 15_000
  const doFetch = options.fetch ?? globalThis.fetch.bind(globalThis)
  const matchers = (options.appPaths ?? []).map(toMatcher)
  const cache = (options.cacheSeconds ?? 0) > 0
    ? new ResponseCache((options.cacheSeconds ?? 0) * 1000, options.maxCacheEntries ?? 500)
    : null

  const owns = (pathname: string, request?: Request): boolean => {
    if (options.isAppPath && request) return options.isAppPath(pathname, request)
    return matchers.some((m) => m(pathname))
  }

  const forward = async (request: Request, context: ProxyRequestContext = {}): Promise<Response> => {
    const url = new URL(request.url)
    const domain = (options.domain ?? url.hostname).toLowerCase()
    const target = new URL(url.pathname + url.search, origin)
    const headers = requestHeaders(request.headers, domain, protocol, context.clientIp, options.forwardCookie)

    const cacheKey = cache && ResponseCache.keyFor(request, domain, url)
    if (cache && cacheKey) {
      const hit = cache.get(cacheKey)
      if (hit) return request.method === 'HEAD' ? new Response(null, hit) : new Response(hit.body, hit)
    }

    const hasBody = request.method !== 'GET' && request.method !== 'HEAD' && request.body !== null
    const signals = [AbortSignal.timeout(timeoutMs), request.signal].filter((s): s is AbortSignal => !!s)
    let upstream: Response
    try {
      upstream = await doFetch(target, {
        method: request.method,
        headers,
        body: hasBody ? request.body : undefined,
        redirect: 'manual',
        signal: signals.length > 1 ? AbortSignal.any(signals) : signals[0],
        // Required by Node's fetch to stream a request body.
        ...(hasBody ? { duplex: 'half' } : {}),
      } as RequestInit)
    } catch (error) {
      const timedOut = error instanceof Error && error.name === 'TimeoutError'
      return new Response(timedOut ? 'The site took too long to answer.' : 'The site could not be reached.', {
        status: timedOut ? 504 : 502,
        headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
      })
    }

    const out = responseHeaders(upstream.headers, origin, domain, protocol)
    const init: ResponseInit = { status: upstream.status, statusText: upstream.statusText, headers: out }
    if (cache && cacheKey && request.method === 'GET' && ResponseCache.storable(upstream)) {
      const body = await upstream.arrayBuffer()
      cache.set(cacheKey, { body, status: upstream.status, statusText: upstream.statusText, headers: [...out] })
      return new Response(body, init)
    }
    return new Response(nullBodyStatus(upstream.status) ? null : upstream.body, init)
  }

  return {
    owns,
    forward,
    async handle(request, context) {
      return owns(new URL(request.url).pathname, request) ? null : forward(request, context)
    },
  }
}

function toMatcher(path: string | RegExp): (pathname: string) => boolean {
  if (path instanceof RegExp) return (p) => path.test(p)
  const base = path === '/' ? '/' : path.replace(/\/+$/, '')
  if (base === '/') return () => true
  return (p) => p === base || p.startsWith(`${base}/`)
}

function requestHeaders(
  incoming: Headers,
  domain: string,
  protocol: string,
  clientIp: string | null | undefined,
  forwardCookie: ((name: string) => boolean) | undefined,
): Headers {
  const headers = new Headers()
  incoming.forEach((value, name) => {
    if (!HOP_BY_HOP.has(name) && !REQUEST_REPLACED.has(name)) headers.set(name, value)
  })
  if (forwardCookie && headers.has('cookie')) {
    const kept = (headers.get('cookie') ?? '')
      .split(';')
      .map((part) => part.trim())
      .filter((part) => part && forwardCookie(part.split('=')[0]!.trim()))
    if (kept.length) headers.set('cookie', kept.join('; '))
    else headers.delete('cookie')
  }
  headers.set('x-request-host', domain)
  headers.set('x-forwarded-host', domain)
  headers.set('x-forwarded-proto', protocol)
  const ip = clientIp?.replace(/^::ffff:/, '')
  if (ip) headers.set('x-forwarded-for', ip)
  return headers
}

function responseHeaders(upstream: Headers, origin: URL, domain: string, protocol: string): Headers {
  const headers = new Headers()
  upstream.forEach((value, name) => {
    if (!HOP_BY_HOP.has(name) && !RESPONSE_DROPPED.has(name)) headers.set(name, value)
  })
  for (const cookie of upstream.getSetCookie()) headers.append('set-cookie', rewriteSetCookie(cookie, domain))
  const location = headers.get('location')
  if (location) headers.set('location', rewriteLocation(location, origin, domain, protocol))
  return headers
}

function nullBodyStatus(status: number): boolean {
  return status === 101 || status === 204 || status === 205 || status === 304
}
