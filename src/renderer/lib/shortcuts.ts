import { SEEK_STEP, VOLUME_STEP, type PlayerController } from './controller';

/**
 * 전역 단축키. 한글 입력 상태에서는 event.key가 'ㄹ'이나 'Process'로 들어오므로
 * 글자가 아니라 키의 위치(event.code)로 판단한다.
 */
export function handleShortcut(event: KeyboardEvent, player: PlayerController): void {
  if (event.defaultPrevented) return;
  const command = event.ctrlKey || event.metaKey;

  if (command) {
    if (event.code === 'KeyO' && !event.altKey) {
      event.preventDefault();
      if (!event.repeat) void (event.shiftKey ? player.openFolder() : player.openFiles());
    }
    return;
  }
  if (event.altKey) return;

  const target = event.target instanceof Element ? event.target : null;
  switch (event.code) {
    case 'Space':
      // 키보드로 버튼에 초점을 둔 경우 Space는 그 버튼을 누르는 키다.
      if (target?.closest('button, [role="menuitemradio"], [role="menuitem"]')) return;
      event.preventDefault();
      if (!event.repeat) player.togglePlay();
      break;
    case 'ArrowLeft':
      event.preventDefault();
      player.seekBy(-SEEK_STEP);
      break;
    case 'ArrowRight':
      event.preventDefault();
      player.seekBy(SEEK_STEP);
      break;
    case 'ArrowUp':
      event.preventDefault();
      player.changeVolume(VOLUME_STEP);
      break;
    case 'ArrowDown':
      event.preventDefault();
      player.changeVolume(-VOLUME_STEP);
      break;
    case 'KeyF':
      event.preventDefault();
      if (!event.repeat) player.toggleFullscreen();
      break;
    case 'KeyM':
      event.preventDefault();
      if (!event.repeat) player.toggleMute();
      break;
    case 'Escape':
      player.exitFullscreen();
      break;
    default:
      break;
  }
}
