import type { FailureCode, LoadedMedia, MediaItem, OpenResult, PlaybackError, PlayerApi, RecentItem, SubtitleInfo } from '../../shared/types';
import { formatTime } from './format';

export const RATES = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 3] as const;
export const SEEK_STEP = 5;
export const VOLUME_STEP = 0.05;
const SAVE_INTERVAL = 2000;

export interface Toast {
  key: number;
  text: string;
  action: { label: string; run: () => void } | null;
}

export interface PlayerState {
  phase: 'idle' | 'loading' | 'ready' | 'error';
  playlist: MediaItem[];
  currentId: string | null;
  media: LoadedMedia | null;
  error: PlaybackError | null;
  /** 녹화 파일 분석 진행률(0~1). 분석 중이 아니면 null */
  analysis: number | null;
  time: number;
  duration: number;
  paused: boolean;
  waiting: boolean;
  volume: number;
  muted: boolean;
  rate: number;
  pip: boolean;
  fullscreen: boolean;
  alwaysOnTop: boolean;
  subtitles: SubtitleInfo[];
  subtitleId: string | null;
  cues: readonly VTTCue[];
  recents: RecentItem[];
  panelOpen: boolean;
  toast: Toast | null;
}

const initialState: PlayerState = {
  phase: 'idle',
  playlist: [],
  currentId: null,
  media: null,
  error: null,
  analysis: null,
  time: 0,
  duration: 0,
  paused: true,
  waiting: false,
  volume: 1,
  muted: false,
  rate: 1,
  pip: false,
  fullscreen: false,
  alwaysOnTop: false,
  subtitles: [],
  subtitleId: null,
  cues: [],
  recents: [],
  panelOpen: false,
  toast: null,
};

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

/** 재생 상태와 동작을 한곳에 모은 컨트롤러. React는 snapshot만 구독한다. */
export class PlayerController {
  private state: PlayerState = initialState;
  private readonly listeners = new Set<() => void>();
  private video: HTMLVideoElement | null = null;
  private track: HTMLTrackElement | null = null;
  private loadToken = 0;
  private subtitleToken = 0;
  private toastKey = 0;
  private toastTimer = 0;
  private lastSaved = 0;
  /** duration을 알아내려고 끝까지 탐색하는 동안에는 화면 시간을 갱신하지 않는다. */
  private resolvingDuration = false;

  constructor(private readonly api: PlayerApi) {}

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly snapshot = (): PlayerState => this.state;

  private set(patch: Partial<PlayerState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }

  async init(): Promise<void> {
    this.api.onOpen((result) => this.accept(result));
    this.api.onWindowState((state) => this.set({ fullscreen: state.fullscreen, alwaysOnTop: state.alwaysOnTop }));
    this.api.onLoadProgress((id, ratio) => {
      if (this.state.phase === 'loading' && id === this.state.currentId) this.set({ analysis: ratio });
    });
    window.addEventListener('pagehide', () => this.savePosition());
    const initial = await this.api.init();
    this.set({
      volume: initial.volume,
      muted: initial.muted,
      recents: initial.recents,
      fullscreen: initial.window.fullscreen,
      alwaysOnTop: initial.window.alwaysOnTop,
    });
    this.applyVolume();
    this.accept(initial.pending);
  }

  // ── <video> 연결 ─────────────────────────────────────────────

  readonly attach = (video: HTMLVideoElement | null): (() => void) | undefined => {
    if (!video) return undefined;
    this.video = video;
    this.applyVolume();
    const abort = new AbortController();
    const on = (type: keyof HTMLMediaElementEventMap | 'enterpictureinpicture' | 'leavepictureinpicture', run: () => void): void =>
      video.addEventListener(type, run, { signal: abort.signal });

    on('loadedmetadata', () => void this.onMetadata(video));
    on('durationchange', () => this.syncTime(video));
    on('timeupdate', () => {
      this.syncTime(video);
      if (!video.paused && Date.now() - this.lastSaved >= SAVE_INTERVAL) this.savePosition();
    });
    on('seeking', () => this.syncTime(video));
    on('seeked', () => {
      this.syncTime(video);
      this.set({ waiting: false });
      this.savePosition();
    });
    on('play', () => this.set({ paused: false }));
    on('playing', () => this.set({ paused: false, waiting: false }));
    on('waiting', () => this.set({ waiting: true }));
    on('canplay', () => this.set({ waiting: false }));
    on('pause', () => {
      this.set({ paused: true });
      this.savePosition();
    });
    on('ratechange', () => this.set({ rate: video.playbackRate }));
    on('ended', () => {
      this.savePosition();
      if (!this.resolvingDuration) this.next(true);
    });
    on('error', () => void this.onError(video));
    on('enterpictureinpicture', () => this.set({ pip: true }));
    on('leavepictureinpicture', () => this.set({ pip: false }));
    return () => {
      abort.abort();
      if (this.video === video) this.video = null;
    };
  };

