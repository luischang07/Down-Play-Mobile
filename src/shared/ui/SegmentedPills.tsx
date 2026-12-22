import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

export interface SegmentedPillOption<T extends string> {
  value: T;
  label: React.ReactNode;
  icon?: React.ReactNode;
  badge?: React.ReactNode;
  disabled?: boolean;
  title?: string;
}

interface SegmentedPillsProps<T extends string> {
  value: T;
  options: readonly SegmentedPillOption<T>[];
  onChange: (value: T) => void;
  className?: string;
  buttonClassName?: string;
  activeTextClassName?: string;
  inactiveTextClassName?: string;
  pillClassName?: string;
  wrap?: boolean;
  ariaLabel?: string;
}

interface PillRect {
  left: number;
  right: number;
  top: number;
  height: number;
}

export function SegmentedPills<T extends string>({
  value,
  options,
  onChange,
  className = '',
  buttonClassName = 'px-2.5 py-1.5',
  activeTextClassName = 'text-white',
  inactiveTextClassName = 'text-slate-400 hover:text-white',
  pillClassName = 'bg-rose-500',
  ariaLabel,
}: SegmentedPillsProps<T>) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const pillRef = useRef<HTMLSpanElement | null>(null);
  const btnRefs = useRef<Map<T, HTMLButtonElement>>(new Map());
  const prevRectRef = useRef<PillRect | null>(null);
  const animRef = useRef<Animation | null>(null);
  const valueRef = useRef<T>(value);
  valueRef.current = value;
  const lastTrackWidthRef = useRef<number>(0);
  const lastTrackHeightRef = useRef<number>(0);

  const [hasRect, setHasRect] = useState(false);
  const [fade, setFade] = useState<{ left: boolean; right: boolean }>({
    left: false,
    right: false,
  });

  const updateFade = useCallback(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    const left = scroller.scrollLeft > 4;
    const right = scroller.scrollLeft + scroller.clientWidth < scroller.scrollWidth - 4;
    setFade((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
  }, []);

  const applyPillStyles = (el: HTMLSpanElement, r: PillRect) => {
    el.style.left = `${r.left}px`;
    el.style.right = `${r.right}px`;
    el.style.top = `${r.top}px`;
    el.style.height = `${r.height}px`;
    el.style.opacity = '1';
  };

  const measure = useCallback((animate: boolean) => {
    const track = trackRef.current;
    const btn = btnRefs.current.get(valueRef.current);
    const pillEl = pillRef.current;
    if (!track || !btn) return;

    const trackWidth = Math.max(track.clientWidth, track.scrollWidth);
    lastTrackWidthRef.current = trackWidth;
    lastTrackHeightRef.current = track.clientHeight;
    const left = btn.offsetLeft;
    const right = Math.max(0, trackWidth - (btn.offsetLeft + btn.offsetWidth));
    const next: PillRect = {
      left,
      right,
      top: btn.offsetTop,
      height: btn.offsetHeight,
    };

    let prev = prevRectRef.current;
    if (pillEl && animRef.current) {
      // Capture live interpolated position so rapid taps interrupt smoothly
      const trackRect = track.getBoundingClientRect();
      const liveRect = pillEl.getBoundingClientRect();
      if (trackRect.width > 0 && liveRect.width > 0) {
        prev = {
          left: liveRect.left - trackRect.left,
          right: Math.max(0, trackRect.right - liveRect.right),
          top: liveRect.top - trackRect.top,
          height: liveRect.height,
        };
      }
      animRef.current.cancel();
      animRef.current = null;
    }

    if (pillEl) {
      applyPillStyles(pillEl, next);
      if (
        animate &&
        prev &&
        typeof pillEl.animate === 'function' &&
        (Math.abs(prev.left - next.left) > 0.5 ||
          Math.abs(prev.right - next.right) > 0.5 ||
          Math.abs(prev.top - next.top) > 0.5)
      ) {
        const sameRow = Math.abs(prev.top - next.top) <= 4;
        const keyframes: Keyframe[] = !sameRow
          ? [
              {
                left: `${prev.left}px`,
                right: `${prev.right}px`,
                top: `${prev.top}px`,
                height: `${prev.height}px`,
              },
              {
                left: `${next.left}px`,
                right: `${next.right}px`,
                top: `${next.top}px`,
                height: `${next.height}px`,
              },
            ]
          : next.left > prev.left
            ? [
                {
                  left: `${prev.left}px`,
                  right: `${prev.right}px`,
                  top: `${prev.top}px`,
                  height: `${prev.height}px`,
                },
                {
                  left: `${prev.left + (next.left - prev.left) * 0.16}px`,
                  right: `${next.right}px`,
                  top: `${next.top}px`,
                  height: `${next.height}px`,
                  offset: 0.42,
                },
                {
                  left: `${next.left}px`,
                  right: `${next.right}px`,
                  top: `${next.top}px`,
                  height: `${next.height}px`,
                },
              ]
            : [
                {
                  left: `${prev.left}px`,
                  right: `${prev.right}px`,
                  top: `${prev.top}px`,
                  height: `${prev.height}px`,
                },
                {
                  left: `${next.left}px`,
                  right: `${prev.right + (next.right - prev.right) * 0.16}px`,
                  top: `${next.top}px`,
                  height: `${next.height}px`,
                  offset: 0.42,
                },
                {
                  left: `${next.left}px`,
                  right: `${next.right}px`,
                  top: `${next.top}px`,
                  height: `${next.height}px`,
                },
              ];

        const anim = pillEl.animate(keyframes, {
          duration: sameRow ? 290 : 210,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        });
        animRef.current = anim;
        anim.onfinish = () => {
          if (animRef.current === anim) animRef.current = null;
        };
      }
    }

    prevRectRef.current = next;
    if (!hasRect) setHasRect(true);
  }, [hasRect]);

  useLayoutEffect(() => {
    measure(prevRectRef.current !== null);
    updateFade();
    const btn = btnRefs.current.get(value);
    if (btn && scrollRef.current && scrollRef.current.scrollWidth > scrollRef.current.clientWidth + 2) {
      btn.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
    }
  }, [value, options.length, measure, updateFade]);

  useLayoutEffect(() => {
    const scroller = scrollRef.current;
    const track = trackRef.current;
    if (!scroller) return;
    updateFade();
    const ro = new ResizeObserver(() => {
      updateFade();
      if (track) {
        const w = Math.max(track.clientWidth, track.scrollWidth);
        if (
          Math.abs(w - lastTrackWidthRef.current) > 0.5 ||
          Math.abs(track.clientHeight - lastTrackHeightRef.current) > 0.5
        ) {
          measure(false);
        }
      }
    });
    ro.observe(scroller);
    if (track) ro.observe(track);
    return () => ro.disconnect();
  }, [measure, updateFade]);

  // Wider, unmistakable fade mask when more options are off-screen
  const maskImage =
    fade.left && fade.right
      ? 'linear-gradient(to right, transparent 0px, rgba(0,0,0,0.35) 18px, black 48px, black calc(100% - 48px), rgba(0,0,0,0.35) calc(100% - 18px), transparent 100%)'
      : fade.right
        ? 'linear-gradient(to right, black 0px, black calc(100% - 52px), rgba(0,0,0,0.3) calc(100% - 18px), transparent 100%)'
        : fade.left
          ? 'linear-gradient(to right, transparent 0px, rgba(0,0,0,0.3) 18px, black 52px, black 100%)'
          : undefined;

  const isOverflowing = fade.left || fade.right;

  return (
    <div
      data-horizontal-scroll="true"
      onTouchStart={(e) => {
        if (isOverflowing) e.stopPropagation();
      }}
      onTouchMove={(e) => {
        if (isOverflowing) e.stopPropagation();
      }}
      className={`relative max-w-full bg-white/[0.04] border border-white/[0.08] rounded-xl overflow-hidden ${className}`.trim()}
    >
      <div
        ref={scrollRef}
        onScroll={updateFade}
        style={
          maskImage
            ? {
                WebkitMaskImage: maskImage,
                maskImage,
                touchAction: 'pan-x',
              }
            : { touchAction: 'pan-x' }
        }
        className="overflow-x-auto no-scrollbar p-1"
      >
        <div
          ref={trackRef}
          role="tablist"
          aria-label={ariaLabel}
          className="relative inline-flex flex-nowrap items-center justify-center gap-1 min-w-full"
        >
          <span
            ref={pillRef}
            aria-hidden="true"
            className={`segmented-glide-pill absolute rounded-[7px] pointer-events-none ${pillClassName}`.trim()}
            style={{
              opacity: hasRect ? 1 : 0,
              willChange: 'left, right',
            }}
          />

          {options.map((opt) => {
            const active = opt.value === value;
            return (
              <button
                key={opt.value}
                ref={(el) => {
                  if (el) btnRefs.current.set(opt.value, el);
                  else btnRefs.current.delete(opt.value);
                }}
                type="button"
                role="tab"
                aria-selected={active}
                disabled={opt.disabled}
                title={opt.title}
                onClick={() => !opt.disabled && onChange(opt.value)}
                className={`relative z-10 flex-shrink-0 rounded-[7px] text-xs font-medium flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors duration-150 disabled:opacity-40 disabled:pointer-events-none ${buttonClassName} ${
                  active ? `dark-surface ${activeTextClassName}` : inactiveTextClassName
                }`.trim()}
              >
                {opt.icon}
                <span>{opt.label}</span>
                {opt.badge}
              </button>
            );
          })}
        </div>
      </div>

      {/* Visible directional scroll fade indicators */}
      {fade.left && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 w-9 flex items-center justify-start pl-0.5 z-20"
          style={{
            background: 'linear-gradient(to right, var(--bg-card) 15%, transparent 100%)',
          }}
        >
          <ChevronLeft className="w-3.5 h-3.5 text-[var(--text-secondary)] opacity-80" />
        </div>
      )}
      {fade.right && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 w-9 flex items-center justify-end pr-0.5 z-20"
          style={{
            background: 'linear-gradient(to left, var(--bg-card) 15%, transparent 100%)',
          }}
        >
          <ChevronRight className="w-3.5 h-3.5 text-[var(--text-secondary)] opacity-80" />
        </div>
      )}
    </div>
  );
}
