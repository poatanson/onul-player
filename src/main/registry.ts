import { randomUUID } from 'node:crypto';
import { basename, dirname } from 'node:path';
import type { MediaItem, SubtitleInfo } from '../shared/types';
import type { ProbeResult } from './media/probe';
import { pathKey } from './store';

export interface MediaEntry {
  item: MediaItem;
  path: string;
  /** 파일이 바뀌지 않았으면 다시 분석하지 않는다. */
  cache: { size: number; mtimeMs: number; result: ProbeResult } | null;
}

/** 사용자가 직접 고른 파일만 등록한다. renderer는 여기서 받은 ID로만 파일에 접근할 수 있다. */
export class Registry {
  private readonly media = new Map<string, MediaEntry>();
  private readonly idsByPath = new Map<string, string>();
  private readonly subtitles = new Map<string, { path: string; label: string }>();
  private readonly subtitleIdsByPath = new Map<string, string>();

  addMedia(path: string): MediaItem {
    const key = pathKey(path);
    const existing = this.media.get(this.idsByPath.get(key) ?? '');
    if (existing) return existing.item;
    const item: MediaItem = {
      id: randomUUID(),
      name: basename(path).normalize('NFC'),
      folder: basename(dirname(path)).normalize('NFC'),
    };
    this.media.set(item.id, { item, path, cache: null });
    this.idsByPath.set(key, item.id);
    return item;
  }

  getMedia(id: string): MediaEntry | null {
    return this.media.get(id) ?? null;
  }

  addSubtitle(path: string, label = basename(path).normalize('NFC')): SubtitleInfo {
    const key = pathKey(path);
    const id = this.subtitleIdsByPath.get(key) ?? randomUUID();
    this.subtitleIdsByPath.set(key, id);
    this.subtitles.set(id, { path, label });
    return { id, label };
  }

  getSubtitle(id: string): { path: string; label: string } | null {
    return this.subtitles.get(id) ?? null;
  }
}
