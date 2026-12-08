import type { RandomReader } from './reader';

export interface Mp4Info {
  hasMoov: boolean;
  videoCodec: string | null;
  audioCodec: string | null;
  duration: number | null;
  trackCount: number;
}

interface Box {
  type: string;
  bodyStart: number;
  end: number;
}

async function readBox(reader: RandomReader, position: number, limit: number): Promise<Box | null> {
  const head = await reader.read(position, 16);
  if (head.length < 8) return null;
  let size = head.readUInt32BE(0);
  let headerLength = 8;
  const type = head.toString('latin1', 4, 8);
  if (size === 1) {
    if (head.length < 16) return null;
    size = Number(head.readBigUInt64BE(8));
    headerLength = 16;
  } else if (size === 0) {
    size = limit - position;
  }
  if (size < headerLength) return null;
  return { type, bodyStart: position + headerLength, end: Math.min(position + size, limit) };
}

async function* boxes(reader: RandomReader, start: number, end: number): AsyncGenerator<Box> {
  let p = start;
  while (p + 8 <= end) {
    const box = await readBox(reader, p, end);
    if (!box) return;
    yield box;
    p = box.end;
  }
}

async function find(reader: RandomReader, parent: Box, type: string): Promise<Box | null> {
  for await (const box of boxes(reader, parent.bodyStart, parent.end)) if (box.type === type) return box;
  return null;
}

/** 상자 머리말만 따라가며 트랙의 코덱과 길이를 알아낸다. */
export async function readMp4Info(reader: RandomReader): Promise<Mp4Info> {
  const info: Mp4Info = { hasMoov: false, videoCodec: null, audioCodec: null, duration: null, trackCount: 0 };
  for await (const top of boxes(reader, 0, reader.size)) {
    if (top.type !== 'moov') continue;
    info.hasMoov = true;
    for await (const box of boxes(reader, top.bodyStart, top.end)) {
      if (box.type === 'mvhd') {
        const body = await reader.read(box.bodyStart, 32);
        const version = body[0] ?? 0;
        if (version === 1 && body.length >= 32) {
          const scale = body.readUInt32BE(20);
          const duration = Number(body.readBigUInt64BE(24));
          if (scale > 0 && duration > 0) info.duration = duration / scale;
        } else if (version === 0 && body.length >= 20) {
          const scale = body.readUInt32BE(12);
          const duration = body.readUInt32BE(16);
          if (scale > 0 && duration > 0 && duration !== 0xffffffff) info.duration = duration / scale;
        }
      } else if (box.type === 'trak') {
        info.trackCount++;
        const mdia = await find(reader, box, 'mdia');
        if (!mdia) continue;
        const hdlr = await find(reader, mdia, 'hdlr');
        const minf = await find(reader, mdia, 'minf');
        const stbl = minf ? await find(reader, minf, 'stbl') : null;
        const stsd = stbl ? await find(reader, stbl, 'stsd') : null;
        if (!hdlr || !stsd) continue;
        const kind = (await reader.read(hdlr.bodyStart + 8, 4)).toString('latin1');
        const entry = (await reader.read(stsd.bodyStart + 12, 4)).toString('latin1');
        if (kind === 'vide') info.videoCodec ??= entry;
        else if (kind === 'soun') info.audioCodec ??= entry;
      }
    }
    break;
  }
  return info;
}
