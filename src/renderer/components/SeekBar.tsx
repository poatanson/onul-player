import { useState, type CSSProperties, type MouseEvent } from 'react';
import { formatTime, spokenTime } from '../lib/format';

interface Props {
  time: number;
  duration: number;
  disabled: boolean;
  onSeek: (seconds: number) => void;
}

export function SeekBar({ time, duration, disabled, onSeek }: Props) {
  const [hover, setHover] = useState<number | null>(null);
  const usable = !disabled && duration > 0;
  const ratio = duration > 0 ? Math.min(1, time / duration) : 0;

  const onMove = (event: MouseEvent<HTMLDivElement>): void => {
    const box = event.currentTarget.getBoundingClientRect();
    setHover(Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)));
  };

  return (
    <div className="seek" onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
      <input
        type="range"
        className="range seek-range"
        aria-label="재생 위치"
        aria-valuetext={`${spokenTime(time)} / ${spokenTime(duration)}`}
        min={0}
        max={duration > 0 ? duration : 1}
        step="any"
        value={usable ? Math.min(time, duration) : 0}
        disabled={!usable}
        style={{ '--fill': `${ratio * 100}%` } as CSSProperties}
        onChange={(event) => onSeek(Number(event.currentTarget.value))}
      />
      {usable && hover !== null && (
        <span className="seek-tip" aria-hidden="true" style={{ left: `${hover * 100}%` }}>
          {formatTime(hover * duration)}
        </span>
      )}
    </div>
  );
}
