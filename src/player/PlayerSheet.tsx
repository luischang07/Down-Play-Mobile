import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, animate, m, useMotionValue } from 'motion/react';
import {
  ChevronDown,
  Maximize,
  Minimize,
  Music,
  Pause,
  Play,
  Repeat,
  Repeat1,
  RotateCcw,
  RotateCw,
  Share2,
  Shuffle,
  SkipBack,
  SkipForward,
  Subtitles,
  ListMusic,
  Mic2,
} from 'lucide-react';
import { DownloadTask } from '../shared/types';
import { shouldMinimizeFromDrag } from './playerGestureMath';
import { formatDuration } from '../features/analyzer/domain/timeRange';
import { SubtitleOverlay } from '../features/player/ui/SubtitleOverlay';
import {
  PlayerSettingsMenu,
  SettingsMenuView,
} from '../features/player/ui/PlayerSettingsMenu';
import {
  VttCue,
  DEFAULT_SUBTITLE_STYLE,
  loadSubtitleStyle,
  saveSubtitleStyle,
  SubtitleStyleConfig,
} from '../features/player/domain/subtitleStyle';
import { PlatformService, SidecarSubtitle } from '../infrastructure/platform/platform';
import { RepeatMode } from '../features/player/ui/AudioPlayerBar';
import { useLanguage } from '../app/providers/LanguageContext';
import { VideoSlotRect } from './FloatingCorner';
import { SegmentedPills } from '../shared/ui/SegmentedPills';
import { getPlaybackTime, usePlaybackTime } from './playbackTimeStore';

const LyricsStage = React.lazy(() =>
  import('../features/player/ui/LyricsStage').then((m) => ({ default: m.LyricsStage }))
);

const SPEED_OPTIONS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] as const;

interface PlayerScrubberBarProps {
  duration: number;
  scrubTime: number | null;
  isScrubbing: boolean;
  onBeginScrub: (ratio: number) => void;
  onMoveScrub: (ratio: number) => void;
  onEndScrub: () => void;
}

const PlayerScrubberBar: React.FC<PlayerScrubberBarProps> = React.memo(
  ({ duration, scrubTime, isScrubbing, onBeginScrub, onMoveScrub, onEndScrub }) => {
    const { currentTime, duration: storeDuration } = usePlaybackTime();
    const trackRef = useRef<HTMLDivElement | null>(null);
    const activeRef = useRef(false);
    const effectiveDuration = duration > 0 ? duration : storeDuration;
    const displayTime = scrubTime !== null ? scrubTime : currentTime;
    const progressRatio =
      effectiveDuration > 0 ? Math.min(1, Math.max(0, displayTime / effectiveDuration)) : 0;
    const progressPct = progressRatio * 100;

    const calcRatio = (clientX: number) => {
      const el = trackRef.current;
      if (!el) return 0;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0) return 0;
      return Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    };

    const handleEnd = () => {
      if (!activeRef.current) return;
      activeRef.current = false;
      onEndScrub();
    };

    return (
      <div
        ref={trackRef}
        data-scrubber="true"
        onPointerDown={(e) => {
          e.stopPropagation();
          if (!effectiveDuration) return;
          activeRef.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          onBeginScrub(calcRatio(e.clientX));
        }}
        onPointerMove={(e) => {
          if (!activeRef.current || !effectiveDuration) return;
          onMoveScrub(calcRatio(e.clientX));
        }}
        onPointerUp={handleEnd}
        onPointerCancel={handleEnd}
        className="relative h-7 flex items-center cursor-pointer touch-none"
      >
        <div className="w-full h-1.5 rounded-full bg-white/30 overflow-hidden">
          <div
            className="w-full h-full rounded-full origin-left"
            style={{
              transform: `scaleX(${progressRatio})`,
              backgroundColor: 'var(--accent-pink)',
            }}
          />
        </div>
        <div
          className="pointer-events-none absolute inset-x-0 top-1/2"
          style={{
            transform: `translate3d(${progressPct}%, -50%, 0)`,
          }}
        >
          <div
            className={`-ml-[7px] w-3.5 h-3.5 rounded-full shadow-md transition-transform duration-150 ${
              isScrubbing ? 'scale-[1.25]' : 'scale-100'
            }`}
            style={{
              backgroundColor: 'var(--accent-pink)',
            }}
          />
        </div>
      </div>
    );
  }
);
PlayerScrubberBar.displayName = 'PlayerScrubberBar';

const PlayerTimeLabel: React.FC<{ duration: number; scrubTime: number | null }> = React.memo(
  ({ duration, scrubTime }) => {
    const { currentTime, duration: storeDuration } = usePlaybackTime();
    const effectiveDuration = duration > 0 ? duration : storeDuration;
    const displayTime = scrubTime !== null ? scrubTime : currentTime;
    return (
      <span className="font-mono text-[11px] text-white/90 ml-1 truncate">
        {formatDuration(displayTime)} / {formatDuration(effectiveDuration)}
      </span>
    );
  }
);
PlayerTimeLabel.displayName = 'PlayerTimeLabel';

interface SubtitleOverlayWrapperProps {
  cues: VttCue[];
  subtitleStyle: SubtitleStyleConfig;
  isFullscreen: boolean;
  controlsVisible: boolean;
  containerRef: React.RefObject<HTMLDivElement | null>;
  onUpdateStyle: (patch: Partial<SubtitleStyleConfig>) => void;
}

const SubtitleOverlayWrapper: React.FC<SubtitleOverlayWrapperProps> = React.memo(
  ({ cues, subtitleStyle, isFullscreen, controlsVisible, containerRef, onUpdateStyle }) => {
    const { currentTime } = usePlaybackTime();
    return (
      <SubtitleOverlay
        cues={cues}
        currentTime={currentTime}
        subtitleStyle={subtitleStyle}
        isFullscreen={isFullscreen}
        controlsVisible={controlsVisible}
        containerRef={containerRef}
        onUpdateStyle={onUpdateStyle}
      />
    );
  }
);
SubtitleOverlayWrapper.displayName = 'SubtitleOverlayWrapper';

