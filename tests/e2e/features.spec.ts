import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fixture, KOREAN_FOLDER, root } from '../paths';
import { expect, launch, test } from './app';

const electronPath = createRequire(import.meta.url)('electron') as string;

test.describe('단축키', () => {
  test('Space: 재생과 일시정지', async ({ player }) => {
    await player.openReady(fixture('vp9_opus.webm'));
    await player.waitPlaying();
    await player.page.keyboard.press('Space');
    expect((await player.video()).paused).toBe(true);
    await expect(player.page.getByRole('button', { name: '재생', exact: true })).toBeVisible();
    await player.page.keyboard.press('Space');
    await expect.poll(async () => (await player.video()).paused).toBe(false);
  });

  test('←/→: 5초 이동, 처음과 끝을 넘지 않음', async ({ player }) => {
    await player.openReady(fixture('vp9_opus.webm'));
    await player.pauseAt(3);
    await player.page.keyboard.press('ArrowRight');
    await expect.poll(async () => (await player.video()).time).toBeCloseTo(8, 1);
    await player.page.keyboard.press('ArrowLeft');
    await expect.poll(async () => (await player.video()).time).toBeCloseTo(3, 1);
    await player.page.keyboard.press('ArrowLeft');
    await expect.poll(async () => (await player.video()).time).toBe(0);
  });

  test('↑/↓: 볼륨 5%, M: 음소거', async ({ player }) => {
    await player.openReady(fixture('vp9_opus.webm'));
    await player.page.keyboard.press('ArrowDown');
    await player.page.keyboard.press('ArrowDown');
    expect((await player.video()).volume).toBeCloseTo(0.9);
    await expect(player.page.getByTestId('toast')).toHaveText('볼륨 90%');
    await player.page.keyboard.press('ArrowUp');
    expect((await player.video()).volume).toBeCloseTo(0.95);
    for (let i = 0; i < 3; i++) await player.page.keyboard.press('ArrowUp');
    expect((await player.video()).volume).toBe(1);
    await player.page.keyboard.press('m');
    expect((await player.video()).muted).toBe(true);
    await player.page.keyboard.press('m');
    expect((await player.video()).muted).toBe(false);
  });

  test('한글 입력 상태에서도 M 단축키가 동작한다', async ({ player }) => {
    await player.openReady(fixture('vp9_opus.webm'));
    await player.page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ㅡ', code: 'KeyM', bubbles: true })));
    expect((await player.video()).muted).toBe(true);
  });

  test('F: 전체화면, Esc: 해제', async ({ player }) => {
    const fullscreen = () => player.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.isFullScreen());
    await player.openReady(fixture('vp9_opus.webm'));
    await player.page.keyboard.press('f');
    await expect.poll(fullscreen).toBe(true);
    await expect(player.page.getByRole('button', { name: '전체화면 끝내기' })).toBeAttached();
    await player.page.keyboard.press('Escape');
    await expect.poll(fullscreen).toBe(false);
  });

  test('Ctrl+O: 열기 대화상자에 동영상 필터와 마지막 폴더가 들어간다', async ({ player }) => {
    await player.openReady(fixture('vp9_opus.webm'));
    const [options] = await player.dialogCalls();
    expect(options!.filters![0]).toEqual({ name: '동영상', extensions: expect.arrayContaining(['webm', 'mp4']) as string[] });
    await player.open(fixture('vp8_vorbis.webm'));
    await expect.poll(async () => (await player.dialogCalls())[0]?.defaultPath).toBe(fixture());
  });

  test('마우스로 버튼을 누른 뒤에도 Space는 재생을 제어한다', async ({ player }) => {
    await player.openReady(fixture('vp9_opus.webm'));
    await player.page.getByRole('button', { name: '음소거' }).click();
    expect((await player.video()).muted).toBe(true);
    await player.page.keyboard.press('Space');
    expect(await player.video()).toMatchObject({ muted: true, paused: true });
  });
});

