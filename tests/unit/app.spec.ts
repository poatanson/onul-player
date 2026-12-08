import { readFileSync, writeFileSync } from 'node:fs';
import { join, sep } from 'node:path';
import { expect, test } from '@playwright/test';
import { boundsToSave, visibleBounds } from '../../src/main/bounds';
import { expandPaths, listVideos, pathsFromArgv } from '../../src/main/files';
import { Store, sanitizeState } from '../../src/main/store';
import { decodeSubtitle, findSidecars, loadSubtitleFile } from '../../src/main/subtitles';
import { srtToVtt, toVtt } from '../../src/shared/subtitles';
import { fixture, KOREAN_FOLDER } from '../paths';

test.describe('자막', () => {
  test('SRT를 VTT로 바꾼다', () => {
    const source = '1\r\n00:00:01,500 --> 00:00:02,000\r\n첫 줄\r\n둘째 줄\r\n\r\n2\r\n00:01:00,000 --> 01:00:00,000\r\n끝\r\n';
    const { vtt, cueCount } = srtToVtt(source);
    expect(cueCount).toBe(2);
    expect(vtt).toBe('WEBVTT\n\n00:00:01.500 --> 00:00:02.000\n첫 줄\n둘째 줄\n\n00:01:00.000 --> 01:00:00.000\n끝\n');
  });

  test('b/i/u 태그만 남기고 나머지는 글자로 바꾼다', () => {
    const { vtt } = srtToVtt('1\n00:00:00,000 --> 00:00:01,000\n<B>굵게</B> <font color="red">색</font> a < b & c <script>x</script>\n');
    expect(vtt).toContain('<b>굵게</b> 색 a &lt; b &amp; c &lt;script&gt;x&lt;/script&gt;');
  });

  test('an8 표시는 위쪽 자막이 된다', () => {
    expect(srtToVtt('1\n00:00:00,000 --> 00:00:01,000\n{\\an8}위\n').vtt).toContain('00:00:01.000 line:5%\n위');
  });

  test('번호나 빈 줄이 없고 시간이 엉성해도 읽는다', () => {
    const { cueCount, vtt } = srtToVtt('0:0:1,5 --> 0:0:2,0\nA\n2\n00:00:03.000 --> 00:00:04.000\nB');
    expect(cueCount).toBe(2);
    expect(vtt).toContain('00:00:01.500 --> 00:00:02.000\nA\n\n');
  });

  test('내용으로 VTT를 구분한다', () => {
    expect(toVtt('WEBVTT\r\n\r\n00:01.000 --> 00:02.000\r\nhi').cueCount).toBe(1);
    expect(toVtt('자막이 아님').cueCount).toBe(0);
  });

  for (const name of ['자막 영상.srt', 'utf16.srt', '별도 자막.srt']) {
    test(`인코딩 자동 판별: ${name}`, async () => {
      const { vtt, cueCount } = await loadSubtitleFile(fixture(name));
      expect(cueCount).toBe(3);
      // CP949 확장 글자('똠')는 Node가 해석하지 못하므로 E2E(Electron)에서 확인한다.
      expect(vtt).toContain('방각하');
      expect(vtt).toContain('<i>두 번째</i> 자막');
    });
  }

  test('CP949 원문을 정확히 해석한다', () => {
    expect(decodeSubtitle(readFileSync(fixture('자막 영상.srt')))).toContain('안녕하세요, 첫 번째 자막입니다.');
  });

  test('이름이 같은 자막만 찾고 기본 자막을 먼저 둔다', async () => {
    const found = await findSidecars(fixture('자막 영상.webm'));
    expect(found.map((s) => s.label)).toEqual(['기본 자막 (SRT)', 'en (VTT)']);
    expect(await findSidecars(fixture('vp9_opus.webm'))).toEqual([]);
  });
});

