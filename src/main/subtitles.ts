import { readFile, readdir, stat } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';
import { toVtt, type ConvertedSubtitle } from '../shared/subtitles';
import { isSubtitlePath } from './files';
import { pathKey } from './store';

const MAX_SUBTITLE_SIZE = 20 * 1024 * 1024;

/** BOM → UTF-8 → CP949 순서로 시도한다. 한국어 SRT에는 CP949가 아직 많다. */
export function decodeSubtitle(data: Uint8Array): string {
  if (data[0] === 0xff && data[1] === 0xfe) return new TextDecoder('utf-16le').decode(data);
  if (data[0] === 0xfe && data[1] === 0xff) return new TextDecoder('utf-16be').decode(data);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data);
  } catch {
    return new TextDecoder('euc-kr').decode(data);
  }
}

export async function loadSubtitleFile(path: string): Promise<ConvertedSubtitle> {
  const { size } = await stat(path);
  if (size > MAX_SUBTITLE_SIZE) throw new Error('자막 파일이 너무 큽니다.');
  return toVtt(decodeSubtitle(await readFile(path)));
}

/** 동영상과 이름이 같은 자막을 찾는다: 영상.srt, 영상.vtt, 영상.ko.srt … */
export async function findSidecars(videoPath: string): Promise<{ path: string; label: string }[]> {
  const folder = dirname(videoPath);
  const stem = pathKey(basename(videoPath, extname(videoPath)));
  let names: string[];
  try {
    names = await readdir(folder);
  } catch {
    return [];
  }
  const found: { path: string; label: string; rank: number }[] = [];
  for (const name of names) {
    if (!isSubtitlePath(name)) continue;
    const subtitleStem = pathKey(basename(name, extname(name)));
    const kind = extname(name).slice(1).toUpperCase();
    if (subtitleStem === stem) {
      found.push({ path: join(folder, name), label: `기본 자막 (${kind})`, rank: 0 });
    } else if (subtitleStem.startsWith(`${stem}.`)) {
      const tag = subtitleStem.slice(stem.length + 1);
      // "영상.part2.srt"처럼 다른 영상의 자막까지 끌어오지 않도록 언어 표기만 받는다.
      if (!/^[a-z]{2,3}([-_][a-z0-9]{2,8})?(\.(forced|sdh|cc))?$|^[가-힣]{1,6}$/.test(tag)) continue;
      const korean = /^(ko|kor)\b|^한/.test(tag);
      found.push({ path: join(folder, name), label: `${tag} (${kind})`, rank: korean ? 1 : 2 });
    }
  }
  return found.sort((a, b) => a.rank - b.rank || a.label.localeCompare(b.label)).map(({ path, label }) => ({ path, label }));
}
