/** A small in-memory cache for anonymous pages, least recently used out first. */

export interface CachedResponse {
  body: ArrayBuffer
  status: number
  statusText: string
  headers: Array<[string, string]>
}

interface Entry {
  value: CachedResponse
  expiresAt: number
}

export class ResponseCache {
  readonly #entries = new Map<string, Entry>()

  constructor(
    private readonly ttlMs: number,
    private readonly maxEntries: number,
    private readonly now: () => number = Date.now,
  ) {}

  /** Cache key for an anonymous GET/HEAD, or null when the request must not be cached. */
  static keyFor(request: Request, domain: string, url: URL): string | null {
    if (request.method !== 'GET' && request.method !== 'HEAD') return null
    if (request.headers.has('cookie') || request.headers.has('authorization')) return null
    return `${domain}${url.pathname}${url.search}|${request.headers.get('accept') ?? ''}`
  }

  /** Only plain public 200s with no cookie are shared between visitors. */
  static storable(response: Response): boolean {
    if (response.status !== 200 || response.headers.has('set-cookie')) return false
    const control = (response.headers.get('cache-control') ?? '').toLowerCase()
    return !/(^|[,\s])(private|no-store|no-cache)\b/.test(control)
  }

  get(key: string): CachedResponse | null {
    const entry = this.#entries.get(key)
    if (!entry) return null
    if (entry.expiresAt <= this.now()) {
      this.#entries.delete(key)
      return null
    }
    this.#entries.delete(key)
    this.#entries.set(key, entry)
    return entry.value
  }

  set(key: string, value: CachedResponse): void {
    this.#entries.delete(key)
    this.#entries.set(key, { value, expiresAt: this.now() + this.ttlMs })
    while (this.#entries.size > this.maxEntries) {
      const oldest = this.#entries.keys().next().value
      if (oldest === undefined) break
      this.#entries.delete(oldest)
    }
  }
}
