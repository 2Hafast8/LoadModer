import React, { useEffect, useRef, useState } from 'react';
import { GripHorizontal, Maximize2, Minimize2, X } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext.js';

export type ResizeDirection = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

export interface ResizeCursorState {
  dir: ResizeDirection;
  clientX: number;
  clientY: number;
}

export interface OverlayWindowFrameProps {
  id: string;
  title: string;
  icon?: React.ReactNode;
  x: number;
  y: number;
  width: number;
  height: number;
  minWidth?: number;
  minHeight?: number;
  zIndex: number;
  maximized: boolean;
  isFocused: boolean;
  boundsRef: React.RefObject<HTMLDivElement | null>;
  onFocus: () => void;
  onMove: (x: number, y: number) => void;
  onResizeBounds: (x: number, y: number, width: number, height: number) => void;
  onToggleMaximize: () => void;
  onClose: () => void;
  onResizeCursorChange?: (cursor: ResizeCursorState | null) => void;
  children: React.ReactNode;
}

export const OverlayWindowFrame: React.FC<OverlayWindowFrameProps> = React.memo(({
  title,
  icon,
  x,
  y,
  width,
  height,
  minWidth = 360,
  minHeight = 230,
  zIndex,
  maximized,
  isFocused,
  boundsRef,
  onFocus,
  onMove,
  onResizeBounds,
  onToggleMaximize,
  onClose,
  onResizeCursorChange,
  children,
}) => {
  const { t } = useLanguage();
  const frameRef = useRef<HTMLElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const activeInteractionCleanupRef = useRef<(() => void) | null>(null);
  const [activeResizeDir, setActiveResizeDir] = useState<ResizeDirection | null>(null);
  const [hoveredResizeDir, setHoveredResizeDir] = useState<ResizeDirection | null>(null);

  useEffect(() => {
    return () => {
      activeInteractionCleanupRef.current?.();
      activeInteractionCleanupRef.current = null;
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
      onResizeCursorChange?.(null);
    };
  }, [onResizeCursorChange]);

  useEffect(() => {
    if (maximized) {
      setActiveResizeDir(null);
      setHoveredResizeDir(null);
      onResizeCursorChange?.(null);
    }
  }, [maximized, onResizeCursorChange]);

  const handleDragStart = (e: React.MouseEvent) => {
    if (e.button !== 0 || maximized) return;
    e.preventDefault();
    onFocus();

    const el = frameRef.current;
    const initialBounds = boundsRef.current?.getBoundingClientRect();
    if (!el || !initialBounds) return;

    activeInteractionCleanupRef.current?.();

    const startMouseX = e.clientX;
    const startMouseY = e.clientY;
    const startX = x;
    const startY = y;
    const maxX = Math.max(0, initialBounds.width - width);
    const maxY = Math.max(0, initialBounds.height - height);

    let pendingX = startX;
    let pendingY = startY;
    let moved = false;

    el.style.willChange = 'transform';

    const applyTransform = () => {
      rafRef.current = null;
      const dx = pendingX - startX;
      const dy = pendingY - startY;
      el.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
    };

    const handleMouseMove = (moveEv: MouseEvent) => {
      const dx = moveEv.clientX - startMouseX;
      const dy = moveEv.clientY - startMouseY;
      const nextX = Math.max(0, Math.min(maxX, Math.round(startX + dx)));
      const nextY = Math.max(0, Math.min(maxY, Math.round(startY + dy)));
      if (nextX === pendingX && nextY === pendingY) return;
      pendingX = nextX;
      pendingY = nextY;
      moved = true;
      if (rafRef.current === null) {
        rafRef.current = requestAnimationFrame(applyTransform);
      }
    };

    const cleanup = () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      window.removeEventListener('blur', handleMouseUp);
      if (activeInteractionCleanupRef.current === cleanup) {
        activeInteractionCleanupRef.current = null;
      }
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      el.style.transform = '';
      el.style.willChange = '';
    };

    const handleMouseUp = () => {
      cleanup();
      if (moved) {
        el.style.left = `${pendingX}px`;
        el.style.top = `${pendingY}px`;
        onMove(pendingX, pendingY);
      }
    };

    activeInteractionCleanupRef.current = cleanup;
    window.addEventListener('mousemove', handleMouseMove, { passive: true });
    window.addEventListener('mouseup', handleMouseUp);
    window.addEventListener('blur', handleMouseUp);
  };

  const handleResizeStart = (dir: ResizeDirection) => (e: React.MouseEvent) => {
    if (e.button !== 0 || maximized) return;
    e.preventDefault();
    e.stopPropagation();
    onFocus();

    const el = frameRef.current;
    const initialBounds = boundsRef.current?.getBoundingClientRect();
    if (!el || !initialBounds) return;

    activeInteractionCleanupRef.current?.();

    const boundsW = Math.floor(initialBounds.width);
    const boundsH = Math.floor(initialBounds.height);
    const startMouseX = e.clientX;
    const startMouseY = e.clientY;
    const startX = x;
    const startY = y;
    const startW = width;
    const startH = height;
    const rightEdge = startX + startW;
    const bottomEdge = startY + startH;

    let pendingX = startX;
    let pendingY = startY;
    let pendingW = startW;
    let pendingH = startH;
    let resized = false;

    setActiveResizeDir(dir);
    onResizeCursorChange?.({ dir, clientX: e.clientX, clientY: e.clientY });
    el.style.willChange = 'left, top, width, height';

    const applyRect = () => {
      rafRef.current = null;
      el.style.left = `${pendingX}px`;
      el.style.top = `${pendingY}px`;
      el.style.width = `${pendingW}px`;
      el.style.height = `${pendingH}px`;
    };

    const handleMouseMove = (moveEv: MouseEvent) => {
      const dx = moveEv.clientX - startMouseX;
      const dy = moveEv.clientY - startMouseY;

      let nextX = startX;
      let nextY = startY;
      let nextW = startW;
      let nextH = startH;

      if (dir.includes('e')) {
        const maxW = Math.max(minWidth, boundsW - startX);
        nextW = Math.max(minWidth, Math.min(maxW, Math.round(startW + dx)));
      }
      if (dir.includes('w')) {
        const minX = 0;
        const maxX = Math.max(0, rightEdge - minWidth);
        nextX = Math.max(minX, Math.min(maxX, Math.round(startX + dx)));
        nextW = Math.max(minWidth, rightEdge - nextX);
      }
      if (dir.includes('s')) {
        const maxH = Math.max(minHeight, boundsH - startY);
        nextH = Math.max(minHeight, Math.min(maxH, Math.round(startH + dy)));
      }
      if (dir.includes('n')) {
        const minY = 0;
        const maxY = Math.max(0, bottomEdge - minHeight);
        nextY = Math.max(minY, Math.min(maxY, Math.round(startY + dy)));
        nextH = Math.max(minHeight, bottomEdge - nextY);
      }

      onResizeCursorChange?.({ dir, clientX: moveEv.clientX, clientY: moveEv.clientY });

      if (
        nextX === pendingX &&
        nextY === pendingY &&
        nextW === pendingW &&
        nextH === pendingH
      ) {
        return;
      }

      pendingX = nextX;
      pendingY = nextY;
      pendingW = nextW;
      pendingH = nextH;
      resized = true;
      if (rafRef.current === null) {
        rafRef.current = requestAnimationFrame(applyRect);
      }
    };

    const cleanup = () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      window.removeEventListener('blur', handleMouseUp);
      if (activeInteractionCleanupRef.current === cleanup) {
        activeInteractionCleanupRef.current = null;
      }
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      el.style.willChange = '';
      setActiveResizeDir(null);
      setHoveredResizeDir(null);
      onResizeCursorChange?.(null);
    };

    const handleMouseUp = () => {
      cleanup();
      if (resized) {
        el.style.left = `${pendingX}px`;
        el.style.top = `${pendingY}px`;
        el.style.width = `${pendingW}px`;
        el.style.height = `${pendingH}px`;
        onResizeBounds(pendingX, pendingY, pendingW, pendingH);
      }
    };

    activeInteractionCleanupRef.current = cleanup;
    window.addEventListener('mousemove', handleMouseMove, { passive: true });
    window.addEventListener('mouseup', handleMouseUp);
    window.addEventListener('blur', handleMouseUp);
  };

  const makeHandleHoverProps = (dir: ResizeDirection) => ({
    onMouseEnter: (e: React.MouseEvent) => {
      if (activeResizeDir) return;
      setHoveredResizeDir(dir);
      onResizeCursorChange?.({ dir, clientX: e.clientX, clientY: e.clientY });
    },
    onMouseMove: (e: React.MouseEvent) => {
      if (activeResizeDir) return;
      onResizeCursorChange?.({ dir, clientX: e.clientX, clientY: e.clientY });
    },
    onMouseLeave: () => {
      if (activeResizeDir) return;
      setHoveredResizeDir(null);
      onResizeCursorChange?.(null);
    },
  });

  const highlightedDir = activeResizeDir ?? hoveredResizeDir;

  const frameStyle: React.CSSProperties = maximized
    ? {
        position: 'absolute',
        left: 0,
        top: 0,
        width: '100%',
        height: '100%',
        zIndex,
      }
    : {
        position: 'absolute',
        left: x,
        top: y,
        width,
        height,
        zIndex,
      };

  return (
    <section
      ref={frameRef}
      style={frameStyle}
      onMouseDown={() => {
        onFocus();
      }}
      className={`flex flex-col rounded-xl bg-obsidian-bg/45 backdrop-blur-md shadow-2xl overflow-hidden border transition-colors ${
        activeResizeDir
          ? 'border-emerald-primary ring-1 ring-emerald-primary/40'
          : isFocused
          ? 'border-emerald-primary/55'
          : 'border-obsidian-border/90'
      }`}
    >
      <div
        onMouseDown={handleDragStart}
        onDoubleClick={onToggleMaximize}
        className={`h-9 px-3 bg-obsidian-surface/45 border-b border-obsidian-border/80 flex items-center justify-between gap-2 shrink-0 select-none ${
          maximized ? 'cursor-default' : 'cursor-grab active:cursor-grabbing'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <GripHorizontal className="w-3.5 h-3.5 text-nordic-faint shrink-0" />
          {icon && <span className="text-emerald-400 shrink-0">{icon}</span>}
          <span className="text-xs font-bold text-nordic-text truncate">{title}</span>
        </div>

        <div
          className="flex items-center gap-1 shrink-0"
          onMouseDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={onToggleMaximize}
            className="w-6 h-6 rounded flex items-center justify-center text-nordic-muted hover:text-nordic-text hover:bg-obsidian-hover transition-colors cursor-pointer"
            title={maximized ? t.overlay.frameRestoreFloating : t.overlay.frameMaximizeWorkspace}
          >
            {maximized ? <Minimize2 className="w-3 h-3" /> : <Maximize2 className="w-3 h-3" />}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="w-6 h-6 rounded flex items-center justify-center text-nordic-muted hover:text-white hover:bg-status-danger transition-colors cursor-pointer"
            title={t.overlay.frameClosePanel}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-hidden relative select-text panel-cq overlay-glass-body">{children}</div>

      {!maximized && (
        <>
          <div
            onMouseDown={handleResizeStart('n')}
            {...makeHandleHoverProps('n')}
            title={t.overlay.frameResizeN}
            className={`absolute left-3.5 right-3.5 top-0 h-1.5 cursor-ns-resize z-30 transition-colors ${
              highlightedDir === 'n' ? 'bg-emerald-primary/80' : 'hover:bg-emerald-primary/45'
            }`}
          />
          <div
            onMouseDown={handleResizeStart('s')}
            {...makeHandleHoverProps('s')}
            title={t.overlay.frameResizeS}
            className={`absolute left-3.5 right-3.5 bottom-0 h-1.5 cursor-ns-resize z-30 transition-colors ${
              highlightedDir === 's' ? 'bg-emerald-primary/80' : 'hover:bg-emerald-primary/45'
            }`}
          />
          <div
            onMouseDown={handleResizeStart('w')}
            {...makeHandleHoverProps('w')}
            title={t.overlay.frameResizeW}
            className={`absolute top-9 bottom-3.5 left-0 w-1.5 cursor-ew-resize z-30 transition-colors ${
              highlightedDir === 'w' ? 'bg-emerald-primary/80' : 'hover:bg-emerald-primary/45'
            }`}
          />
          <div
            onMouseDown={handleResizeStart('e')}
            {...makeHandleHoverProps('e')}
            title={t.overlay.frameResizeE}
            className={`absolute top-9 bottom-3.5 right-0 w-1 cursor-ew-resize z-30 transition-colors ${
              highlightedDir === 'e' ? 'bg-emerald-primary/80' : 'hover:bg-emerald-primary/45'
            }`}
          />

          <div
            onMouseDown={handleResizeStart('nw')}
            {...makeHandleHoverProps('nw')}
            title={t.overlay.frameResizeNW}
            className="absolute left-0 top-0 w-3.5 h-3.5 cursor-nwse-resize z-40 flex items-start justify-start p-0.5"
          >
            <span
              className={`w-2 h-2 border-l-2 border-t-2 rounded-tl-[2px] transition-colors ${
                highlightedDir === 'nw' ? 'border-emerald-primary' : 'border-transparent hover:border-emerald-primary/80'
              }`}
            />
          </div>
          <div
            onMouseDown={handleResizeStart('ne')}
            {...makeHandleHoverProps('ne')}
            title={t.overlay.frameResizeNE}
            className="absolute right-0 top-0 w-3.5 h-3.5 cursor-nesw-resize z-40 flex items-start justify-end p-0.5"
          >
            <span
              className={`w-2 h-2 border-r-2 border-t-2 rounded-tr-[2px] transition-colors ${
                highlightedDir === 'ne' ? 'border-emerald-primary' : 'border-transparent hover:border-emerald-primary/80'
              }`}
            />
          </div>
          <div
            onMouseDown={handleResizeStart('sw')}
            {...makeHandleHoverProps('sw')}
            title={t.overlay.frameResizeSW}
            className="absolute left-0 bottom-0 w-3.5 h-3.5 cursor-nesw-resize z-40 flex items-end justify-start p-0.5"
          >
            <span
              className={`w-2 h-2 border-l-2 border-b-2 rounded-bl-[2px] transition-colors ${
                highlightedDir === 'sw' ? 'border-emerald-primary' : 'border-nordic-muted/55'
              }`}
            />
          </div>
          <div
            onMouseDown={handleResizeStart('se')}
            {...makeHandleHoverProps('se')}
            title={t.overlay.frameResizeSE}
            className="absolute right-0 bottom-0 w-4 h-4 cursor-nwse-resize z-40 flex items-end justify-end p-0.5"
          >
            <span
              className={`w-2.5 h-2.5 border-r-2 border-b-2 rounded-br-[2px] transition-colors ${
                highlightedDir === 'se' ? 'border-emerald-primary' : 'border-nordic-muted/70'
              }`}
            />
          </div>
        </>
      )}
    </section>
  );
});
