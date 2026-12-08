import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { failureError, preflightError } from '../../src/main/media/errors';
import { probeFile, type ProbeResult } from '../../src/main/media/probe';
import { parseRange, respond } from '../../src/main/media/source';
import { ffmpegPath, fixture, KOREAN_FOLDER } from '../paths';

const request = (range?: string, method = 'GET'): Request =>
  new Request('http://local/', { method, headers: range ? { range } : {} });
const body = async (response: Response): Promise<Buffer> => Buffer.from(await response.arrayBuffer());

test.describe('Range 해석', () => {
  for (const [header, expected] of [
    [null, null],
    ['bytes=0-', { start: 0, end: 999 }],
    ['bytes=10-19', { start: 10, end: 19 }],
    ['bytes=990-5000', { start: 990, end: 999 }],
    ['bytes=-100', { start: 900, end: 999 }],
    ['bytes=-5000', { start: 0, end: 999 }],
    ['bytes=1000-', 'invalid'],
    ['bytes=20-10', 'invalid'],
    ['bytes=-0', 'invalid'],
    ['items=0-1', null],
    ['bytes=-', null],
  ] as const) {
    test(String(header), () => expect(parseRange(header, 1000)).toEqual(expected));
  }
});

test.describe('스트리밍 응답', () => {
  const path = fixture('vp9_opus.webm');
  const file = readFileSync(path);
  const source = { path, mime: 'video/webm', layout: null };

  test('전체 응답', async () => {
    const response = await respond(source, request());
    expect(response.status).toBe(200);
    expect(response.headers.get('accept-ranges')).toBe('bytes');
    expect((await body(response)).equals(file)).toBe(true);
  });

  test('부분 응답은 청크 경계를 넘어도 원본과 같다', async () => {
    const response = await respond(source, request('bytes=1000-400000'));
    expect(response.status).toBe(206);
    expect(response.headers.get('content-range')).toBe(`bytes 1000-400000/${file.length}`);
    expect((await body(response)).equals(file.subarray(1000, 400001))).toBe(true);
  });

  test('잘못된 범위는 416', async () => {
    const response = await respond(source, request(`bytes=${file.length}-`));
    expect(response.status).toBe(416);
    expect(response.headers.get('content-range')).toBe(`bytes */${file.length}`);
  });

  test('HEAD와 없는 파일', async () => {
    const head = await respond(source, request(undefined, 'HEAD'));
    expect(head.headers.get('content-length')).toBe(String(file.length));
    expect((await body(head)).length).toBe(0);
    expect((await respond({ ...source, path: `${path}.없음` }, request())).status).toBe(404);
    expect((await respond(source, request(undefined, 'POST'))).status).toBe(405);
  });

  test('2.5GB 파일의 끝부분도 작은 조각으로 읽는다', async () => {
    const big = { path: fixture('big_2.5GB.mp4'), mime: 'video/mp4', layout: null };
    const before = process.memoryUsage().rss;
    const response = await respond(big, request('bytes=2500000000-2500001023'));
    expect((await body(response)).length).toBe(1024);
    const stream = await respond(big, request('bytes=0-'));
    const reader = stream.body!.getReader() as ReadableStreamDefaultReader<Uint8Array>;
    const { value } = await reader.read();
    expect(value!.length).toBeLessThanOrEqual(256 * 1024);
    await reader.cancel();
    expect(process.memoryUsage().rss - before).toBeLessThan(100 * 1024 * 1024);
  });
});

test.describe('형식 분석', () => {
  for (const [name, video, audio] of [
    ['vp8_vorbis.webm', 'V_VP8', 'A_VORBIS'],
    ['vp9_opus.webm', 'V_VP9', 'A_OPUS'],
    ['av1_opus.webm', 'V_AV1', 'A_OPUS'],
    ['h264_aac.mp4', 'avc1', 'mp4a'],
    ['hevc_aac.mp4', 'hvc1', 'mp4a'],
    ['h264_ac3.mp4', 'avc1', 'ac-3'],
    ['noextension', 'V_VP9', 'A_OPUS'],
    ['webm_named_as.mp4', 'V_VP9', 'A_OPUS'],
  ] as const) {
    test(name, async () => {
      const { probe } = await probeFile(fixture(name));
      expect(probe).toMatchObject({ videoCodec: video, audioCodec: audio, problem: null, patched: false });
    });
  }

  test('한글·공백·특수문자 경로', async () => {
    const { probe } = await probeFile(fixture(KOREAN_FOLDER, '영상 10.webm'));
    expect(probe.videoCodec).toBe('V_VP8');
  });

  test('2.5GB MP4도 바로 분석한다', async () => {
    const started = Date.now();
    const { probe } = await probeFile(fixture('big_2.5GB.mp4'));
    expect(probe).toMatchObject({ videoCodec: 'avc1', problem: null });
    expect(Date.now() - started).toBeLessThan(2000);
  });
});

