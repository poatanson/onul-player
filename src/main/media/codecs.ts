/** 코덱 ID → 사람이 읽는 이름, 재생 지원 여부 */

interface Codec {
  name: string;
  /** Electron에 들어 있는 디코더로 항상 재생할 수 있는가 */
  supported: boolean;
}

const TABLE: Record<string, Codec> = {
  V_VP8: { name: 'VP8', supported: true },
  V_VP9: { name: 'VP9', supported: true },
  V_AV1: { name: 'AV1', supported: true },
  'V_MPEG4/ISO/AVC': { name: 'H.264', supported: true },
  'V_MPEGH/ISO/HEVC': { name: 'HEVC(H.265)', supported: false },
  'V_MPEG4/ISO/ASP': { name: 'MPEG-4 Visual(DivX/Xvid)', supported: false },
  'V_MPEG4/ISO/SP': { name: 'MPEG-4 Visual', supported: false },
  V_MPEG2: { name: 'MPEG-2', supported: false },
  V_MPEG1: { name: 'MPEG-1', supported: false },
  V_THEORA: { name: 'Theora', supported: false },
  'V_MS/VFW/FOURCC': { name: 'VFW 계열 코덱', supported: false },
  A_VORBIS: { name: 'Vorbis', supported: true },
  A_OPUS: { name: 'Opus', supported: true },
  A_AAC: { name: 'AAC', supported: true },
  'A_MPEG/L3': { name: 'MP3', supported: true },
  A_FLAC: { name: 'FLAC', supported: true },
  'A_PCM/INT/LIT': { name: 'PCM', supported: true },
  A_AC3: { name: 'AC-3(Dolby Digital)', supported: false },
  A_EAC3: { name: 'E-AC-3(Dolby Digital Plus)', supported: false },
  A_DTS: { name: 'DTS', supported: false },
  A_TRUEHD: { name: 'Dolby TrueHD', supported: false },

  avc1: { name: 'H.264', supported: true },
  avc3: { name: 'H.264', supported: true },
  av01: { name: 'AV1', supported: true },
  vp08: { name: 'VP8', supported: true },
  vp09: { name: 'VP9', supported: true },
  hvc1: { name: 'HEVC(H.265)', supported: false },
  hev1: { name: 'HEVC(H.265)', supported: false },
  dvh1: { name: 'Dolby Vision', supported: false },
  dvhe: { name: 'Dolby Vision', supported: false },
  vvc1: { name: 'VVC(H.266)', supported: false },
  vvi1: { name: 'VVC(H.266)', supported: false },
  mp4v: { name: 'MPEG-4 Visual(DivX/Xvid)', supported: false },
  'jpeg': { name: 'Motion JPEG', supported: false },
  mjpa: { name: 'Motion JPEG', supported: false },
  apch: { name: 'Apple ProRes', supported: false },
  apcn: { name: 'Apple ProRes', supported: false },
  ap4h: { name: 'Apple ProRes', supported: false },
  mp4a: { name: 'AAC', supported: true },
  'Opus': { name: 'Opus', supported: true },
  'fLaC': { name: 'FLAC', supported: true },
  '.mp3': { name: 'MP3', supported: true },
  'ac-3': { name: 'AC-3(Dolby Digital)', supported: false },
  'ec-3': { name: 'E-AC-3(Dolby Digital Plus)', supported: false },
  'ac-4': { name: 'Dolby AC-4', supported: false },
  dtsc: { name: 'DTS', supported: false },
  alac: { name: 'Apple Lossless', supported: false },
};

export function codecName(id: string | null): string | null {
  if (id === null) return null;
  if (TABLE[id]) return TABLE[id].name;
  const printable = id.replace(/[^\x20-\x7e]/g, '').trim();
  return printable === '' ? '알 수 없는 코덱' : printable;
}

export function isSupported(id: string | null): boolean {
  if (id === null) return true;
  if (TABLE[id]) return TABLE[id].supported;
  return id.startsWith('A_AAC') || id.startsWith('A_PCM');
}
