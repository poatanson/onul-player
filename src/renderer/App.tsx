import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Controls } from './components/Controls';
import { ErrorPanel, Loading, Subtitles, ToastView } from './components/Overlays';
import { Playlist } from './components/Playlist';
import { Welcome } from './components/Welcome';
import type { PlayerController } from './lib/controller';
import { handleShortcut } from './lib/shortcuts';

const HIDE_DELAY = 2500;

/** 마우스·키보드를 한동안 쓰지 않으면 true */
function useIdle(): boolean {
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    let timer = 0;
    const wake = (): void => {
      window.clearTimeout(timer);
      setIdle(false);
      timer = window.setTimeout(() => setIdle(true), HIDE_DELAY);
    };
    wake();
    const events = ['pointermove', 'pointerdown', 'keydown', 'wheel'] as const;
    for (const type of events) window.addEventListener(type, wake, { passive: true });
    return () => {
      window.clearTimeout(timer);
      for (const type of events) window.removeEventListener(type, wake);
    };
  }, []);
  return idle;
}

/** 파일을 끌어다 놓기. 창 전체에서 받는다. */
function useDrop(player: PlayerController): boolean {
  const [over, setOver] = useState(false);
  useEffect(() => {
    let depth = 0;
    const hasFiles = (event: DragEvent): boolean => event.dataTransfer?.types.includes('Files') ?? false;
    const enter = (event: DragEvent): void => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      depth++;
      setOver(true);
    };
    const overHandler = (event: DragEvent): void => {
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = hasFiles(event) ? 'copy' : 'none';
    };
    const leave = (): void => {
      depth = Math.max(0, depth - 1);
      if (depth === 0) setOver(false);
    };
    const drop = (event: DragEvent): void => {
      event.preventDefault();
      depth = 0;
      setOver(false);
      void player.openDropped(Array.from(event.dataTransfer?.files ?? []));
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragover', overHandler);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragover', overHandler);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
    };
  }, [player]);
  return over;
}

export function App({ controller: player }: { controller: PlayerController }) {
  const state = useSyncExternalStore(player.subscribe, player.snapshot);
  const idle = useIdle();
  const dragging = useDrop(player);
  const [menuOpen, setMenuOpen] = useState(false);
  const onMenuChange = useCallback((open: boolean) => setMenuOpen(open), []);
  const video = useRef<HTMLVideoElement>(null);

  useEffect(() => player.attach(video.current), [player]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => handleShortcut(event, player);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [player]);

  const playing = state.phase === 'ready' && !state.paused;
  const hidden = idle && playing && !menuOpen;

  return (
    <div className={`app${hidden ? ' hide-ui' : ''}${state.panelOpen ? ' with-panel' : ''}`} data-phase={state.phase}>
      <main className="stage">
        <video
          ref={video}
          className="video"
          playsInline
          preload="auto"
          hidden={state.phase === 'idle' || state.phase === 'error'}
          onClick={() => player.togglePlay()}
          onDoubleClick={() => player.toggleFullscreen()}
        />
        {state.phase === 'ready' && state.media?.probe.videoCodec === null && (
          <p className="audio-only">소리만 있는 파일입니다.</p>
        )}
        <Subtitles cues={state.cues} />
        <Loading state={state} />
        {state.phase === 'idle' && <Welcome state={state} player={player} />}
        {state.phase === 'error' && <ErrorPanel state={state} player={player} />}
        <ToastView state={state} player={player} />
        <Controls state={state} player={player} onMenuChange={onMenuChange} />
        {dragging && <div className="drop-overlay" aria-hidden="true">여기에 놓으면 재생합니다</div>}
      </main>
      {state.panelOpen && <Playlist state={state} player={player} />}
    </div>
  );
}