test.describe('컨트롤', () => {
  test('탐색 막대, 정지, 배속, 볼륨 막대', async ({ player }) => {
    await player.openReady(fixture('vp9_opus.webm'));
    await player.waitPlaying();
    await player.pauseAt(1);
    const seek = player.page.getByRole('slider', { name: '재생 위치' });
    const box = (await seek.boundingBox())!;
    await player.page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect.poll(async () => (await player.video()).time).toBeGreaterThan(5.5);
    expect((await player.video()).time).toBeLessThan(6.5);

    await player.page.getByRole('button', { name: /^재생 속도/ }).click();
    await player.page.getByRole('menuitemradio', { name: '1.5×', exact: true }).click();
    expect((await player.video()).rate).toBe(1.5);
    await player.page.keyboard.press('Space');
    await player.waitPlaying(6);

    await player.page.getByRole('slider', { name: '볼륨' }).fill('0.4');
    expect((await player.video()).volume).toBeCloseTo(0.4);

    await player.page.getByRole('button', { name: '정지', exact: true }).click();
    await expect.poll(async () => (await player.video()).time).toBe(0);
    expect((await player.video()).paused).toBe(true);
  });

  test('배속은 다음 파일에서도 유지된다', async ({ player }) => {
    await player.openReady(fixture('vp9_opus.webm'));
    await player.page.getByRole('button', { name: /^재생 속도/ }).click();
    await player.page.getByRole('menuitemradio', { name: '2×', exact: true }).click();
    await player.openReady(fixture('vp8_vorbis.webm'));
    await player.waitPlaying();
    expect((await player.video()).rate).toBe(2);
    await expect(player.page.getByRole('button', { name: '재생 속도 2×' })).toBeVisible();
  });

  test('영상을 누르면 재생/일시정지, 두 번 누르면 전체화면', async ({ player }) => {
    await player.openReady(fixture('vp9_opus.webm'));
    await player.waitPlaying();
    await player.page.locator('video').click({ position: { x: 100, y: 100 } });
    expect((await player.video()).paused).toBe(true);
    await player.page.locator('video').dblclick({ position: { x: 100, y: 100 } });
    const fullscreen = () => player.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.isFullScreen());
    await expect.poll(fullscreen).toBe(true);
    await player.page.keyboard.press('f');
    await expect.poll(fullscreen).toBe(false);
  });

  test('PIP', async ({ player }) => {
    await player.openReady(fixture('vp9_opus.webm'));
    await player.waitPlaying();
    const pip = player.page.getByRole('button', { name: /^PIP/ });
    await pip.click();
    await expect(pip).toHaveAttribute('aria-pressed', 'true');
    expect(await player.page.evaluate(() => document.pictureInPictureElement !== null)).toBe(true);
    await player.waitPlaying((await player.video()).time);
    await pip.click();
    await expect(pip).toHaveAttribute('aria-pressed', 'false');
  });

  test('항상 위', async ({ player }) => {
    const onTop = () => player.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.isAlwaysOnTop());
    const button = player.page.getByRole('button', { name: '항상 위' });
    await button.click();
    await expect.poll(onTop).toBe(true);
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await button.click();
    await expect.poll(onTop).toBe(false);
  });

  test('재생 중 가만히 있으면 컨트롤이 숨고, 움직이면 나타난다', async ({ player }) => {
    await player.openReady(fixture('vp9_opus.webm'));
    await player.page.mouse.move(200, 200);
    await expect(player.page.locator('.app')).toHaveClass(/hide-ui/, { timeout: 8000 });
    await player.page.mouse.move(220, 220);
    await expect(player.page.locator('.app')).not.toHaveClass(/hide-ui/);
  });
});

test.describe('작은 창', () => {
  test('가장 작은 창에서도 컨트롤이 잘리거나 화면이 밀리지 않는다', async ({ player }) => {
    const { page } = player;
    await player.openReady(fixture('vp9_opus.webm'), fixture('vp8_vorbis.webm'));
    await player.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(480, 320));
    await expect.poll(() => page.evaluate(() => window.innerWidth)).toBeLessThan(490);
    for (const name of ['재생목록', '전체화면', '이전 파일']) await page.getByRole('button', { name, exact: true }).focus();
    const outside = await page.locator('.controls button, .controls input').evaluateAll((elements) =>
      elements
        .map((element) => ({ name: element.getAttribute('aria-label'), box: element.getBoundingClientRect() }))
        .filter(({ box }) => box.width > 0 && (box.left < 0 || box.right > window.innerWidth))
        .map(({ name }) => name),
    );
    expect(outside).toEqual([]);
    expect(await page.locator('.stage').evaluate((element) => element.scrollLeft)).toBe(0);
    await page.getByRole('button', { name: '재생목록', exact: true }).click();
    await expect(page.locator('.playlist')).toHaveCount(0);
  });
});

