import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { protocol, type Session } from 'electron';
import { respond } from './media/source';
import type { Registry } from './registry';

export const APP_ORIGIN = 'app://player';
export const MEDIA_ORIGIN = 'media://file';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

/** app ready 전에 호출해야 한다. */
export function registerSchemes(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: 'app', privileges: { standard: true, secure: true } },
    // stream: <video>가 Range 요청으로 조금씩 읽을 수 있게 한다.
    { scheme: 'media', privileges: { standard: true, secure: true, stream: true } },
  ]);
}

export function handleProtocols(session: Session, registry: Registry, rendererDir: string): void {
  session.protocol.handle('app', async (request) => {
    const url = new URL(request.url);
    if (url.host !== 'player') return new Response(null, { status: 404 });
    const relative = normalize(decodeURIComponent(url.pathname)).replace(/^[\\/]+/, '');
    const file = join(rendererDir, relative === '' ? 'index.html' : relative);
    if (!file.startsWith(rendererDir + sep)) return new Response(null, { status: 403 });
    try {
      const body = new Uint8Array(await readFile(file));
      return new Response(body, {
        headers: { 'Content-Type': MIME[extname(file)] ?? 'application/octet-stream', 'X-Content-Type-Options': 'nosniff' },
      });
    } catch {
      return new Response(null, { status: 404 });
    }
  });

  session.protocol.handle('media', async (request) => {
    const url = new URL(request.url);
    const entry = url.host === 'file' ? registry.getMedia(url.pathname.slice(1)) : null;
    const source = entry?.cache?.result.source;
    if (!source) return new Response(null, { status: 404 });
    return respond(source, request);
  });
}

/** 인터넷 연결을 쓰지 않는 앱이므로 외부 요청은 모두 막는다. */
export function blockNetwork(session: Session): void {
  const allowed = new Set(['app:', 'media:', 'blob:', 'data:', 'devtools:']);
  session.webRequest.onBeforeRequest((details, callback) => {
    callback({ cancel: !URL.canParse(details.url) || !allowed.has(new URL(details.url).protocol) });
  });
  session.setPermissionRequestHandler((_contents, permission, callback) => callback(permission === 'fullscreen'));
  session.setPermissionCheckHandler((_contents, permission) => permission === 'fullscreen');
}
