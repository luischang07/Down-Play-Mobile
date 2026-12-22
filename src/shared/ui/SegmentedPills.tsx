import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { prefersReducedMotionNow } from '../hooks/usePrefersReducedMotion';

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
  width: number;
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
    el.style.width = `${r.width}px`;
    el.style.height = `${r.height}px`;
    el.style.transform = `translate3d(${r.left}px, ${r.top}px, 0) scale(1, 1)`;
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
    const next: PillRect = {
      left: btn.offsetLeft,
      width: Math.max(1, btn.offsetWidth),
      top: btn.offsetTop,
      height: Math.max(1, btn.offsetHeight),
    };

    let prev = prevRectRef.current;
    if (pillEl && animRef.current) {
      // Capture live interpolated position so rapid taps interrupt smoothly
      const trackRect = track.getBoundingClientRect();
      const liveRect = pillEl.getBoundingClientRect();
      if (trackRect.width > 0 && liveRect.width > 0) {
        prev = {
          left: liveRect.left - trackRect.left,
          width: Math.max(1, liveRect.width),
          top: liveRect.top - trackRect.top,
          height: Math.max(1, liveRect.height),
        };
      }
      animRef.current.cancel();
      animRef.current = null;
    }

    if (pillEl) {
      applyPillStyles(pillEl, next);
      const reducedMotion = prefersReducedMotionNow();
      if (
        animate &&
        !reducedMotion &&
        prev &&
        typeof pillEl.animate === 'function' &&
        (Math.abs(prev.left - next.left) > 0.5 ||
          Math.abs(prev.width - next.width) > 0.5 ||
          Math.abs(prev.top - next.top) > 0.5 ||
          Math.abs(prev.height - next.height) > 0.5)
      ) {
        const sameRow = Math.abs(prev.top - next.top) <= 4;
        const startSx = prev.width / next.width;
        const startSy = prev.height / next.height;
        const fromTransform = `translate3d(${prev.left.toFixed(2)}px, ${prev.top.toFixed(2)}px, 0) scale(${startSx.toFixed(4)}, ${startSy.toFixed(4)})`;
        const toTransform = `translate3d(${next.left.toFixed(2)}px, ${next.top.toFixed(2)}px, 0) scale(1, 1)`;

        let keyframes: Keyframe[];
        if (!sameRow) {
          keyframes = [{ transform: fromTransform }, { transform: toTransform }];
        } else if (next.left > prev.left) {
          const midLeft = prev.left + (next.left - prev.left) * 0.16;
          const midWidth = Math.max(1, next.left + next.width - midLeft);
          const midSx = midWidth / next.width;
          keyframes = [
            { transform: fromTransform },
            {
              transform: `translate3d(${midLeft.toFixed(2)}px, ${next.top.toFixed(2)}px, 0) scale(${midSx.toFixed(4)}, 1)`,
              offset: 0.42,
            },
            { transform: toTransform },
          ];
        } else {
          const prevRight = prev.left + prev.width;
          const nextRight = next.left + next.width;
          const midRight = prevRight + (nextRight - prevRight) * 0.16;
          const midWidth = Math.max(1, midRight - next.left);
          const midSx = midWidth / next.width;
          keyframes = [
            { transform: fromTransform },
            {
              transform: `translate3d(${next.left.toFixed(2)}px, ${next.top.toFixed(2)}px, 0) scale(${midSx.toFixed(4)}, 1)`,
              offset: 0.42,
            },
            { transform: toTransform },
          ];
        }

        const anim = pillEl.animate(keyframes, {
          duration: sameRow ? 260 : 200,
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
      btn.scrollIntoView({
        behavior: prefersReducedMotionNow() ? 'auto' : 'smooth',
        inline: 'nearest',
        block: 'nearest',
      });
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
            className={`segmented-glide-pill absolute top-0 left-0 rounded-[7px] pointer-events-none ${pillClassName}`.trim()}
            style={{
              opacity: hasRect ? 1 : 0,
              transformOrigin: 'top left',
              willChange: 'transform',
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