test.describe('키보드 접근성', () => {
  test('Tab으로 이동해 Enter로 조작하고, 메뉴는 방향키와 Esc로 다룬다', async ({ player }) => {
    await player.openReady(fixture('vp9_opus.webm'));
    await player.waitPlaying();
    const rate = player.page.getByRole('button', { name: /^재생 속도/ });
    for (let i = 0; i < 20; i++) {
      await player.page.keyboard.press('Tab');
      if (await rate.evaluate((element) => element === document.activeElement)) break;
    }
    await expect(rate).toBeFocused();
    await player.page.keyboard.press('Enter');
    await expect(player.page.getByRole('menuitemradio', { name: '1× (보통)' })).toBeFocused();
    await player.page.keyboard.press('ArrowDown');
    await expect(player.page.getByRole('menuitemradio', { name: '1.25×' })).toBeFocused();
    await player.page.keyboard.press('Enter');
    expect((await player.video()).rate).toBe(1.25);
    expect((await player.video()).volume, '메뉴의 방향키가 볼륨을 바꾸면 안 된다').toBe(1);

    await rate.focus();
    await player.page.keyboard.press('Enter');
    await player.page.keyboard.press('Escape');
    await expect(player.page.getByRole('menu')).toHaveCount(0);
    await expect(rate).toBeFocused();
  });

  test('모든 버튼과 슬라이더에 이름이 있다', async ({ player }) => {
    await player.openReady(fixture('vp9_opus.webm'), fixture('vp8_vorbis.webm'));
    const unnamed = await player.page.locator('button, input').evaluateAll((elements) =>
      elements.filter((element) => !(element.getAttribute('aria-label') ?? element.textContent ?? '').trim()).length,
    );
    expect(unnamed).toBe(0);
  });
});

test.describe('파일 열기와 재생목록', () => {
  test('한글·공백·특수문자 경로의 파일을 끌어다 놓기', async ({ player }) => {
    await player.drop(fixture(KOREAN_FOLDER, '영상 2.webm'));
    await player.waitReady();
    await player.waitPlaying();
    const title = await player.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.getTitle());
    expect(title).toBe('영상 2.webm - 오늘 플레이어');
  });

  test('폴더를 끌어다 놓으면 동영상만 숫자 순서로 담긴다', async ({ player }) => {
    await player.drop(fixture(KOREAN_FOLDER));
    await player.waitReady();
    await expect(player.page.locator('.playlist-item .name')).toHaveText(['영상 1.mp4', '영상 2.webm', '영상 10.webm']);
  });

  test('화면에서 만든 가짜 File은 열리지 않는다', async ({ player }) => {
    const result = await player.page.evaluate(() => window.player.openDropped([new File(['x'], 'C:\\secret.webm')]));
    expect(result.items).toEqual([]);
  });

  test('폴더 열기', async ({ player }) => {
    await player.stubDialog([fixture(KOREAN_FOLDER)]);
    await player.page.getByRole('button', { name: '폴더 열기' }).click();
    await player.waitReady();
    expect((await player.dialogCalls())[0]!.properties).toEqual(['openDirectory']);
    await expect(player.page.locator('.playlist-item')).toHaveCount(3);
  });

  test('재생목록: 이동, 중복 제거, 항목 제거, 비우기', async ({ player }) => {
    const { page } = player;
    await player.openReady(fixture('vp9_opus.webm'), fixture('vp8_vorbis.webm'), fixture('h264_aac.mp4'));
    const current = page.locator('.playlist-item[aria-current="true"] .name');
    await expect(current).toHaveText('vp9_opus.webm');
    await page.getByRole('button', { name: '다음 파일' }).click();
    await expect(current).toHaveText('vp8_vorbis.webm');
    await page.getByRole('button', { name: '이전 파일' }).click();
    await expect(current).toHaveText('vp9_opus.webm');
    await page.locator('.playlist-item', { hasText: 'h264_aac.mp4' }).click();
    await player.waitReady();
    await expect(current).toHaveText('h264_aac.mp4');
    await expect(page.getByRole('button', { name: '다음 파일' })).toBeDisabled();
    await player.openReady(fixture('vp9_opus.webm'));
    await expect(page.locator('.playlist-item')).toHaveCount(3);
    await page.getByRole('button', { name: 'vp8_vorbis.webm 목록에서 제거' }).click();
    await expect(page.locator('.playlist-item')).toHaveCount(2);
    await page.getByRole('button', { name: '목록 비우기' }).click();
    await expect(page.locator('.app')).toHaveAttribute('data-phase', 'idle');
  });

  test('명령줄 인수로 열기(파일 연결과 같은 경로)', async ({ userData }) => {
    const player = await launch(userData, [fixture(KOREAN_FOLDER, '영상 10.webm')]);
    await player.waitReady();
    await player.waitPlaying();
    await player.app.close();
  });

  test('이미 실행 중이면 새 창 대신 기존 창에서 연다', async ({ player, userData }) => {
    await player.openReady(fixture('vp9_opus.webm'));
    await player.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.minimize());
    const second = spawn(electronPath, [join(root, 'dist/main/index.cjs'), `--user-data-dir=${userData}`, fixture(KOREAN_FOLDER, '영상 2.webm')]);
    const code = await new Promise<number | null>((resolve) => second.on('exit', resolve));
    expect(code).toBe(0);
    await expect
      .poll(() => player.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => `${w.getTitle()}|${w.isMinimized()}`)))
      .toEqual(['영상 2.webm - 오늘 플레이어|false']);
    await player.waitPlaying();
  });
});

