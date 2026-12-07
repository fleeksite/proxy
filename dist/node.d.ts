/**
 * Node adapter: Express, Connect, Fastify (via middie) or a bare `http` server.
 *
 *   app.set('trust proxy', 1)          // behind Traefik/Coolify, so req.ip is the visitor
 *   app.use(fleekSiteMiddleware({ appPaths: ['/dashboard', '/api'] }))
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { type FleekSiteProxyOptions } from './index.js';
export interface NodeMiddlewareOptions extends FleekSiteProxyOptions {
    /**
     * The visitor's IP. Default: Express's `req.ip` (which honours its
     * 'trust proxy' setting), else the socket address.
     */
    clientIp?: (req: IncomingMessage) => string | undefined;
}
type NodeRequest = IncomingMessage & {
    originalUrl?: string;
    ip?: string;
};
type Next = (error?: unknown) => void;
export declare function fleekSiteMiddleware(options?: NodeMiddlewareOptions): (req: IncomingMessage, res: ServerResponse, next?: Next) => void;
export declare function toFetchRequest(req: NodeRequest): Request;
export {};
