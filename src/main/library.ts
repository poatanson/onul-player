import { stat } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { FailureCode, LoadResult, OpenResult, PlaybackError, RecentItem, SubtitleInfo, SubtitleText } from '../shared/types';
import { expandPaths } from './files';
import { directoryError, emptyError, failureError, fileAccessError, playbackWarning, preflightError } from './media/errors';
import { probeFile } from './media/probe';
import { MEDIA_ORIGIN } from './protocols';
import type { Registry } from './registry';
import type { Store } from './store';
import { findSidecars, loadSubtitleFile } from './subtitles';

const failed = (error: PlaybackError, canceled = false): LoadResult => ({ ok: false, canceled, error });

export class Library {
  private loading: AbortController | null = null;
  private loadSequence = 0;

  constructor(
    private readonly registry: Registry,
    private readonly store: Store,
  ) {}

  async open(paths: string[]): Promise<OpenResult> {
    const expanded = await expandPaths(paths);
    const first = expanded.videos[0] ?? expanded.subtitles[0];
    if (first !== undefined) this.store.setLastFolder(dirname(first));
    let message: string | null = null;
    if (expanded.videos.length === 0 && expanded.subtitles.length === 0 && expanded.emptyFolders > 0) {
      message = '폴더에 재생할 수 있는 동영상이 없습니다.';
    }
    return {
      items: expanded.videos.map((path) => this.registry.addMedia(path)),
      subtitles: expanded.subtitles.map((path) => this.registry.addSubtitle(path)),
      message,
    };
  }

  async load(id: string, onProgress: (ratio: number) => void): Promise<LoadResult> {
    this.loading?.abort();
    const controller = new AbortController();
    this.loading = controller;

    const entry = this.registry.getMedia(id);
    if (!entry) return failed(fileAccessError({ code: 'ENOENT' }));
    try {
      const info = await stat(entry.path);
      if (info.isDirectory()) return failed(directoryError);
      if (info.size === 0) return failed(emptyError);
      if (entry.cache?.size !== info.size || entry.cache.mtimeMs !== info.mtimeMs) {
        const result = await probeFile(entry.path, { signal: controller.signal, onProgress });
        entry.cache = { size: info.size, mtimeMs: info.mtimeMs, result };
      }
    } catch (error) {
      if (controller.signal.aborted) return failed(fileAccessError(error), true);
      entry.cache = null;
      return failed(fileAccessError(error));
    }

    const { probe, isMedia } = entry.cache.result;
    const problem = preflightError(probe, isMedia);
    if (problem) return failed(problem);

    const subtitles = await this.sidecars(entry.path);
    if (controller.signal.aborted) return failed(fileAccessError(null), true);
    return {
      ok: true,
      media: {
        item: entry.item,
        // 같은 파일을 다시 열 때 <video>가 새로 읽도록 번호를 붙인다.
        url: `${MEDIA_ORIGIN}/${entry.item.id}?n=${++this.loadSequence}`,
        probe,
        resumeAt: this.store.resumeAt(entry.path),
        subtitles,
        warning: playbackWarning(probe),
      },
    };
  }

  private async sidecars(path: string): Promise<SubtitleInfo[]> {
    const found = await findSidecars(path);
    return found.map((subtitle) => this.registry.addSubtitle(subtitle.path, subtitle.label));
  }

  /** 재생에 실패한 시점에 파일 상태를 다시 확인해 원인을 구분한다. */
  async diagnose(id: string, code: FailureCode): Promise<PlaybackError> {
    const entry = this.registry.getMedia(id);
    if (!entry) return fileAccessError({ code: 'ENOENT' });
    try {
      const info = await stat(entry.path);
      if (info.size === 0) return emptyError;
    } catch (error) {
      return fileAccessError(error);
    }
    return failureError(entry.cache?.result.probe ?? null, code);
  }

  markPlayed(id: string): RecentItem[] {
    const entry = this.registry.getMedia(id);
    if (entry) this.store.addRecent(entry.path);
    return this.recents();
  }

  savePosition(id: string, position: number, duration: number): void {
    const entry = this.registry.getMedia(id);
    if (entry) this.store.setPosition(entry.path, position, duration);
  }

  recents(): RecentItem[] {
    return this.store.recentPaths().map((path) => {
      const saved = this.store.position(path);
      return {
        ...this.registry.addMedia(path),
        position: saved?.position ?? 0,
        duration: saved?.duration ?? 0,
      };
    });
  }

  clearRecents(): RecentItem[] {
    this.store.clearRecents();
    return [];
  }

  addSubtitles(paths: string[]): SubtitleInfo[] {
    const first = paths[0];
    if (first !== undefined) this.store.setLastFolder(dirname(first));
    return paths.map((path) => this.registry.addSubtitle(path));
  }

  async subtitleText(id: string): Promise<SubtitleText | null> {
    const entry = this.registry.getSubtitle(id);
    if (!entry) return null;
    try {
      const converted = await loadSubtitleFile(entry.path);
      return { id, label: entry.label, ...converted };
    } catch {
      return null;
    }
  }
}
