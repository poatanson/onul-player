import { readdir, stat } from 'node:fs/promises';
import { extname, isAbsolute, join, resolve } from 'node:path';

export const VIDEO_EXTENSIONS = ['webm', 'mp4', 'm4v', 'mkv', 'mov'];
export const SUBTITLE_EXTENSIONS = ['srt', 'vtt'];

const extension = (path: string): string => extname(path).slice(1).toLowerCase();
export const isVideoPath = (path: string): boolean => VIDEO_EXTENSIONS.includes(extension(path));
export const isSubtitlePath = (path: string): boolean => SUBTITLE_EXTENSIONS.includes(extension(path));

// "영상 2"가 "영상 10"보다 앞에 오도록 숫자를 값으로 비교한다.
const collator = new Intl.Collator('ko', { numeric: true, sensitivity: 'base' });

export async function listVideos(folder: string): Promise<string[]> {
  const entries = await readdir(folder, { withFileTypes: true });
  return entries
    .filter((entry) => !entry.isDirectory() && isVideoPath(entry.name))
    .map((entry) => entry.name)
    .sort((a, b) => collator.compare(a, b))
    .map((name) => join(folder, name));
}

export interface Expanded {
  videos: string[];
  subtitles: string[];
  emptyFolders: number;
}

/** 파일과 폴더가 섞인 목록을 동영상과 자막으로 나눈다. 없는 파일도 넣어 두었다가 열 때 안내한다. */
export async function expandPaths(paths: string[]): Promise<Expanded> {
  const result: Expanded = { videos: [], subtitles: [], emptyFolders: 0 };
  for (const path of paths) {
    let isDirectory = false;
    try {
      isDirectory = (await stat(path)).isDirectory();
    } catch {
      // 접근할 수 없는 파일은 재생할 때 원인을 안내한다.
    }
    if (isDirectory) {
      try {
        const videos = await listVideos(path);
        if (videos.length === 0) result.emptyFolders++;
        result.videos.push(...videos);
      } catch {
        result.emptyFolders++;
      }
    } else if (isSubtitlePath(path)) result.subtitles.push(path);
    else result.videos.push(path);
  }
  return result;
}

/** 명령줄에서 파일 경로만 골라낸다(파일 연결로 실행될 때 경로가 인수로 들어온다). */
export function pathsFromArgv(argv: string[], cwd: string, packaged: boolean): string[] {
  const candidates = argv.slice(1).filter((arg) => arg !== '' && !arg.startsWith('-'));
  // 개발 실행에서는 앱 폴더나 로더 경로도 인수에 섞여 있으므로 동영상·자막 확장자만 받는다.
  const accepted = packaged ? candidates : candidates.filter((arg) => isVideoPath(arg) || isSubtitlePath(arg));
  return accepted.map((arg) => (isAbsolute(arg) ? arg : resolve(cwd, arg)));
}
