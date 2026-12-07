import { describe, expect, it, vi } from 'vitest'
import { createFleekSiteProxy, DEFAULT_ORIGIN } from './index.js'
import { rewriteLocation, rewriteSetCookie } from './rewrite.js'

type Seen = { url: string; init: RequestInit & { headers: Headers } }

function fakeFetch(respond: (seen: Seen) => Response | Promise<Response>) {
  const calls: Seen[] = []
  const fn = vi.fn(async (input: URL | RequestInfo, init?: RequestInit) => {
    const seen = { url: String(input), init: init as Seen['init'] }
    calls.push(seen)
    return respond(seen)
  })
  return { fn: fn as unknown as typeof fetch, calls }
}

describe('routing', () => {
  it('leaves app paths to the app and forwards the rest', async () => {
    const { fn, calls } = fakeFetch(() => new Response('site'))
    const proxy = createFleekSiteProxy({ appPaths: ['/dashboard', '/api/'], fetch: fn })
    expect(await proxy.handle(new Request('https://example.com/dashboard'))).toBeNull()
    expect(await proxy.handle(new Request('https://example.com/dashboard/settings'))).toBeNull()
    expect(await proxy.handle(new Request('https://example.com/api/x'))).toBeNull()
    const res = await proxy.handle(new Request('https://example.com/dashboards?x=1'))
    expect(await res?.text()).toBe('site')
    expect(calls[0]!.url).toBe(`${DEFAULT_ORIGIN}/dashboards?x=1`)
  })

  it('accepts RegExp paths and a predicate', () => {
    const byRegex = createFleekSiteProxy({ appPaths: [/^\/app-/] })
    expect(byRegex.owns('/app-x')).toBe(true)
    expect(byRegex.owns('/about')).toBe(false)
    const byFn = createFleekSiteProxy({ isAppPath: (p) => p.endsWith('.json') })
    expect(byFn.owns('/a.json', new Request('https://e.com/a.json'))).toBe(true)
  })
})

describe('request headers', () => {
  it('names the site, the scheme and the visitor, and drops connection headers', async () => {
    const { fn, calls } = fakeFetch(() => new Response('ok'))
    const proxy = createFleekSiteProxy({ fetch: fn })
    await proxy.forward(
      new Request('http://Example.com:3000/', {
        headers: { connection: 'keep-alive', 'x-request-host': 'evil.com', 'accept-encoding': 'zstd', accept: 'text/html' },
      }),
      { clientIp: '::ffff:203.0.113.9' },
    )
    const h = calls[0]!.init.headers
    expect(h.get('x-request-host')).toBe('example.com')
    expect(h.get('x-forwarded-proto')).toBe('https')
    expect(h.get('x-forwarded-for')).toBe('203.0.113.9')
    expect(h.get('connection')).toBeNull()
    expect(h.get('accept-encoding')).toBeNull()
    expect(h.get('accept')).toBe('text/html')
  })

  it('uses the configured domain and keeps only allowed cookies', async () => {
    const { fn, calls } = fakeFetch(() => new Response('ok'))
    const proxy = createFleekSiteProxy({ fetch: fn, domain: 'www.brand.com', forwardCookie: (n) => n !== 'app_session' })
    await proxy.forward(new Request('https://localhost/', { headers: { cookie: 'app_session=secret; fs_session=abc' } }))
    expect(calls[0]!.init.headers.get('x-request-host')).toBe('www.brand.com')
    expect(calls[0]!.init.headers.get('cookie')).toBe('fs_session=abc')
  })

  it('streams a form post body', async () => {
    const { fn, calls } = fakeFetch(async (s) => new Response(await new Response(s.init.body).text()))
    const proxy = createFleekSiteProxy({ fetch: fn })
    const res = await proxy.forward(new Request('https://e.com/contact', { method: 'POST', body: 'name=A' }))
    expect(calls[0]!.init.method).toBe('POST')
    expect(await res.text()).toBe('name=A')
  })
})

describe('responses', () => {
  it('keeps redirects on the public domain and drops decoded-body headers', async () => {
    const { fn } = fakeFetch(() => new Response(null, {
      status: 302,
      headers: { location: `${DEFAULT_ORIGIN}/login?next=%2F`, 'content-encoding': 'gzip', 'content-length': '20' },
    }))
    const res = await createFleekSiteProxy({ fetch: fn }).forward(new Request('https://example.com/x'))
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('https://example.com/login?next=%2F')
    expect(res.headers.get('content-encoding')).toBeNull()
  })

  it('answers 502 when FleekSite is unreachable and 504 on timeout', async () => {
    const down = createFleekSiteProxy({ fetch: (async () => { throw new TypeError('fetch failed') }) as typeof fetch })
    expect((await down.forward(new Request('https://e.com/'))).status).toBe(502)
    const slow = createFleekSiteProxy({
      timeoutMs: 10,
      fetch: ((_u: unknown, init?: RequestInit) => new Promise((_r, reject) => {
        init?.signal?.addEventListener('abort', () => reject(init.signal!.reason))
      })) as typeof fetch,
    })
    expect((await slow.forward(new Request('https://e.com/'))).status).toBe(504)
  })

  it('caches anonymous public pages only', async () => {
    let n = 0
    const { fn } = fakeFetch(() => new Response(`v${++n}`, { headers: { 'cache-control': 'public, max-age=60' } }))
    const proxy = createFleekSiteProxy({ fetch: fn, cacheSeconds: 30 })
    expect(await (await proxy.forward(new Request('https://e.com/'))).text()).toBe('v1')
    expect(await (await proxy.forward(new Request('https://e.com/'))).text()).toBe('v1')
    const head = await proxy.forward(new Request('https://e.com/', { method: 'HEAD' }))
    expect(head.status).toBe(200)
    expect(await (await proxy.forward(new Request('https://e.com/', { headers: { cookie: 'a=1' } }))).text()).toBe('v2')
  })
})

describe('rewrites', () => {
  const origin = new URL(DEFAULT_ORIGIN)
  it('leaves relative and foreign redirects alone', () => {
    expect(rewriteLocation('/a', origin, 'e.com', 'https')).toBe('/a')
    expect(rewriteLocation('https://pay.inkress.com/x', origin, 'e.com', 'https')).toBe('https://pay.inkress.com/x')
  })
  it('drops cookie domains that do not cover the public domain', () => {
    expect(rewriteSetCookie('a=1; Domain=fs-web-hono.webapps.host; Path=/', 'e.com')).toBe('a=1; Path=/')
    expect(rewriteSetCookie('a=1; Domain=.e.com; Path=/', 'www.e.com')).toBe('a=1; Domain=.e.com; Path=/')
  })
})
