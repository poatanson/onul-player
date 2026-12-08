import { ID, SEGMENT_LEVEL, children, element, float64, parseElementHeader, readFloat, readString, readUint, segmentHeader, uint8Bytes } from './ebml';
import type { RandomReader } from './reader';

const MAX_ELEMENT = 16 * 1024 * 1024;
const MAX_CUES = 20_000;

export interface WebmTrack {
  number: number;
  kind: 'video' | 'audio' | 'other';
  codecId: string;
  /** 프레임 길이(나노초). 없으면 0 */
  defaultDuration: number;
}

export interface WebmInfo {
  docType: string;
  ebmlHeader: Buffer;
  segmentStart: number;
  segmentEnd: number;
  timestampScale: number;
  /** 초 단위. 없으면 null */
  duration: number | null;
  infoBody: Buffer;
  tracksRaw: Buffer;
  tracks: WebmTrack[];
  hasCues: boolean;
  firstCluster: number;
  /** 첫 클러스터를 못 찾았을 때, 해석하지 못하고 남은 바이트 수 */
  unparsed: number;
}

export interface VirtualWebm {
  header: Buffer;
  bodyStart: number;
  bodyEnd: number;
  duration: number;
}

function parseTracks(body: Buffer): WebmTrack[] {
  const tracks: WebmTrack[] = [];
  for (const entry of children(body)) {
    if (entry.id !== ID.TrackEntry) continue;
    const track: WebmTrack = { number: 0, kind: 'other', codecId: '', defaultDuration: 0 };
    for (const field of children(entry.data)) {
      if (field.id === ID.TrackNumber) track.number = readUint(field.data);
      else if (field.id === ID.TrackType) {
        const type = readUint(field.data);
        track.kind = type === 1 ? 'video' : type === 2 ? 'audio' : 'other';
      } else if (field.id === ID.CodecID) track.codecId = readString(field.data);
      else if (field.id === ID.DefaultDuration) track.defaultDuration = readUint(field.data);
    }
    tracks.push(track);
  }
  return tracks;
}

/** 첫 클러스터가 나올 때까지 헤더 부분만 읽는다. */
export async function readWebmInfo(reader: RandomReader): Promise<WebmInfo | null> {
  const top = parseElementHeader(await reader.read(0, 16));
  if (!top || top.id !== ID.EBML || top.size < 0 || top.size > MAX_ELEMENT) return null;
  const ebmlEnd = top.headerLength + top.size;
  const ebmlHeader = Buffer.from(await reader.read(0, ebmlEnd));
  let docType = '';
  for (const field of children(ebmlHeader.subarray(top.headerLength))) {
    if (field.id === ID.DocType) docType = readString(field.data);
  }

  // Segment 앞에 Void 등이 끼어 있을 수 있다.
  let segmentStart = ebmlEnd;
  let segment = parseElementHeader(await reader.read(segmentStart, 16));
  while (segment && segment.id !== ID.Segment && segment.size >= 0 && segmentStart < reader.size) {
    segmentStart += segment.headerLength + segment.size;
    segment = parseElementHeader(await reader.read(segmentStart, 16));
  }
  if (!segment || segment.id !== ID.Segment) return null;

  const dataStart = segmentStart + segment.headerLength;
  const info: WebmInfo = {
    docType,
    ebmlHeader,
    segmentStart,
    segmentEnd: segment.size < 0 ? reader.size : Math.min(reader.size, dataStart + segment.size),
    timestampScale: 1_000_000,
    duration: null,
    infoBody: Buffer.alloc(0),
    tracksRaw: Buffer.alloc(0),
    tracks: [],
    hasCues: false,
    firstCluster: -1,
    unparsed: 0,
  };

  const seeks: { id: number; position: number }[] = [];
  let p = dataStart;
  let rawDuration = Number.NaN;
  while (p < info.segmentEnd) {
    const header = parseElementHeader(await reader.read(p, 16));
    if (!header) break;
    if (header.id === ID.Cluster) {
      info.firstCluster = p;
      break;
    }
    const known = SEGMENT_LEVEL.has(header.id) || header.id === ID.Void || header.id === ID.Crc32;
    if (header.size < 0 || (!known && p + header.headerLength + header.size > reader.size)) break;
    const bodyStart = p + header.headerLength;
    const interesting = header.id === ID.Info || header.id === ID.Tracks || header.id === ID.SeekHead;
    if (interesting && header.size <= MAX_ELEMENT) {
      const raw = Buffer.from(await reader.read(p, header.headerLength + header.size));
      if (raw.length < header.headerLength + header.size) break;
      const body = raw.subarray(header.headerLength);
      if (header.id === ID.Info) {
        info.infoBody = body;
        for (const field of children(body)) {
          if (field.id === ID.TimestampScale) info.timestampScale = readUint(field.data) || 1_000_000;
          else if (field.id === ID.Duration) rawDuration = readFloat(field.data);
        }
      } else if (header.id === ID.Tracks) {
        info.tracksRaw = raw;
        info.tracks = parseTracks(body);
      } else {
        for (const seek of children(body)) {
          if (seek.id !== ID.Seek) continue;
          let id = 0;
          let position = -1;
          for (const field of children(seek.data)) {
            if (field.id === ID.SeekID) id = readUint(field.data);
            else if (field.id === ID.SeekPosition) position = readUint(field.data);
          }
          seeks.push({ id, position });
        }
      }
    } else if (header.id === ID.Cues) {
      info.hasCues = true;
    }
    p = bodyStart + header.size;
  }

  if (info.firstCluster < 0 && info.tracks.length > 0) {
    // 앞부분이 깨졌어도 뒤쪽 클러스터가 살아 있으면 거기서부터 재생한다.
    info.unparsed = Math.max(0, reader.size - p);
    info.firstCluster = await findNextCluster(reader, p);
  }

  if (Number.isFinite(rawDuration) && rawDuration > 0) info.duration = (rawDuration * info.timestampScale) / 1e9;
  if (!info.hasCues) {
    // Cues는 보통 파일 끝에 있다. SeekHead가 가리키는 곳에 실제로 있는지 확인한다.
    const cues = seeks.find((seek) => seek.id === ID.Cues && seek.position >= 0);
    if (cues) info.hasCues = parseElementHeader(await reader.read(dataStart + cues.position, 16))?.id === ID.Cues;
  }
  return info;
}

