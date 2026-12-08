import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { keepFocus } from './IconButton';

export interface MenuItem {
  key: string;
  label: string;
  /** 선택 상태를 표시하는 항목이면 boolean, 단순 실행 항목이면 null */
  checked: boolean | null;
  run: () => void;
}

interface Props {
  label: string;
  children: ReactNode;
  items: MenuItem[];
  disabled?: boolean;
  active?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export function Menu({ label, children, items, disabled, active, onOpenChange }: Props) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const id = useId();

  const change = (next: boolean): void => {
    setOpen(next);
    onOpenChange?.(next);
  };

  useEffect(() => {
    if (!open) return undefined;
    const selected = list.current?.querySelector<HTMLElement>('[aria-checked="true"]') ?? list.current?.querySelector<HTMLElement>('button');
    selected?.focus();
    const outside = (event: PointerEvent): void => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) {
        setOpen(false);
        onOpenChange?.(false);
      }
    };
    window.addEventListener('pointerdown', outside, true);
    return () => window.removeEventListener('pointerdown', outside, true);
  }, [open, onOpenChange]);

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!open) return;
    const buttons = Array.from(list.current?.querySelectorAll<HTMLElement>('button') ?? []);
    const index = buttons.findIndex((element) => element === document.activeElement);
    const move = (to: number): void => buttons[(to + buttons.length) % buttons.length]?.focus();
    switch (event.key) {
      case 'ArrowDown': move(index + 1); break;
      case 'ArrowUp': move(index - 1); break;
      case 'Home': move(0); break;
      case 'End': move(-1); break;
      case 'Escape':
        change(false);
        button.current?.focus();
        break;
      case 'Tab':
        change(false);
        return;
      case 'ArrowLeft':
      case 'ArrowRight':
        break;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <div className="menu" ref={root} onKeyDown={onKeyDown}>
      <button
        ref={button}
        type="button"
        className={`icon-button${active ? ' active' : ''}`}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        title={label}
        disabled={disabled}
        onMouseDown={keepFocus}
        onClick={() => change(!open)}
      >
        {children}
      </button>
      {open && (
        <div className="menu-list" id={id} role="menu" aria-label={label} ref={list}>
          {items.map((item) => (
            <button
              key={item.key}
              type="button"
              className="menu-item"
              role={item.checked === null ? 'menuitem' : 'menuitemradio'}
              aria-checked={item.checked === null ? undefined : item.checked}
              tabIndex={-1}
              onMouseDown={keepFocus}
              onClick={() => {
                change(false);
                button.current?.blur();
                item.run();
              }}
            >
              <span className="menu-check" aria-hidden="true">{item.checked ? '●' : ''}</span>
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
