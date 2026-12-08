import { rmSync } from 'node:fs';
import { basename, join } from 'node:path';
import { _electron as electron, test as base, expect, type ElectronApplication, type Page } from '@playwright/test';
import { root, tempDir } from '../paths';

export { expect };

export interface VideoState {
  time: number;
  duration: number | null;
  paused: boolean;
  width: number;
  volume: number;
  muted: boolean;
  rate: number;
}

export class Player {
  constructor(
    readonly app: ElectronApplication,
    readonly page: Page,
  ) {}

  video(): Promise<VideoState> {
    return this.page.locator('video').evaluate((v: HTMLVideoElement) => ({
      time: v.currentTime,
      duration: Number.isFinite(v.duration) ? v.duration : null,
      paused: v.paused,
      width: v.videoWidth,
      volume: v.volume,
      muted: v.muted,
      rate: v.playbackRate,
    }));
  }

  /** 열기 대화상자를 실제로 띄우지 않고 고른 결과만 흉내 낸다. 전달된 옵션은 나중에 확인할 수 있다. */
  async stubDialog(paths: string[]): Promise<void> {
    await this.app.evaluate(({ dialog }, filePaths) => {
      const store = globalThis as unknown as { dialogCalls: unknown[] };
      store.dialogCalls = [];
      dialog.showOpenDialog = ((_win: unknown, options: unknown) => {
        store.dialogCalls.push(options);
        return Promise.resolve({ canceled: filePaths.length === 0, filePaths });
      }) as typeof dialog.showOpenDialog;
    }, paths);
  }

  dialogCalls(): Promise<Electron.OpenDialogOptions[]> {
    return this.app.evaluate(() => (globalThis as unknown as { dialogCalls: Electron.OpenDialogOptions[] }).dialogCalls ?? []);
  }

  async open(...paths: string[]): Promise<void> {
    await this.stubDialog(paths);
    await this.page.keyboard.press('Control+o');
  }

  async waitReady(): Promise<void> {
    await expect(this.page.locator('.app')).toHaveAttribute('data-phase', 'ready');
  }

  title(): Promise<string> {
    return this.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.getTitle());
  }

  /** 앞서 연 파일의 '준비됨' 상태와 헷갈리지 않도록 창 제목까지 확인한다. */
  async openReady(...paths: string[]): Promise<void> {
    await this.open(...paths);
    await expect.poll(() => this.title()).toBe(`${basename(paths[0]!)} - 오늘 플레이어`);
    await this.waitReady();
  }

  async waitPlaying(after = 0): Promise<void> {
    await expect.poll(async () => (await this.video()).time, { message: '재생 시간이 흘러야 한다' }).toBeGreaterThan(after + 0.3);
  }

  /** 재생을 멈추고 지정한 위치로 옮긴다. */
  async pauseAt(seconds: number): Promise<void> {
    await this.page.locator('video').evaluate(
      (v: HTMLVideoElement, t) =>
        new Promise<void>((resolve) => {
          v.pause();
          v.addEventListener('seeked', () => resolve(), { once: true });
          v.currentTime = t;
        }),
      seconds,
    );
  }

  /** 운영체제에서 파일을 끌어다 놓은 것과 같은 이벤트를 보낸다(경로가 있는 실제 File이 만들어진다). */
  async drop(...files: string[]): Promise<void> {
    const cdp = await this.page.context().newCDPSession(this.page);
    const data = { items: [], files, dragOperationsMask: 1 };
    for (const type of ['dragEnter', 'dragOver', 'drop'] as const) {
      await cdp.send('Input.dispatchDragEvent', { type, x: 300, y: 200, data });
    }
    await cdp.detach();
  }
}

/** Playwright는 기본으로 --no-sandbox를 붙이므로 chromiumSandbox를 켜야 실제 설정과 같다. */
export async function launch(userData: string, files: string[] = []): Promise<Player> {
  const app = await electron.launch({
    args: [join(root, 'dist/main/index.cjs'), `--user-data-dir=${userData}`, ...files],
    chromiumSandbox: true,
    cwd: root,
  });
  const page = await app.firstWindow();
  await page.waitForSelector('.app');
  return new Player(app, page);
}

interface Fixtures {
  userData: string;
  player: Player;
}

export const test = base.extend<Fixtures>({
  userData: async ({}, use) => {
    const dir = tempDir('e2e-');
    await use(dir);
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  },
  player: async ({ userData }, use) => {
    const player = await launch(userData);
    const errors: string[] = [];
    player.page.on('pageerror', (error) => errors.push(error.message));
    player.page.on('console', (message) => {
      // 일부러 깨진 파일을 여는 테스트에서 나는 리소스 오류는 제외한다.
      if (message.type() === 'error' && !/Failed to load resource|ERR_|example.com/.test(message.text())) errors.push(message.text());
    });
    await use(player);
    await player.app.close().catch(() => undefined);
    expect(errors, '화면에 예기치 않은 오류가 없어야 한다').toEqual([]);
  },
});
