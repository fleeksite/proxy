/** A small in-memory cache for anonymous pages, least recently used out first. */
export class ResponseCache {
    ttlMs;
    maxEntries;
    now;
    #entries = new Map();
    constructor(ttlMs, maxEntries, now = Date.now) {
        this.ttlMs = ttlMs;
        this.maxEntries = maxEntries;
        this.now = now;
    }
    /** Cache key for an anonymous GET/HEAD, or null when the request must not be cached. */
    static keyFor(request, domain, url) {
        if (request.method !== 'GET' && request.method !== 'HEAD')
            return null;
        if (request.headers.has('cookie') || request.headers.has('authorization'))
            return null;
        return `${domain}${url.pathname}${url.search}|${request.headers.get('accept') ?? ''}`;
    }
    /** Only plain public 200s with no cookie are shared between visitors. */
    static storable(response) {
        if (response.status !== 200 || response.headers.has('set-cookie'))
            return false;
        const control = (response.headers.get('cache-control') ?? '').toLowerCase();
        return !/(^|[,\s])(private|no-store|no-cache)\b/.test(control);
    }
    get(key) {
        const entry = this.#entries.get(key);
        if (!entry)
            return null;
        if (entry.expiresAt <= this.now()) {
            this.#entries.delete(key);
            return null;
        }
        this.#entries.delete(key);
        this.#entries.set(key, entry);
        return entry.value;
    }
    set(key, value) {
        this.#entries.delete(key);
        this.#entries.set(key, { value, expiresAt: this.now() + this.ttlMs });
        while (this.#entries.size > this.maxEntries) {
            const oldest = this.#entries.keys().next().value;
            if (oldest === undefined)
                break;
            this.#entries.delete(oldest);
        }
    }
}
