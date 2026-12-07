import { createServer, request as httpRequest, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { fleekSiteMiddleware } from './node.js'

let servers: Server[] = []
afterEach(() => {
  for (const s of servers) s.close()
  servers = []
})

function listen(handler: Parameters<typeof createServer>[1]): Promise<number> {
  return new Promise((resolve) => {
    const server = createServer(handler).listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port))
    servers.push(server)
  })
}

function get(port: number, path: string, init: { method?: string; body?: string } = {}) {
  return new Promise<{ status: number; headers: Record<string, string | string[] | undefined>; body: string }>((resolve, reject) => {
    const req = httpRequest({ host: '127.0.0.1', port, path, method: init.method ?? 'GET', headers: { host: 'example.com' } }, (res) => {
      let body = ''
      res.on('data', (c) => (body += c)).on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }))
    })
    req.on('error', reject)
    req.end(init.body)
  })
}

describe('fleekSiteMiddleware', () => {
  it('passes app paths to next and streams FleekSite pages with cookies', async () => {
    const origin = await listen((req, res) => {
      let body = ''
      req.on('data', (c) => (body += c)).on('end', () => {
        res.setHeader('set-cookie', ['a=1; Path=/', 'b=2; Domain=127.0.0.1; Path=/'])
        res.end(`${req.method} ${req.url} host=${req.headers['x-request-host']} ip=${req.headers['x-forwarded-for']} body=${body}`)
      })
    })
    const mw = fleekSiteMiddleware({ origin: `http://127.0.0.1:${origin}`, appPaths: ['/dashboard'] })
    const app = await listen((req, res) => mw(req, res, () => res.end('app')))

    expect((await get(app, '/dashboard/x')).body).toBe('app')
    const page = await get(app, '/about?x=1')
    expect(page.status).toBe(200)
    expect(page.body).toMatch(/^GET \/about\?x=1 host=example.com ip=127\.0\.0\.1 body=$/)
    expect(page.headers['set-cookie']).toEqual(['a=1; Path=/', 'b=2; Path=/'])
    expect((await get(app, '/contact', { method: 'POST', body: 'n=1' })).body).toMatch(/^POST \/contact .* body=n=1$/)
  })
})
