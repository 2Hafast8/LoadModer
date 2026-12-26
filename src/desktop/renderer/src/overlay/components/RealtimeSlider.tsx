import React, { useCallback, useEffect, useRef } from 'react';

export interface RealtimeSliderProps {
  min: number;
  max: number;
  step?: number;
  value: number;
  onChange: (value: number) => void;
  onCommit?: (value: number) => void;
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
  title?: string;
}

export function computeSliderValueFromRatio(
  ratio: number,
  min: number,
  max: number,
  step = 1,
): number {
  const safeStep = step > 0 && Number.isFinite(step) ? step : 1;
  const clampedRatio = Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 0));
  const span = max - min;
  if (span <= 0) return min;
  const raw = min + clampedRatio * span;
  const stepped = Math.round((raw - min) / safeStep) * safeStep + min;
  const clamped = Math.max(min, Math.min(max, stepped));
  // Avoid IEEE-754 trailing decimals like 1.1500000000000001
  const decimals = safeStep < 1 ? Math.min(4, String(safeStep).split('.')[1]?.length ?? 2) : 0;
  const factor = Math.pow(10, decimals);
  return Math.round(clamped * factor) / factor;
}

/**
 * Pointer-captured, rAF-coalesced realtime slider (same ultra-responsive feel as the Litematica layer scrubber)
 * engineered for zero-lag dragging inside frameless & OSR Electron overlay windows.
 */
export const RealtimeSlider: React.FC<RealtimeSliderProps> = ({
  min,
  max,
  step = 1,
  value,
  onChange,
  onCommit,
  disabled = false,
  className = 'w-full',
  ariaLabel,
  title,
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);
  const rafRef = useRef<number | null>(null);
  const pendingClientXRef = useRef<number | null>(null);
  const latestValueRef = useRef<number>(value);

  useEffect(() => {
    latestValueRef.current = value;
  }, [value]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  const computeFromClientX = useCallback(
    (clientX: number): number => {
      const el = trackRef.current;
      if (!el) return latestValueRef.current;
      const rect = el.getBoundingClientRect();
      const ratio = (clientX - rect.left) / Math.max(1, rect.width);
      return computeSliderValueFromRatio(ratio, min, max, step);
    },
    [max, min, step],
  );

  const scheduleFromClientX = useCallback(
    (clientX: number) => {
      pendingClientXRef.current = clientX;
      if (rafRef.current !== null) return;
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        if (pendingClientXRef.current === null) return;
        const nextVal = computeFromClientX(pendingClientXRef.current);
        pendingClientXRef.current = null;
        if (nextVal !== latestValueRef.current) {
          latestValueRef.current = nextVal;
          onChange(nextVal);
        }
      });
    },
    [computeFromClientX, onChange],
  );

  const safeSpan = Math.max(0.0001, max - min);
  const pct = Math.max(0, Math.min(100, ((value - min) / safeSpan) * 100));

  useEffect(() => {
    const el = trackRef.current;
    if (!el || disabled) return;
    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const dir = e.deltaY < 0 ? 1 : -1;
      const raw = latestValueRef.current + dir * step;
      const nextVal = computeSliderValueFromRatio((raw - min) / safeSpan, min, max, step);
      if (nextVal !== latestValueRef.current) {
        latestValueRef.current = nextVal;
        onChange(nextVal);
        onCommit?.(nextVal);
      }
    };
    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, [disabled, max, min, onChange, onCommit, safeSpan, step]);

  return (
    <div
      ref={trackRef}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={ariaLabel}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-disabled={disabled}
      title={title}
      onPointerDown={(e) => {
        if (disabled) return;
        e.preventDefault();
        draggingRef.current = true;
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {}
        const nextVal = computeFromClientX(e.clientX);
        latestValueRef.current = nextVal;
        onChange(nextVal);
      }}
      onPointerMove={(e) => {
        if (disabled || !draggingRef.current) return;
        scheduleFromClientX(e.clientX);
      }}
      onPointerUp={(e) => {
        if (!draggingRef.current) return;
        draggingRef.current = false;
        if (rafRef.current !== null) {
          cancelAnimationFrame(rafRef.current);
          rafRef.current = null;
        }
        const finalVal =
          pendingClientXRef.current !== null
            ? computeFromClientX(pendingClientXRef.current)
            : computeFromClientX(e.clientX);
        pendingClientXRef.current = null;
        if (finalVal !== latestValueRef.current) {
          latestValueRef.current = finalVal;
          onChange(finalVal);
        }
        onCommit?.(finalVal);
        try {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
        } catch {}
      }}
      onPointerCancel={() => {
        if (!draggingRef.current) return;
        draggingRef.current = false;
        if (rafRef.current !== null) {
          cancelAnimationFrame(rafRef.current);
          rafRef.current = null;
        }
        pendingClientXRef.current = null;
        onCommit?.(latestValueRef.current);
      }}
      onKeyDown={(e) => {
        if (disabled) return;
        let nextVal: number | null = null;
        if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
          nextVal = computeSliderValueFromRatio((value + step - min) / safeSpan, min, max, step);
        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
          nextVal = computeSliderValueFromRatio((value - step - min) / safeSpan, min, max, step);
        } else if (e.key === 'Home') {
          nextVal = min;
        } else if (e.key === 'End') {
          nextVal = max;
        }
        if (nextVal !== null) {
          e.preventDefault();
          latestValueRef.current = nextVal;
          onChange(nextVal);
          onCommit?.(nextVal);
        }
      }}
      className={`relative h-5 flex items-center select-none touch-none focus:outline-none group ${
        disabled ? 'opacity-45 cursor-not-allowed' : 'cursor-ew-resize'
      } ${className}`}
    >
      <div className="w-full h-1.5 rounded-full bg-obsidian-bg border border-obsidian-border overflow-hidden">
        <div
          className="h-full bg-emerald-primary"
          style={{ width: `${pct}%` }}
        />
      </div>
      <div
        className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-emerald-300 group-hover:scale-110 group-focus-visible:ring-2 group-focus-visible:ring-emerald-400 border-2 border-[#070B09] shadow pointer-events-none transition-transform duration-75"
        style={{ left: `${pct}%` }}
      />
    </div>
  );
};
