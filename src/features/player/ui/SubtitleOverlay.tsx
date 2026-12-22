import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  VttCue,
  SubtitleStyleConfig,
  SUB_COLOR_HEX,
  findActiveVttCues,
  hexToRgba,
  getFontFamilyCss,
  getEdgeTextShadow
} from '../domain/subtitleStyle';

interface SubtitleOverlayProps {
  cues: VttCue[];
  currentTime: number;
  subtitleStyle: SubtitleStyleConfig;
  isFullscreen: boolean;
  controlsVisible: boolean;
  containerRef: React.RefObject<HTMLDivElement | null>;
  onUpdateStyle: (patch: Partial<SubtitleStyleConfig>) => void;
}

export const SubtitleOverlay: React.FC<SubtitleOverlayProps> = React.memo(({
  cues,
  currentTime,
  subtitleStyle,
  isFullscreen,
  controlsVisible,
  containerRef,
  onUpdateStyle
}) => {
  const [dragSubPos, setDragSubPos] = useState<{ x: number; y: number } | null>(null);
  const subBoxRef = useRef<HTMLDivElement | null>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
      dragCleanupRef.current = null;
    };
  }, []);

  const activeCues = useMemo(
    () => findActiveVttCues(cues, currentTime),
    [cues, currentTime]
  );

  const handlePointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.preventDefault();
    const containerRect = containerRef.current?.getBoundingClientRect();
    const boxRect = subBoxRef.current?.getBoundingClientRect();
    if (!containerRect || !boxRect || containerRect.width <= 0 || containerRect.height <= 0) return;

    const offsetX = e.clientX - (boxRect.left + boxRect.width / 2);
    const offsetY = e.clientY - (boxRect.top + boxRect.height / 2);
    const halfW = Math.min(48, ((boxRect.width / 2) / containerRect.width) * 100 + 1.5);
    const halfH = Math.min(48, ((boxRect.height / 2) / containerRect.height) * 100 + 1.5);
    let latestPos: { x: number; y: number } | null = null;

    dragCleanupRef.current?.();

    const onMove = (ev: PointerEvent) => {
      const rawX = ((ev.clientX - offsetX - containerRect.left) / containerRect.width) * 100;
      const rawY = ((ev.clientY - offsetY - containerRect.top) / containerRect.height) * 100;
      const x = Math.max(halfW, Math.min(100 - halfW, rawX));
      const y = Math.max(halfH, Math.min(100 - halfH, rawY));
      latestPos = { x, y };
      setDragSubPos({ x, y });
    };

    const detach = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      if (dragCleanupRef.current === detach) {
        dragCleanupRef.current = null;
      }
    };

    const onUp = () => {
      detach();
      setDragSubPos(null);
      if (latestPos) {
        onUpdateStyle({
          posX: Math.round(latestPos.x * 10) / 10,
          posY: Math.round(latestPos.y * 10) / 10
        });
      }
    };

    dragCleanupRef.current = detach;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }, [containerRef, onUpdateStyle]);

  if (activeCues.length === 0) return null;

  const winBg = hexToRgba(SUB_COLOR_HEX[subtitleStyle.windowColor], subtitleStyle.windowOpacity);
  const cueBg = hexToRgba(SUB_COLOR_HEX[subtitleStyle.bgColor], subtitleStyle.bgOpacity);
  const textCol = hexToRgba(SUB_COLOR_HEX[subtitleStyle.fontColor], subtitleStyle.fontOpacity);
  const fontPx = Math.max(9, Math.round((isFullscreen ? 19 : 11) * (subtitleStyle.fontSize / 100)));

  const activePos = dragSubPos ?? (subtitleStyle.posX != null && subtitleStyle.posY != null
    ? { x: subtitleStyle.posX, y: subtitleStyle.posY }
    : null);

  let customShiftY = 0;
  if (activePos && !dragSubPos && controlsVisible) {
    const containerH = containerRef.current?.clientHeight || 0;
    const boxH = subBoxRef.current?.offsetHeight || 40;
    const clearance = isFullscreen ? 118 : 96;
    if (containerH > 0) {
      const maxSafeY = Math.max(10, ((containerH - clearance - boxH / 2) / containerH) * 100);
      if (activePos.y > maxSafeY) {
        customShiftY = -((activePos.y - maxSafeY) / 100) * containerH;
      }
    } else if (activePos.y > 68) {
      customShiftY = -70;
    }
  }

  const defaultShiftY = controlsVisible ? (isFullscreen ? -92 : -70) : 0;

  return (
    <div
      ref={subBoxRef}
      onPointerDown={handlePointerDown}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => {
        e.stopPropagation();
        onUpdateStyle({ posX: undefined, posY: undefined });
      }}
      className={`absolute z-[46] max-w-[90%] text-center px-2 py-0.5 rounded-md pointer-events-auto select-none cursor-grab active:cursor-grabbing ${
        activePos
          ? dragSubPos
            ? ''
            : 'transition-transform duration-200 ease-out'
          : 'bottom-3 transition-transform duration-200 ease-out'
      }`}
      style={
        activePos
          ? {
              left: `${activePos.x}%`,
              top: `${activePos.y}%`,
              width: 'max-content',
              maxWidth: '85%',
              transform: `translate3d(-50%, calc(-50% + ${customShiftY.toFixed(1)}px), 0)`,
              backgroundColor: winBg
            }
          : {
              left: '50%',
              width: 'max-content',
              maxWidth: '85%',
              transform: `translate3d(-50%, ${defaultShiftY}px, 0)`,
              backgroundColor: winBg
            }
      }
    >
      {activeCues.map((cue, i) => (
        <div key={`${cue.start}_${i}`} className="leading-snug">
          <span
            className="inline px-2 py-0.5 rounded whitespace-pre-wrap"
            style={{
              backgroundColor: cueBg,
              color: textCol,
              fontFamily: getFontFamilyCss(subtitleStyle.fontFamily),
              fontVariant: subtitleStyle.fontFamily === 'small-caps' ? 'small-caps' : 'normal',
              fontSize: `${fontPx}px`,
              textShadow: getEdgeTextShadow(subtitleStyle.edgeStyle)
            }}
          >
            {cue.text}
          </span>
        </div>
      ))}
    </div>
  );
});
