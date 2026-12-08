import { join } from 'node:path';
import { BrowserWindow, app, screen, type BrowserWindowConstructorOptions } from 'electron';
import { CHANNELS } from '../shared/channels';
import type { WindowState } from '../shared/types';
import { boundsToSave, visibleBounds } from './bounds';
import { APP_ORIGIN } from './protocols';
import type { Store } from './store';

export const APP_TITLE = '오늘 플레이어';

export function windowState(win: BrowserWindow): WindowState {
  return { fullscreen: win.isFullScreen(), alwaysOnTop: win.isAlwaysOnTop() };
}

export function createWindow(store: Store): BrowserWindow {
  const bounds = visibleBounds(store.window, screen.getAllDisplays().map((display) => display.workArea));
  const options: BrowserWindowConstructorOptions = {
    ...bounds,
    minWidth: 480,
    minHeight: 320,
    show: false,
    title: APP_TITLE,
    backgroundColor: '#0b0c0e',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      webviewTag: false,
      spellcheck: false,
      devTools: !app.isPackaged,
      // 파일을 더블클릭해서 열면 바로 재생되어야 한다.
      autoplayPolicy: 'no-user-gesture-required',
    },
  };
  const win = new BrowserWindow(options);
  // 생성자보다 setBounds가 요청한 크기에 더 가깝다(배율 125%에서 생성자는 4px 크게 만든다).
  win.setBounds(bounds);
  const created = win.getBounds();
  if (store.window.maximized) win.maximize();

  const saveBounds = (): void => {
    if (win.isDestroyed() || win.isMinimized()) return;
    store.setWindow({ ...boundsToSave(bounds, created, win.getNormalBounds()), maximized: win.isMaximized() });
  };
  win.on('resize', saveBounds);
  win.on('move', saveBounds);
  win.on('close', saveBounds);

  const notify = (): void => {
    if (!win.isDestroyed()) win.webContents.send(CHANNELS.windowState, windowState(win));
  };
  win.on('enter-full-screen', notify);
  win.on('leave-full-screen', notify);
  win.on('always-on-top-changed', notify);

  win.on('page-title-updated', (event) => event.preventDefault());
  win.once('ready-to-show', () => win.show());

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  win.webContents.on('will-attach-webview', (event) => event.preventDefault());

  void win.loadURL(`${APP_ORIGIN}/index.html`);
  return win;
}
