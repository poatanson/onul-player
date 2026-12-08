import { join } from 'node:path';
import { BrowserWindow, Menu, app, nativeTheme, session } from 'electron';
import { CHANNELS } from '../shared/channels';
import type { OpenResult } from '../shared/types';
import { pathsFromArgv } from './files';
import { registerIpc } from './ipc';
import { Library } from './library';
import { blockNetwork, handleProtocols, registerSchemes } from './protocols';
import { Registry } from './registry';
import { Store } from './store';
import { APP_TITLE, createWindow } from './window';

const APP_ID = 'local.onul.player';

interface LaunchData {
  paths: string[];
}

const launchPaths = pathsFromArgv(process.argv, process.cwd(), app.isPackaged);

// argv는 Chromium이 순서를 바꿀 수 있으므로 경로를 additionalData로 넘긴다.
if (!app.requestSingleInstanceLock({ paths: launchPaths } satisfies LaunchData)) {
  app.quit();
} else {
  start();
}

function start(): void {
  registerSchemes();
  app.setAppUserModelId(APP_ID);
  nativeTheme.themeSource = 'dark';
  if (process.platform !== 'darwin') Menu.setApplicationMenu(null);

  let win: BrowserWindow | null = null;
  let library: Library | null = null;
  /** 화면(renderer)이 init을 호출해 요청을 받을 준비가 되었는지 */
  let ready = false;
  let pending: string[] = [...launchPaths];
  /** 다음에 화면이 준비되면 보여줄 안내 */
  let notice: string | null = null;

  const focus = (): void => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  };

  const openInWindow = (paths: string[]): void => {
    if (paths.length === 0) return;
    if (!ready || !library || !win) {
      pending.push(...paths);
      return;
    }
    const target = win;
    void library.open(paths).then((result) => {
      if (!target.isDestroyed()) target.webContents.send(CHANNELS.opened, result);
    });
  };

  app.on('second-instance', (_event, argv, cwd, data) => {
    const paths = (data as Partial<LaunchData> | null)?.paths;
    const list = Array.isArray(paths) ? paths.filter((p) => typeof p === 'string') : pathsFromArgv(argv, cwd, app.isPackaged);
    focus();
    openInWindow(list);
  });

  // macOS는 파일 연결을 명령줄이 아니라 이벤트로 알린다.
  app.on('open-file', (event, path) => {
    event.preventDefault();
    focus();
    openInWindow([path]);
  });

  app.on('web-contents-created', (_event, contents) => {
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  });

  void app.whenReady().then(() => {
    const store = new Store(join(app.getPath('userData'), 'state.json'));
    const registry = new Registry();
    const lib = new Library(registry, store);
    library = lib;

    handleProtocols(session.defaultSession, registry, join(import.meta.dirname, '../renderer'));
    blockNetwork(session.defaultSession);
    registerIpc({
      store,
      library: lib,
      getWindow: () => win,
      takePending: async (): Promise<OpenResult> => {
        const paths = pending;
        pending = [];
        ready = true;
        const result = await lib.open(paths);
        const message = notice ?? result.message;
        notice = null;
        return { ...result, message };
      },
    });

    const openWindow = (): void => {
      ready = false;
      const created = createWindow(store);
      win = created;
      // 손상된 영상 때문에 디코더가 비정상 종료해도 빈 화면으로 남지 않게 다시 불러온다.
      created.webContents.on('render-process-gone', (_event, details) => {
        if (details.reason === 'clean-exit' || created.isDestroyed()) return;
        ready = false;
        notice = '문제가 생겨 화면을 다시 불러왔습니다. 파일을 다시 열어 주세요.';
        created.setFullScreen(false);
        created.setTitle(APP_TITLE);
        created.webContents.reload();
      });
      created.on('closed', () => {
        win = null;
        ready = false;
      });
    };
    openWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) openWindow();
    });
    app.on('before-quit', () => store.flush());
    app.on('will-quit', () => store.flush());
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