  private syncTime(video: HTMLVideoElement): void {
    if (this.resolvingDuration || this.state.phase !== 'ready') return;
    this.set({ time: video.currentTime, duration: Number.isFinite(video.duration) ? video.duration : 0 });
  }

  private async onMetadata(video: HTMLVideoElement): Promise<void> {
    const token = this.loadToken;
    const { media, phase } = this.state;
    if (!media || phase !== 'loading') return;

    // 영상 트랙이 있는데 화면 크기가 0이면 영상 코덱을 해석하지 못한 것이다.
    if (media.probe.videoCodec !== null && video.videoWidth === 0) {
      await this.fail(media.item.id, 0, token);
      return;
    }
    if (!Number.isFinite(video.duration)) {
      await this.resolveDuration(video);
      if (token !== this.loadToken) return;
    }
    if (media.resumeAt > 0 && (!Number.isFinite(video.duration) || media.resumeAt < video.duration)) {
      video.currentTime = media.resumeAt;
      this.toast(`${formatTime(media.resumeAt)}부터 이어서 재생합니다.`, {
        label: '처음부터',
        run: () => this.seekTo(0),
      }, 6000);
    } else if (media.warning !== null) {
      this.toast(media.warning, null, 6000);
    }
    this.set({ phase: 'ready', analysis: null, error: null, rate: video.playbackRate });
    this.syncTime(video);
    const first = media.subtitles[0];
    if (first) void this.selectSubtitle(first.id, true);
    void video.play().catch(() => undefined);
    const recents = await this.api.markPlayed(media.item.id, video.duration);
    this.set({ recents });
  }

  /** 헤더에 길이가 없는 파일(조각난 MP4 등): 끝으로 이동시켜 실제 길이를 알아낸 뒤 처음으로 돌아온다. */
  private async resolveDuration(video: HTMLVideoElement): Promise<void> {
    this.resolvingDuration = true;
    const waitFor = (done: () => boolean, timeout: number): Promise<void> =>
      new Promise((resolve) => {
        const abort = new AbortController();
        const finish = (): void => {
          abort.abort();
          window.clearTimeout(timer);
          resolve();
        };
        const timer = window.setTimeout(finish, timeout);
        for (const type of ['durationchange', 'seeked', 'timeupdate', 'ended', 'error']) {
          video.addEventListener(type, () => done() && finish(), { signal: abort.signal });
        }
        if (done()) finish();
      });
    try {
      video.currentTime = 1e101;
      await waitFor(() => Number.isFinite(video.duration) || video.error !== null, 10_000);
      video.currentTime = 0;
      await waitFor(() => !video.seeking || video.error !== null, 10_000);
    } finally {
      this.resolvingDuration = false;
    }
  }

  private async onError(video: HTMLVideoElement): Promise<void> {
    const { currentId, phase } = this.state;
    // src를 비울 때 나는 오류는 무시한다.
    if (!video.error || !video.getAttribute('src') || currentId === null || phase === 'idle' || phase === 'error') return;
    await this.fail(currentId, video.error.code as FailureCode, this.loadToken);
  }

  private async fail(id: string, code: FailureCode, token: number): Promise<void> {
    const error = await this.api.diagnose(id, code);
    if (token !== this.loadToken) return;
    this.savePosition();
    this.unload();
    this.set({ phase: 'error', error, media: null, analysis: null, paused: true, waiting: false });
  }

  private unload(): void {
    this.clearTrack();
    const video = this.video;
    if (!video) return;
    if (document.pictureInPictureElement === video) void document.exitPictureInPicture().catch(() => undefined);
    video.pause();
    video.removeAttribute('src');
    video.load();
  }

  // ── 열기와 재생목록 ───────────────────────────────────────────

  accept(result: OpenResult): void {
    if (result.message !== null) this.toast(result.message);
    const known = new Set(this.state.playlist.map((item) => item.id));
    const added = result.items.filter((item, i, all) => !known.has(item.id) && all.findIndex((x) => x.id === item.id) === i);
    if (added.length > 0) this.set({ playlist: [...this.state.playlist, ...added] });
    const first = result.items[0];
    if (first) {
      if (result.items.length > 1) this.set({ panelOpen: true });
      void this.play(first.id).then(() => this.attachSubtitles(result.subtitles));
    } else {
      void this.attachSubtitles(result.subtitles);
    }
  }