interface PlayerSheetProps {
  task: DownloadTask;
  playlist: DownloadTask[];
  isAudio: boolean;
  isSystemPip?: boolean;
  isPlaying: boolean;
  duration: number;
  isShuffle: boolean;
  repeatMode: RepeatMode;
  subtitles: SidecarSubtitle[];
  activeSubLang: string | null;
  activeCues: VttCue[];
  playbackRate: number;
  videoResolution: string;
  videoRef: React.MutableRefObject<HTMLVideoElement | null>;
  resumePromptTime: number | null;
  onResumeContinue: () => void;
  onResumeStartOver: () => void;
  onResumeDismiss: () => void;
  onTogglePlay: () => void;
  onSeek: (time: number) => void;
  onSkipBy: (delta: number) => void;
  onPrevious: () => void;
  onNext: () => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onChangeSpeed: (rate: number) => void;
  onSelectSubLang: (lang: string | null) => void;
  onSelectTask: (task: DownloadTask) => void;
  onShare: () => void;
  onMinimize: () => void;
  onEnterPip: () => void;
  onStageRectChange: (rect: VideoSlotRect | null) => void;
  onStageDragOffsetChange?: (offsetY: number) => void;
  onFullscreenChange: (fs: boolean) => void;
  exitFullscreenRef?: React.MutableRefObject<(() => boolean) | null>;
}

