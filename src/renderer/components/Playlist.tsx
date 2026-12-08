import { useEffect, useRef, type KeyboardEvent } from 'react';
import type { PlayerController, PlayerState } from '../lib/controller';
import { IconButton, keepFocus } from './IconButton';

export function Playlist({ state, player }: { state: PlayerState; player: PlayerController }) {
  const list = useRef<HTMLOListElement>(null);

  useEffect(() => {
    list.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [state.currentId]);

  const onKeyDown = (event: KeyboardEvent): void => {
    const buttons = Array.from(list.current?.querySelectorAll<HTMLElement>('.playlist-item') ?? []);
    const index = buttons.findIndex((element) => element === document.activeElement);
    if (index < 0) return;
    if (event.key === 'ArrowDown') buttons[Math.min(index + 1, buttons.length - 1)]?.focus();
    else if (event.key === 'ArrowUp') buttons[Math.max(index - 1, 0)]?.focus();
    else if (event.key === 'Delete') {
      const id = state.playlist[index]?.id;
      (buttons[index + 1] ?? buttons[index - 1])?.focus();
      if (id) player.remove(id);
    } else return;
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <aside className="playlist" aria-label="재생목록">
      <header className="playlist-header">
        <h2>재생목록 <span className="count">{state.playlist.length}</span></h2>
        <IconButton icon="folder" label="폴더 열기" shortcut="Ctrl+Shift+O" onClick={() => void player.openFolder()} />
        <IconButton icon="close" label="재생목록 닫기" onClick={() => player.togglePanel()} />
      </header>
      {state.playlist.length === 0 ? (
        <p className="playlist-empty">파일을 열면 여기에 표시됩니다.</p>
      ) : (
        <ol className="playlist-list" ref={list} onKeyDown={onKeyDown}>
          {state.playlist.map((item) => (
            <li key={item.id} className={item.id === state.currentId ? 'current' : undefined}>
              <button
                type="button"
                className="playlist-item"
                aria-current={item.id === state.currentId ? 'true' : undefined}
                title={item.name}
                onMouseDown={keepFocus}
                onClick={() => void player.play(item.id)}
              >
                <span className="name">{item.name}</span>
                <span className="folder">{item.folder}</span>
              </button>
              <IconButton icon="close" size={14} label={`${item.name} 목록에서 제거`} className="remove" onClick={() => player.remove(item.id)} />
            </li>
          ))}
        </ol>
      )}
      {state.playlist.length > 0 && (
        <footer className="playlist-footer">
          <button type="button" className="text-button" onMouseDown={keepFocus} onClick={() => player.clearPlaylist()}>
            목록 비우기
          </button>
        </footer>
      )}
    </aside>
  );
}