test.describe('오류 원인', () => {
  for (const [name, code] of [
    ['garbage.webm', 'not-media'],
    ['text_renamed.webm', 'not-media'],
    ['header_only.webm', 'corrupt'],
    ['no_moov.mp4', 'no-moov'],
    ['mpeg4.avi', 'unsupported-container'],
    ['flv1.flv', 'unsupported-container'],
    ['hevc_aac.mp4', 'unsupported-codec'],
    ['mpeg4_video.mp4', 'unsupported-codec'],
    ['broken_clusters.webm', 'corrupt'],
  ] as const) {
    test(`${name} → ${code}`, async () => {
      const { probe, isMedia } = await probeFile(fixture(name));
      const error = preflightError(probe, isMedia) ?? failureError(probe, 4);
      expect(error.code).toBe(code);
      expect(error.title).toMatch(/[가-힣]/);
    });
  }
});

test.describe('녹화 WebM 보정', () => {
  /** 가상 파일을 실제 파일로 내보내고 ffmpeg로 끝까지 디코딩한 로그를 돌려준다. */
  async function exportVirtual({ source }: ProbeResult, to: string): Promise<string> {
    writeFileSync(to, await body(await respond(source, request())));
    const { stderr } = spawnSync(ffmpegPath, ['-hide_banner', '-i', to, '-f', 'null', '-'], { encoding: 'utf8' });
    return stderr;
  }

  for (const name of ['live_vp9_opus.webm', 'live_vp8_vorbis.webm', 'live_audio_only.webm']) {
    test(`${name}: 길이와 색인이 생기고 ffmpeg가 오류 없이 읽는다`, async ({}, info) => {
      const result = await probeFile(fixture(name));
      expect(result.probe.patched).toBe(true);
      expect(result.probe.duration).toBeGreaterThan(11.8);
      expect(result.probe.duration).toBeLessThan(12.3);
      const log = await exportVirtual(result, info.outputPath('fixed.webm'));
      expect(log).toMatch(/Duration: 00:00:1[12]\./);
      expect(log).not.toMatch(/error|invalid|corrupt/i);
      // 보정한 파일을 다시 분석하면 더는 보정이 필요 없어야 한다.
      const again = await probeFile(info.outputPath('fixed.webm'));
      expect(again.probe.patched).toBe(false);
    });
  }

  test('원본의 모든 프레임이 보존된다', async ({}, info) => {
    const result = await probeFile(fixture('live_vp9_opus.webm'));
    const log = await exportVirtual(result, info.outputPath('fixed.webm'));
    expect(log).toMatch(/frame=\s*288 /);
  });

  test('색인으로 탐색하면 정확한 프레임이 나온다', async ({}, info) => {
    const result = await probeFile(fixture('live_vp9_opus.webm'));
    await exportVirtual(result, info.outputPath('fixed.webm'));
    const frame = (file: string): string =>
      spawnSync(ffmpegPath, ['-v', 'error', '-ss', '7.5', '-i', file, '-frames:v', '1', '-f', 'rawvideo', '-'], {
        maxBuffer: 1 << 24,
      }).stdout.toString('base64');
    const seeked = frame(info.outputPath('fixed.webm'));
    expect(seeked.length).toBeGreaterThan(1000);
    expect(seeked).toBe(frame(fixture('vp9_opus.webm')));
  });

  test('중간에 끊긴 녹화는 남은 부분까지만 제공한다', async ({}, info) => {
    const result = await probeFile(fixture('live_truncated.webm'));
    expect(result.probe.patched).toBe(true);
    expect(result.probe.duration).toBeGreaterThan(4);
    expect(result.probe.duration).toBeLessThan(11);
    const log = await exportVirtual(result, info.outputPath('fixed.webm'));
    expect(log).not.toMatch(/error|invalid|corrupt/i);
  });

  test('시작 시각이 0이 아닌 녹화는 길이에서 시작 시각을 뺀다', async ({}, info) => {
    const { stdout } = spawnSync(
      ffmpegPath,
      ['-v', 'error', '-i', fixture('vp9_opus.webm'), '-c', 'copy', '-output_ts_offset', '100', '-f', 'webm', 'pipe:1'],
      { maxBuffer: 1 << 24 },
    );
    const file = info.outputPath('offset.webm');
    writeFileSync(file, stdout);
    const result = await probeFile(file);
    expect(result.probe.patched).toBe(true);
    expect(result.probe.duration).toBeGreaterThan(11.8);
    expect(result.probe.duration).toBeLessThan(12.3);
  });

  test('분석을 취소할 수 있다', async () => {
    await expect(probeFile(fixture('live_vp9_opus.webm'), { signal: AbortSignal.abort() })).rejects.toThrow();
  });
});