export const PlayerSheet: React.FC<PlayerSheetProps> = ({
  task,
  playlist,
  isAudio,
  isSystemPip = false,
  isPlaying,
  duration,
  isShuffle,
  repeatMode,
  subtitles,
  activeSubLang,
  activeCues,
  playbackRate,
  videoResolution,
  videoRef,
  resumePromptTime,
  onResumeContinue,
  onResumeStartOver,
  onResumeDismiss,
  onTogglePlay,
  onSeek,
  onSkipBy,
  onPrevious,
  onNext,
  onToggleShuffle,
  onCycleRepeat,
  onChangeSpeed,
  onSelectSubLang,
  onSelectTask,
  onShare,
  onMinimize,
  onEnterPip,
  onStageRectChange,
  onStageDragOffsetChange,
  onFullscreenChange,
  exitFullscreenRef,
}) => {
  const { t } = useLanguage();
  const [activeTab, setActiveTab] = useState<'upnext' | 'lyrics'>('upnext');
  const [showFullscreenLyrics, setShowFullscreenLyrics] = useState(false);
  const offscreenY = typeof window !== 'undefined' ? window.innerHeight : 900;
  const dragY = useMotionValue(offscreenY);
  const dragReturnAnimRef = useRef<ReturnType<typeof animate> | null>(null);
  const stageOverlayRef = useRef<HTMLDivElement | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isLandscape, setIsLandscape] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth > window.innerHeight : false
  );
  const [controlsVisible, setControlsVisible] = useState(true);
  const [settingsView, setSettingsView] = useState<SettingsMenuView>(null);
  const [subtitleStyle, setSubtitleStyle] = useState<SubtitleStyleConfig>(() => loadSubtitleStyle());
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [scrubTime, setScrubTime] = useState<number | null>(null);
  const [swipeHud, setSwipeHud] = useState<{ target: number; delta: number } | null>(null);
  const [seekIndicator, setSeekIndicator] = useState<{
    side: 'left' | 'right';
    seconds: number;
    nonce: number;
  } | null>(null);
  const [stageRect, setStageRect] = useState<VideoSlotRect | null>(null);
  const lastSubLangRef = useRef<string>('');
  const ownLyricsFullscreenRef = useRef(false);

  const fsContainerRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const sheetScrollRef = useRef<HTMLDivElement | null>(null);

  const headerDragRef = useRef<{
    startY: number;
    lastY: number;
    lastT: number;
    vy: number;
    moved: boolean;
  } | null>(null);
  const stageGestureRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    lastY: number;
    lastT: number;
    vy: number;
    startTime: number;
    startScrollTop: number;
    mode: 'pending' | 'h-scrub' | 'v-minimize' | 'v-scroll';
    rect: DOMRect;
  } | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const lastSeekCommitRef = useRef<number>(0);
  const pendingSeekTimeRef = useRef<number | null>(null);
  const lastTapRef = useRef<{
    time: number;
    zone: 'left' | 'center' | 'right';
    count: number;
  } | null>(null);
  const singleTapTimerRef = useRef<number | null>(null);
  const seekFeedbackTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (activeSubLang) lastSubLangRef.current = activeSubLang;
  }, [activeSubLang]);

  // Synchronously flag fullscreen handoff before LyricsStage unmounts when switching from fullscreen lyrics to a video
  if (!isAudio && ownLyricsFullscreenRef.current && typeof document !== 'undefined') {
    document.documentElement.dataset.dpKeepFs = '1';
  }

  // Never keep Lyrics open for videos; if user was in standalone lyrics fullscreen, hand off to horizontal video fullscreen
  useEffect(() => {
    if (!isAudio) {
      const wasInOwnLyricsFs = ownLyricsFullscreenRef.current;
      ownLyricsFullscreenRef.current = false;
      if (activeTab === 'lyrics') setActiveTab('upnext');
      if (showFullscreenLyrics) setShowFullscreenLyrics(false);
      if (wasInOwnLyricsFs) {
        setIsFullscreen(true);
        setControlsVisible(true);
        setSettingsView(null);
        onFullscreenChange(true);
        PlatformService.setNativeFullscreen(true, true);
        if (typeof document !== 'undefined') {
          delete document.documentElement.dataset.dpKeepFs;
        }
      }
    }
  }, [isAudio, activeTab, showFullscreenLyrics, onFullscreenChange]);

  // Always show controls when switching to audio
  useEffect(() => {
    if (isAudio) setControlsVisible(true);
  }, [isAudio, task.id]);

  // Track viewport orientation
  useEffect(() => {
    const onResize = () => setIsLandscape(window.innerWidth > window.innerHeight);
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, []);

  const updateSubtitleStyle = useCallback((patch: Partial<SubtitleStyleConfig>) => {
    setSubtitleStyle((prev) => {
      const next = { ...prev, ...patch };
      saveSubtitleStyle(next);
      return next;
    });
  }, []);

  const resetSubtitleStyle = useCallback(() => {
    setSubtitleStyle(DEFAULT_SUBTITLE_STYLE);
    saveSubtitleStyle(DEFAULT_SUBTITLE_STYLE);
  }, []);

  const measureStage = useCallback(() => {
    const el = stageRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) {
      const currentDragY = dragY.get();
      const next = {
        left: r.left,
        top: r.top - currentDragY,
        width: r.width,
        height: r.height,
      };
      setStageRect((prev) =>
        prev &&
        Math.abs(prev.left - next.left) < 0.5 &&
        Math.abs(prev.top - next.top) < 0.5 &&
        Math.abs(prev.width - next.width) < 0.5 &&
        Math.abs(prev.height - next.height) < 0.5
          ? prev
          : next
      );
      onStageRectChange(next);
      onStageDragOffsetChange?.(currentDragY);
    }
  }, [dragY, onStageRectChange, onStageDragOffsetChange]);

  // Apply drag/sheet translation directly to <video> and stage overlay with zero React re-renders
  useEffect(() => {
    const applyDragOffset = (dy: number) => {
      onStageDragOffsetChange?.(dy);
      if (stageOverlayRef.current) {
        stageOverlayRef.current.style.transform =
          Math.abs(dy) < 0.1 ? '' : `translate3d(0, ${dy.toFixed(1)}px, 0)`;
      }
    };
    applyDragOffset(dragY.get());
    const unsub = dragY.on('change', applyDragOffset);
    return () => {
      unsub();
      dragReturnAnimRef.current?.stop();
      dragReturnAnimRef.current = null;
      onStageDragOffsetChange?.(0);
    };
  }, [dragY, onStageDragOffsetChange]);

  const beginScrub = useCallback(
    (ratio: number) => {
      if (!duration) return;
      const tSec = Math.max(0, Math.min(duration, ratio * duration));
      setIsScrubbing(true);
      setScrubTime(tSec);
      pendingSeekTimeRef.current = tSec;
      lastSeekCommitRef.current = performance.now();
      onSeek(tSec);
    },
    [duration, onSeek]
  );

  const moveScrub = useCallback(
    (ratio: number) => {
      if (!duration) return;
      const tSec = Math.max(0, Math.min(duration, ratio * duration));
      setScrubTime(tSec);
      pendingSeekTimeRef.current = tSec;
      const now = performance.now();
      if (now - lastSeekCommitRef.current >= 90) {
        lastSeekCommitRef.current = now;
        onSeek(tSec);
      }
    },
    [duration, onSeek]
  );

  const endScrub = useCallback(() => {
    setIsScrubbing(false);
    if (pendingSeekTimeRef.current !== null) {
      onSeek(pendingSeekTimeRef.current);
      pendingSeekTimeRef.current = null;
    }
    setScrubTime(null);
  }, [onSeek]);

  useEffect(() => {
    measureStage();
    const ro = new ResizeObserver(measureStage);
    if (stageRef.current) ro.observe(stageRef.current);
    const scroller = sheetScrollRef.current;
    scroller?.addEventListener('scroll', measureStage, { passive: true });
    window.addEventListener('resize', measureStage);
    return () => {
      ro.disconnect();
      scroller?.removeEventListener('scroll', measureStage);
      window.removeEventListener('resize', measureStage);
      onStageRectChange(null);
    };
  }, [isFullscreen, isLandscape, measureStage, onStageRectChange]);

  const setFullscreenMode = useCallback(
    (next: boolean) => {
      setIsFullscreen(next);
      if (next && isAudio && activeTab === 'lyrics') {
        setShowFullscreenLyrics(true);
      } else if (!next) {
        setShowFullscreenLyrics(false);
      }
      setControlsVisible(true);
      setSettingsView(null);
      onFullscreenChange(next);
      PlatformService.setNativeFullscreen(next, next);
      if (!next) {
        requestAnimationFrame(measureStage);
      }
    },
    [isAudio, activeTab, measureStage, onFullscreenChange]
  );

  // Allow hardware Back button to exit fullscreen back to normal player before minimizing
  useEffect(() => {
    if (!exitFullscreenRef) return;
    exitFullscreenRef.current = () => {
      if (isFullscreen) {
        setFullscreenMode(false);
        return true;
      }
      return false;
    };
    return () => {
      exitFullscreenRef.current = null;
    };
  }, [exitFullscreenRef, isFullscreen, setFullscreenMode]);

  // Re-measure stage right after returning from Android PiP
  useEffect(() => {
    if (!isSystemPip) {
      const raf = requestAnimationFrame(measureStage);
      const timer = window.setTimeout(measureStage, 120);
      return () => {
        cancelAnimationFrame(raf);
        window.clearTimeout(timer);
      };
    }
  }, [isSystemPip, measureStage]);

  // Restore system bars, orientation, and timers on unmount
  useEffect(() => {
    return () => {
      if (singleTapTimerRef.current !== null) window.clearTimeout(singleTapTimerRef.current);
      if (seekFeedbackTimerRef.current !== null) window.clearTimeout(seekFeedbackTimerRef.current);
      if (hideTimerRef.current !== null) window.clearTimeout(hideTimerRef.current);
      onFullscreenChange(false);
      PlatformService.setNativeFullscreen(false, false);
    };
  }, [onFullscreenChange]);

  // Auto-hide controls after 3.5s while playing (video always, audio in fullscreen)
  const scheduleControlsHide = useCallback(() => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    if (
      (isAudio && !isFullscreen) ||
      !controlsVisible ||
      !isPlaying ||
      settingsView !== null ||
      isScrubbing ||
      swipeHud !== null
    ) {
      return;
    }
    hideTimerRef.current = window.setTimeout(() => {
      if (typeof document !== 'undefined' && document.querySelector('.lyrics-popover')) {
        return;
      }
      setControlsVisible(false);
    }, 3500);
  }, [isAudio, isFullscreen, controlsVisible, isPlaying, settingsView, isScrubbing, swipeHud]);

  useEffect(() => {
    scheduleControlsHide();
    return () => {
      if (hideTimerRef.current !== null) {
        window.clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
    };
  }, [scheduleControlsHide]);

  const toggleFullscreen = (e?: React.MouseEvent | React.PointerEvent) => {
    e?.stopPropagation();
    setFullscreenMode(!isFullscreen);
  };

  const handleToggleCc = (e: React.MouseEvent) => {
    e.stopPropagation();
    setSettingsView(null);
    if (activeSubLang) {
      onSelectSubLang(null);
    } else if (subtitles.length > 0) {
      const preferred =
        subtitles.find((s) => s.lang === lastSubLangRef.current)?.lang ?? subtitles[0].lang;
      onSelectSubLang(preferred);
    }
  };

  const handleStageTapZone = (clientX: number, rect: DOMRect) => {
    if (settingsView !== null) {
      setSettingsView(null);
      return;
    }
    const rel = (clientX - rect.left) / Math.max(1, rect.width);
    const zone: 'left' | 'center' | 'right' =
      rel < 0.35 ? 'left' : rel > 0.65 ? 'right' : 'center';
    const now = performance.now();
    const prev = lastTapRef.current;

    if (prev && prev.zone === zone && now - prev.time < 300) {
      if (singleTapTimerRef.current !== null) {
        window.clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      if (zone === 'center') {
        lastTapRef.current = null;
        setFullscreenMode(!isFullscreen);
        return;
      }
      const nextCount = prev.count + 1;
      lastTapRef.current = { time: now, zone, count: nextCount };
      onSkipBy(zone === 'left' ? -5 : 5);
      setSeekIndicator({ side: zone, seconds: nextCount * 5, nonce: now });
      if (seekFeedbackTimerRef.current !== null) {
        window.clearTimeout(seekFeedbackTimerRef.current);
      }
      seekFeedbackTimerRef.current = window.setTimeout(() => {
        setSeekIndicator(null);
        lastTapRef.current = null;
      }, 650);
      return;
    }

    lastTapRef.current = { time: now, zone, count: 0 };
    if (singleTapTimerRef.current !== null) {
      window.clearTimeout(singleTapTimerRef.current);
    }
    singleTapTimerRef.current = window.setTimeout(() => {
      singleTapTimerRef.current = null;
      setControlsVisible((v) => !v);
    }, 240);
  };

  // Unified gesture surface for both video & audio stages:
  // - Single tap: toggle controls (video) or close settings menu
  // - Double tap left/right: ±5s seek; double tap center: toggle horizontal fullscreen (video)
  // - Horizontal drag: Samsung-style video/audio time scrub
  // - Vertical drag on non-maximized stage: in portrait minimizes; in landscape scrolls sheet (or minimizes when pulling down at top!)
  const handleStagePointerDown = (e: React.PointerEvent) => {
    if (
      (e.target as HTMLElement).closest(
        'button, input, select, textarea, a, [data-scrubber="true"], .lyrics-popover'
      )
    ) {
      return;
    }
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    stageGestureRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      lastY: e.clientY,
      lastT: performance.now(),
      vy: 0,
      startTime: videoRef.current?.currentTime ?? getPlaybackTime().currentTime,
      startScrollTop: sheetScrollRef.current?.scrollTop ?? 0,
      mode: 'pending',
      rect,
    };
  };

  const handleStagePointerMove = (e: React.PointerEvent) => {
    const g = stageGestureRef.current;
    if (!g || g.pointerId !== e.pointerId) return;
    const dx = e.clientX - g.startX;
    const dy = e.clientY - g.startY;

    if (g.mode === 'pending') {
      if (Math.abs(dx) < 12 && Math.abs(dy) < 12) return;
      if (Math.abs(dx) >= Math.abs(dy) * 1.15 && duration > 0) {
        g.mode = 'h-scrub';
        setControlsVisible(true);
        setIsScrubbing(true);
      } else if (!isFullscreen) {
        if (isLandscape && sheetScrollRef.current) {
          // Scrolling up (finger moving up, dy < 0) or already scrolled down -> scroll the sheet
          if (dy < 0 || g.startScrollTop > 2) {
            g.mode = 'v-scroll';
          } else {
            g.mode = 'v-minimize';
          }
        } else if (dy > 12) {
          g.mode = 'v-minimize';
        } else {
          stageGestureRef.current = null;
          return;
        }
      } else {
        stageGestureRef.current = null;
        return;
      }
    }

    if (g.mode === 'h-scrub' && duration > 0) {
      const spanSecs = Math.min(duration, Math.max(45, Math.min(180, duration * 0.45)));
      const deltaSecs = (dx / Math.max(180, g.rect.width)) * spanSecs;
      const target = Math.max(0, Math.min(duration, g.startTime + deltaSecs));
      setScrubTime(target);
      setSwipeHud({ target, delta: target - g.startTime });
      pendingSeekTimeRef.current = target;
      const now = performance.now();
      if (now - lastSeekCommitRef.current >= 100) {
        lastSeekCommitRef.current = now;
        onSeek(target);
      }
    } else if (g.mode === 'v-scroll' && sheetScrollRef.current) {
      sheetScrollRef.current.scrollTop = Math.max(0, g.startScrollTop - dy);
      measureStage();
    } else if (g.mode === 'v-minimize') {
      const now = performance.now();
      const dt = Math.max(8, now - g.lastT);
      const instantVy = ((e.clientY - g.lastY) / dt) * 1000;
      g.vy = g.vy * 0.4 + instantVy * 0.6;
      g.lastY = e.clientY;
      g.lastT = now;
      dragReturnAnimRef.current?.stop();
      dragY.set(Math.max(0, dy));
    }
  };

  const handleStagePointerEnd = (e: React.PointerEvent) => {
    const g = stageGestureRef.current;
    if (!g || g.pointerId !== e.pointerId) return;
    stageGestureRef.current = null;

    if (g.mode === 'h-scrub') {
      setIsScrubbing(false);
      setSwipeHud(null);
      if (pendingSeekTimeRef.current !== null) {
        onSeek(pendingSeekTimeRef.current);
        pendingSeekTimeRef.current = null;
      }
      setScrubTime(null);
      return;
    }

    if (g.mode === 'v-scroll') {
      measureStage();
      return;
    }

    if (g.mode === 'v-minimize') {
      const dy = Math.max(0, e.clientY - g.startY);
      const vy = performance.now() - g.lastT > 80 ? 0 : g.vy;
      const sheetH = sheetRef.current?.clientHeight || window.innerHeight;
      if (shouldMinimizeFromDrag(dy, vy, sheetH)) {
        onMinimize();
      } else {
        dragReturnAnimRef.current?.stop();
        dragReturnAnimRef.current = animate(dragY, 0, {
          type: 'spring',
          stiffness: 360,
          damping: 36,
        });
      }
      return;
    }

    // Pure tap
    handleStageTapZone(e.clientX, g.rect);
  };

  // Header bar drag-to-minimize (always works in portrait & landscape)
  const handleHeaderDragStart = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragReturnAnimRef.current?.stop();
    headerDragRef.current = {
      startY: e.clientY,
      lastY: e.clientY,
      lastT: performance.now(),
      vy: 0,
      moved: false,
    };
  };

  const handleHeaderDragMove = (e: React.PointerEvent) => {
    const start = headerDragRef.current;
    if (!start) return;
    const now = performance.now();
    const dt = Math.max(8, now - start.lastT);
    const instantVy = ((e.clientY - start.lastY) / dt) * 1000;
    start.vy = start.vy * 0.4 + instantVy * 0.6;
    start.lastY = e.clientY;
    start.lastT = now;
    const dy = Math.max(0, e.clientY - start.startY);
    if (dy > 8) start.moved = true;
    dragY.set(dy);
  };

  const handleHeaderDragEnd = (e: React.PointerEvent) => {
    const start = headerDragRef.current;
    headerDragRef.current = null;
    if (!start) return;
    const dy = Math.max(0, e.clientY - start.startY);
    const vy = performance.now() - start.lastT > 80 ? 0 : start.vy;
    const sheetH = sheetRef.current?.clientHeight || window.innerHeight;
    if (shouldMinimizeFromDrag(dy, vy, sheetH)) {
      onMinimize();
    } else {
      dragReturnAnimRef.current?.stop();
      dragReturnAnimRef.current = animate(dragY, 0, {
        type: 'spring',
        stiffness: 360,
        damping: 36,
      });
    }
  };

  const hasNavigation = playlist.length > 1;

  const formatSignedDelta = (delta: number) => {
    const sign = delta >= 0 ? '+' : '-';
    return `${sign}${formatDuration(Math.abs(delta))}`;
  };

  // Desktop-parity in-stage bottom controls (Play, Prev, Next + Time on left; CC, Settings Gear, PiP, Fullscreen on right)
  const renderInStageBottomControls = (fullscreenMode: boolean) => {
    const btnH = fullscreenMode ? 'h-10' : 'h-8';
    const iconBtnW = fullscreenMode ? 'w-10' : 'w-8';

    return (
      <div
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        className={`pointer-events-auto ${
          fullscreenMode ? 'px-4 pb-3 pt-6' : 'px-3 pb-2 pt-5'
        } bg-gradient-to-t from-black/85 via-black/45 to-transparent space-y-1.5`}
      >
        {/* Smooth scrubber inside stage (uses theme accent color!) */}
        <PlayerScrubberBar
          duration={duration}
          scrubTime={scrubTime}
          isScrubbing={isScrubbing}
          onBeginScrub={beginScrub}
          onMoveScrub={moveScrub}
          onEndScrub={endScrub}
        />

        {/* Bottom controls bar matching desktop order: Left = Play, Previous, Next, Time | Right = CC, Settings, PiP, Fullscreen */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1 min-w-0">
            <button
              type="button"
              onClick={onTogglePlay}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              style={{ color: '#ffffff', backgroundColor: 'var(--accent-pink)' }}
              className={`${btnH} ${iconBtnW} rounded-lg text-white flex items-center justify-center shadow-lg active:scale-90 flex-shrink-0`}
            >
              {isPlaying ? (
                <Pause className="w-4 h-4" fill="currentColor" />
              ) : (
                <Play className="w-4 h-4 ml-0.5" fill="currentColor" />
              )}
            </button>

            {hasNavigation && (
              <>
                <button
                  type="button"
                  onClick={onPrevious}
                  aria-label="Previous track"
                  style={{ color: '#ffffff' }}
                  className={`${btnH} ${iconBtnW} rounded-lg bg-white/10 border border-white/10 text-white flex items-center justify-center active:scale-90 flex-shrink-0`}
                >
                  <SkipBack className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={onNext}
                  aria-label="Next track"
                  style={{ color: '#ffffff' }}
                  className={`${btnH} ${iconBtnW} rounded-lg bg-white/10 border border-white/10 text-white flex items-center justify-center active:scale-90 flex-shrink-0`}
                >
                  <SkipForward className="w-4 h-4" />
                </button>
              </>
            )}

            <PlayerTimeLabel duration={duration} scrubTime={scrubTime} />
          </div>

          <div className="flex items-center gap-1.5 flex-shrink-0">
            {isAudio && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setSettingsView(null);
                  if (fullscreenMode) {
                    setShowFullscreenLyrics((v) => !v);
                  } else {
                    setActiveTab((tab) => (tab === 'lyrics' ? 'upnext' : 'lyrics'));
                  }
                }}
                aria-label={t.player.lyricsTitle ?? 'Lyrics'}
                aria-pressed={fullscreenMode ? showFullscreenLyrics : activeTab === 'lyrics'}
                style={{
                  color: (fullscreenMode ? showFullscreenLyrics : activeTab === 'lyrics')
                    ? undefined
                    : '#ffffff',
                }}
                className={`${btnH} ${iconBtnW} rounded-lg border flex items-center justify-center active:scale-95 transition-colors ${
                  (fullscreenMode ? showFullscreenLyrics : activeTab === 'lyrics')
                    ? 'bg-rose-500/25 border-rose-500/50 text-rose-200'
                    : 'bg-black/45 border-white/15 text-white'
                }`}
              >
                <Mic2 className="w-4 h-4" />
              </button>
            )}

            {!isAudio && subtitles.length > 0 && (
              <button
                type="button"
                onClick={handleToggleCc}
                aria-label="Subtitles / CC"
                style={{ color: activeSubLang ? undefined : '#ffffff' }}
                className={`${btnH} px-2.5 rounded-lg border flex items-center justify-center gap-1 text-xs font-semibold active:scale-95 transition-colors ${
                  activeSubLang
                    ? 'bg-rose-500/25 border-rose-500/50 text-rose-200'
                    : 'bg-black/45 border-white/15 text-white'
                }`}
              >
                <Subtitles className="w-4 h-4" />
                <span>CC</span>
              </button>
            )}

            <PlayerSettingsMenu
              settingsView={settingsView}
              setSettingsView={setSettingsView}
              isAudio={isAudio}
              availableSubs={subtitles}
              selectedSubLang={activeSubLang || ''}
              onSelectSubtitle={(lang) => onSelectSubLang(lang || null)}
              playbackRate={playbackRate}
              speedOptions={SPEED_OPTIONS}
              onChangeSpeed={(rate) => {
                onChangeSpeed(rate);
                setSettingsView(null);
              }}
              videoResolution={videoResolution}
              subtitleStyle={subtitleStyle}
              onUpdateSubtitleStyle={updateSubtitleStyle}
              onResetSubtitleStyle={resetSubtitleStyle}
              onEnterPip={() => {
                if (isFullscreen) setFullscreenMode(false);
                onEnterPip();
              }}
              buttonClassName={`${btnH} ${iconBtnW}`}
            />

            <button
              type="button"
              onClick={toggleFullscreen}
              aria-label={fullscreenMode ? 'Exit fullscreen' : 'Fullscreen'}
              style={{ color: '#ffffff' }}
              className={`${btnH} ${iconBtnW} rounded-lg bg-black/45 border border-white/15 text-white flex items-center justify-center active:scale-95`}
            >
              {fullscreenMode ? (
                <Minimize className="w-4 h-4" />
              ) : (
                <Maximize className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>
      </div>
    );
  };

  const renderResumePrompt = (isFs: boolean) => (
    <AnimatePresence>
      {resumePromptTime !== null && (
        <m.div
          key={`resume-prompt-${isFs ? 'fs' : 'mini'}`}
          initial={{ x: '-105%', opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          exit={{ x: '110%', opacity: 0 }}
          transition={{ type: 'spring', stiffness: 360, damping: 30 }}
          drag="x"
          dragSnapToOrigin
          dragConstraints={{ left: 0, right: 0 }}
          dragElastic={0.85}
          onDragEnd={(_, info) => {
            if (Math.abs(info.offset.x) > 85 || Math.abs(info.velocity.x) > 450) {
              onResumeDismiss();
            }
          }}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          className={`pointer-events-auto dark-surface absolute ${
            isFs ? 'inset-x-4 top-16 px-3.5 py-2.5' : 'inset-x-3 top-3 px-3 py-2'
          } z-30 flex items-center justify-between gap-2 rounded-xl bg-black/85 border border-white/15 text-xs text-white shadow-xl touch-pan-y cursor-grab active:cursor-grabbing`}
        >
          <span className="truncate">Resume from {formatDuration(resumePromptTime)}?</span>
          <div className="flex items-center gap-2 flex-shrink-0">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onResumeStartOver();
              }}
              className={`${isFs ? 'px-3 py-1.5' : 'px-2.5 py-1'} rounded-lg bg-white/15 text-white active:scale-95`}
            >
              Start over
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onResumeContinue();
              }}
              className={`${isFs ? 'px-3 py-1.5' : 'px-2.5 py-1'} rounded-lg bg-rose-500 font-semibold text-white active:scale-95`}
            >
              Continue
            </button>
          </div>
        </m.div>
      )}
    </AnimatePresence>
  );

  if (isSystemPip) {
    return null;
  }

  return (
    <>
      <m.div
        ref={sheetRef}
        initial={{ y: offscreenY }}
        animate={{ y: 0 }}
        exit={{ y: offscreenY }}
        onAnimationComplete={measureStage}
        transition={{ type: 'spring', stiffness: 360, damping: 36 }}
        className="fixed inset-0 z-40 bg-[var(--bg-app)] text-[var(--text-primary)] flex flex-col overflow-hidden select-none"
        style={{
          y: dragY,
          paddingTop: 'var(--safe-top)',
          paddingBottom: 'var(--safe-bottom)',
        }}
      >
        {/* Drag Handle & Top Bar */}
        <div
          onPointerDown={handleHeaderDragStart}
          onPointerMove={handleHeaderDragMove}
          onPointerUp={handleHeaderDragEnd}
          className="flex-shrink-0 flex items-center justify-between px-4 py-2 touch-none"
        >
          <button
            type="button"
            onClick={onMinimize}
            aria-label="Minimize player"
            className="w-10 h-10 -ml-2 flex items-center justify-center rounded-xl text-[var(--text-secondary)] active:bg-white/[0.08]"
          >
            <ChevronDown className="w-6 h-6" />
          </button>

          <div className="w-10 h-1 rounded-full bg-white/20" />

          <button
            type="button"
            onClick={onShare}
            aria-label="Share"
            className="w-10 h-10 -mr-2 flex items-center justify-center rounded-xl text-[var(--text-secondary)] active:bg-white/[0.08]"
          >
            <Share2 className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable wrapper when landscape so user can scroll down over the video */}
        <div
          ref={sheetScrollRef}
          className={`flex-1 min-h-0 flex flex-col ${
            isLandscape ? 'mobile-scroll' : 'overflow-hidden'
          }`}
        >
          {/* 16:9 Stage (Video slot or Audio cover art; controls overlay lives inside stage for both!) */}
          <div
            ref={stageRef}
            className={`relative w-full bg-black flex-shrink-0 overflow-hidden z-[45] ${
              isLandscape ? 'h-[52dvh] max-h-[260px]' : 'aspect-video'
            }`}
          >
            {isAudio && (
              <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-rose-950/40 via-[var(--bg-card)] to-black">
                {task.thumbnail ? (
                  <img
                    src={task.thumbnail}
                    alt={task.title}
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <Music className="w-16 h-16 text-rose-400/80" />
                )}
              </div>
            )}
          </div>

          {/* Metadata + Compact Outside Transport (Shuffle, Prev, Next, Repeat for both video & audio) */}
          <div className="flex-shrink-0 px-4 pt-3 pb-2 space-y-2.5">
            <div>
              <h2 className="text-base font-bold leading-snug line-clamp-2">{task.title}</h2>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5 truncate">
                {task.channel || (isAudio ? 'Audio' : 'Video')}
              </p>
            </div>

            <div className="flex items-center justify-between px-2">
              <button
                type="button"
                onClick={onToggleShuffle}
                aria-label="Shuffle"
                className={`w-11 h-11 flex items-center justify-center rounded-xl active:scale-90 ${
                  isShuffle ? 'text-rose-400 bg-rose-500/10' : 'text-[var(--text-secondary)]'
                }`}
              >
                <Shuffle className="w-4 h-4" />
              </button>

              <button
                type="button"
                disabled={!hasNavigation}
                onClick={onPrevious}
                aria-label="Previous track"
                className="w-11 h-11 flex items-center justify-center rounded-xl disabled:opacity-30 active:scale-90"
              >
                <SkipBack className="w-5 h-5" />
              </button>

              <button
                type="button"
                disabled={!hasNavigation}
                onClick={onNext}
                aria-label="Next track"
                className="w-11 h-11 flex items-center justify-center rounded-xl disabled:opacity-30 active:scale-90"
              >
                <SkipForward className="w-5 h-5" />
              </button>

              <button
                type="button"
                onClick={onCycleRepeat}
                aria-label="Repeat"
                className={`w-11 h-11 flex items-center justify-center rounded-xl active:scale-90 ${
                  repeatMode !== 'off'
                    ? 'text-rose-400 bg-rose-500/10'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                {repeatMode === 'one' ? (
                  <Repeat1 className="w-4 h-4" />
                ) : (
                  <Repeat className="w-4 h-4" />
                )}
              </button>
            </div>

            {/* Section tabs: Up Next (always) + Lyrics (audio only!) */}
            <div className="flex items-center justify-between pt-1 border-t border-[var(--border-subtle)]">
              {isAudio ? (
                <SegmentedPills
                  value={activeTab}
                  onChange={setActiveTab}
                  className="w-fit max-w-full"
                  buttonClassName="px-3 py-1.5 text-xs"
                  options={[
                    {
                      value: 'upnext',
                      label: `Up Next (${playlist.length})`,
                      icon: <ListMusic className="w-3.5 h-3.5" />,
                    },
                    {
                      value: 'lyrics',
                      label: t.player.lyricsTitle ?? 'Lyrics',
                      icon: <Mic2 className="w-3.5 h-3.5" />,
                    },
                  ]}
                />
              ) : (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setActiveTab('upnext')}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-rose-500/15 text-rose-400"
                  >
                    <ListMusic className="w-3.5 h-3.5" />
                    <span>Up Next ({playlist.length})</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Tab Body: Up Next or Lyrics (audio only) */}
          <div className={isLandscape ? 'min-h-[220px]' : 'flex-1 min-h-0 overflow-hidden'}>
            <AnimatePresence mode="wait" initial={false}>
              {activeTab === 'upnext' || !isAudio ? (
                <m.div
                  key="tab-upnext"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.14 }}
                  className={`${isLandscape ? '' : 'h-full mobile-scroll'} px-3 pb-4 space-y-1.5`}
                >
                  {playlist.map((item) => {
                    const isCurrent =
                      item.id === task.id || (task.filePath && item.filePath === task.filePath);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => onSelectTask(item)}
                        className={`w-full flex items-center gap-3 p-2 rounded-xl text-left transition-colors ${
                          isCurrent
                            ? 'bg-rose-500/15 border border-rose-500/30'
                            : 'bg-white/[0.03] active:bg-white/[0.07]'
                        }`}
                      >
                        <div className="w-11 h-11 rounded-xl overflow-hidden bg-black/40 flex-shrink-0 flex items-center justify-center">
                          {item.thumbnail ? (
                            <img
                              src={item.thumbnail}
                              alt={item.title}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <Music className="w-4 h-4 text-rose-400" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div
                            className={`text-xs font-semibold truncate ${
                              isCurrent ? 'text-rose-400' : 'text-[var(--text-primary)]'
                            }`}
                          >
                            {item.title}
                          </div>
                          <div className="text-[11px] text-[var(--text-secondary)] truncate">
                            {item.channel || item.format}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </m.div>
              ) : (
                <m.div
                  key="tab-lyrics"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.14 }}
                  className="h-full relative overflow-hidden"
                >
                  <Suspense fallback={null}>
                    <LyricsStage
                      track={task}
                      videoRef={videoRef}
                      resumePromptTime={resumePromptTime}
                      onPrevious={hasNavigation ? onPrevious : undefined}
                      onNext={hasNavigation ? onNext : undefined}
                      onOwnFullscreenChange={(fs) => {
                        ownLyricsFullscreenRef.current = fs;
                      }}
                      onClose={() => setActiveTab('upnext')}
                    />
                  </Suspense>
                </m.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </m.div>

      {/* Non-maximized In-Stage Overlay Portal (for BOTH Video and Audio!) */}
      {!isFullscreen &&
        stageRect &&
        createPortal(
          <div
            ref={stageOverlayRef}
            onPointerDown={handleStagePointerDown}
            onPointerMove={handleStagePointerMove}
            onPointerUp={handleStagePointerEnd}
            onPointerCancel={handleStagePointerEnd}
            style={{
              position: 'fixed',
              left: `${stageRect.left}px`,
              top: `${stageRect.top}px`,
              width: `${stageRect.width}px`,
              height: `${stageRect.height}px`,
              transform:
                Math.abs(dragY.get()) >= 0.1
                  ? `translate3d(0, ${dragY.get().toFixed(1)}px, 0)`
                  : undefined,
              zIndex: 52,
              touchAction: 'none',
            }}
            className="dark-surface overflow-visible select-none flex flex-col justify-end"
          >
            {!isAudio && activeSubLang && activeCues.length > 0 && (
              <div className="absolute inset-0 pointer-events-none overflow-hidden">
                <SubtitleOverlayWrapper
                  cues={activeCues}
                  subtitleStyle={subtitleStyle}
                  isFullscreen={false}
                  controlsVisible={controlsVisible}
                  containerRef={stageRef}
                  onUpdateStyle={updateSubtitleStyle}
                />
              </div>
            )}

            {seekIndicator && (
              <div
                key={seekIndicator.nonce}
                className={`absolute top-1/2 -translate-y-1/2 pointer-events-none z-20 ${
                  seekIndicator.side === 'left'
                    ? 'left-[22%] -translate-x-1/2'
                    : 'right-[22%] translate-x-1/2'
                }`}
              >
                <div className="px-3.5 py-2 rounded-full bg-black/80 border border-white/25 text-white text-xs font-bold flex items-center gap-1.5 shadow-xl animate-action-feedback">
                  {seekIndicator.side === 'left' ? (
                    <>
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>-{seekIndicator.seconds}s</span>
                    </>
                  ) : (
                    <>
                      <span>+{seekIndicator.seconds}s</span>
                      <RotateCw className="w-3.5 h-3.5" />
                    </>
                  )}
                </div>
              </div>
            )}

            {swipeHud && (
              <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none z-20 px-4 py-2 rounded-2xl bg-black/80 border border-white/25 text-white text-center shadow-2xl">
                <div className="text-sm font-bold font-mono">
                  {formatDuration(swipeHud.target)}{' '}
                  <span className="text-white/60 text-xs">/ {formatDuration(duration)}</span>
                </div>
                <div className="text-[11px] font-mono text-rose-300">
                  {formatSignedDelta(swipeHud.delta)}
                </div>
              </div>
            )}

            {renderResumePrompt(false)}

            <AnimatePresence>
              {controlsVisible && (
                <m.div
                  key="stage-bottom-controls"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.16, ease: [0.23, 1, 0.32, 1] }}
                >
                  {renderInStageBottomControls(false)}
                </m.div>
              )}
            </AnimatePresence>
          </div>,
          document.body
        )}

      {/* Immersive Fullscreen Overlay Portal (works for BOTH Video and Audio!) */}
      {createPortal(
        <AnimatePresence>
          {isFullscreen && (
            <m.div
              key="player-fullscreen-overlay"
              ref={fsContainerRef}
              initial={{ opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.985 }}
              transition={{ duration: 0.22, ease: [0.23, 1, 0.32, 1] }}
              onPointerDown={handleStagePointerDown}
              onPointerMove={handleStagePointerMove}
              onPointerUp={handleStagePointerEnd}
              onPointerCancel={handleStagePointerEnd}
              className={`dark-surface fixed inset-0 z-[65] select-none touch-none flex flex-col justify-between ${
                isAudio ? 'bg-[#0b0d14]' : ''
              }`}
            >
              {/* Full-bleed blurred cover art or embedded lyrics for Audio fullscreen (keeps media fullscreen control bar) */}
              {isAudio && showFullscreenLyrics ? (
                <div className="absolute inset-0 z-[15] overflow-hidden touch-pan-y">
                  <Suspense fallback={null}>
                    <LyricsStage
                      track={task}
                      videoRef={videoRef}
                      embedded={true}
                      isFullscreen={true}
                      controlsVisible={controlsVisible}
                      resumePromptTime={resumePromptTime}
                      onPrevious={hasNavigation ? onPrevious : undefined}
                      onNext={hasNavigation ? onNext : undefined}
                      onClose={() => setShowFullscreenLyrics(false)}
                    />
                  </Suspense>
                </div>
              ) : isAudio ? (
                <div className="absolute inset-0 pointer-events-none flex items-center justify-center overflow-hidden">
                  {task.thumbnail ? (
                    <>
                      <div
                        aria-hidden="true"
                        className="absolute inset-0"
                        style={{
                          background:
                            'radial-gradient(85% 65% at 50% 35%, color-mix(in srgb, var(--accent-pink) 24%, transparent) 0%, rgba(11, 13, 20, 0.88) 65%, #07090f 100%)',
                        }}
                      />
                      <img
                        src={task.thumbnail}
                        alt={task.title}
                        className="relative z-[1] w-[min(78vw,340px)] aspect-square rounded-3xl object-cover shadow-2xl border border-white/15"
                      />
                    </>
                  ) : (
                    <div className="w-48 h-48 rounded-3xl bg-white/10 border border-white/15 flex items-center justify-center">
                      <Music className="w-20 h-20 text-rose-400" />
                    </div>
                  )}
                </div>
              ) : null}

              {!isAudio && activeSubLang && activeCues.length > 0 && (
                <div className="absolute inset-0 pointer-events-none overflow-hidden">
                  <SubtitleOverlayWrapper
                    cues={activeCues}
                    subtitleStyle={subtitleStyle}
                    isFullscreen={true}
                    controlsVisible={controlsVisible}
                    containerRef={fsContainerRef}
                    onUpdateStyle={updateSubtitleStyle}
                  />
                </div>
              )}

              {seekIndicator && (
                <div
                  key={seekIndicator.nonce}
                  className={`absolute top-1/2 -translate-y-1/2 pointer-events-none z-[68] ${
                    seekIndicator.side === 'left'
                      ? 'left-[20%] -translate-x-1/2'
                      : 'right-[20%] translate-x-1/2'
                  }`}
                >
                  <div className="px-4 py-2.5 rounded-full bg-black/80 border border-white/25 text-white text-sm font-bold flex items-center gap-2 shadow-2xl animate-action-feedback">
                    {seekIndicator.side === 'left' ? (
                      <>
                        <RotateCcw className="w-4 h-4" />
                        <span>-{seekIndicator.seconds}s</span>
                      </>
                    ) : (
                      <>
                        <span>+{seekIndicator.seconds}s</span>
                        <RotateCw className="w-4 h-4" />
                      </>
                    )}
                  </div>
                </div>
              )}

              {swipeHud && (
                <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none z-[68] px-5 py-2.5 rounded-2xl bg-black/80 border border-white/25 text-white text-center shadow-2xl">
                  <div className="text-base font-bold font-mono">
                    {formatDuration(swipeHud.target)}{' '}
                    <span className="text-white/60 text-xs">/ {formatDuration(duration)}</span>
                  </div>
                  <div className="text-xs font-mono text-rose-300">
                    {formatSignedDelta(swipeHud.delta)}
                  </div>
                </div>
              )}

              <AnimatePresence>
                {controlsVisible && (
                  <m.div
                    key="fs-top-bar"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.16, ease: [0.23, 1, 0.32, 1] }}
                    className={`pointer-events-none absolute top-0 inset-x-0 z-10 flex items-center justify-between gap-3 px-4 pt-3 pb-6 bg-gradient-to-b from-black/80 via-black/40 to-transparent text-white ${
                      isAudio && showFullscreenLyrics ? 'pr-48' : ''
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white truncate">{task.title}</p>
                      <p className="text-[11px] text-white/75 truncate">{task.channel || 'Video'}</p>
                    </div>
                  </m.div>
                )}
              </AnimatePresence>

              {renderResumePrompt(true)}

              <AnimatePresence>
                {controlsVisible && (
                  <m.div
                    key="fs-bottom-controls"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.16, ease: [0.23, 1, 0.32, 1] }}
                    className="absolute bottom-0 inset-x-0 z-20"
                  >
                    {renderInStageBottomControls(true)}
                  </m.div>
                )}
              </AnimatePresence>
            </m.div>
          )}
        </AnimatePresence>,
        document.body
      )}
    </>
  );
};
