import { writeFileSync } from 'node:fs';
import { fixture, KOREAN_FOLDER } from '../paths';
import { expect, test } from './app';

test.describe('재생', () => {
  for (const name of ['vp8_vorbis.webm', 'vp9_opus.webm', 'av1_opus.webm', 'h264_aac.mp4']) {
    test(`${name}: 화면과 소리가 재생된다`, async ({ player }) => {
      await player.openReady(fixture(name));
      await player.waitPlaying();
      const state = await player.video();
      expect(state).toMatchObject({ paused: false, width: 320 });
      expect(state.duration).toBeGreaterThan(11.5);
      const decoded = await player.page.locator('video').evaluate((v) => {
        const media = v as HTMLVideoElement & { webkitAudioDecodedByteCount: number };
        return { frames: media.getVideoPlaybackQuality().totalVideoFrames, audio: media.webkitAudioDecodedByteCount };
      });
      expect(decoded.frames).toBeGreaterThan(0);
      expect(decoded.audio, '오디오가 실제로 디코딩되어야 한다').toBeGreaterThan(0);
    });

    test(`${name}: 앞뒤로 탐색하면 그 위치의 프레임이 나온다`, async ({ player }) => {
      await player.openReady(fixture(name));
      await player.waitPlaying();
      for (const target of [9, 2.5, 6]) {
        await player.pauseAt(target);
        expect((await player.video()).time).toBeCloseTo(target, 1);
      }
      await player.page.keyboard.press('Space');
      await player.waitPlaying(6);
    });
  }

  for (const path of [['noextension'], ['webm_named_as.mp4'], [KOREAN_FOLDER, '영상 10.webm'], ['fragmented_h264_aac.mp4']]) {
    test(`${path.join('/')}: 재생과 탐색`, async ({ player }) => {
      await player.openReady(fixture(...path));
      await player.waitPlaying();
      expect((await player.video()).duration).toBeGreaterThan(11.5);
      await player.pauseAt(8);
      expect((await player.video()).time).toBeCloseTo(8, 1);
    });
  }

  test('소리만 있는 WebM', async ({ player }) => {
    await player.openReady(fixture('audio_only.webm'));
    await player.waitPlaying();
    await expect(player.page.getByText('소리만 있는 파일입니다.')).toBeVisible();
  });

  test('가운데가 손상된 WebM도 앱이 멈추지 않는다', async ({ player }) => {
    await player.openReady(fixture('broken_middle.webm'));
    await player.waitPlaying();
    await player.page.locator('video').evaluate((v: HTMLVideoElement) => { v.currentTime = 10; });
    // 건너뛰어 재생하거나 원인을 안내하거나 둘 중 하나여야 한다.
    await expect
      .poll(async () => {
        const phase = await player.page.locator('.app').getAttribute('data-phase');
        return phase === 'error' || (await player.video()).time >= 10;
      })
      .toBe(true);
  });

  test('끝까지 재생하면 다음 파일로 넘어간다', async ({ player }) => {
    await player.openReady(fixture('vp9_opus.webm'), fixture('vp8_vorbis.webm'));
    await player.page.locator('video').evaluate((v: HTMLVideoElement) => { v.currentTime = v.duration - 0.4; });
    await expect(player.page.locator('.playlist-item[aria-current="true"] .name')).toHaveText('vp8_vorbis.webm');
    await player.waitPlaying();
  });
});

test.describe('녹화 파일(duration = Infinity)', () => {
  for (const name of ['live_vp9_opus.webm', 'live_vp8_vorbis.webm', 'live_truncated.webm', 'live_audio_only.webm']) {
    test(`${name}: 길이가 표시되고 탐색된다`, async ({ player }) => {
      await player.openReady(fixture(name));
      await player.waitPlaying();
      const { duration } = await player.video();
      expect(duration).not.toBeNull();
      expect(duration!).toBeGreaterThan(4);
      for (const target of [duration! * 0.8, duration! * 0.2]) {
        await player.pauseAt(target);
        expect((await player.video()).time).toBeCloseTo(target, 1);
      }
      await expect(player.page.getByRole('slider', { name: '재생 위치' })).toBeEnabled();
    });
  }

  test('Chromium MediaRecorder로 실제 녹화한 WebM', async ({ player }, info) => {
    test.setTimeout(90_000);
    // 앱 화면에서 캔버스를 녹화해 진짜 녹화 파일을 만든다.
    const base64 = await player.page.evaluate(async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 160;
      canvas.height = 90;
      const ctx = canvas.getContext('2d')!;
      let n = 0;
      const timer = setInterval(() => {
        ctx.fillStyle = `hsl(${(n += 7) % 360} 80% 50%)`;
        ctx.fillRect(0, 0, 160, 90);
      }, 30);
      const recorder = new MediaRecorder(canvas.captureStream(30), { mimeType: 'video/webm;codecs=vp8' });
      const chunks: Blob[] = [];
      recorder.ondataavailable = (event) => chunks.push(event.data);
      const stopped = new Promise((resolve) => { recorder.onstop = resolve; });
      recorder.start(200);
      await new Promise((resolve) => setTimeout(resolve, 6000));
      recorder.stop();
      await stopped;
      clearInterval(timer);
      const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer());
      let text = '';
      for (const byte of bytes) text += String.fromCharCode(byte);
      return btoa(text);
    });
    const file = info.outputPath('녹화 파일.webm');
    writeFileSync(file, Buffer.from(base64, 'base64'));

    // 보정하지 않고 그대로 재생하면 길이를 알 수 없다는 전제를 확인한다.
    const raw = await player.page.evaluate(async (data) => {
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      const video = document.createElement('video');
      video.src = URL.createObjectURL(new Blob([bytes], { type: 'video/webm' }));
      await new Promise((resolve) => { video.onloadedmetadata = resolve; });
      return video.duration;
    }, base64);
    expect(raw).toBe(Number.POSITIVE_INFINITY);

    await player.openReady(file);
    await player.waitPlaying();
    const { duration } = await player.video();
    expect(duration).not.toBeNull();
    expect(duration!).toBeGreaterThan(4.5);
    expect(duration!).toBeLessThan(8);
    await player.pauseAt(3);
    expect((await player.video()).time).toBeCloseTo(3, 1);
  });
});

test.describe('큰 파일', () => {
  test('2.5GB 파일을 메모리에 올리지 않고 재생·탐색한다', async ({ player }) => {
    const memory = (): Promise<number> =>
      player.app.evaluate(({ app }) => app.getAppMetrics().reduce((sum, metric) => sum + metric.memory.workingSetSize, 0) / 1024);
    await player.openReady(fixture('vp9_opus.webm'));
    await player.waitPlaying();
    const before = await memory();
    await player.openReady(fixture('big_2.5GB.mp4'));
    await player.waitPlaying();
    await player.pauseAt(9);
    expect((await player.video()).time).toBeCloseTo(9, 1);
    expect((await memory()) - before, '늘어난 메모리(MB)').toBeLessThan(300);
  });
});
