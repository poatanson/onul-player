/** WebM/Matroska가 쓰는 EBML 기본 구조(읽기·쓰기) */

export const ID = {
  EBML: 0x1a45dfa3,
  DocType: 0x4282,
  Segment: 0x18538067,
  SeekHead: 0x114d9b74,
  Seek: 0x4dbb,
  SeekID: 0x53ab,
  SeekPosition: 0x53ac,
  Info: 0x1549a966,
  TimestampScale: 0x2ad7b1,
  Duration: 0x4489,
  Tracks: 0x1654ae6b,
  TrackEntry: 0xae,
  TrackNumber: 0xd7,
  TrackType: 0x83,
  CodecID: 0x86,
  DefaultDuration: 0x23e383,
  Cluster: 0x1f43b675,
  Timestamp: 0xe7,
  SimpleBlock: 0xa3,
  BlockGroup: 0xa0,
  Block: 0xa1,
  BlockDuration: 0x9b,
  ReferenceBlock: 0xfb,
  Cues: 0x1c53bb6b,
  CuePoint: 0xbb,
  CueTime: 0xb3,
  CueTrackPositions: 0xb7,
  CueTrack: 0xf7,
  CueClusterPosition: 0xf1,
  Tags: 0x1254c367,
  Chapters: 0x1043a770,
  Attachments: 0x1941a469,
  Void: 0xec,
  Crc32: 0xbf,
} as const;

export const SEGMENT_LEVEL: ReadonlySet<number> = new Set([
  ID.SeekHead, ID.Info, ID.Tracks, ID.Cluster, ID.Cues, ID.Tags, ID.Chapters, ID.Attachments,
]);

export interface ElementHeader {
  id: number;
  /** -1 이면 크기를 모른다(녹화 중 기록된 파일) */
  size: number;
  headerLength: number;
}

function vintLength(first: number, max: number): number {
  for (let n = 1; n <= max; n++) if (first & (0x80 >> (n - 1))) return n;
  return 0;
}

export function parseElementHeader(buffer: Buffer, offset = 0): ElementHeader | null {
  if (offset >= buffer.length) return null;
  const idLength = vintLength(buffer[offset] ?? 0, 4);
  if (idLength === 0 || offset + idLength >= buffer.length) return null;
  const id = buffer.readUIntBE(offset, idLength);
  const sizeOffset = offset + idLength;
  const first = buffer[sizeOffset] ?? 0;
  const sizeLength = vintLength(first, 8);
  if (sizeLength === 0 || sizeOffset + sizeLength > buffer.length) return null;
  let value = first & (0xff >> sizeLength);
  let allOnes = value === 0xff >> sizeLength;
  for (let i = 1; i < sizeLength; i++) {
    const byte = buffer[sizeOffset + i] ?? 0;
    value = value * 256 + byte;
    if (byte !== 0xff) allOnes = false;
  }
  return { id, size: allOnes ? -1 : value, headerLength: idLength + sizeLength };
}

/** 메모리에 있는 작은 요소의 자식들을 차례로 돌려준다. */
export function* children(buffer: Buffer): Generator<{ id: number; data: Buffer; raw: Buffer }> {
  let p = 0;
  while (p < buffer.length) {
    const header = parseElementHeader(buffer, p);
    if (!header || header.size < 0) return;
    const start = p + header.headerLength;
    const end = start + header.size;
    if (end > buffer.length) return;
    yield { id: header.id, data: buffer.subarray(start, end), raw: buffer.subarray(p, end) };
    p = end;
  }
}

export function readUint(data: Buffer): number {
  let value = 0;
  for (const byte of data.subarray(0, 8)) value = value * 256 + byte;
  return value;
}

export function readFloat(data: Buffer): number {
  if (data.length === 8) return data.readDoubleBE(0);
  if (data.length === 4) return data.readFloatBE(0);
  return Number.NaN;
}

export function readString(data: Buffer): string {
  return data.toString('utf8').replace(/\0+$/, '');
}

function encodeId(id: number): Buffer {
  const length = id > 0xffffff ? 4 : id > 0xffff ? 3 : id > 0xff ? 2 : 1;
  const buffer = Buffer.alloc(length);
  buffer.writeUIntBE(id, 0, length);
  return buffer;
}

/** 크기를 항상 8바이트 vint로 써서 길이를 미리 계산할 수 있게 한다. */
export function encodeSize8(size: number): Buffer {
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64BE(BigInt(size) | 0x0100000000000000n);
  return buffer;
}

export function element(id: number, ...parts: Buffer[]): Buffer {
  const body = Buffer.concat(parts);
  return Buffer.concat([encodeId(id), encodeSize8(body.length), body]);
}

export function uint8Bytes(value: number): Buffer {
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64BE(BigInt(Math.max(0, Math.round(value))));
  return buffer;
}

export function float64(value: number): Buffer {
  const buffer = Buffer.alloc(8);
  buffer.writeDoubleBE(value);
  return buffer;
}

export function segmentHeader(size: number): Buffer {
  return Buffer.concat([encodeId(ID.Segment), encodeSize8(size)]);
}