test.describe('자막', () => {
  test('같은 이름의 자막(CP949 SRT)을 자동으로 불러와 시간에 맞게 보여준다', async ({ player }) => {
    const { page } = player;
    await player.openReady(fixture('자막 영상.webm'));
    await player.pauseAt(1);
    await expect(page.getByTestId('cues-bottom')).toHaveText('안녕하세요, 첫 번째 자막입니다.');
    await player.pauseAt(5);
    await expect(page.getByTestId('cues-bottom').locator('.cue')).toHaveText('두 번째 자막 똠방각하\n둘째 줄 & 기호 < >');
    await expect(page.getByTestId('cues-bottom').locator('i')).toHaveText('두 번째');
    await player.pauseAt(9);
    await expect(page.getByTestId('cues-top')).toHaveText('위쪽 자막');
    await player.pauseAt(7);
    await expect(page.locator('.cue')).toHaveCount(0);
  });

  test('VTT 자막으로 바꾸고 끌 수 있다', async ({ player }) => {
    const { page } = player;
    await player.openReady(fixture('자막 영상.webm'));
    await player.pauseAt(1);
    await page.getByRole('button', { name: '자막', exact: true }).click();
    await page.getByRole('menuitemradio', { name: 'en (VTT)' }).click();
    await expect(page.getByTestId('cues-bottom')).toHaveText('English subtitle one');
    await player.pauseAt(5);
    await expect(page.getByTestId('cues-top')).toHaveText('English subtitle two');
    await page.getByRole('button', { name: '자막', exact: true }).click();
    await page.getByRole('menuitemradio', { name: '자막 끄기' }).click();
    await expect(page.locator('.cue')).toHaveCount(0);
  });

  test('자막 파일을 직접 열거나 끌어다 놓을 수 있다', async ({ player }) => {
    const { page } = player;
    await player.openReady(fixture('vp9_opus.webm'));
    await player.pauseAt(1);
    await player.stubDialog([fixture('utf16.srt')]);
    await page.getByRole('button', { name: '자막', exact: true }).click();
    await page.getByRole('menuitem', { name: '자막 파일 열기…' }).click();
    await expect(page.getByTestId('cues-bottom')).toHaveText('안녕하세요, 첫 번째 자막입니다.');
    await player.drop(fixture('별도 자막.srt'));
    await expect(page.getByTestId('cues-bottom')).toHaveText('안녕하세요, 따로 연 자막입니다.');
  });

  test('자막이 아닌 파일은 안내한다', async ({ player }) => {
    await player.openReady(fixture('vp9_opus.webm'));
    await player.drop(fixture('broken.srt'));
    await expect(player.page.getByTestId('toast')).toContainText('자막을 찾을 수 없습니다');
  });

  test('다른 파일을 열면 이전 자막이 사라진다', async ({ player }) => {
    await player.openReady(fixture('자막 영상.webm'));
    await player.pauseAt(1);
    await expect(player.page.locator('.cue')).toHaveCount(1);
    await player.openReady(fixture('vp8_vorbis.webm'));
    await expect(player.page.locator('.cue')).toHaveCount(0);
    expect(await player.page.locator('video track').count()).toBe(0);
  });
});

