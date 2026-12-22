import React, { useEffect, useRef, useState } from 'react';
import { ZoomIn, ZoomOut } from 'lucide-react';
import { useLanguage } from '../../../app/providers/LanguageContext';
import {
  formatSecondsToTimestamp,
  partsToSeconds,
  splitSecondsToParts,
  TimeParts
} from '../domain/timeRange';

interface TrimRangeControlProps {
  startSec: number;
  endSec: number;
  duration: number;
  startLabel: string;
  endLabel: string;
  onChange: (nextStartSec: number, nextEndSec: number) => void;
}

const clamp = (val: number, min: number, max: number) => Math.max(min, Math.min(max, val));

const TimeSegmentInputs: React.FC<{
  label: string;
  seconds: number;
  showHours: boolean;
  maxSeconds: number;
  onChange: (nextSeconds: number) => void;
}> = ({ label, seconds, showHours, maxSeconds, onChange }) => {
  const { t } = useLanguage();
  const parts = splitSecondsToParts(seconds);

  const updatePart = (field: keyof TimeParts, rawValue: string) => {
    const parsed = rawValue === '' ? 0 : parseInt(rawValue, 10);
    if (Number.isNaN(parsed)) return;
    const nextParts: TimeParts = { ...parts, [field]: Math.max(0, parsed) };
    const nextTotal = partsToSeconds(nextParts);
    onChange(maxSeconds > 0 ? clamp(nextTotal, 0, maxSeconds) : Math.max(0, nextTotal));
  };

  const segmentClass =
    'w-10 px-1 py-1 rounded bg-white/[0.04] border border-white/[0.08] text-center text-xs font-mono tabular-nums focus:outline-none focus:border-rose-500/60 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none';

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-slate-400">{label}</span>
        <span className="text-[10px] font-mono text-slate-400 tabular-nums">
          {formatSecondsToTimestamp(seconds, true)}
        </span>
      </div>
      <div className="flex items-center gap-1">
        {showHours && (
          <>
            <input
              type="number"
              min={0}
              max={99}
              aria-label={`${label} ${t.analyzer.trimHours}`}
              value={parts.hours}
              onChange={(e) => updatePart('hours', e.target.value)}
              className={segmentClass}
            />
            <span className="text-xs font-mono text-slate-500">:</span>
          </>
        )}
        <input
          type="number"
          min={0}
          max={59}
          aria-label={`${label} ${t.analyzer.trimMinutes}`}
          value={parts.minutes}
          onChange={(e) => updatePart('minutes', e.target.value)}
          className={segmentClass}
        />
        <span className="text-xs font-mono text-slate-500">:</span>
        <input
          type="number"
          min={0}
          max={59}
          aria-label={`${label} ${t.analyzer.trimSeconds}`}
          value={parts.seconds}
          onChange={(e) => updatePart('seconds', e.target.value)}
          className={segmentClass}
        />
        <span className="text-xs font-mono text-slate-500">.</span>
        <input
          type="number"
          min={0}
          max={999}
          step={10}
          aria-label={`${label} ${t.analyzer.trimMilliseconds}`}
          value={parts.ms}
          onChange={(e) => updatePart('ms', e.target.value)}
          className={`${segmentClass} w-12`}
        />
      </div>
    </div>
  );
};

