/** A small in-memory cache for anonymous pages, least recently used out first. */
export interface CachedResponse {
    body: ArrayBuffer;
    status: number;
    statusText: string;
    headers: Array<[string, string]>;
}
export declare class ResponseCache {
    #private;
    private readonly ttlMs;
    private readonly maxEntries;
    private readonly now;
    constructor(ttlMs: number, maxEntries: number, now?: () => number);
    /** Cache key for an anonymous GET/HEAD, or null when the request must not be cached. */
    static keyFor(request: Request, domain: string, url: URL): string | null;
    /** Only plain public 200s with no cookie are shared between visitors. */
    static storable(response: Response): boolean;
    get(key: string): CachedResponse | null;
    set(key: string, value: CachedResponse): void;
}
