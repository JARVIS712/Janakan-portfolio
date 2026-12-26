/// <reference types="@cloudflare/workers-types" />
/**
 * Cloudflare Worker entry: serves the built Astro site from memory and the /api/chat endpoint.
 * Built by `npm run build:worker`, deployed by `npm run deploy`.
 */
import site from './site.generated.js';
import { onRequestPost as chat } from '../functions/api/chat';

interface Env {
  ROAR_API_KEY: string;
  ROAR_BASE_URL?: string;
  CHAT_MODEL?: string;
  PUBLIC_POSTHOG_PROJECT_TOKEN?: string;
  PUBLIC_POSTHOG_HOST?: string;
}

const TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  json: 'application/json; charset=utf-8',
  xml: 'application/xml; charset=utf-8',
  txt: 'text/plain; charset=utf-8',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  ico: 'image/x-icon',
  woff: 'font/woff',
  woff2: 'font/woff2',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
};

const files = site as Record<string, string>;
const decoded = new Map<string, Uint8Array<ArrayBuffer>>();

function bytes(path: string): Uint8Array<ArrayBuffer> | null {
  const b64 = files[path];
  if (b64 === undefined) return null;
  let out = decoded.get(path);
  if (!out) {
    const bin = atob(b64);
    out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    decoded.set(path, out);
  }
  return out;
}

function resolve(pathname: string): string | null {
  const p = decodeURIComponent(pathname);
  const candidates = p.endsWith('/') ? [p + 'index.html'] : [p, p + '/index.html', p + '.html'];
  return candidates.find((c) => c in files) ?? null;
}

function serve(pathname: string, method: string, origin = 'https://janakan.xyz'): Response {
  const path = resolve(pathname);
  if (!path) {
    // Directory without trailing slash is handled above; anything else is a 404 page.
    const body = bytes('/404.html');
    return new Response(method === 'HEAD' ? null : body, {
      status: 404,
      headers: { 'content-type': TYPES.html },
    });
  }
  if (!pathname.endsWith('/') && path.endsWith('/index.html') && pathname !== '/') {
    return Response.redirect(new URL(pathname + '/', origin).toString(), 301);
  }
  const ext = path.split('.').pop()!.toLowerCase();
  const immutable = path.startsWith('/_astro/');
  return new Response(method === 'HEAD' ? null : bytes(path), {
    headers: {
      'content-type': TYPES[ext] ?? 'application/octet-stream',
      'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'public, max-age=0, must-revalidate',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'strict-origin-when-cross-origin',
    },
  });
}

/** The workers.dev address is a preview: keep it out of search results, so only janakan.xyz is listed. */
function preview(res: Response, url: URL): Response {
  if (!url.hostname.endsWith('.workers.dev')) return res;
  const out = new Response(res.body, res);
  out.headers.set('x-robots-tag', 'noindex');
  return out;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    // one address for the site: https://janakan.xyz (www and plain http forward to it in one step)
    if (url.hostname === 'www.janakan.xyz' || (url.hostname === 'janakan.xyz' && url.protocol === 'http:')) {
      url.hostname = 'janakan.xyz';
      url.protocol = 'https:';
      return Response.redirect(url.toString(), 301);
    }
    if (url.pathname === '/api/chat') {
      if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
      const ASSETS = { fetch: async (r: Request | string) => serve(new URL(typeof r === 'string' ? r : r.url).pathname, 'GET') };
      return chat({ request, env: { ...env, ASSETS } });
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method not allowed', { status: 405 });
    }
    const response = preview(serve(url.pathname, request.method, url.origin), url);
    const { PUBLIC_POSTHOG_PROJECT_TOKEN: token, PUBLIC_POSTHOG_HOST: host } = env;
    if (response.body && response.headers.get('content-type') === TYPES.html && token?.startsWith('phc_') && host) {
      // Astro builds without access to Worker bindings. Expose only the two public settings.
      return new HTMLRewriter().on('html', {
        element(html) {
          html.setAttribute('data-posthog-token', token);
          html.setAttribute('data-posthog-host', host);
        },
      }).transform(response);
    }
    return response;
  },
};
