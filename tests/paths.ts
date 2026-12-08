import { mkdirSync, mkdtempSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/** 테스트가 쓰는 임시 폴더. 시스템 임시 폴더 대신 프로젝트 안에 만든다. */
export function tempDir(prefix: string): string {
  const base = join(root, '.cache', 'test-data');
  mkdirSync(base, { recursive: true });
  return mkdtempSync(join(base, prefix));
}
export const fixture = (...names: string[]): string => join(root, 'tests', 'fixtures', ...names);
export const KOREAN_FOLDER = '한글 폴더 #1 & 100%';
export const ffmpegPath = process.env.FFMPEG_PATH ?? (createRequire(import.meta.url)('ffmpeg-static') as string);
