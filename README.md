# @fleeksite/proxy

Serve your FleekSite site under your own app's domain. Your app keeps the paths it owns (`/dashboard`, `/api`, `/auth`…); every other path is answered by FleekSite, so the marketing pages, blog, sitemap and forms run on FleekSite at `example.com` while the dashboard runs on your server at `example.com/dashboard`.

No Caddy, nginx or CDN rule in front: it is a middleware in your app.

## Install

```bash
npm install https://github.com/fleeksite/proxy/archive/refs/tags/v0.1.0.tar.gz
```

Node 20.3+, Bun, Deno or Cloudflare Workers.

## Set up

1. On FleekSite, add your domain (e.g. `example.com`) to your site's domains. FleekSite picks the site by this name.
2. Point the domain's DNS at **your app**, not at FleekSite.
3. Add the middleware, listing the paths your app serves.

### Express / Connect / Node `http`

```js
import express from 'express'
import { fleekSiteMiddleware } from '@fleeksite/proxy/node'

const app = express()
app.set('trust proxy', 1) // so req.ip is the visitor behind your load balancer
app.use(fleekSiteMiddleware({ appPaths: ['/dashboard', '/api', '/auth'] })) // before body parsers
app.use('/dashboard', dashboardRouter)
```

### Hono / Bun

```ts
import { createFleekSiteProxy } from '@fleeksite/proxy'

const site = createFleekSiteProxy({ appPaths: ['/dashboard', '/api'] })
app.use('*', async (c, next) => {
  const res = await site.handle(c.req.raw, { clientIp: c.req.header('x-forwarded-for')?.split(',').pop()?.trim() })
  return res ?? next()
})
```

### Next.js (middleware.ts)

```ts
import { NextResponse, type NextRequest } from 'next/server'
import { createFleekSiteProxy } from '@fleeksite/proxy'

const site = createFleekSiteProxy({ appPaths: ['/dashboard', '/api', '/_next'] })
export async function middleware(req: NextRequest) {
  return (await site.handle(req)) ?? NextResponse.next()
}
```

### React Router / Remix, Cloudflare Workers, Deno

Anything that hands you a `Request` and accepts a `Response`:

```ts
const res = await site.handle(request, { clientIp })
if (res) return res
// …otherwise your app handles it
```

## Options

| Option | Default | What it does |
| --- | --- | --- |
| `appPaths` | `[]` | Paths your app serves. `"/dashboard"` matches `/dashboard` and `/dashboard/…`, not `/dashboards`. RegExps are tested against the pathname. |
| `isAppPath(pathname, request)` | | Decide per request instead of `appPaths`. |
| `domain` | the request's host | The domain registered on your FleekSite site. Set it in development, where the host is `localhost`. |
| `protocol` | `"https"` | Scheme visitors use, for the links FleekSite writes. |
| `cacheSeconds` | `0` | Keep anonymous public pages in memory this long. |
| `maxCacheEntries` | `500` | Cache size. |
| `forwardCookie(name)` | all | Which cookies FleekSite may see. Use it to keep your app's session cookie to yourself. |
| `timeoutMs` | `15000` | Answer 504 if FleekSite takes longer. |
| `origin` | FleekSite's renderer | Only change this if FleekSite support tells you to. |

## What it handles

- Sends FleekSite the public domain, the scheme and the visitor's IP (`X-Forwarded-For`), so forms, analytics and rate limits see the real visitor.
- Streams request bodies, so contact forms and checkouts work.
- Keeps redirects on your domain and drops cookie `Domain`s that would not apply to it.
- Strips connection-level headers and the encoding headers of bodies the runtime already decoded.
- Answers 502 when FleekSite can't be reached and 504 when it is too slow, so your app keeps working.

Not supported: WebSocket upgrades to FleekSite (none of its pages need them).

## Develop

```bash
bun install
bun run build && bun run test
```

## License

MIT
