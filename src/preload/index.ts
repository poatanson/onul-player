import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron';
import { CHANNELS } from '../shared/channels';
import type { OpenResult, PlayerApi, WindowState } from '../shared/types';

function subscribe<Args extends unknown[]>(channel: string, listener: (...args: Args) => void): () => void {
  const wrapped = (_event: IpcRendererEvent, ...args: unknown[]): void => listener(...(args as Args));
  ipcRenderer.on(channel, wrapped);
  return () => ipcRenderer.removeListener(channel, wrapped);
}

const api: PlayerApi = {
  init: () => ipcRenderer.invoke(CHANNELS.init),
  openFiles: () => ipcRenderer.invoke(CHANNELS.openFiles),
  openFolder: () => ipcRenderer.invoke(CHANNELS.openFolder),
  openDropped: (files) => {
    // 화면에서 만든 가짜 File은 빈 경로가 나오므로, 실제로 끌어다 놓은 파일만 남는다.
    const paths = files.map((file) => webUtils.getPathForFile(file)).filter((path) => path !== '');
    return ipcRenderer.invoke(CHANNELS.openDropped, paths);
  },
  load: (id) => ipcRenderer.invoke(CHANNELS.load, id),
  diagnose: (id, code) => ipcRenderer.invoke(CHANNELS.diagnose, id, code),
  markPlayed: (id) => ipcRenderer.invoke(CHANNELS.markPlayed, id),
  recents: () => ipcRenderer.invoke(CHANNELS.recents),
  clearRecents: () => ipcRenderer.invoke(CHANNELS.clearRecents),
  savePosition: (id, position, duration) => ipcRenderer.send(CHANNELS.savePosition, id, position, duration),
  saveVolume: (volume, muted) => ipcRenderer.send(CHANNELS.saveVolume, volume, muted),
  openSubtitle: () => ipcRenderer.invoke(CHANNELS.openSubtitle),
  loadSubtitle: (id) => ipcRenderer.invoke(CHANNELS.loadSubtitle, id),
  setFullscreen: (on) => ipcRenderer.send(CHANNELS.setFullscreen, on),
  setAlwaysOnTop: (on) => ipcRenderer.send(CHANNELS.setAlwaysOnTop, on),
  onOpen: (listener) => subscribe<[OpenResult]>(CHANNELS.opened, listener),
  onWindowState: (listener) => subscribe<[WindowState]>(CHANNELS.windowState, listener),
  onLoadProgress: (listener) => subscribe<[string, number]>(CHANNELS.loadProgress, listener),
};

contextBridge.exposeInMainWorld('player', api);