  private async attachSubtitles(subtitles: SubtitleInfo[]): Promise<void> {
    const first = subtitles[0];
    if (!first) return;
    if (this.state.phase === 'idle' || this.state.phase === 'error') {
      this.toast('동영상을 먼저 연 다음 자막을 추가하세요.');
      return;
    }
    const known = new Set(this.state.subtitles.map((s) => s.id));
    this.set({ subtitles: [...this.state.subtitles, ...subtitles.filter((s) => !known.has(s.id))] });
    await this.selectSubtitle(first.id);
  }

  async openFiles(): Promise<void> {
    this.accept(await this.api.openFiles());
  }

  async openFolder(): Promise<void> {
    this.accept(await this.api.openFolder());
  }

  async openDropped(files: File[]): Promise<void> {
    if (files.length > 0) this.accept(await this.api.openDropped(files));
  }

  async openSubtitle(): Promise<void> {
    await this.attachSubtitles(await this.api.openSubtitle());
  }

  openRecent(item: RecentItem): void {
    this.accept({ items: [{ id: item.id, name: item.name, folder: item.folder }], subtitles: [], message: null });
  }

  async clearRecents(): Promise<void> {
    this.set({ recents: await this.api.clearRecents() });
  }

  async play(id: string): Promise<void> {
    const token = ++this.loadToken;
    this.savePosition();
    this.set({ phase: 'loading', currentId: id, media: null, error: null, analysis: null, time: 0, duration: 0, waiting: false, subtitles: [], subtitleId: null, cues: [] });
    this.unload();
    // src를 비우면 대기 중이던 pause 이벤트가 취소되므로 직접 맞춘다.
    this.set({ paused: true });
    const result = await this.api.load(id);
    if (token !== this.loadToken) return;
    if (!result.ok) {
      if (!result.canceled) this.set({ phase: 'error', error: result.error, analysis: null });
      return;
    }
    this.set({ media: result.media, subtitles: result.media.subtitles });
    if (!this.video) return;
    this.video.src = result.media.url;
    this.video.load();
    this.video.playbackRate = this.state.rate;
    this.applyVolume();
  }

  private currentIndex(): number {
    return this.state.playlist.findIndex((item) => item.id === this.state.currentId);
  }

  hasNext(): boolean {
    const index = this.currentIndex();
    return index >= 0 && index < this.state.playlist.length - 1;
  }

  hasPrevious(): boolean {
    return this.currentIndex() > 0;
  }

  next(automatic = false): void {
    const item = this.state.playlist[this.currentIndex() + 1];
    if (item && this.currentIndex() >= 0) void this.play(item.id);
    else if (!automatic) this.toast('마지막 파일입니다.');
  }

  previous(): void {
    const item = this.state.playlist[this.currentIndex() - 1];
    if (item) void this.play(item.id);
  }

  remove(id: string): void {
    if (id === this.state.currentId) this.close();
    this.set({ playlist: this.state.playlist.filter((item) => item.id !== id) });
  }

  clearPlaylist(): void {
    this.close();
    this.set({ playlist: [] });
  }

  private close(): void {
    this.savePosition();
    this.loadToken++;
    this.unload();
    this.set({ phase: 'idle', currentId: null, media: null, error: null, analysis: null, time: 0, duration: 0, paused: true, waiting: false, subtitles: [], subtitleId: null });
    void this.api.recents().then((recents) => this.set({ recents }));
  }

  togglePanel(): void {
    this.set({ panelOpen: !this.state.panelOpen });
  }

  // ── 재생 조작 ────────────────────────────────────────────────

  togglePlay(): void {
    if (!this.video || this.state.phase !== 'ready') return;
    if (this.video.paused) void this.video.play().catch(() => undefined);
    else this.video.pause();
  }

  stop(): void {
    if (!this.video || this.state.phase !== 'ready') return;
    this.video.pause();
    this.seekTo(0);
  }

  seekTo(seconds: number): void {
    if (!this.video || this.state.phase !== 'ready') return;
    const { duration } = this.video;
    this.video.currentTime = clamp(seconds, 0, Number.isFinite(duration) ? duration : Number.MAX_SAFE_INTEGER);
  }

  seekBy(delta: number): void {
    if (!this.video || this.state.phase !== 'ready') return;
    this.seekTo(this.video.currentTime + delta);
    this.toast(`${delta > 0 ? '▶▶' : '◀◀'} ${formatTime(this.video.currentTime)}`, null, 900);
  }

