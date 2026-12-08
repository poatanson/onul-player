import type { PlayerController, PlayerState } from '../lib/controller';
import { formatTime } from '../lib/format';
import { keepFocus } from './IconButton';

export function Welcome({ state, player }: { state: PlayerState; player: PlayerController }) {
  return (
    <div className="welcome">
      <h1>동영상을 여기에 끌어다 놓으세요</h1>
      <p className="hint">WebM, MP4 파일이나 폴더를 열 수 있습니다.</p>
      <div className="welcome-actions">
        <button type="button" className="button accent" onMouseDown={keepFocus} onClick={() => void player.openFiles()}>
          파일 열기 <kbd>Ctrl+O</kbd>
        </button>
        <button type="button" className="button" onMouseDown={keepFocus} onClick={() => void player.openFolder()}>
          폴더 열기
        </button>
      </div>
      {state.recents.length > 0 && (
        <section className="recents" aria-label="최근 파일">
          <header>
            <h2>최근 파일</h2>
            <button type="button" className="text-button" onMouseDown={keepFocus} onClick={() => void player.clearRecents()}>
              기록 지우기
            </button>
          </header>
          <ul>
            {state.recents.map((item) => (
              <li key={item.id}>
                <button type="button" className="recent-item" title={item.name} onMouseDown={keepFocus} onClick={() => player.openRecent(item)}>
                  <span className="name">{item.name}</span>
                  <span className="folder">{item.folder}</span>
                  {item.duration > 0 && (
                    <span className="progress">{formatTime(item.position)} / {formatTime(item.duration)}</span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
