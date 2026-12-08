import type { FailureCode, MediaProbe, PlaybackError } from '../../shared/types';
import { codecName, isSupported } from './codecs';

const SUPPORTED_HINT = '지원 형식: WebM(VP8·VP9·AV1 + Vorbis·Opus), MP4(H.264 + AAC)';

/** 파일을 열기 전에 알 수 있는 문제(없음, 권한, 잠김 등)를 한국어로 바꾼다. */
export function fileAccessError(error: unknown): PlaybackError {
  const code = (error as NodeJS.ErrnoException | null)?.code ?? '';
  switch (code) {
    case 'ENOENT':
    case 'ENOTDIR':
      return { code: 'not-found', title: '파일을 찾을 수 없습니다', detail: '파일이 이동·삭제되었거나 이름이 바뀌었습니다. 외장 드라이브라면 연결 상태를 확인하세요.' };
    case 'EACCES':
    case 'EPERM':
      return { code: 'permission', title: '파일을 열 권한이 없습니다', detail: '파일 속성의 보안 설정을 확인하거나, 권한이 있는 폴더로 복사한 뒤 다시 여세요.' };
    case 'EBUSY':
      return { code: 'locked', title: '다른 프로그램이 파일을 사용 중입니다', detail: '녹화·다운로드·편집 중인 프로그램을 닫은 뒤 다시 여세요.' };
    case 'ENAMETOOLONG':
      return { code: 'read-failed', title: '파일 경로가 너무 깁니다', detail: '파일을 경로가 짧은 폴더로 옮긴 뒤 다시 여세요.' };
    default:
      return { code: 'read-failed', title: '파일을 읽을 수 없습니다', detail: `디스크나 네트워크 드라이브에서 읽기 오류가 발생했습니다.${code ? ` (${code})` : ''}` };
  }
}

export const directoryError: PlaybackError = {
  code: 'directory',
  title: '폴더는 재생할 수 없습니다',
  detail: '폴더 안의 동영상을 보려면 폴더 열기를 사용하세요.',
};

export const emptyError: PlaybackError = {
  code: 'empty',
  title: '빈 파일입니다',
  detail: '파일 크기가 0바이트입니다. 다운로드나 복사가 끝나지 않았을 수 있습니다.',
};

/** 재생을 시도하기 전에 확실히 안 되는 경우 */
export function preflightError(probe: MediaProbe, isMedia: boolean): PlaybackError | null {
  if (probe.container === 'unsupported') {
    return isMedia
      ? { code: 'unsupported-container', title: `${probe.containerName} 형식은 지원하지 않습니다`, detail: `${SUPPORTED_HINT}. 다른 프로그램에서 WebM이나 MP4로 변환한 뒤 여세요.` }
      : { code: 'not-media', title: '동영상 파일이 아닙니다', detail: `파일 확장자와 달리 내용은 ${probe.containerName} 파일입니다.` };
  }
  if (probe.problem === 'no-moov') {
    return { code: 'no-moov', title: 'MP4 파일이 완성되지 않았습니다', detail: '재생에 필요한 색인(moov)이 없습니다. 녹화가 비정상 종료되었거나 다운로드가 끝나지 않은 파일입니다.' };
  }
  if (probe.problem === 'no-tracks') {
    return { code: 'corrupt', title: '손상된 파일입니다', detail: `${probe.containerName} 파일이지만 영상·음성 정보를 찾을 수 없습니다. 파일을 다시 받거나 복사해 보세요.` };
  }
  if (probe.problem === 'no-data') {
    return { code: 'corrupt', title: '파일이 완성되지 않았습니다', detail: '머리말만 있고 영상 데이터가 없습니다. 다운로드나 녹화가 중간에 끊긴 파일입니다.' };
  }
  if (probe.problem === 'broken-data') {
    return { code: 'corrupt', title: '손상된 파일이라 재생할 수 없습니다', detail: `${probe.containerName} 파일이지만 영상 데이터를 해석하지 못했습니다. 파일을 다시 받거나 복사해 보세요.` };
  }
  return null;
}

/** 소리만 나오지 않는 경우처럼 재생은 되지만 알려야 할 내용 */
export function playbackWarning(probe: MediaProbe): string | null {
  if (probe.videoCodec !== null && probe.audioCodec !== null && isSupported(probe.videoCodec) && !isSupported(probe.audioCodec)) {
    return `음성 코덱 ${codecName(probe.audioCodec)}을(를) 지원하지 않아 소리가 나지 않을 수 있습니다.`;
  }
  return null;
}

/** <video>가 실패한 뒤 원인을 설명한다. code 0은 소리만 나오고 화면이 없는 경우다. */
export function failureError(probe: MediaProbe | null, code: FailureCode): PlaybackError {
  const video = codecName(probe?.videoCodec ?? null);
  const audio = codecName(probe?.audioCodec ?? null);
  const badVideo = probe !== null && !isSupported(probe.videoCodec);
  const badAudio = probe !== null && !isSupported(probe.audioCodec);

  if (code === 2) {
    return { code: 'read-failed', title: '재생 중 파일을 읽지 못했습니다', detail: '파일이 이동·삭제되었거나 저장 장치 연결이 끊어졌습니다.' };
  }
  if (badVideo && (code === 0 || code === 3 || code === 4)) {
    return { code: 'unsupported-codec', title: `영상 코덱 ${video}을(를) 재생할 수 없습니다`, detail: `이 컴퓨터에서 사용할 수 있는 디코더가 없습니다. ${SUPPORTED_HINT}.` };
  }
  if (badAudio && code === 4) {
    return { code: 'unsupported-codec', title: `음성 코덱 ${audio}을(를) 재생할 수 없습니다`, detail: `${SUPPORTED_HINT}.` };
  }
  if (code === 0) {
    return { code: 'corrupt', title: '영상을 표시할 수 없습니다', detail: `소리만 있고 화면 정보를 해석하지 못했습니다.${video ? ` (영상 코덱: ${video})` : ''}` };
  }
  if (code === 3) {
    return { code: 'corrupt', title: '손상된 구간이 있어 재생을 멈췄습니다', detail: '영상 데이터를 해석하지 못했습니다. 탐색 막대에서 다른 위치로 이동하거나 파일을 다시 받아 보세요.' };
  }
  if (probe === null || probe.container === 'unknown') {
    return { code: 'not-media', title: '재생할 수 없는 파일입니다', detail: `동영상 형식을 알아볼 수 없습니다. 파일이 손상되었거나 동영상이 아닙니다. ${SUPPORTED_HINT}.` };
  }
  return { code: 'corrupt', title: '손상된 파일이라 재생할 수 없습니다', detail: `${probe.containerName} 파일이지만 영상 데이터를 해석하지 못했습니다.${video ? ` (영상 코덱: ${video})` : ''}` };
}
