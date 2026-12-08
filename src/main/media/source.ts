import { open, stat, type FileHandle } from 'node:fs/promises';

const CHUNK = 256 * 1024;

/**
 * <video>에 제공할 바이트 원본. layout이 있으면
 * [새로 만든 헤더][원본의 bodyStart~bodyEnd] 를 이어 붙인 가상 파일이다.
 */
export interface ByteSource {
  path: string;
  mime: string;
  layout: { header: Buffer; bodyStart: number; bodyEnd: number } | null;
}

export interface ByteRange {
  start: number;
  /** 끝 바이트 포함 */
  end: number;
}

/** 반환값: 범위, 범위 없음(null), 잘못된 범위('invalid') */
export function parseRange(header: string | null, size: number): ByteRange | null | 'invalid' {
  if (header === null) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) return null;
  const [, from = '', to = ''] = match;
  if (from === '' && to === '') return null;
  let start: number;
  let end: number;
  if (from === '') {
    const suffix = Number(to);
    if (suffix === 0) return 'invalid';
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(from);
    end = to === '' ? size - 1 : Math.min(Number(to), size - 1);
  }
  if (start >= size || end < start) return 'invalid';
  return { start, end };
}

async function sourceSize(source: ByteSource): Promise<number> {
  if (source.layout) return source.layout.header.length + (source.layout.bodyEnd - source.layout.bodyStart);
  return (await stat(source.path)).size;
}

/** 요청한 만큼만 조금씩 읽는 스트림. 읽는 쪽이 멈추면 파일 읽기도 멈춘다. */
function streamRange(source: ByteSource, range: ByteRange): ReadableStream<Uint8Array> {
  const headerLength = source.layout?.header.length ?? 0;
  const bodyStart = source.layout?.bodyStart ?? 0;
  let position = range.start;
  let handle: FileHandle | null = null;
  const close = async (): Promise<void> => {
    const current = handle;
    handle = null;
    await current?.close();
  };
  return new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        try {
          const remaining = range.end - position + 1;
          if (remaining <= 0) {
            await close();
            controller.close();
            return;
          }
          if (source.layout && position < headerLength) {
            const part = source.layout.header.subarray(position, Math.min(headerLength, range.end + 1, position + CHUNK));
            position += part.length;
            controller.enqueue(new Uint8Array(part));
            return;
          }
          handle ??= await open(source.path, 'r');
          const buffer = new Uint8Array(Math.min(CHUNK, remaining));
          const { bytesRead } = await handle.read(buffer, 0, buffer.length, bodyStart + position - headerLength);
          if (bytesRead === 0) throw new Error('파일이 예상보다 짧습니다.');
          position += bytesRead;
          controller.enqueue(buffer.subarray(0, bytesRead));
        } catch (error) {
          await close().catch(() => undefined);
          controller.error(error);
        }
      },
      async cancel() {
        await close();
      },
    },
    { highWaterMark: 1 },
  );
}

export async function respond(source: ByteSource, request: Request): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405 });
  let size: number;
  try {
    size = await sourceSize(source);
  } catch {
    return new Response(null, { status: 404 });
  }
  const headers = new Headers({
    'Content-Type': source.mime,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  const range = parseRange(request.headers.get('range'), size);
  if (range === 'invalid') {
    headers.set('Content-Range', `bytes */${size}`);
    return new Response(null, { status: 416, headers });
  }
  const actual = range ?? { start: 0, end: size - 1 };
  headers.set('Content-Length', String(actual.end - actual.start + 1));
  if (range) headers.set('Content-Range', `bytes ${range.start}-${range.end}/${size}`);
  const body = request.method === 'HEAD' || size === 0 ? null : streamRange(source, actual);
  return new Response(body, { status: range ? 206 : 200, headers });
}
