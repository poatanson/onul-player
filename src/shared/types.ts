/** main ↔ preload ↔ renderer 가 함께 쓰는 타입. 파일 경로는 renderer로 보내지 않는다. */

export interface MediaItem {
  /** 실행할 때마다 새로 만드는 무작위 ID. 경로 대신 쓴다. */
  id: string;
  name: string;
  /** 같은 이름의 파일을 구분하기 위한 상위 폴더 이름(전체 경로 아님) */
  folder: string;
}

export interface RecentItem extends MediaItem {
  position: number;
  duration: number;
}

export interface SubtitleInfo {
  id: string;
  label: string;
}

export interface SubtitleText extends SubtitleInfo {
  vtt: string;
  cueCount: number;
}

export type ContainerKind = 'webm' | 'matroska' | 'mp4' | 'ogg' | 'audio' | 'unsupported' | 'unknown';

export interface MediaProbe {
  container: ContainerKind;
  containerName: string;
  videoCodec: string | null;
  audioCodec: string | null;
  duration: number | null;
  problem: 'no-moov' | 'no-tracks' | 'no-data' | 'broken-data' | null;
  /** duration/Cues가 없어 헤더를 보정해서 제공하는지 여부 */
  patched: boolean;
}

export type ErrorCode =
  | 'not-found'
  | 'permission'
  | 'locked'
  | 'directory'
  | 'empty'
  | 'unsupported-container'
  | 'unsupported-codec'
  | 'not-media'
  | 'no-moov'
  | 'corrupt'
  | 'read-failed'
  | 'unknown';

export interface PlaybackError {
  code: ErrorCode;
  title: string;
  detail: string;
}

export interface LoadedMedia {
  item: MediaItem;
  url: string;
  probe: MediaProbe;
  resumeAt: number;
  subtitles: SubtitleInfo[];
  warning: string | null;
}

export type LoadResult = { ok: true; media: LoadedMedia } | { ok: false; canceled: boolean; error: PlaybackError };

export interface OpenResult {
  items: MediaItem[];
  subtitles: SubtitleInfo[];
  message: string | null;
}

export interface WindowState {
  fullscreen: boolean;
  alwaysOnTop: boolean;
}

export interface InitialState {
  volume: number;
  muted: boolean;
  recents: RecentItem[];
  pending: OpenResult;
  window: WindowState;
}

/** MediaError.code 또는 화면이 나오지 않는 경우(0) */
export type FailureCode = 0 | 1 | 2 | 3 | 4;

export interface PlayerApi {
  init(): Promise<InitialState>;
  openFiles(): Promise<OpenResult>;
  openFolder(): Promise<OpenResult>;
  openDropped(files: File[]): Promise<OpenResult>;
  load(id: string): Promise<LoadResult>;
  diagnose(id: string, code: FailureCode): Promise<PlaybackError>;
  markPlayed(id: string, duration: number): Promise<RecentItem[]>;
  clearRecents(): Promise<RecentItem[]>;
  recents(): Promise<RecentItem[]>;
  savePosition(id: string, position: number, duration: number): void;
  saveVolume(volume: number, muted: boolean): void;
  openSubtitle(): Promise<SubtitleInfo[]>;
  loadSubtitle(id: string): Promise<SubtitleText | null>;
  setFullscreen(on: boolean): void;
  setAlwaysOnTop(on: boolean): void;
  onOpen(listener: (result: OpenResult) => void): () => void;
  onWindowState(listener: (state: WindowState) => void): () => void;
  onLoadProgress(listener: (id: string, ratio: number) => void): () => void;
}