/** 녹화 파일처럼 길이나 색인이 없으면 그대로는 탐색할 수 없다. */
export function needsPatch(info: WebmInfo): boolean {
  return info.firstCluster >= 0 && info.tracks.length > 0 && (info.duration === null || !info.hasCues);
}

interface CuePoint {
  time: number;
  cluster: number;
  track: number;
}

interface TrackTiming {
  first: number;
  last: number;
  end: number;
  step: number;
}

interface BlockHead {
  track: number;
  relative: number;
  flags: number;
}

function parseBlockHead(buffer: Buffer): BlockHead | null {
  const first = buffer[0] ?? 0;
  if (first === 0 || buffer.length < 4) return null;
  let length = 1;
  while (length <= 8 && !(first & (0x80 >> (length - 1)))) length++;
  if (buffer.length < length + 3) return null;
  let track = first & (0xff >> length);
  for (let i = 1; i < length; i++) track = track * 256 + (buffer[i] ?? 0);
  return { track, relative: buffer.readInt16BE(length), flags: buffer[length + 2] ?? 0 };
}

export interface ScanOptions {
  signal?: AbortSignal;
  onProgress?: (ratio: number) => void;
}

/**
 * 클러스터를 앞에서부터 훑어 길이와 탐색 지점을 알아내고,
 * Duration과 Cues가 들어 있는 새 헤더를 만든다. 원본 파일은 수정하지 않는다.
 */