test.describe('파일 목록', () => {
  test('폴더에서 동영상만, 숫자 순서로 고른다', async () => {
    const names = (await listVideos(fixture(KOREAN_FOLDER))).map((path) => path.split(sep).at(-1));
    expect(names).toEqual(['영상 1.mp4', '영상 2.webm', '영상 10.webm']);
  });

  test('파일·폴더·자막을 나눈다', async () => {
    const result = await expandPaths([fixture('vp9_opus.webm'), fixture(KOREAN_FOLDER), fixture('utf16.srt'), fixture('없는 파일.webm')]);
    expect(result.videos).toHaveLength(5);
    expect(result.subtitles).toHaveLength(1);
  });

  test('명령줄에서 파일 경로만 고른다', () => {
    const cwd = join(sep, 'work');
    expect(pathsFromArgv(['app.exe', '--flag', fixture('한글 영상.webm')], cwd, true)).toEqual([fixture('한글 영상.webm')]);
    const dev = pathsFromArgv(['electron', '.', 'loader.js', 'a b.webm'], cwd, false);
    expect(dev.map((path) => path.split(sep).at(-1))).toEqual(['a b.webm']);
  });
});

test.describe('저장소', () => {
  test('손상된 설정은 기본값으로 바꾼다', ({}, info) => {
    const file = info.outputPath('state.json');
    writeFileSync(file, '{ 깨진 JSON');
    expect(new Store(file).volume).toBe(1);
    const state = sanitizeState({
      volume: 7,
      muted: 'x',
      window: { width: 1, height: 'a' },
      recents: [1, { path: 'a' }],
      positions: { a: { position: 'x' } },
    });
    expect(state).toMatchObject({ volume: 1, muted: false, window: { width: 480, height: 680 }, positions: {} });
    expect(state.recents).toEqual([{ path: 'a', openedAt: 0 }]);
  });

  test('저장한 값을 다시 읽는다', ({}, info) => {
    const file = info.outputPath('sub', 'state.json');
    const store = new Store(file);
    store.setVolume(0.35, true);
    store.addRecent(join('영상', 'a.webm'));
    store.addRecent(join('영상', 'b.webm'));
    store.addRecent(join('영상', 'a.webm'));
    store.setPosition(join('영상', 'a.webm'), 30, 100);
    store.flush();
    const again = new Store(file);
    expect([again.volume, again.muted]).toEqual([0.35, true]);
    expect(again.recentPaths()).toEqual([join('영상', 'a.webm'), join('영상', 'b.webm')]);
    expect(again.resumeAt(join('영상', 'a.webm'))).toBe(30);
    if (process.platform === 'win32') expect(again.resumeAt(join('영상', 'A.WEBM'))).toBe(30);
  });

  test('시작 직후와 거의 끝에서는 이어보지 않는다', ({}, info) => {
    const store = new Store(info.outputPath('state.json'));
    for (const [position, expected] of [[1, 0], [50, 50], [99.9, 0]] as const) {
      store.setPosition('v', position, 100);
      expect(store.resumeAt('v')).toBe(expected);
    }
    store.flush();
  });

  test('배율 반올림 오차는 저장하지 않고 사용자가 바꾼 값만 저장한다', () => {
    const requested = { x: 218, y: 72, width: 1100, height: 680 };
    const created = { x: 218, y: 72, width: 1102, height: 681 };
    expect(boundsToSave(requested, created, created)).toEqual(requested);
    expect(boundsToSave(requested, created, { ...created, width: 900 })).toEqual({ ...requested, width: 900 });
    expect(boundsToSave({ width: 1100, height: 680 }, created, created)).toEqual(requested);
  });

  test('화면 밖 창 위치는 버린다', () => {
    const areas = [{ x: 0, y: 0, width: 1920, height: 1040 }];
    const base = { width: 1000, height: 600, maximized: false };
    expect(visibleBounds({ ...base, x: 100, y: 50 }, areas)).toEqual({ x: 100, y: 50, width: 1000, height: 600 });
    expect(visibleBounds({ ...base, x: 3000, y: 50 }, areas)).toEqual({ width: 1000, height: 600 });
    expect(visibleBounds({ ...base, x: 0, y: -500 }, areas)).toEqual({ width: 1000, height: 600 });
  });
});
