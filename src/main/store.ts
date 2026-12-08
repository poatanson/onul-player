import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export interface WindowBounds {
  x?: number;
  y?: number;
  width: number;
  height: number;
  maximized: boolean;
}

interface RecentEntry {
  path: string;
  openedAt: number;
}

interface PositionEntry {
  position: number;
  duration: number;
  updatedAt: number;
}

interface State {
  volume: number;
  muted: boolean;
  window: WindowBounds;
  lastFolder: string | null;
  recents: RecentEntry[];
  positions: Record<string, PositionEntry>;
}

const MAX_RECENTS = 20;
const MAX_POSITIONS = 500;

const defaults = (): State => ({
  volume: 1,
  muted: false,
  window: { width: 1100, height: 680, maximized: false },
  lastFolder: null,
  recents: [],
  positions: {},
});

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const num = (value: unknown, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;

/** 설정 파일이 손상되거나 손으로 고쳐졌어도 쓸 수 있는 값만 골라 읽는다. */
export function sanitizeState(raw: unknown): State {
  const state = defaults();
  if (!isRecord(raw)) return state;
  state.volume = Math.min(1, Math.max(0, num(raw.volume, 1)));
  state.muted = raw.muted === true;
  if (isRecord(raw.window)) {
    const w = raw.window;
    state.window = {
      width: Math.max(480, num(w.width, state.window.width)),
      height: Math.max(320, num(w.height, state.window.height)),
      maximized: w.maximized === true,
    };
    if (typeof w.x === 'number' && typeof w.y === 'number') {
      state.window.x = num(w.x, 0);
      state.window.y = num(w.y, 0);
    }
  }
  if (typeof raw.lastFolder === 'string') state.lastFolder = raw.lastFolder;
  if (Array.isArray(raw.recents)) {
    for (const entry of raw.recents as unknown[]) {
      if (isRecord(entry) && typeof entry.path === 'string') {
        state.recents.push({ path: entry.path, openedAt: num(entry.openedAt, 0) });
      }
    }
    state.recents = state.recents.slice(0, MAX_RECENTS);
  }
  if (isRecord(raw.positions)) {
    for (const [key, entry] of Object.entries(raw.positions)) {
      if (!isRecord(entry)) continue;
      const position = num(entry.position, -1);
      if (position >= 0) {
        state.positions[key] = { position, duration: num(entry.duration, 0), updatedAt: num(entry.updatedAt, 0) };
      }
    }
  }
  return state;
}

/** Windows와 macOS는 경로의 대소문자를 구분하지 않는다. */
export function pathKey(path: string): string {
  const normalized = path.normalize('NFC');
  return process.platform === 'linux' ? normalized : normalized.toLowerCase();
}

export class Store {
  private state: State;
  private timer: NodeJS.Timeout | null = null;

  constructor(private readonly file: string) {
    let raw: unknown = null;
    try {
      raw = JSON.parse(readFileSync(file, 'utf8'));
    } catch {
      // 처음 실행했거나 설정 파일이 손상된 경우 기본값을 쓴다.
    }
    this.state = sanitizeState(raw);
  }

  get volume(): number {
    return this.state.volume;
  }

  get muted(): boolean {
    return this.state.muted;
  }

  get window(): WindowBounds {
    return this.state.window;
  }

  get lastFolder(): string | null {
    return this.state.lastFolder;
  }

  setVolume(volume: number, muted: boolean): void {
    this.state.volume = Math.min(1, Math.max(0, volume));
    this.state.muted = muted;
    this.schedule();
  }

  setWindow(bounds: WindowBounds): void {
    this.state.window = bounds;
    this.schedule();
  }

  setLastFolder(folder: string): void {
    this.state.lastFolder = folder;
    this.schedule();
  }

  recentPaths(): string[] {
    return this.state.recents.map((entry) => entry.path);
  }

  addRecent(path: string): void {
    const key = pathKey(path);
    this.state.recents = [
      { path, openedAt: Date.now() },
      ...this.state.recents.filter((entry) => pathKey(entry.path) !== key),
    ].slice(0, MAX_RECENTS);
    this.schedule();
  }

  clearRecents(): void {
    this.state.recents = [];
    this.state.positions = {};
    this.schedule();
  }

  position(path: string): PositionEntry | null {
    return this.state.positions[pathKey(path)] ?? null;
  }

  setPosition(path: string, position: number, duration: number): void {
    this.state.positions[pathKey(path)] = { position, duration, updatedAt: Date.now() };
    const entries = Object.entries(this.state.positions);
    if (entries.length > MAX_POSITIONS) {
      entries.sort((a, b) => b[1].updatedAt - a[1].updatedAt);
      this.state.positions = Object.fromEntries(entries.slice(0, MAX_POSITIONS));
    }
    this.schedule();
  }

  /** 이어볼 위치. 시작 직후이거나 거의 끝까지 봤으면 처음부터 재생한다. */
  resumeAt(path: string): number {
    const saved = this.position(path);
    if (!saved || saved.position < 3) return 0;
    if (saved.duration > 0) {
      const margin = Math.min(10, saved.duration * 0.05);
      if (saved.position > saved.duration - margin) return 0;
    }
    return saved.position;
  }

  private schedule(): void {
    this.timer ??= setTimeout(() => this.flush(), 400);
  }

  /** 쓰는 도중 꺼져도 기존 설정이 남도록 임시 파일에 쓴 뒤 바꿔치기한다. */
  flush(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    try {
      mkdirSync(dirname(this.file), { recursive: true });
      const temp = `${this.file}.tmp`;
      writeFileSync(temp, JSON.stringify(this.state, null, 1), 'utf8');
      renameSync(temp, this.file);
    } catch (error) {
      console.error('설정을 저장하지 못했습니다.', error);
    }
  }
}