export async function buildVirtualWebm(
  reader: RandomReader,
  info: WebmInfo,
  options: ScanOptions = {},
): Promise<VirtualWebm | null> {
  const kinds = new Map(info.tracks.map((track) => [track.number, track]));
  const cueTrack = (info.tracks.find((t) => t.kind === 'video') ?? info.tracks.find((t) => t.kind === 'audio'))?.number;
  if (cueTrack === undefined || info.firstCluster < 0) return null;

  const cues: CuePoint[] = [];
  const timings = new Map<number, TrackTiming>();
  const end = reader.size;
  let bodyEnd = info.firstCluster;
  let cluster = -1;
  let clusterEnd = -1;
  let clusterTime = 0;
  let cueInCluster = false;
  let p = info.firstCluster;
  let lastReport = 0;

  const onBlock = (head: BlockHead, keyframe: boolean, blockDuration: number): void => {
    if (!kinds.has(head.track)) return;
    const time = clusterTime + head.relative;
    const timing = timings.get(head.track) ?? { first: time, last: time, end: time, step: 0 };
    if (time > timing.last) timing.step = time - timing.last;
    timing.first = Math.min(timing.first, time);
    timing.last = Math.max(timing.last, time);
    timing.end = Math.max(timing.end, time + blockDuration);
    timings.set(head.track, timing);
    if (keyframe && head.track === cueTrack && !cueInCluster) {
      cues.push({ time, cluster, track: cueTrack });
      cueInCluster = true;
    }
  };

  scan: while (p < end) {
    options.signal?.throwIfAborted();
    const ratio = (p - info.firstCluster) / Math.max(1, end - info.firstCluster);
    if (ratio - lastReport >= 0.02) {
      lastReport = ratio;
      options.onProgress?.(ratio);
    }
    const header = parseElementHeader(await reader.read(p, 16));
    if (!header) {
      p = await findNextCluster(reader, p + 1);
      if (p < 0) break;
      cluster = -1;
      continue;
    }
    const bodyStart = p + header.headerLength;

    if (SEGMENT_LEVEL.has(header.id)) {
      if (header.id !== ID.Cluster) {
        // 클러스터 뒤의 Cues/Tags 는 위치가 달라지므로 가상 파일에는 넣지 않는다.
        if (header.size < 0) break;
        const next = bodyStart + header.size;
        const following = parseElementHeader(await reader.read(next, 16));
        if (following?.id !== ID.Cluster) break;
        p = next;
        cluster = -1;
        continue;
      }
      cluster = p;
      clusterEnd = header.size < 0 ? end : bodyStart + header.size;
      clusterTime = 0;
      cueInCluster = false;
      p = bodyStart;
      continue;
    }

    const bad = cluster < 0 || header.size < 0 || p >= clusterEnd;
    if (bad) {
      p = await findNextCluster(reader, p + 1);
      if (p < 0) break;
      cluster = -1;
      continue;
    }

    const elementEnd = bodyStart + header.size;
    // 기록이 끊겨 잘린 마지막 블록은 버린다.
    if (elementEnd > end) break;

    switch (header.id) {
      case ID.Timestamp:
        clusterTime = readUint(await reader.read(bodyStart, header.size));
        break;
      case ID.SimpleBlock: {
        const head = parseBlockHead(await reader.read(bodyStart, Math.min(12, header.size)));
        if (head) onBlock(head, (head.flags & 0x80) !== 0, 0);
        break;
      }
      case ID.BlockGroup: {
        let head: BlockHead | null = null;
        let duration = 0;
        let referenced = false;
        let q = bodyStart;
        while (q < elementEnd) {
          const child = parseElementHeader(await reader.read(q, 16));
          if (!child || child.size < 0) break;
          const childStart = q + child.headerLength;
          if (childStart + child.size > elementEnd) break;
          if (child.id === ID.Block) head = parseBlockHead(await reader.read(childStart, Math.min(12, child.size)));
          else if (child.id === ID.BlockDuration) duration = readUint(await reader.read(childStart, child.size));
          else if (child.id === ID.ReferenceBlock) referenced = true;
          q = childStart + child.size;
        }
        if (head) onBlock(head, !referenced, duration);
        break;
      }
      case ID.EBML:
      case ID.Segment:
        // 파일이 이어 붙은 경우: 첫 번째 영상까지만 다룬다.
        break scan;
      default:
        break;
    }
    p = elementEnd;
    bodyEnd = p;
  }

  if (timings.size === 0 || bodyEnd <= info.firstCluster) return null;
  if (cues.length === 0) {
    const timing = timings.get(cueTrack);
    cues.push({ time: timing?.first ?? 0, cluster: info.firstCluster, track: cueTrack });
  }

  let first = Number.POSITIVE_INFINITY;
  let last = 0;
  for (const [number, timing] of timings) {
    const known = (kinds.get(number)?.defaultDuration ?? 0) / info.timestampScale;
    first = Math.min(first, timing.first);
    last = Math.max(last, timing.end, timing.last + (known || timing.step));
  }
  const durationTicks = Math.max(1, last - first);

  const header = buildHeader(info, cues, durationTicks, bodyEnd - info.firstCluster);
  return {
    header,
    bodyStart: info.firstCluster,
    bodyEnd,
    duration: (durationTicks * info.timestampScale) / 1e9,
  };
}

function buildHeader(info: WebmInfo, allCues: CuePoint[], durationTicks: number, bodyLength: number): Buffer {
  const step = Math.ceil(allCues.length / MAX_CUES);
  const cues = step > 1 ? allCues.filter((_, i) => i % step === 0) : allCues;

  const keptInfo: Buffer[] = [];
  for (const field of children(info.infoBody)) {
    if (field.id !== ID.Duration && field.id !== ID.Crc32 && field.id !== ID.Void) keptInfo.push(field.raw);
  }
  const infoElement = element(ID.Info, ...keptInfo, element(ID.Duration, float64(durationTicks)));

  // CueClusterPosition 은 Segment 데이터 시작부터 센다. 8바이트 고정 길이라 먼저 길이를 잴 수 있다.
  const makeCues = (base: number): Buffer =>
    element(
      ID.Cues,
      ...cues.map((cue) =>
        element(
          ID.CuePoint,
          element(ID.CueTime, uint8Bytes(cue.time)),
          element(
            ID.CueTrackPositions,
            element(ID.CueTrack, uint8Bytes(cue.track)),
            element(ID.CueClusterPosition, uint8Bytes(base + cue.cluster - info.firstCluster)),
          ),
        ),
      ),
    );
  const prefixLength = infoElement.length + info.tracksRaw.length + makeCues(0).length;
  const cuesElement = makeCues(prefixLength);
  return Buffer.concat([info.ebmlHeader, segmentHeader(prefixLength + bodyLength), infoElement, info.tracksRaw, cuesElement]);
}

/** 깨진 구간을 만나면 다음 Cluster ID(1F 43 B6 75)를 찾아 건너뛴다. */
async function findNextCluster(reader: RandomReader, from: number): Promise<number> {
  const pattern = Buffer.from([0x1f, 0x43, 0xb6, 0x75]);
  const chunk = 256 * 1024;
  for (let p = from; p < reader.size; p += chunk - 3) {
    const buffer = await reader.read(p, chunk);
    const found = buffer.indexOf(pattern);
    if (found >= 0) return p + found;
    if (buffer.length < chunk) break;
  }
  return -1;
}