test.describe('저장', () => {
  test('볼륨, 음소거, 창 크기, 최근 파일, 이어보기', async ({ userData }) => {
    const first = await launch(userData);
    await first.openReady(fixture('vp9_opus.webm'));
    await first.page.keyboard.press('ArrowDown');
    await first.page.keyboard.press('ArrowDown');
    await first.page.keyboard.press('m');
    await first.pauseAt(6);
    const size = await first.app.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0]!;
      win.setBounds({ x: 60, y: 40, width: 900, height: 560 });
      return win.getBounds();
    });
    await first.app.close();

    const saved = JSON.parse(readFileSync(join(userData, 'state.json'), 'utf8')) as { volume: number; muted: boolean };
    expect(saved).toMatchObject({ volume: 0.9, muted: true });

    const second = await launch(userData);
    const restored = await second.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.getBounds());
    // 화면 배율과 관계없이 실행할 때마다 창이 커지거나 작아지면 안 된다.
    expect(restored).toEqual(size);
    const recent = second.page.locator('.recent-item');
    await expect(recent).toContainText('vp9_opus.webm');
    await expect(recent).toContainText('0:06 / 0:12');
    await recent.click();
    await second.waitReady();
    await expect(second.page.getByTestId('toast')).toContainText('0:06부터 이어서 재생합니다.');
    const state = await second.video();
    expect(state).toMatchObject({ muted: true });
    expect(state.volume).toBeCloseTo(0.9);
    expect(state.time).toBeGreaterThan(5.8);
    await second.page.getByRole('button', { name: '처음부터' }).click();
    await expect.poll(async () => (await second.video()).time).toBeLessThan(2);
    await second.app.close();
  });

  for (const bounds of [{ x: 101, y: 33, width: 903, height: 561 }, { x: 7, y: 9, width: 777, height: 555 }]) {
    test(`여러 번 실행해도 창 크기가 변하지 않는다 (${bounds.width}x${bounds.height})`, async ({ userData }) => {
      const file = join(userData, 'state.json');
      writeFileSync(file, JSON.stringify({ window: { ...bounds, maximized: false } }));
      for (let i = 0; i < 3; i++) {
        const player = await launch(userData);
        await player.app.close();
        expect((JSON.parse(readFileSync(file, 'utf8')) as { window: unknown }).window).toEqual({ ...bounds, maximized: false });
      }
    });
  }

  test('최대화 상태와 원래 크기를 함께 기억한다', async ({ userData }) => {
    const bounds = () => (JSON.parse(readFileSync(join(userData, 'state.json'), 'utf8')) as { window: { width: number; maximized: boolean } }).window;
    writeFileSync(join(userData, 'state.json'), JSON.stringify({ window: { x: 40, y: 40, width: 800, height: 520, maximized: false } }));
    const first = await launch(userData);
    await first.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.maximize());
    await expect.poll(() => first.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.isMaximized())).toBe(true);
    await first.app.close();
    expect(bounds()).toMatchObject({ width: 800, maximized: true });
    const second = await launch(userData);
    expect(await second.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.isMaximized())).toBe(true);
    await second.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.unmaximize());
    await second.app.close();
    expect(bounds()).toMatchObject({ width: 800, maximized: false });
  });

  test('재생 중에 창을 닫아도 위치가 남는다', async ({ userData }) => {
    const first = await launch(userData);
    await first.openReady(fixture('vp9_opus.webm'));
    await first.page.locator('video').evaluate((v: HTMLVideoElement) => { v.currentTime = 5; });
    await first.waitPlaying(5);
    await first.app.close();
    const second = await launch(userData, [fixture('vp9_opus.webm')]);
    await second.waitReady();
    expect((await second.video()).time).toBeGreaterThan(4.9);
    await second.app.close();
  });

  test('최근 기록 지우기', async ({ userData }) => {
    const first = await launch(userData);
    await first.openReady(fixture('vp9_opus.webm'));
    await first.waitPlaying();
    await first.app.close();
    const second = await launch(userData);
    await second.page.getByRole('button', { name: '기록 지우기' }).click();
    await expect(second.page.locator('.recent-item')).toHaveCount(0);
    await second.app.close();
    expect(readFileSync(join(userData, 'state.json'), 'utf8')).not.toContain('vp9_opus');
  });

  test('설정 파일이 손상되어도 실행된다', async ({ userData }) => {
    writeFileSync(join(userData, 'state.json'), '{"volume": 깨짐');
    const player = await launch(userData);
    await player.openReady(fixture('vp9_opus.webm'));
    await player.app.close();
  });
});

