import type { MediaProbe } from '../../shared/types';
import { readMp4Info } from './mp4';
import { RandomReader } from './reader';
import { sniff } from './sniff';
import type { ByteSource } from './source';
import { buildVirtualWebm, needsPatch, readWebmInfo, type ScanOptions } from './webm';

export interface ProbeResult {
  probe: MediaProbe;
  isMedia: boolean;
  source: ByteSource;
}

/** 파일 앞부분과 색인만 읽어 형식을 파악하고, 재생에 쓸 바이트 원본을 정한다. */
export async function probeFile(path: string, options: ScanOptions = {}): Promise<ProbeResult> {
  const reader = await RandomReader.open(path);
  try {
    const sniffed = sniff(Buffer.from(await reader.read(0, 4096)));
    const probe: MediaProbe = {
      container: sniffed.kind,
      containerName: sniffed.name,
      videoCodec: null,
      audioCodec: null,
      duration: null,
      problem: null,
      patched: false,
    };
    let source: ByteSource = { path, mime: sniffed.mime, layout: null };

    if (sniffed.kind === 'webm' || sniffed.kind === 'matroska') {
      const info = await readWebmInfo(reader);
      if (!info || info.tracks.length === 0) {
        probe.problem = 'no-tracks';
      } else {
        probe.videoCodec = info.tracks.find((t) => t.kind === 'video')?.codecId ?? null;
        probe.audioCodec = info.tracks.find((t) => t.kind === 'audio')?.codecId ?? null;
        probe.duration = info.duration;
        if (info.firstCluster < 0) probe.problem = info.unparsed > 64 ? 'broken-data' : 'no-data';
        else if (needsPatch(info)) {
          const virtual = await buildVirtualWebm(reader, info, options);
          if (virtual) {
            probe.patched = true;
            probe.duration = virtual.duration;
            source = {
              path,
              mime: sniffed.mime,
              layout: { header: virtual.header, bodyStart: virtual.bodyStart, bodyEnd: virtual.bodyEnd },
            };
          }
        }
      }
    } else if (sniffed.kind === 'mp4') {
      const info = await readMp4Info(reader);
      probe.videoCodec = info.videoCodec;
      probe.audioCodec = info.audioCodec;
      probe.duration = info.duration;
      if (!info.hasMoov) probe.problem = 'no-moov';
      else if (info.trackCount === 0) probe.problem = 'no-tracks';
    }
    return { probe, isMedia: sniffed.isMedia, source };
  } finally {
    await reader.close();
  }
}