  setVolume(volume: number, announce = false): void {
    const value = Math.round(clamp(volume, 0, 1) * 100) / 100;
    this.set({ volume: value, muted: false });
    this.applyVolume();
    this.api.saveVolume(value, false);
    if (announce) this.toast(`볼륨 ${Math.round(value * 100)}%`, null, 900);
  }

  changeVolume(delta: number): void {
    this.setVolume(this.state.volume + delta, true);
  }

  toggleMute(): void {
    const muted = !this.state.muted;
    this.set({ muted });
    this.applyVolume();
    this.api.saveVolume(this.state.volume, muted);
    this.toast(muted ? '음소거' : `볼륨 ${Math.round(this.state.volume * 100)}%`, null, 900);
  }

  private applyVolume(): void {
    if (!this.video) return;
    this.video.volume = this.state.volume;
    this.video.muted = this.state.muted;
  }

  setRate(rate: number): void {
    if (this.video) {
      // load()가 배속을 기본값으로 되돌리므로 기본값도 함께 바꾼다.
      this.video.defaultPlaybackRate = rate;
      this.video.playbackRate = rate;
    }
    this.set({ rate });
  }

  toggleFullscreen(): void {
    this.api.setFullscreen(!this.state.fullscreen);
  }

  exitFullscreen(): void {
    if (this.state.fullscreen) this.api.setFullscreen(false);
  }

  toggleAlwaysOnTop(): void {
    const next = !this.state.alwaysOnTop;
    this.api.setAlwaysOnTop(next);
    this.toast(next ? '항상 위에 표시합니다.' : '항상 위 표시를 껐습니다.', null, 1500);
  }

  async togglePip(): Promise<void> {
    if (!this.video) return;
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else if (this.state.phase === 'ready' && this.video.videoWidth > 0) await this.video.requestPictureInPicture();
    } catch {
      this.toast('PIP를 시작할 수 없습니다. 영상이 재생된 뒤 다시 시도하세요.');
    }
  }

  private savePosition(): void {
    const { video } = this;
    const { media, phase } = this.state;
    if (!video || !media || phase !== 'ready' || this.resolvingDuration || !Number.isFinite(video.duration)) return;
    this.lastSaved = Date.now();
    this.api.savePosition(media.item.id, video.currentTime, video.duration);
  }

  // ── 자막 ─────────────────────────────────────────────────────

  async selectSubtitle(id: string | null, automatic = false): Promise<void> {
    this.clearTrack();
    const token = this.subtitleToken;
    if (id === null || !this.video) {
      this.set({ subtitleId: null });
      return;
    }
    const text = await this.api.loadSubtitle(id);
    if (token !== this.subtitleToken || !this.video) return;
    if (!text || text.cueCount === 0) {
      this.set({ subtitles: this.state.subtitles.filter((s) => s.id !== id), subtitleId: null });
      this.toast(text ? '자막 파일에서 자막을 찾을 수 없습니다.' : '자막 파일을 읽을 수 없습니다.');
      return;
    }
    const url = URL.createObjectURL(new Blob([text.vtt], { type: 'text/vtt' }));
    const element = document.createElement('track');
    element.kind = 'subtitles';
    element.srclang = 'ko';
    element.label = text.label;
    element.src = url;
    const { track } = element;
    track.addEventListener('cuechange', () => {
      if (this.track === element) this.set({ cues: Array.from(track.activeCues ?? []) as VTTCue[] });
    });
    element.addEventListener('load', () => URL.revokeObjectURL(url), { once: true });
    this.track = element;
    this.video.append(element);
    // 자막은 컨트롤 막대에 가리지 않도록 직접 그리므로 기본 표시는 숨긴다.
    track.mode = 'hidden';
    this.set({ subtitleId: id });
    if (!automatic) this.toast(`자막: ${text.label}`, null, 1500);
  }

  /** 현재 자막을 떼고, 아직 읽는 중인 자막이 있으면 무효로 만든다. */
  private clearTrack(): void {
    this.subtitleToken++;
    this.track?.remove();
    this.track = null;
    if (this.state.cues.length > 0) this.set({ cues: [] });
  }

  // ── 알림 ─────────────────────────────────────────────────────

  toast(text: string, action: Toast['action'] = null, duration = 3500): void {
    window.clearTimeout(this.toastTimer);
    this.set({ toast: { key: ++this.toastKey, text, action } });
    this.toastTimer = window.setTimeout(() => this.set({ toast: null }), duration);
  }

  dismissToast(): void {
    window.clearTimeout(this.toastTimer);
    this.set({ toast: null });
  }
}