test.describe('오류 안내', () => {
  for (const [name, code, text] of [
    ['empty.webm', 'empty', '빈 파일입니다'],
    ['garbage.webm', 'not-media', '재생할 수 없는 파일입니다'],
    ['text_renamed.webm', 'not-media', '동영상 파일이 아닙니다'],
    ['header_only.webm', 'corrupt', '손상된 파일입니다'],
    ['broken_clusters.webm', 'corrupt', '손상된'],
    ['no_moov.mp4', 'no-moov', 'MP4 파일이 완성되지 않았습니다'],
    ['mpeg4.avi', 'unsupported-container', 'AVI 형식은 지원하지 않습니다'],
    ['flv1.flv', 'unsupported-container', 'FLV 형식은 지원하지 않습니다'],
    ['mpeg4_video.mp4', 'unsupported-codec', 'MPEG-4 Visual'],
    ['없는 파일.webm', 'not-found', '파일을 찾을 수 없습니다'],
  ] as const) {
    test(`${name} → ${text}`, async ({ player }) => {
      await player.open(fixture(name));
      const error = player.page.getByTestId('error');
      await expect(error).toHaveAttribute('data-code', code);
      await expect(error).toContainText(text);
      await expect(error).toHaveRole('alert');
      await expect(player.page.getByRole('button', { name: '재생', exact: true })).toBeDisabled();
    });
  }

  test('HEVC: 이 컴퓨터가 지원하면 재생하고, 아니면 코덱 이름을 안내한다', async ({ player }) => {
    await player.open(fixture('hevc_aac.mp4'));
    await expect(player.page.locator('.app')).toHaveAttribute('data-phase', /ready|error/);
    if ((await player.page.locator('.app').getAttribute('data-phase')) === 'error') {
      await expect(player.page.getByTestId('error')).toContainText('HEVC(H.265)');
    } else {
      expect((await player.video()).width).toBeGreaterThan(0);
    }
  });

  test('음성 코덱만 지원하지 않으면 재생하면서 알려준다', async ({ player }) => {
    await player.openReady(fixture('h264_ac3.mp4'));
    await expect(player.page.getByTestId('toast')).toContainText('AC-3');
  });

  test('재생하던 중에 깨진 파일을 열어도 재생 버튼 상태가 맞다', async ({ player }) => {
    await player.openReady(fixture('vp9_opus.webm'));
    await player.waitPlaying();
    await player.open(fixture('no_moov.mp4'));
    await expect(player.page.getByTestId('error')).toBeVisible();
    await expect(player.page.getByRole('button', { name: '재생', exact: true })).toBeDisabled();
  });

  test('화면 프로세스가 비정상 종료해도 복구되고 다시 재생할 수 있다', async ({ userData }) => {
    const player = await launch(userData);
    await player.openReady(fixture('vp9_opus.webm'));
    await player.waitPlaying();
    await player.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.forcefullyCrashRenderer());
    // 충돌한 페이지에는 Playwright가 다시 붙지 못하므로 main 프로세스를 통해 확인한다.
    const run = (code: string): Promise<unknown> =>
      player.app.evaluate(({ BrowserWindow }, source) => BrowserWindow.getAllWindows()[0]!.webContents.executeJavaScript(source).catch(() => '아직 불러오는 중') as Promise<unknown>, code);
    await expect.poll(() => run("document.querySelector('[data-testid=toast]')?.textContent ?? ''")).toContain('화면을 다시 불러왔습니다');
    await run("document.querySelector('.recent-item').click()");
    await expect.poll(() => run("document.querySelector('video').currentTime > 0.5 && document.querySelector('.app').dataset.phase")).toBe('ready');
    await player.app.close();
  });

  test('재생 중 파일이 사라지면 원인을 안내하고, 오류 뒤에도 다른 파일을 열 수 있다', async ({ player }, info) => {
    const file = info.outputPath('사라질 파일.webm');
    copyFileSync(fixture('vp9_opus.webm'), file);
    await player.openReady(file);
    await player.waitPlaying();
    await player.page.keyboard.press('Space');
    renameSync(file, `${file}.moved`);
    expect(existsSync(file)).toBe(false);
    await player.page.getByRole('button', { name: '재생목록', exact: true }).click();
    await player.page.locator('.playlist-item').click();
    await expect(player.page.getByTestId('error')).toHaveAttribute('data-code', 'not-found');
    renameSync(`${file}.moved`, file);
    await player.page.getByRole('button', { name: '다시 시도' }).click();
    await player.waitReady();
    await player.openReady(fixture('h264_aac.mp4'));
    await player.waitPlaying();
  });

  test('빈 폴더는 알려준다', async ({ player }, info) => {
    const folder = info.outputPath('빈 폴더');
    mkdirSync(folder);
    await player.drop(folder);
    await expect(player.page.getByTestId('toast')).toContainText('재생할 수 있는 동영상이 없습니다');
  });
});

