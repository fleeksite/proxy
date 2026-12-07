/** FleekSite's rendering origin. It picks the site from the X-Request-Host header. */
export declare const DEFAULT_ORIGIN = "https://fs-web-hono.webapps.host";
export interface FleekSiteProxyOptions {
    /**
     * Paths your app serves itself; everything else goes to FleekSite. A string
     * matches that path and everything under it: "/dashboard" matches
     * "/dashboard" and "/dashboard/x" but not "/dashboards". A RegExp is tested
     * against the pathname.
     */
    appPaths?: ReadonlyArray<string | RegExp>;
    /** Decide per request instead of `appPaths`. Return true when your app serves it. */
    isAppPath?: (pathname: string, request: Request) => boolean;
    /**
     * The public domain, as registered on your FleekSite site (e.g. "example.com").
     * Default: the host the request arrived on.
     */
    domain?: string;
    /** Scheme visitors use. Default "https". */
    protocol?: 'https' | 'http';
    /** FleekSite origin. Default {@link DEFAULT_ORIGIN}. */
    origin?: string;
    /** Give up on FleekSite after this long and answer 504. Default 15000 ms. */
    timeoutMs?: number;
    /**
     * Cache anonymous GET pages for this many seconds (no cookie, no
     * Authorization, 200, public). Default 0: no cache.
     */
    cacheSeconds?: number;
    /** Most cached pages kept in memory. Default 500. */
    maxCacheEntries?: number;
    /**
     * Which request cookies FleekSite may see. Default: all. Use it to keep
     * your app's own session cookie away from FleekSite.
     */
    forwardCookie?: (name: string) => boolean;
    /** Fetch implementation, for tests or custom agents. Default: global fetch. */
    fetch?: typeof fetch;
}
export interface ProxyRequestContext {
    /** The visitor's IP, sent to FleekSite as X-Forwarded-For for rate limits and analytics. */
    clientIp?: string | null;
}
export interface FleekSiteProxy {
    /** True when your app serves this path (the proxy leaves it alone). */
    owns(pathname: string, request?: Request): boolean;
    /** Forward to FleekSite regardless of `appPaths`. */
    forward(request: Request, context?: ProxyRequestContext): Promise<Response>;
    /** `null` when your app owns the path, otherwise FleekSite's response. */
    handle(request: Request, context?: ProxyRequestContext): Promise<Response | null>;
}
export declare function createFleekSiteProxy(options?: FleekSiteProxyOptions): FleekSiteProxy;
