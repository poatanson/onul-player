import type { CSSProperties } from 'react';
import { RATES, type PlayerController, type PlayerState } from '../lib/controller';
import { formatTime } from '../lib/format';
import { Icon } from './Icon';
import { IconButton } from './IconButton';
import { Menu, type MenuItem } from './Menu';
import { SeekBar } from './SeekBar';

interface Props {
  state: PlayerState;
  player: PlayerController;
  onMenuChange: (open: boolean) => void;
}

const rateLabel = (rate: number): string => `${rate}×`;

export function Controls({ state, player, onMenuChange }: Props) {
  const ready = state.phase === 'ready';
  const silent = state.muted || state.volume === 0;
  const volume = state.muted ? 0 : state.volume;

  const subtitleItems: MenuItem[] = [
    { key: 'off', label: '자막 끄기', checked: state.subtitleId === null, run: () => void player.selectSubtitle(null) },
    ...state.subtitles.map((subtitle) => ({
      key: subtitle.id,
      label: subtitle.label,
      checked: state.subtitleId === subtitle.id,
      run: () => void player.selectSubtitle(subtitle.id),
    })),
    { key: 'open', label: '자막 파일 열기…', checked: null, run: () => void player.openSubtitle() },
  ];

  return (
    <div className="controls" role="group" aria-label="재생 조작">
      <SeekBar time={state.time} duration={state.duration} disabled={!ready} onSeek={(t) => player.seekTo(t)} />
      <div className="controls-row">
        <IconButton icon="previous" label="이전 파일" disabled={!player.hasPrevious()} onClick={() => player.previous()} />
        <IconButton
          className="primary"
          icon={state.paused ? 'play' : 'pause'}
          size={24}
          label={state.paused ? '재생' : '일시정지'}
          shortcut="Space"
          disabled={!ready}
          onClick={() => player.togglePlay()}
        />
        <IconButton className="stop" icon="stop" label="정지" disabled={!ready} onClick={() => player.stop()} />
        <IconButton icon="next" label="다음 파일" disabled={!player.hasNext()} onClick={() => player.next()} />
        <div className="volume">
          <IconButton
            icon={silent ? 'muted' : state.volume < 0.5 ? 'volumeLow' : 'volume'}
            label={state.muted ? '음소거 해제' : '음소거'}
            shortcut="M"
            pressed={state.muted}
            onClick={() => player.toggleMute()}
          />
          <input
            type="range"
            className="range volume-range"
            aria-label="볼륨"
            aria-valuetext={`${Math.round(volume * 100)}%`}
            min={0}
            max={1}
            step={0.01}
            value={volume}
            style={{ '--fill': `${volume * 100}%` } as CSSProperties}
            onChange={(event) => player.setVolume(Number(event.currentTarget.value))}
          />
        </div>
        <span className="time" data-testid="time">
          {formatTime(state.time)} <span className="time-total">/ {formatTime(ready ? state.duration : Number.NaN)}</span>
        </span>
        <span className="spacer" />
        <Menu
          label={`재생 속도 ${rateLabel(state.rate)}`}
          active={state.rate !== 1}
          onOpenChange={onMenuChange}
          items={RATES.map((rate) => ({
            key: String(rate),
            label: rate === 1 ? '1× (보통)' : rateLabel(rate),
            checked: rate === state.rate,
            run: () => player.setRate(rate),
          }))}
        >
          <span className="rate">{rateLabel(state.rate)}</span>
        </Menu>
        <Menu label="자막" items={subtitleItems} disabled={!ready} active={state.subtitleId !== null} onOpenChange={onMenuChange}>
          <Icon name="subtitles" />
        </Menu>
        <IconButton icon="pip" label="PIP(화면 속 화면)" pressed={state.pip} disabled={!ready} onClick={() => void player.togglePip()} />
        <IconButton icon="pin" label="항상 위" pressed={state.alwaysOnTop} onClick={() => player.toggleAlwaysOnTop()} />
        <IconButton className="open" icon="file" label="파일 열기" shortcut="Ctrl+O" onClick={() => void player.openFiles()} />
        <IconButton icon="list" label="재생목록" pressed={state.panelOpen} onClick={() => player.togglePanel()} />
        <IconButton
          icon={state.fullscreen ? 'fullscreenExit' : 'fullscreen'}
          label={state.fullscreen ? '전체화면 끝내기' : '전체화면'}
          shortcut="F"
          pressed={state.fullscreen}
          onClick={() => player.toggleFullscreen()}
        />
      </div>
    </div>
  );
}