test.describe('보안', () => {
  test('contextIsolation·sandbox가 켜져 있고 화면에 Node가 노출되지 않는다', async ({ player }) => {
    const prefs = await player.app.evaluate(({ BrowserWindow }) => {
      const contents = BrowserWindow.getAllWindows()[0]!.webContents as Electron.WebContents & {
        getLastWebPreferences(): Electron.WebPreferences;
      };
      const { contextIsolation, sandbox, nodeIntegration, webSecurity } = contents.getLastWebPreferences();
      return { contextIsolation, sandbox, nodeIntegration, webSecurity };
    });
    expect(prefs).toEqual({ contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true });
    const exposed = await player.page.evaluate(() => ['require', 'process', 'Buffer', 'module', 'ipcRenderer'].filter((key) => key in globalThis));
    expect(exposed).toEqual([]);
    const sandboxed = await player.app.evaluate(({ app }) => app.getAppMetrics().filter((m) => m.type === 'Tab').map((m) => m.sandboxed));
    expect(sandboxed, '화면 프로세스가 실제로 OS 샌드박스 안에 있어야 한다').toEqual([true]);
  });

  test('화면으로 파일 경로가 전달되지 않는다', async ({ player }) => {
    await player.openReady(fixture(KOREAN_FOLDER, '영상 2.webm'));
    const src = await player.page.locator('video').getAttribute('src');
    expect(src).toMatch(/^media:\/\/file\/[0-9a-f-]{36}\?n=\d+$/);
    const recents = JSON.stringify(await player.page.evaluate(() => window.player.recents()));
    expect(recents).not.toContain(':\\\\');
    expect(recents).not.toContain('fixtures');
  });

  test('등록되지 않은 ID, 앱 폴더 밖, 외부 주소에는 접근할 수 없다', async ({ player }) => {
    const statuses = await player.app.evaluate(async ({ net }) => {
      const urls = [
        'media://file/00000000-0000-0000-0000-000000000000',
        'media://file/..%2f..%2fWindows%2fwin.ini',
        'app://player/..%2f..%2fpackage.json',
        'app://player/%2e%2e/%2e%2e/package.json',
      ];
      return Promise.all(urls.map(async (url) => (await net.fetch(url)).status));
    });
    expect(statuses.every((status) => status >= 400)).toBe(true);
    const blocked = await player.page.evaluate(async () => {
      const load = (src: string): Promise<boolean> =>
        new Promise((resolve) => {
          const img = new Image();
          img.onload = () => resolve(true);
          img.onerror = () => resolve(false);
          img.src = src;
        });
      const external = await load('https://example.com/favicon.ico');
      const opened = window.open('https://example.com');
      return { external, opened: opened !== null };
    });
    expect(blocked).toEqual({ external: false, opened: false });
  });

  test('잘못된 IPC 인수는 거부한다', async ({ player }) => {
    const rejected = await player.page.evaluate(async () => {
      const attempts = [
        window.player.load({} as unknown as string),
        window.player.diagnose('x', 'y' as unknown as 0),
        window.player.loadSubtitle('a'.repeat(1000)),
      ];
      return (await Promise.allSettled(attempts)).map((result) => result.status);
    });
    expect(rejected).toEqual(['rejected', 'rejected', 'rejected']);
    const unknown = await player.page.evaluate(() => window.player.load('없는-id'));
    expect(unknown.ok).toBe(false);
  });
});
