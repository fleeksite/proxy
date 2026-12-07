/**
 * Keep FleekSite's redirects and cookies on the public domain, so the visitor
 * never lands on (or gets a cookie for) FleekSite's origin host.
 */
/** A redirect to the origin's own host becomes the same path on the public domain. */
export function rewriteLocation(location, origin, domain, protocol) {
    let target;
    try {
        target = new URL(location, origin);
    }
    catch {
        return location;
    }
    if (!/^[a-z][a-z0-9+.-]*:/i.test(location))
        return location; // relative: already on the public domain
    if (target.host !== origin.host)
        return location;
    return `${protocol}://${domain}${target.pathname}${target.search}${target.hash}`;
}
/**
 * Drop a cookie's Domain attribute unless it covers the public domain, so the
 * browser scopes it to the domain it is on instead of discarding it.
 */
export function rewriteSetCookie(cookie, domain) {
    return cookie
        .split(';')
        .filter((part, index) => {
        if (index === 0)
            return true;
        const [name, value] = part.split('=');
        if (name?.trim().toLowerCase() !== 'domain')
            return true;
        const scope = (value ?? '').trim().replace(/^\./, '').toLowerCase();
        return scope === domain || domain.endsWith(`.${scope}`);
    })
        .join(';');
}
