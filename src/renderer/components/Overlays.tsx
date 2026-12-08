import { useEffect, useRef } from 'react';
import type { PlayerController, PlayerState } from '../lib/controller';
import { Icon } from './Icon';
import { keepFocus } from './IconButton';

/** 위쪽에 놓으라고 지정한 자막인지(VTT의 line 설정, SRT의 {\an8}) */
function isTop(cue: VTTCue): boolean {
  if (typeof cue.line !== 'number') return false;
  return cue.snapToLines ? cue.line >= 0 && cue.line < 5 : cue.line < 50;
}

function CueBox({ cues, position }: { cues: readonly VTTCue[]; position: 'top' | 'bottom' }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // 브라우저의 VTT 해석기가 만든 안전한 노드(b/i/u 등)만 넣는다.
    box.current?.replaceChildren(
      ...cues.map((cue) => {
        const line = document.createElement('div');
        line.className = 'cue';
        line.append(cue.getCueAsHTML());
        return line;
      }),
    );
  }, [cues]);
  return <div ref={box} className={`cues ${position}`} data-testid={`cues-${position}`} />;
}

export function Subtitles({ cues }: { cues: readonly VTTCue[] }) {
  return (
    <div className="subtitles" data-testid="subtitles">
      <CueBox position="top" cues={cues.filter(isTop)} />
      <CueBox position="bottom" cues={cues.filter((cue) => !isTop(cue))} />
    </div>
  );
}

export function ErrorPanel({ state, player }: { state: PlayerState; player: PlayerController }) {
  if (!state.error) return null;
  const name = state.playlist.find((item) => item.id === state.currentId)?.name;
  return (
    <div className="error-panel" role="alert" data-testid="error" data-code={state.error.code}>
      <span className="error-icon"><Icon name="warning" size={32} /></span>
      <h1>{state.error.title}</h1>
      {name && <p className="error-file">{name}</p>}
      <p className="error-detail">{state.error.detail}</p>
      <div className="welcome-actions">
        <button type="button" className="button accent" onMouseDown={keepFocus} onClick={() => void player.openFiles()}>
          다른 파일 열기
        </button>
        {state.currentId !== null && (
          <button type="button" className="button" onMouseDown={keepFocus} onClick={() => state.currentId && void player.play(state.currentId)}>
            다시 시도
          </button>
        )}
        {player.hasNext() && (
          <button type="button" className="button" onMouseDown={keepFocus} onClick={() => player.next()}>
            다음 파일
          </button>
        )}
      </div>
    </div>
  );
}

export function Loading({ state }: { state: PlayerState }) {
  const analyzing = state.phase === 'loading' && state.analysis !== null;
  if (state.phase !== 'loading' && !(state.phase === 'ready' && state.waiting)) return null;
  return (
    <div className="loading" role="status">
      <span className="spinner" aria-hidden="true" />
      {analyzing && <span>녹화 파일을 분석하는 중… {Math.round((state.analysis ?? 0) * 100)}%</span>}
    </div>
  );
}

export function ToastView({ state, player }: { state: PlayerState; player: PlayerController }) {
  const { toast } = state;
  return (
    <div className="toast-area" role="status" aria-live="polite">
      {toast && (
        <div className="toast" key={toast.key} data-testid="toast">
          <span>{toast.text}</span>
          {toast.action && (
            <button
              type="button"
              className="text-button"
              onMouseDown={keepFocus}
              onClick={() => {
                toast.action?.run();
                player.dismissToast();
              }}
            >
              {toast.action.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
