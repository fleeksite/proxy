/**
 * Keep FleekSite's redirects and cookies on the public domain, so the visitor
 * never lands on (or gets a cookie for) FleekSite's origin host.
 */
/** A redirect to the origin's own host becomes the same path on the public domain. */
export declare function rewriteLocation(location: string, origin: URL, domain: string, protocol: string): string;
/**
 * Drop a cookie's Domain attribute unless it covers the public domain, so the
 * browser scopes it to the domain it is on instead of discarding it.
 */
export declare function rewriteSetCookie(cookie: string, domain: string): string;
