import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Check } from 'lucide-react';

export interface CustomSelectOption {
  value: string;
  label: string;
}

interface CustomSelectProps {
  value: string;
  options: CustomSelectOption[];
  onChange: (value: string) => void;
  title?: string;
  className?: string;
  menuClassName?: string;
  openUpward?: boolean;
  prefixIcon?: React.ReactNode;
}

const MENU_MAX_HEIGHT = 240;
const VIEWPORT_MARGIN = 8;

/**
 * In-DOM portal dropdown replacement for native HTML <select> so menus paint cleanly,
 * auto-flip, clamp within the viewport, and never clip inside overflow-hidden Overlay panels.
 */
export const CustomSelect: React.FC<CustomSelectProps> = ({
  value,
  options,
  onChange,
  title,
  className = '',
  menuClassName = '',
  openUpward = false,
  prefixIcon,
}) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [menuStyle, setMenuStyle] = useState<React.CSSProperties>({});

  const updateMenuPosition = useCallback(() => {
    const trigger = buttonRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const desiredWidth = Math.min(260, Math.max(rect.width, 160));
    const estimatedHeight = Math.min(MENU_MAX_HEIGHT, options.length * 30 + 10);

    const spaceBelow = vh - rect.bottom - VIEWPORT_MARGIN;
    const spaceAbove = rect.top - VIEWPORT_MARGIN;
    const shouldFlipUp = openUpward || (spaceBelow < estimatedHeight && spaceAbove > spaceBelow);

    const clampedLeft = Math.max(
      VIEWPORT_MARGIN,
      Math.min(rect.left, vw - desiredWidth - VIEWPORT_MARGIN)
    );

    if (shouldFlipUp) {
      const availH = Math.max(100, Math.min(MENU_MAX_HEIGHT, spaceAbove - 4));
      setMenuStyle({
        position: 'fixed',
        left: clampedLeft,
        bottom: vh - rect.top + 4,
        minWidth: rect.width,
        maxWidth: Math.min(260, vw - VIEWPORT_MARGIN * 2),
        maxHeight: availH,
        zIndex: 9600,
      });
    } else {
      const availH = Math.max(100, Math.min(MENU_MAX_HEIGHT, spaceBelow - 4));
      setMenuStyle({
        position: 'fixed',
        left: clampedLeft,
        top: rect.bottom + 4,
        minWidth: rect.width,
        maxWidth: Math.min(260, vw - VIEWPORT_MARGIN * 2),
        maxHeight: availH,
        zIndex: 9600,
      });
    }
  }, [openUpward, options.length]);

  useLayoutEffect(() => {
    if (!open) return;
    updateMenuPosition();
  }, [open, updateMenuPosition]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (ev: MouseEvent) => {
      const target = ev.target as Node;
      if (
        rootRef.current &&
        !rootRef.current.contains(target) &&
        (!menuRef.current || !menuRef.current.contains(target))
      ) {
        setOpen(false);
      }
    };
    const handleKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.stopPropagation();
        setOpen(false);
      }
    };
    const handleReposition = () => updateMenuPosition();

    document.addEventListener('mousedown', handlePointerDown, true);
    document.addEventListener('keydown', handleKey, true);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown, true);
      document.removeEventListener('keydown', handleKey, true);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [open, updateMenuPosition]);

  const selected = options.find((opt) => opt.value === value) ?? options[0];
  const isFullWidth = /\bw-full\b/.test(className);

  const menuPortal =
    open && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={menuRef}
            data-custom-select-menu="true"
            style={menuStyle}
            className={`overflow-y-auto rounded-lg bg-obsidian-surface border border-obsidian-border shadow-2xl py-1 ${menuClassName}`}
          >
            {options.map((opt) => {
              const isSelected = opt.value === value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                  className={`w-full px-2.5 py-1.5 text-left text-xs flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-emerald-tint text-emerald-active font-medium'
                      : 'text-nordic-text hover:bg-obsidian-hover'
                  }`}
                >
                  <span className="truncate">{opt.label}</span>
                  {isSelected && <Check className="w-3.5 h-3.5 text-emerald-primary shrink-0" />}
                </button>
              );
            })}
          </div>,
          document.body
        )
      : null;

  return (
    <div
      ref={rootRef}
      className={`relative shrink-0 ${isFullWidth ? 'block w-full' : 'inline-block'}`}
    >
      <button
        ref={buttonRef}
        type="button"
        title={title}
        onClick={() => setOpen((prev) => !prev)}
        className={`flex items-center justify-between gap-1.5 bg-obsidian-card border border-obsidian-border hover:border-emerald-primary/50 rounded px-2.5 py-1 text-xs text-nordic-text focus:outline-none focus:border-emerald-primary cursor-pointer transition-colors ${className}`}
      >
        <span className="flex items-center gap-1.5 min-w-0 truncate">
          {prefixIcon}
          <span className="truncate">{selected?.label ?? value}</span>
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-nordic-muted shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {menuPortal}
    </div>
  );
};
