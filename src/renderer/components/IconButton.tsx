import type { MouseEvent, ReactNode } from 'react';
import { Icon, type IconName } from './Icon';

interface Props {
  icon?: IconName;
  children?: ReactNode;
  label: string;
  shortcut?: string;
  onClick: () => void;
  disabled?: boolean;
  pressed?: boolean;
  className?: string;
  size?: number;
}

/** 마우스로 누른 버튼이 초점을 가져가면 Space가 재생 대신 그 버튼을 누르게 되므로 막는다. */
export const keepFocus = (event: MouseEvent): void => event.preventDefault();

export function IconButton({ icon, children, label, shortcut, onClick, disabled, pressed, className, size }: Props) {
  return (
    <button
      type="button"
      className={`icon-button${className ? ` ${className}` : ''}`}
      aria-label={label}
      aria-keyshortcuts={shortcut}
      aria-pressed={pressed}
      title={shortcut ? `${label} (${shortcut})` : label}
      disabled={disabled}
      onMouseDown={keepFocus}
      onClick={onClick}
    >
      {icon ? <Icon name={icon} size={size} /> : children}
    </button>
  );
}
