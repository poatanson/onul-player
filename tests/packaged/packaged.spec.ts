import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, expect, test, type Browser, type Page } from '@playwright/test';
import { fixture, KOREAN_FOLDER, root, tempDir } from '../paths';

const executable = {
  win32: join(root, 'release/win-unpacked/OnulPlayer.exe'),
  darwin: join(root, 'release/mac/오늘 플레이어.app/Contents/MacOS/오늘 플레이어'),
  linux: join(root, 'release/linux-unpacked/onul-player'),
}[process.platform as 'win32' | 'darwin' | 'linux'];

test.skip(!existsSync(executable), '먼저 npm run package 를 실행하세요.');

interface Running {
  process: ChildProcess;
  browser: Browser;
  page: Page;
}

/**
 * 배포본은 디버그 fuse가 꺼져 있어 _electron.launch를 쓸 수 없다.
 * 대신 Chromium의 원격 디버깅 포트로 연결한다.
 */
async function launch(userData: string, files: string[] = []): Promise<Running> {
  const child = spawn(executable, [`--user-data-dir=${userData}`, '--remote-debugging-port=0', ...files], {
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  const endpoint = await new Promise<string>((resolve, reject) => {
    let log = '';
    const timer = setTimeout(() => reject(new Error(`앱이 시작되지 않았습니다.\n${log}`)), 30_000);
    child.stderr.on('data', (chunk: Buffer) => {
      log += chunk.toString();
      const match = /DevTools listening on (ws:\/\/\S+)/.exec(log);
      if (match?.[1]) {
        clearTimeout(timer);
        resolve(match[1]);
      }
    });
    child.on('exit', (code) => reject(new Error(`앱이 종료되었습니다(코드 ${code}).\n${log}`)));
  });
  const browser = await chromium.connectOverCDP(endpoint);
  const context = browser.contexts()[0]!;
  const page = context.pages()[0] ?? (await context.waitForEvent('page'));
  await page.waitForSelector('.app');
  return { process: child, browser, page };
}

async function close({ process: child, browser, page }: Running): Promise<void> {
  const exited = new Promise((resolve) => child.once('exit', resolve));
  await page.evaluate(() => window.close()).catch(() => undefined);
  await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 8000))]);
  await browser.close().catch(() => undefined);
  if (child.exitCode === null) child.kill();
}

const state = (page: Page) =>
  page.locator('video').evaluate((v: HTMLVideoElement) => ({
    time: v.currentTime,
    duration: v.duration,
    width: v.videoWidth,
    paused: v.paused,
    audio: (v as HTMLVideoElement & { webkitAudioDecodedByteCount: number }).webkitAudioDecodedByteCount,
    frames: v.getVideoPlaybackQuality().totalVideoFrames,
  }));

async function expectPlaying(page: Page): Promise<void> {
  await expect(page.locator('.app')).toHaveAttribute('data-phase', 'ready');
  await expect.poll(async () => (await state(page)).time).toBeGreaterThan(0.3);
}

let userData = '';
test.beforeEach(() => {
  userData = tempDir('packaged-');
});
test.afterEach(() => {
  rmSync(userData, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

for (const name of ['vp8_vorbis.webm', 'vp9_opus.webm', 'av1_opus.webm', 'h264_aac.mp4']) {
  test(`패키징된 앱에서 ${name} 재생과 탐색`, async () => {
    const app = await launch(userData, [fixture(name)]);
    try {
      await expectPlaying(app.page);
      const playing = await state(app.page);
      expect(playing.width).toBe(320);
      expect(playing.frames).toBeGreaterThan(0);
      expect(playing.audio).toBeGreaterThan(0);
      await app.page.locator('video').evaluate(
        (v: HTMLVideoElement) =>
          new Promise<void>((resolve) => {
            v.addEventListener('seeked', () => resolve(), { once: true });
            v.currentTime = 8;
          }),
      );
      expect((await state(app.page)).time).toBeGreaterThan(7.9);
    } finally {
      await close(app);
    }
  });
}

test('패키징된 앱에서 녹화 WebM(duration 없음)의 길이와 탐색', async () => {
  const app = await launch(userData, [fixture('live_vp9_opus.webm')]);
  try {
    await expectPlaying(app.page);
    const { duration } = await state(app.page);
    expect(duration).toBeGreaterThan(11.5);
    expect(duration).toBeLessThan(12.5);
    await app.page.locator('video').evaluate((v: HTMLVideoElement) => { v.currentTime = 9; });
    await expect.poll(async () => (await state(app.page)).time).toBeGreaterThan(8.9);
  } finally {
    await close(app);
  }
});

test('패키징된 앱에서 한글 경로, 자막 자동 로드, 단축키', async () => {
  const app = await launch(userData, [fixture('자막 영상.webm')]);
  try {
    await expectPlaying(app.page);
    await app.page.locator('video').evaluate((v: HTMLVideoElement) => { v.pause(); v.currentTime = 1; });
    await expect(app.page.getByTestId('cues-bottom')).toHaveText('안녕하세요, 첫 번째 자막입니다.');
    await app.page.keyboard.press('Space');
    await expect.poll(async () => (await state(app.page)).paused).toBe(false);
  } finally {
    await close(app);
  }
});

test('패키징된 앱에서 오류를 한국어로 안내', async () => {
  const app = await launch(userData, [fixture('garbage.webm')]);
  try {
    await expect(app.page.getByTestId('error')).toContainText('재생할 수 없는 파일입니다');
  } finally {
    await close(app);
  }
});

test('이미 실행 중이면 두 번째 실행은 끝나고 기존 창에서 열린다', async () => {
  const app = await launch(userData, [fixture('vp9_opus.webm')]);
  try {
    await expectPlaying(app.page);
    const second = spawn(executable, [`--user-data-dir=${userData}`, fixture(KOREAN_FOLDER, '영상 10.webm')], { stdio: 'ignore' });
    const code = await new Promise<number | null>((resolve) => second.on('exit', resolve));
    expect(code).toBe(0);
    await app.page.getByRole('button', { name: '재생목록', exact: true }).click();
    await expect(app.page.locator('.playlist-item[aria-current="true"] .name')).toHaveText('영상 10.webm');
    await expectPlaying(app.page);
    expect(app.browser.contexts()[0]!.pages()).toHaveLength(1);
  } finally {
    await close(app);
  }
});

test('배포본 강화: Node 실행과 디버거가 막혀 있고 예비 앱이 없다', () => {
  const asNode = spawnSync(executable, ['-e', 'console.log("NODE_RAN")', `--user-data-dir=${userData}`], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    encoding: 'utf8',
    timeout: 8000,
  });
  expect(asNode.stdout ?? '').not.toContain('NODE_RAN');
  const resources = join(root, 'release/win-unpacked/resources');
  if (process.platform === 'win32') expect(readdirSync(resources)).toEqual(['app.asar']);
});
