import type { ContainerKind } from '../../shared/types';

export interface Sniffed {
  kind: ContainerKind;
  name: string;
  mime: string;
  isMedia: boolean;
}

const result = (kind: ContainerKind, name: string, mime: string, isMedia = true): Sniffed => ({ kind, name, mime, isMedia });

/** 확장자나 MIME을 믿지 않고 파일 앞부분의 내용으로 형식을 판별한다. */
export function sniff(head: Buffer): Sniffed {
  const ascii = (start: number, end: number): string => head.toString('latin1', start, end);
  if (head.length >= 4 && head.readUInt32BE(0) === 0x1a45dfa3) {
    return head.indexOf('matroska') >= 0
      ? result('matroska', 'MKV(Matroska)', 'video/x-matroska')
      : result('webm', 'WebM', 'video/webm');
  }
  const box = ascii(4, 8);
  if (['ftyp', 'moov', 'mdat', 'wide', 'skip', 'free', 'pnot', 'styp', 'moof'].includes(box)) {
    return result('mp4', ascii(8, 12) === 'qt  ' ? 'MOV(QuickTime)' : 'MP4', 'video/mp4');
  }
  const riff = ascii(0, 4) === 'RIFF' ? ascii(8, 12) : '';
  if (riff === 'AVI ') return result('unsupported', 'AVI', 'video/x-msvideo');
  if (riff === 'WAVE') return result('audio', 'WAV', 'audio/wav');
  if (riff === 'WEBP') return result('unsupported', 'WebP 이미지', 'image/webp', false);
  if (ascii(0, 3) === 'FLV') return result('unsupported', 'FLV', 'video/x-flv');
  if (ascii(0, 4) === 'OggS') return result('ogg', 'Ogg', 'video/ogg');
  if (ascii(0, 4) === 'fLaC') return result('audio', 'FLAC', 'audio/flac');
  if (ascii(0, 3) === 'ID3' || (head[0] === 0xff && ((head[1] ?? 0) & 0xe6) === 0xe2)) return result('audio', 'MP3', 'audio/mpeg');
  if (head.length >= 16 && head.readUInt32BE(0) === 0x3026b275) return result('unsupported', 'WMV/ASF', 'video/x-ms-asf');
  if (ascii(0, 4) === '.RMF') return result('unsupported', 'RealMedia', 'application/vnd.rn-realmedia');
  if (head.length >= 4 && (head.readUInt32BE(0) === 0x000001ba || head.readUInt32BE(0) === 0x000001b3)) {
    return result('unsupported', 'MPEG', 'video/mpeg');
  }
  if (head.length > 376 && head[0] === 0x47 && head[188] === 0x47 && head[376] === 0x47) {
    return result('unsupported', 'MPEG-TS', 'video/mp2t');
  }
  if (head.length > 388 && head[4] === 0x47 && head[196] === 0x47 && head[388] === 0x47) {
    return result('unsupported', 'M2TS(블루레이)', 'video/mp2t');
  }
  if (ascii(0, 4) === 'GIF8') return result('unsupported', 'GIF 이미지', 'image/gif', false);
  if (ascii(1, 4) === 'PNG') return result('unsupported', 'PNG 이미지', 'image/png', false);
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return result('unsupported', 'JPEG 이미지', 'image/jpeg', false);
  if (ascii(0, 4) === 'PK\u0003\u0004') return result('unsupported', 'ZIP 압축', 'application/zip', false);
  if (ascii(0, 4) === '%PDF') return result('unsupported', 'PDF 문서', 'application/pdf', false);
  if (ascii(0, 2) === 'MZ') return result('unsupported', '실행', 'application/octet-stream', false);
  if (isText(head)) return result('unsupported', '텍스트', 'text/plain', false);
  return result('unknown', '알 수 없는 형식', 'application/octet-stream');
}

function isText(head: Buffer): boolean {
  if (head.length === 0) return false;
  // 여러 바이트 글자가 중간에 잘릴 수 있으므로 스트리밍 모드로 검사한다.
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(head, { stream: true });
    let control = 0;
    for (const ch of text) {
      const code = ch.charCodeAt(0);
      if (code < 9 || (code > 13 && code < 32)) control++;
    }
    return control === 0;
  } catch {
    return false;
  }
}