export const TrimRangeControl: React.FC<TrimRangeControlProps> = ({
  startSec,
  endSec,
  duration,
  startLabel,
  endLabel,
  onChange
}) => {
  const { t } = useLanguage();
  const trackRef = useRef<HTMLDivElement | null>(null);
  const dragWindowRef = useRef<{
    windowStart: number;
    windowEnd: number;
    windowSpan: number;
  } | null>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const [zoomed, setZoomed] = useState(false);
  const [, setDraggingHandle] = useState<'start' | 'end' | null>(null);
  const safeDuration = duration > 0 ? duration : Math.max(endSec, startSec, 1);
  const showHours = safeDuration >= 3600 || startSec >= 3600 || endSec >= 3600;

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
    };
  }, []);

  const selectionSpan = Math.max(0.1, endSec - startSec);
  const zoomPad = Math.max(1.5, selectionSpan * 0.5);
  const canZoom = safeDuration > selectionSpan + 1;
  const isZoomed = zoomed && canZoom;
  const computedWindowStart = isZoomed ? Math.max(0, startSec - zoomPad) : 0;
  const computedWindowEnd = isZoomed ? Math.min(safeDuration, endSec + zoomPad) : safeDuration;
  const computedWindowSpan = Math.max(0.1, computedWindowEnd - computedWindowStart);

  const frozenWindow = dragWindowRef.current;
  const windowStart = frozenWindow ? frozenWindow.windowStart : computedWindowStart;
  const windowEnd = frozenWindow ? frozenWindow.windowEnd : computedWindowEnd;
  const windowSpan = frozenWindow ? frozenWindow.windowSpan : computedWindowSpan;

  const startPct = clamp(((startSec - windowStart) / windowSpan) * 100, 0, 100);
  const endPct = clamp(((endSec - windowStart) / windowSpan) * 100, 0, 100);

  const startPointerDrag = (handle: 'start' | 'end') => (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    const track = trackRef.current;
    if (!track) return;

    dragCleanupRef.current?.();

    const target = e.currentTarget;
    const pointerId = e.pointerId;
    try {
      target.setPointerCapture?.(pointerId);
    } catch {
      // ignore synthetic events without active pointer
    }

    // Freeze the zoomed time window at pointerdown so dragging doesn't shift the scale under the finger
    const lockedWindow = {
      windowStart: computedWindowStart,
      windowEnd: computedWindowEnd,
      windowSpan: computedWindowSpan,
    };
    dragWindowRef.current = lockedWindow;
    setDraggingHandle(handle);

    const lockedStart = startSec;
    const lockedEnd = endSec;
    const lockedDuration = safeDuration;

    const updateFromClientX = (clientX: number) => {
      const rect = track.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ratio = clamp((clientX - rect.left) / rect.width, 0, 1);
      const sec = Number((lockedWindow.windowStart + ratio * lockedWindow.windowSpan).toFixed(3));
      if (handle === 'start') {
        const nextStart = Math.min(sec, Math.max(0, lockedEnd - 0.05));
        onChangeRef.current(Number(nextStart.toFixed(3)), lockedEnd);
      } else {
        const nextEnd = Math.max(sec, Math.min(lockedDuration, lockedStart + 0.05));
        onChangeRef.current(lockedStart, Number(nextEnd.toFixed(3)));
      }
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      target.removeEventListener('lostpointercapture', onUp);
      try {
        if (target.hasPointerCapture?.(pointerId)) {
          target.releasePointerCapture(pointerId);
        }
      } catch {
        // ignore
      }
      dragCleanupRef.current = null;
      dragWindowRef.current = null;
      setDraggingHandle(null);
    };

    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      updateFromClientX(ev.clientX);
    };
    const onUp = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      cleanup();
    };

    dragCleanupRef.current = cleanup;
    updateFromClientX(e.clientX);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    target.addEventListener('lostpointercapture', onUp);
  };

  return (
    <div className="space-y-3 pt-1">
      {duration > 0 && (
        <div className="space-y-1">
          <div
            ref={trackRef}
            className="relative h-11 flex items-center select-none touch-none"
          >
            <div className="w-full h-1.5 rounded-full bg-[var(--scrollbar-thumb)] overflow-hidden relative">
              <div
                className="absolute top-0 bottom-0 bg-rose-500 rounded-full"
                style={{
                  left: `${Math.min(startPct, endPct)}%`,
                  width: `${Math.max(0, endPct - startPct)}%`
                }}
              />
            </div>
            <button
              type="button"
              aria-label={startLabel}
              onPointerDown={startPointerDrag('start')}
              className="group absolute -translate-x-1/2 w-11 h-11 flex items-center justify-center cursor-ew-resize touch-none focus:outline-none"
              style={{ left: `${startPct}%` }}
            >
              <span className="w-3.5 h-3.5 rounded-full bg-white border-2 border-rose-500 shadow group-hover:scale-110 group-active:scale-125 group-focus-visible:ring-2 group-focus-visible:ring-rose-400 transition-transform pointer-events-none" />
            </button>
            <button
              type="button"
              aria-label={endLabel}
              onPointerDown={startPointerDrag('end')}
              className="group absolute -translate-x-1/2 w-11 h-11 flex items-center justify-center cursor-ew-resize touch-none focus:outline-none"
              style={{ left: `${endPct}%` }}
            >
              <span className="w-3.5 h-3.5 rounded-full bg-white border-2 border-rose-500 shadow group-hover:scale-110 group-active:scale-125 group-focus-visible:ring-2 group-focus-visible:ring-rose-400 transition-transform pointer-events-none" />
            </button>
          </div>
          <div className="flex items-center justify-between text-[10px] font-mono text-slate-400 tabular-nums">
            <span>{formatSecondsToTimestamp(windowStart, true)}</span>
            <div className="flex items-center gap-1.5">
              <span className="text-rose-400 font-semibold">
                {formatSecondsToTimestamp(Math.max(0, endSec - startSec), true)}
              </span>
              {canZoom && (
                <button
                  type="button"
                  onClick={() => setZoomed((z) => !z)}
                  title={isZoomed ? t.analyzer.trimZoomReset : t.analyzer.trimZoomIn}
                  aria-label={isZoomed ? t.analyzer.trimZoomReset : t.analyzer.trimZoomIn}
                  className={`p-0.5 rounded border transition-colors ${
                    isZoomed
                      ? 'bg-rose-500/20 border-rose-500/50 text-rose-400'
                      : 'bg-white/[0.04] border-white/[0.08] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {isZoomed ? <ZoomOut className="w-3 h-3" /> : <ZoomIn className="w-3 h-3" />}
                </button>
              )}
            </div>
            <span>{formatSecondsToTimestamp(windowEnd, true)}</span>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-end justify-between gap-3">
        <TimeSegmentInputs
          label={startLabel}
          seconds={startSec}
          showHours={showHours}
          maxSeconds={duration > 0 ? duration : 0}
          onChange={(nextStart) => onChange(nextStart, endSec)}
        />
        <TimeSegmentInputs
          label={endLabel}
          seconds={endSec}
          showHours={showHours}
          maxSeconds={duration > 0 ? duration : 0}
          onChange={(nextEnd) => onChange(startSec, nextEnd)}
        />
      </div>
    </div>
  );
};
