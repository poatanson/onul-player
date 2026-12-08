import { dialog, ipcMain, type BrowserWindow, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron';
import { CHANNELS } from '../shared/channels';
import type { FailureCode, InitialState, OpenResult } from '../shared/types';
import { SUBTITLE_EXTENSIONS, VIDEO_EXTENSIONS } from './files';
import type { Library } from './library';
import { APP_ORIGIN } from './protocols';
import type { Store } from './store';
import { APP_TITLE, windowState } from './window';

interface Context {
  store: Store;
  library: Library;
  getWindow: () => BrowserWindow | null;
  /** 화면이 준비되기 전에 들어온 파일 열기 요청을 꺼낸다. */
  takePending: () => Promise<OpenResult>;
}

const MAX_PATHS = 5000;

const asString = (value: unknown): string => {
  if (typeof value !== 'string' || value.length > 64) throw new TypeError('잘못된 인수');
  return value;
};
const asNumber = (value: unknown, min: number, max: number): number => {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new TypeError('잘못된 인수');
  return Math.min(max, Math.max(min, value));
};
const asBoolean = (value: unknown): boolean => {
  if (typeof value !== 'boolean') throw new TypeError('잘못된 인수');
  return value;
};

export function registerIpc({ store, library, getWindow, takePending }: Context): void {
  /** 우리 창의 최상위 프레임에서 온 요청만 받는다. */
  const trusted = (event: IpcMainEvent | IpcMainInvokeEvent): boolean => {
    const win = getWindow();
    const frame = event.senderFrame;
    return (
      win !== null && !win.isDestroyed() && frame !== null && event.sender === win.webContents &&
      frame === win.webContents.mainFrame && frame.url.startsWith(`${APP_ORIGIN}/`)
    );
  };
  const handle = (channel: string, listener: (...args: unknown[]) => unknown): void => {
    ipcMain.handle(channel, (event, ...args: unknown[]) => {
      if (!trusted(event)) throw new Error('허용되지 않은 요청입니다.');
      return listener(...args);
    });
  };
  const on = (channel: string, listener: (...args: unknown[]) => void): void => {
    ipcMain.on(channel, (event, ...args: unknown[]) => {
      if (!trusted(event)) return;
      try {
        listener(...args);
      } catch (error) {
        console.error(`잘못된 IPC 요청: ${channel}`, error);
      }
    });
  };
  const pick = async (options: Electron.OpenDialogOptions): Promise<string[]> => {
    const win = getWindow();
    if (!win) return [];
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      ...options,
      ...(store.lastFolder ? { defaultPath: store.lastFolder } : {}),
    });
    return canceled ? [] : filePaths;
  };

  handle(CHANNELS.init, async (): Promise<InitialState> => {
    const win = getWindow();
    return {
      volume: store.volume,
      muted: store.muted,
      recents: library.recents(),
      pending: await takePending(),
      window: win ? windowState(win) : { fullscreen: false, alwaysOnTop: false },
    };
  });

  handle(CHANNELS.openFiles, async () => {
    const paths = await pick({
      title: '동영상 열기',
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: '동영상', extensions: VIDEO_EXTENSIONS },
        { name: '자막', extensions: SUBTITLE_EXTENSIONS },
        { name: '모든 파일', extensions: ['*'] },
      ],
    });
    return library.open(paths);
  });

  handle(CHANNELS.openFolder, async () => library.open(await pick({ title: '폴더 열기', properties: ['openDirectory'] })));

  handle(CHANNELS.openDropped, (paths) => {
    if (!Array.isArray(paths)) throw new TypeError('잘못된 인수');
    const valid = paths.filter((path): path is string => typeof path === 'string' && path !== '' && !path.includes('\0'));
    return library.open(valid.slice(0, MAX_PATHS));
  });

  handle(CHANNELS.load, async (rawId) => {
    const id = asString(rawId);
    const result = await library.load(id, (ratio) => {
      const win = getWindow();
      if (win && !win.isDestroyed()) win.webContents.send(CHANNELS.loadProgress, id, ratio);
    });
    if (result.ok) getWindow()?.setTitle(`${result.media.item.name} - ${APP_TITLE}`);
    else if (!result.canceled) getWindow()?.setTitle(APP_TITLE);
    return result;
  });

  handle(CHANNELS.diagnose, (id, code) => library.diagnose(asString(id), asNumber(code, 0, 4) as FailureCode));
  handle(CHANNELS.markPlayed, (id) => library.markPlayed(asString(id)));
  handle(CHANNELS.recents, () => library.recents());
  handle(CHANNELS.clearRecents, () => library.clearRecents());

  handle(CHANNELS.openSubtitle, async () => {
    const paths = await pick({
      title: '자막 열기',
      properties: ['openFile'],
      filters: [
        { name: '자막', extensions: SUBTITLE_EXTENSIONS },
        { name: '모든 파일', extensions: ['*'] },
      ],
    });
    return library.addSubtitles(paths);
  });
  handle(CHANNELS.loadSubtitle, (id) => library.subtitleText(asString(id)));

  on(CHANNELS.savePosition, (id, position, duration) => {
    library.savePosition(asString(id), asNumber(position, 0, 1e9), asNumber(duration, 0, 1e9));
  });
  on(CHANNELS.saveVolume, (volume, muted) => store.setVolume(asNumber(volume, 0, 1), asBoolean(muted)));
  on(CHANNELS.setFullscreen, (value) => getWindow()?.setFullScreen(asBoolean(value)));
  on(CHANNELS.setAlwaysOnTop, (value) => getWindow()?.setAlwaysOnTop(asBoolean(value)));
}
