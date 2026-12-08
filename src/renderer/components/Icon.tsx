const PATHS = {
  play: 'M7 4.5v15l12.5-7.5z',
  pause: 'M6.5 5h4v14h-4zM13.5 5h4v14h-4z',
  stop: 'M6 6h12v12H6z',
  previous: 'M6 5h2.5v14H6zM19 5v14L9 12z',
  next: 'M15.5 5H18v14h-2.5zM5 5v14l10-7z',
  volume: 'M4 9v6h4l5 4.5v-15L8 9zM16 8.2a5 5 0 0 1 0 7.6l1.2 1.5a7 7 0 0 0 0-10.6zM16 4v2a8 8 0 0 1 0 12v2a10 10 0 0 0 0-16z',
  volumeLow: 'M4 9v6h4l5 4.5v-15L8 9zM16 8.2a5 5 0 0 1 0 7.6l1.2 1.5a7 7 0 0 0 0-10.6z',
  muted: 'M4 9v6h4l5 4.5v-15L8 9zM15.5 9.4l1.4-1.4 2.1 2.1 2.1-2.1 1.4 1.4-2.1 2.1 2.1 2.1-1.4 1.4-2.1-2.1-2.1 2.1-1.4-1.4 2.1-2.1z',
  subtitles: 'M3 5h18v14H3zm2 2v10h14V7zm2 3h4v1.8H7zm6 0h4v1.8h-4zM7 13.2h6V15H7zm8 0h2V15h-2z',
  pip: 'M3 5h18v14H3zm2 2v10h14V7zm6 4h7v5h-7z',
  pin: 'M9 3h6v2l-1 1v5l3 3v2h-4v5l-1 1-1-1v-5H7v-2l3-3V6L9 5z',
  fullscreen: 'M4 4h6v2H6v4H4zm10 0h6v6h-2V6h-4zM4 14h2v4h4v2H4zm14 0h2v6h-6v-2h4z',
  fullscreenExit: 'M8 4h2v6H4V8h4zm6 0h2v4h4v2h-6zM4 14h6v6H8v-4H4zm10 0h6v2h-4v4h-2z',
  list: 'M4 6h11v2H4zm0 5h11v2H4zm0 5h7v2H4zm13-5 5 3.5-5 3.5z',
  folder: 'M3 5h7l2 2h9v12H3zm2 4v8h14V9z',
  file: 'M6 3h8l5 5v13H6zm2 2v14h9V9h-4V5zm2.5 6 4.5 2.8-4.5 2.8z',
  close: 'm6.4 5 5.6 5.6L17.6 5 19 6.4 13.4 12l5.6 5.6-1.4 1.4-5.6-5.6L6.4 19 5 17.6l5.6-5.6L5 6.4z',
  warning: 'M12 3 1.5 21h21zm0 4 7 12H5zm-1 4v4h2v-4zm0 5v2h2v-2z',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" fillRule="evenodd" aria-hidden="true" focusable="false">
      <path d={PATHS[name]} />
    </svg>
  );
}
