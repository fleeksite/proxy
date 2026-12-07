import { Readable } from 'node:stream';
import { createFleekSiteProxy } from './index.js';
export function fleekSiteMiddleware(options = {}) {
    const proxy = createFleekSiteProxy(options);
    const clientIp = options.clientIp ?? ((req) => req.ip ?? req.socket.remoteAddress);
    return (req, res, next) => {
        const request = toFetchRequest(req);
        if (proxy.owns(new URL(request.url).pathname, request)) {
            if (next)
                next();
            else {
                res.statusCode = 404;
                res.end();
            }
            return;
        }
        send(proxy, request, clientIp(req), res).catch((error) => {
            if (next)
                next(error);
            else if (!res.headersSent) {
                res.statusCode = 502;
                res.end();
            }
            else
                res.destroy();
        });
    };
}
export function toFetchRequest(req) {
    const secure = 'encrypted' in req.socket && Boolean(req.socket.encrypted);
    const host = req.headers.host ?? 'localhost';
    const url = new URL(req.originalUrl ?? req.url ?? '/', `${secure ? 'https' : 'http'}://${host}`);
    const headers = new Headers();
    for (const [name, value] of Object.entries(req.headers)) {
        if (value === undefined)
            continue;
        headers.set(name, Array.isArray(value) ? value.join(', ') : value);
    }
    const method = req.method ?? 'GET';
    const hasBody = method !== 'GET' && method !== 'HEAD';
    return new Request(url, {
        method,
        headers,
        body: hasBody ? Readable.toWeb(req) : undefined,
        ...(hasBody ? { duplex: 'half' } : {}),
    });
}
async function send(proxy, request, ip, res) {
    const response = await proxy.forward(request, { clientIp: ip });
    res.statusCode = response.status;
    res.statusMessage = response.statusText;
    const cookies = response.headers.getSetCookie();
    response.headers.forEach((value, name) => {
        if (name !== 'set-cookie')
            res.setHeader(name, value);
    });
    if (cookies.length)
        res.setHeader('set-cookie', cookies);
    if (!response.body) {
        res.end();
        return;
    }
    await new Promise((resolve, reject) => {
        Readable.fromWeb(response.body)
            .on('error', reject)
            .pipe(res)
            .on('finish', resolve)
            .on('error', reject);
    });
}
