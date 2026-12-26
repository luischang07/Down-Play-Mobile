import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence } from 'motion/react';
import { Music } from 'lucide-react';
import { DownloadTask, ResumePlaybackMode } from '../shared/types';
import { PlatformService, SidecarSubtitle } from '../infrastructure/platform/platform';
import type { RepeatMode, VideoSlotRect } from '../shared/types';
import { parseVttCues, VttCue } from '../features/player/domain/subtitleStyle';
import {
  loadPlaybackPosition,
  savePlaybackPosition,
  clearPlaybackPosition,
  shouldPromptResume,
  resolveMediaIsMusic,
} from '../infrastructure/storage/playbackProgress';
import { PlayerSheet, FullscreenGestureVisual } from './PlayerSheet';
import type { VideoZoomTransform } from './playerGestureMath';

import { MiniPlayerStrip } from './MiniPlayerStrip';
import { isSafeLocalSidecarUrl, isSafeMediaImageUrl } from '../shared/lib/safeUrl';
import { getPlaybackTime, resetPlaybackTime, setPlaybackTime } from './playbackTimeStore';
import { useLanguage } from '../app/providers/LanguageContext';

interface PlayerHostProps {
  task: DownloadTask | null;
  playlist: DownloadTask[];
  viewMode: 'full' | 'mini';
  streamNonce?: number;
  autoPlay?: boolean;
  resumePlayback?: ResumePlaybackMode;
  isShuffle: boolean;
  repeatMode: RepeatMode;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onSelectTask: (task: DownloadTask) => void;
  onPrevious: () => void;
  onNext: () => void;
  onTrackEnded: () => void;
  onMinimize: () => void;
  onExpand: () => void;
  onClose: () => void;
  onCloseWithUndo: () => void;
  onStripReady: (strip: React.ReactNode) => void;
  exitFullscreenRef?: React.MutableRefObject<(() => boolean) | null>;
}

const STATIC_VIDEO_WRAP_STYLE: React.CSSProperties = {
  position: 'fixed',
  left: 0,
  top: 0,
  overflow: 'hidden',
  transformOrigin: 'center center',
  willChange: 'transform',
  backgroundColor: '#000',
  pointerEvents: 'none',
};

const STATIC_FS_BACKDROP_STYLE: React.CSSProperties = {
  position: 'fixed',
  inset: 0,
  backgroundColor: '#000',
  zIndex: 59,
  pointerEvents: 'none',
  display: 'none',
  opacity: 0,
};

const STATIC_VIDEO_INNER_STYLE: React.CSSProperties = {
  width: '100%',
  height: '100%',
  objectFit: 'contain',
  transformOrigin: 'center center',
  pointerEvents: 'none',
};

export const PlayerHost: React.FC<PlayerHostProps> = ({
  task,
  playlist,
  viewMode,
  streamNonce,
  autoPlay = true,
  resumePlayback = 'non-music',
  isShuffle,
  repeatMode,
  onToggleShuffle,
  onCycleRepeat,
  onSelectTask,
  onPrevious,
  onNext,
  onTrackEnded,
  onMinimize,
  onExpand,
  onClose: _onClose,
  onCloseWithUndo,
  onStripReady,
  exitFullscreenRef,
}) => {
  const { t } = useLanguage();
  const fsBackdropRef = useRef<HTMLDivElement | null>(null);
  const videoWrapRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const videoZoomRef = useRef<VideoZoomTransform>({ scale: 1, tx: 0, ty: 0 });
  const zoomSnapTimerRef = useRef<number | null>(null);
  const fsGestureRef = useRef<FullscreenGestureVisual>({
    mode: 'none',
    translateY: 0,
    scale: 1,
    backdropOpacity: 1,
    borderRadius: 0,
  });
  const fsGestureTimerRef = useRef<number | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [videoResolution, setVideoResolution] = useState('');
  const [isSystemPip, setIsSystemPip] = useState(false);
  const [resumePromptTime, setResumePromptTime] = useState<number | null>(null);
  const [subtitles, setSubtitles] = useState<SidecarSubtitle[]>([]);
  const [activeSubLang, setActiveSubLang] = useState<string | null>(null);
  const [activeCues, setActiveCues] = useState<VttCue[]>([]);

  const subtitlePrefRef = useRef<{ enabled: boolean; lang: string | null }>(
    (() => {
      try {
        const raw = localStorage.getItem('downplay_subtitle_pref_v1');
        if (raw) {
          const parsed = JSON.parse(raw);
          return {
            enabled: Boolean(parsed?.enabled),
            lang: typeof parsed?.lang === 'string' && parsed.lang ? parsed.lang : null,
          };
        }
      } catch {
        // ignore
      }
      return { enabled: false, lang: null };
    })()
  );

  const handleSelectSubLang = useCallback((lang: string | null) => {
    setActiveSubLang(lang);
    const nextPref = {
      enabled: lang !== null,
      lang: lang ?? subtitlePrefRef.current.lang,
    };
    subtitlePrefRef.current = nextPref;
    try {
      localStorage.setItem('downplay_subtitle_pref_v1', JSON.stringify(nextPref));
    } catch {
      // ignore
    }
  }, []);

  const fullStageRectRef = useRef<VideoSlotRect | null>(null);
  const stageDragOffsetYRef = useRef(0);
  const isFullscreenRef = useRef(false);
  const lastSavedPosAtRef = useRef<number>(0);
  const userPausedRef = useRef(false);

  const isAudio = task?.format === 'audio';
  const viewModeRef = useRef(viewMode);
  const isAudioRef = useRef(isAudio);
  const isSystemPipRef = useRef(isSystemPip);
  viewModeRef.current = viewMode;
  isAudioRef.current = isAudio;
  isSystemPipRef.current = isSystemPip;

  // Subscribe to native Android OS Picture-in-Picture transitions
  useEffect(() => {
    return PlatformService.subscribePipModeChanged((active) => {
      setIsSystemPip(active);
    });
  }, []);

  // Enable YouTube-style auto-PiP when leaving the app while actively playing
  useEffect(() => {
    const shouldAutoPip = Boolean(task && viewMode === 'full' && isPlaying);
    PlatformService.setAutoPip(shouldAutoPip);
    return () => {
      PlatformService.setAutoPip(false);
    };
  }, [task?.id, viewMode, isPlaying]);

  useEffect(() => {
    if (viewMode === 'full' && videoRef.current) {
      const vid = videoRef.current;
      setPlaybackTime(
        vid.currentTime || 0,
        Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration : undefined
      );
    }
  }, [viewMode]);

  useEffect(() => {
    userPausedRef.current = !autoPlay;
    setVideoResolution('');
    setDuration(0);
    resetPlaybackTime();
  }, [task?.id, task?.filePath, autoPlay]);

  // Keep playing seamlessly in background when user backgrounds/locks phone
  // (overrules Chromium WebView background auto-pause on video tracks without an 80ms gap)
  useEffect(() => {
    const resumeIfBackgroundAutoPaused = () => {
      if (document.hidden && !userPausedRef.current) {
        const vid = videoRef.current;
        if (vid && vid.paused && !vid.ended && vid.src) {
          vid.play().catch(() => {});
        }
      }
    };
    const onVisChange = () => {
      if (!document.hidden || userPausedRef.current) return;
      resumeIfBackgroundAutoPaused();
      if (bgResumeTimerRef.current !== null) {
        window.clearTimeout(bgResumeTimerRef.current);
      }
      bgResumeTimerRef.current = window.setTimeout(() => {
        bgResumeTimerRef.current = null;
        resumeIfBackgroundAutoPaused();
      }, 25);
    };
    document.addEventListener('visibilitychange', onVisChange);
    return () => document.removeEventListener('visibilitychange', onVisChange);
  }, []);

  const appliedRef = useRef<{
    el: HTMLDivElement | null;
    visible: boolean;
    width: string;
    height: string;
    radius: string;
    zIndex: string;
  }>({ el: null, visible: false, width: '', height: '', radius: '', zIndex: '' });

  const src = task?.filePath ? PlatformService.getStreamUrl(task.filePath, streamNonce) : '';
  const mediaKey = task?.filePath || task?.id || '';

  const applyVideoZoom = useCallback(
    (zoom: VideoZoomTransform, animateSnap = false) => {
      videoZoomRef.current = zoom;
      const vid = videoRef.current;
      if (!vid) return;
      if (zoomSnapTimerRef.current !== null) {
        window.clearTimeout(zoomSnapTimerRef.current);
        zoomSnapTimerRef.current = null;
      }
      if (animateSnap) {
        vid.style.transition = 'transform 200ms cubic-bezier(0.23, 1, 0.32, 1)';
        zoomSnapTimerRef.current = window.setTimeout(() => {
          zoomSnapTimerRef.current = null;
          if (videoRef.current) videoRef.current.style.transition = '';
        }, 220);
      } else {
        vid.style.transition = '';
      }
      const isIdentity =
        zoom.scale <= 1.001 &&
        zoom.scale >= 0.999 &&
        Math.abs(zoom.tx) < 0.25 &&
        Math.abs(zoom.ty) < 0.25;
      vid.style.transform = isIdentity
        ? ''
        : `translate3d(${zoom.tx.toFixed(1)}px, ${zoom.ty.toFixed(1)}px, 0) scale(${zoom.scale.toFixed(4)})`;
    },
    []
  );

  const syncVideoElementStyle = useCallback(() => {
    const wrap = videoWrapRef.current;
    const backdrop = fsBackdropRef.current;
    if (!wrap) return;
    const applied = appliedRef.current;
    if (applied.el !== wrap) {
      applied.el = wrap;
      applied.visible = false;
      applied.width = '';
      applied.height = '';
      applied.radius = '';
      applied.zIndex = '';
    }
    const hideBackdrop = () => {
      if (backdrop && backdrop.style.display !== 'none') {
        backdrop.style.display = 'none';
        backdrop.style.opacity = '0';
      }
    };
    const hideVideo = () => {
      hideBackdrop();
      if (applied.visible || applied.width !== '1px') {
        wrap.style.transform = 'translate3d(-9999px, -9999px, 0)';
        wrap.style.width = '1px';
        wrap.style.height = '1px';
        wrap.style.opacity = '0';
        applied.visible = false;
        applied.width = '1px';
        applied.height = '1px';
      }
    };

    if (isAudioRef.current) {
      hideVideo();
      return;
    }

    const mode = viewModeRef.current;
    const fsGesture = fsGestureRef.current;
    let left: number;
    let top: number;
    let scale = 1;
    let widthCss: string;
    let heightCss: string;
    let radius: string;
    let zIndex: string;

    if (isSystemPipRef.current) {
      hideBackdrop();
      left = 0;
      top = 0;
      widthCss = '100vw';
      heightCss = '100vh';
      radius = '0px';
      zIndex = '90';
    } else if (mode === 'full' && isFullscreenRef.current) {
      if (backdrop) {
        backdrop.style.display = 'block';
        backdrop.style.zIndex = '59';
        backdrop.style.opacity = String(
          fsGesture.mode === 'exit' ? fsGesture.backdropOpacity : 1
        );
      }
      left = 0;
      top = fsGesture.mode === 'exit' ? fsGesture.translateY : 0;
      scale = fsGesture.mode === 'exit' ? fsGesture.scale : 1;
      widthCss = '100vw';
      heightCss = '100vh';
      radius = fsGesture.mode === 'exit' ? `${fsGesture.borderRadius}px` : '0px';
      zIndex = '60';
    } else {
      const rect = mode === 'full' ? fullStageRectRef.current : null;
      if (!rect) {
        hideVideo();
        return;
      }
      if (fsGesture.mode === 'enter' && fsGesture.backdropOpacity > 0.005) {
        if (backdrop) {
          backdrop.style.display = 'block';
          backdrop.style.zIndex = '50';
          backdrop.style.opacity = String(fsGesture.backdropOpacity);
        }
      } else {
        hideBackdrop();
      }
      left = rect.left;
      top =
        rect.top +
        stageDragOffsetYRef.current +
        (fsGesture.mode === 'enter' ? fsGesture.translateY : 0);
      scale = fsGesture.mode === 'enter' ? fsGesture.scale : 1;
      widthCss = `${rect.width}px`;
      heightCss = `${rect.height}px`;
      radius = '0px';
      zIndex = fsGesture.mode === 'enter' ? '51' : '41';
    }

    // Pure GPU transform update every frame; only write layout properties when dimensions/mode actually change
    wrap.style.transform =
      Math.abs(scale - 1) > 0.0005
        ? `translate3d(${left.toFixed(1)}px, ${top.toFixed(1)}px, 0) scale(${scale.toFixed(4)})`
        : `translate3d(${left.toFixed(1)}px, ${top.toFixed(1)}px, 0)`;
    if (!applied.visible) {
      wrap.style.opacity = '1';
      applied.visible = true;
    }
    if (applied.width !== widthCss) {
      wrap.style.width = widthCss;
      applied.width = widthCss;
    }
    if (applied.height !== heightCss) {
      wrap.style.height = heightCss;
      applied.height = heightCss;
    }
    if (applied.radius !== radius) {
      wrap.style.borderRadius = radius;
      applied.radius = radius;
    }
    if (applied.zIndex !== zIndex) {
      wrap.style.zIndex = zIndex;
      applied.zIndex = zIndex;
    }
  }, []);

  const applyFullscreenGestureVisual = useCallback(
    (visual: FullscreenGestureVisual) => {
      fsGestureRef.current = visual;
      if (fsGestureTimerRef.current !== null) {
        window.clearTimeout(fsGestureTimerRef.current);
        fsGestureTimerRef.current = null;
      }
      const wrap = videoWrapRef.current;
      const backdrop = fsBackdropRef.current;
      if (visual.animate) {
        if (wrap) {
          wrap.style.transition =
            'transform 220ms cubic-bezier(0.23, 1, 0.32, 1), border-radius 220ms cubic-bezier(0.23, 1, 0.32, 1)';
        }
        if (backdrop) {
          backdrop.style.transition = 'opacity 220ms cubic-bezier(0.23, 1, 0.32, 1)';
        }
        fsGestureTimerRef.current = window.setTimeout(() => {
          fsGestureTimerRef.current = null;
          if (videoWrapRef.current) videoWrapRef.current.style.transition = '';
          if (fsBackdropRef.current) fsBackdropRef.current.style.transition = '';
        }, 240);
      } else {
        if (wrap) wrap.style.transition = '';
        if (backdrop) backdrop.style.transition = '';
      }
      syncVideoElementStyle();
    },
    [syncVideoElementStyle]
  );

  const handleFullStageRect = useCallback(
    (rect: VideoSlotRect | null) => {
      fullStageRectRef.current = rect;
      if (viewModeRef.current === 'full') {
        syncVideoElementStyle();
      }
    },
    [syncVideoElementStyle]
  );

  const handleStageDragOffsetChange = useCallback((offsetY: number) => {
    stageDragOffsetYRef.current = offsetY;
    if (
      viewModeRef.current !== 'full' ||
      isFullscreenRef.current ||
      isSystemPipRef.current ||
      isAudioRef.current
    ) {
      return;
    }
    const wrap = videoWrapRef.current;
    const rect = fullStageRectRef.current;
    if (!wrap || !rect) return;
    wrap.style.transform = `translate3d(${rect.left}px, ${rect.top + offsetY}px, 0)`;
  }, []);

  const fsTransitionTimerRef = useRef<number | null>(null);
  const bgResumeTimerRef = useRef<number | null>(null);

  const handleFullscreenChange = useCallback(
    (fs: boolean) => {
      stageDragOffsetYRef.current = 0;
      fsGestureRef.current = {
        mode: 'none',
        translateY: 0,
        scale: 1,
        backdropOpacity: 1,
        borderRadius: 0,
      };
      if (fsGestureTimerRef.current !== null) {
        window.clearTimeout(fsGestureTimerRef.current);
        fsGestureTimerRef.current = null;
      }
      if (fsTransitionTimerRef.current !== null) {
        window.clearTimeout(fsTransitionTimerRef.current);
        fsTransitionTimerRef.current = null;
      }
      if (!fs) {
        applyVideoZoom({ scale: 1, tx: 0, ty: 0 }, false);
      }
      isFullscreenRef.current = fs;
      const wrap = videoWrapRef.current;
      const backdrop = fsBackdropRef.current;
      if (wrap) wrap.style.transition = '';
      if (backdrop) backdrop.style.transition = '';
      syncVideoElementStyle();

      // YouTube-style zoom-in arrival when entering fullscreen (GPU transform + opacity only)
      if (fs && wrap && !isAudioRef.current) {
        wrap.style.transition = 'none';
        wrap.style.transform = 'translate3d(0px, 18px, 0) scale(0.88)';
        if (backdrop) {
          backdrop.style.transition = 'none';
          backdrop.style.opacity = '0.2';
        }
        void wrap.offsetWidth;
        wrap.style.transition = 'transform 240ms cubic-bezier(0.23, 1, 0.32, 1)';
        wrap.style.transform = 'translate3d(0px, 0px, 0) scale(1)';
        if (backdrop) {
          backdrop.style.transition = 'opacity 220ms cubic-bezier(0.23, 1, 0.32, 1)';
          backdrop.style.opacity = '1';
        }
        fsTransitionTimerRef.current = window.setTimeout(() => {
          fsTransitionTimerRef.current = null;
          if (videoWrapRef.current) videoWrapRef.current.style.transition = '';
          if (fsBackdropRef.current) fsBackdropRef.current.style.transition = '';
        }, 260);
      }
    },
    [applyVideoZoom, syncVideoElementStyle]
  );

  useEffect(() => {
    return () => {
      if (fsTransitionTimerRef.current !== null) {
        window.clearTimeout(fsTransitionTimerRef.current);
        fsTransitionTimerRef.current = null;
      }
      if (fsGestureTimerRef.current !== null) {
        window.clearTimeout(fsGestureTimerRef.current);
        fsGestureTimerRef.current = null;
      }
      if (bgResumeTimerRef.current !== null) {
        window.clearTimeout(bgResumeTimerRef.current);
        bgResumeTimerRef.current = null;
      }
      if (zoomSnapTimerRef.current !== null) {
        window.clearTimeout(zoomSnapTimerRef.current);
        zoomSnapTimerRef.current = null;
      }
    };
  }, []);

  useLayoutEffect(() => {
    if (viewMode !== 'full' || isSystemPip || isAudio) {
      stageDragOffsetYRef.current = 0;
      fsGestureRef.current = {
        mode: 'none',
        translateY: 0,
        scale: 1,
        backdropOpacity: 1,
        borderRadius: 0,
      };
      applyVideoZoom({ scale: 1, tx: 0, ty: 0 }, false);
    }
    syncVideoElementStyle();
    const onResize = () => syncVideoElementStyle();
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, [applyVideoZoom, syncVideoElementStyle, viewMode, isAudio, isSystemPip, task?.id]);

  // Reset zoom on track change
  useEffect(() => {
    applyVideoZoom({ scale: 1, tx: 0, ty: 0 }, false);
  }, [task?.id, applyVideoZoom]);

  // Load sidecar subtitles when track changes (preserving user's subtitle enabled/lang preference)
  useEffect(() => {
    setSubtitles([]);
    setActiveSubLang(null);
    setActiveCues([]);
    if (!task?.filePath) return;

    let cancelled = false;
    PlatformService.getSidecarMedia(task.filePath)
      .then((info) => {
        if (cancelled) return;
        const subs = info.subtitles || [];
        setSubtitles(subs);
        if (subtitlePrefRef.current.enabled && subs.length > 0) {
          const preferred = subtitlePrefRef.current.lang;
          const exact = preferred ? subs.find((s) => s.lang === preferred) : undefined;
          const basePref = preferred ? preferred.split(/[-_]/)[0].toLowerCase() : '';
          const baseMatch =
            !exact && basePref
              ? subs.find((s) => s.lang.split(/[-_]/)[0].toLowerCase() === basePref)
              : undefined;
          setActiveSubLang((exact ?? baseMatch ?? subs[0]).lang);
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [task?.filePath]);

  // Fetch VTT cues when subtitle language selected
  useEffect(() => {
    if (!activeSubLang) {
      setActiveCues([]);
      return;
    }
    const found = subtitles.find((s) => s.lang === activeSubLang);
    if (!found || !isSafeLocalSidecarUrl(found.url)) {
      setActiveCues([]);
      return;
    }
    let cancelled = false;
    fetch(found.url)
      .then((r) => r.text())
      .then((txt) => {
        if (!cancelled) setActiveCues(parseVttCues(txt));
      })
      .catch(() => {
        if (!cancelled) setActiveCues([]);
      });
    return () => {
      cancelled = true;
    };
  }, [activeSubLang, subtitles]);

  // Resume prompt check
  useEffect(() => {
    if (!task || !mediaKey) {
      setResumePromptTime(null);
      return;
    }
    const saved = loadPlaybackPosition(mediaKey);
    const isMusic = resolveMediaIsMusic(mediaKey, task.format);
    if (
      saved &&
      shouldPromptResume({
        mode: resumePlayback,
        isMusic,
        savedTime: saved.currentTime,
        duration: saved.duration || task.duration || 0,
      })
    ) {
      setResumePromptTime(saved.currentTime);
    } else {
      setResumePromptTime(null);
    }
  }, [mediaKey, task?.format, task?.hasLyrics, task?.duration, resumePlayback]);

  const syncNativePlaybackState = useCallback(
    (overridePosSec?: number, overridePlaying?: boolean) => {
      if (!task) return;
      const vid = videoRef.current;
      const livePos =
        typeof overridePosSec === 'number' && Number.isFinite(overridePosSec)
          ? overridePosSec
          : vid && Number.isFinite(vid.currentTime)
            ? vid.currentTime
            : getPlaybackTime().currentTime;
      const liveDur =
        vid && Number.isFinite(vid.duration) && vid.duration > 0
          ? vid.duration
          : duration || task.duration || 0;
      const livePlaying =
        typeof overridePlaying === 'boolean'
          ? overridePlaying
          : vid
            ? !vid.paused && !vid.ended
            : isPlaying;
      PlatformService.updatePlaybackState({
        title: task.title,
        artist: task.channel || (isAudio ? t.library.typeAudio : t.library.typeVideo),
        artworkUrl: task.thumbnail || null,
        durationMs: Math.round(liveDur * 1000),
        positionMs: Math.round(Math.max(0, livePos) * 1000),
        isPlaying: livePlaying,
        hasPrevious: playlist.length > 1,
        hasNext: playlist.length > 1,
      });
    },
    [task, isAudio, duration, isPlaying, playlist.length]
  );

  // Sync Media3 PlaybackService
  useEffect(() => {
    if (!task) {
      PlatformService.stopPlaybackService();
      return;
    }
    syncNativePlaybackState();
  }, [task?.id, task?.title, task?.channel, task?.thumbnail, isAudio, isPlaying, duration, playlist.length]);

  // Subscribe to lock-screen / notification transport actions
  useEffect(() => {
    return PlatformService.subscribePlaybackActions((action, posMs) => {
      const vid = videoRef.current;
      if (!vid) return;
      if (action === 'play') {
        userPausedRef.current = false;
        const attemptReloadAndPlay = () => {
          const resumeAt = Number.isFinite(vid.currentTime) ? vid.currentTime : 0;
          const onReady = () => {
            if (resumeAt > 0.2 && (!Number.isFinite(vid.duration) || resumeAt < vid.duration)) {
              try {
                vid.currentTime = resumeAt;
              } catch {
                // ignore seek error before seekable
              }
            }
            vid.play().then(() => syncNativePlaybackState(undefined, true)).catch(() => {});
          };
          vid.addEventListener('loadedmetadata', onReady, { once: true });
          vid.load();
        };
        if (vid.readyState < 2) {
          attemptReloadAndPlay();
        } else {
          vid.play()
            .then(() => syncNativePlaybackState(undefined, true))
            .catch(() => {
              attemptReloadAndPlay();
            });
        }
      } else if (action === 'pause') {
        userPausedRef.current = true;
        vid.pause();
      } else if (action === 'next') {
        onNext();
      } else if (action === 'previous') {
        onPrevious();
      } else if (action === 'seekTo' && typeof posMs === 'number') {
        const targetSec = Math.max(0, Math.min(vid.duration || posMs / 1000, posMs / 1000));
        vid.currentTime = targetSec;
        setPlaybackTime(targetSec, Number.isFinite(vid.duration) ? vid.duration : undefined);
        syncNativePlaybackState(targetSec);
      }
    });
  }, [onNext, onPrevious, syncNativePlaybackState]);

  const togglePlay = useCallback(() => {
    const vid = videoRef.current;
    if (!vid) return;
    if (vid.paused) {
      userPausedRef.current = false;
      vid.play().catch(() => {});
    } else {
      userPausedRef.current = true;
      vid.pause();
    }
  }, []);

  const changePlaybackRate = useCallback((rate: number) => {
    setPlaybackRate(rate);
    if (videoRef.current) {
      videoRef.current.playbackRate = rate;
    }
  }, []);

  const handleEnterPip = useCallback(async () => {
    const vid = videoRef.current;
    const w = !isAudio && vid && vid.videoWidth > 0 ? vid.videoWidth : 16;
    const h = !isAudio && vid && vid.videoHeight > 0 ? vid.videoHeight : 9;
    // Paint the opaque PiP backdrop BEFORE Android shrinks the activity so
    // underlying app views never flash through during the PiP transition.
    setIsSystemPip(true);
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
    );
    const entered = await PlatformService.enterSystemPip(w, h);
    if (!entered) {
      setIsSystemPip(false);
    }
  }, [isAudio]);

  const seekTo = useCallback((t: number) => {
    const vid = videoRef.current;
    if (!vid) return;
    vid.currentTime = Math.max(0, Math.min(vid.duration || t, t));
  }, []);

  const skipBy = useCallback((delta: number) => {
    const vid = videoRef.current;
    if (!vid) return;
    vid.currentTime = Math.max(0, Math.min(vid.duration || 0, vid.currentTime + delta));
  }, []);

  // Provide MiniPlayerStrip to BottomStack when minimized
  useEffect(() => {
    if (!task || viewMode !== 'mini') {
      onStripReady(null);
      return;
    }
    const idx = playlist.findIndex(
      (i) => i.id === task.id || (task.filePath && i.filePath === task.filePath)
    );
    const prevTask =
      playlist.length > 1
        ? playlist[(idx - 1 + playlist.length) % playlist.length]
        : undefined;
    const nextTask =
      playlist.length > 1 ? playlist[(idx + 1) % playlist.length] : undefined;

    onStripReady(
      <MiniPlayerStrip
        task={task}
        isPlaying={isPlaying}
        hasPrevious={playlist.length > 1}
        hasNext={playlist.length > 1}
        prevTitle={prevTask?.title}
        nextTitle={nextTask?.title}
        onTogglePlay={togglePlay}
        onPrevious={onPrevious}
        onNext={onNext}
        onExpand={onExpand}
        onCloseWithUndo={onCloseWithUndo}
      />
    );
  }, [
    task,
    viewMode,
    playlist,
    isPlaying,
    togglePlay,
    onPrevious,
    onNext,
    onExpand,
    onCloseWithUndo,
    onStripReady,
  ]);

  if (!task) return null;

  return (
    <>
      {/* Fullscreen dark backdrop scrim behind video so swipe-down drag reveals underlying sheet */}
      <div ref={fsBackdropRef} style={STATIC_FS_BACKDROP_STYLE} aria-hidden="true" />
      {/* Single persistent <video> inside a clipped GPU-positioned wrapper — supports focal pinch zoom & swipe transitions */}
      <div ref={videoWrapRef} style={STATIC_VIDEO_WRAP_STYLE}>
        <video
          ref={videoRef}
          src={src}
          autoPlay={autoPlay}
          playsInline
          onPlay={() => {
          if (bgResumeTimerRef.current !== null) {
            window.clearTimeout(bgResumeTimerRef.current);
            bgResumeTimerRef.current = null;
          }
          userPausedRef.current = false;
          setIsPlaying(true);
        }}
        onPause={(e) => {
          const vid = e.currentTarget;
          // If WebView auto-paused a video track on backgrounding, resume immediately (0ms) so audio doesn't cut
          if (document.hidden && !userPausedRef.current && !vid.ended) {
            vid.play().catch(() => {});
            if (bgResumeTimerRef.current !== null) {
              window.clearTimeout(bgResumeTimerRef.current);
            }
            bgResumeTimerRef.current = window.setTimeout(() => {
              bgResumeTimerRef.current = null;
              if (!userPausedRef.current && videoRef.current?.paused && !videoRef.current.ended) {
                videoRef.current.play().catch(() => {});
              }
            }, 30);
            return;
          }
          setIsPlaying(false);
          const t = vid.currentTime;
          const d = vid.duration;
          if (mediaKey && Number.isFinite(d) && d > 0) {
            savePlaybackPosition(mediaKey, t, d);
            lastSavedPosAtRef.current = performance.now();
          }
        }}
        onLoadedMetadata={(e) => {
          const vid = e.currentTarget;
          const d = vid.duration;
          if (Number.isFinite(d)) setDuration(d);
          vid.playbackRate = playbackRate;
          if (vid.videoHeight > 0) {
            setVideoResolution(vid.videoHeight >= 2160 ? '4K' : `${vid.videoHeight}p`);
          }
          let initialTime = vid.currentTime || 0;
          if (!autoPlay && mediaKey && Number.isFinite(d) && d > 0) {
            const saved = loadPlaybackPosition(mediaKey);
            if (saved && saved.currentTime > 0 && saved.currentTime < d - 1) {
              vid.currentTime = saved.currentTime;
              initialTime = saved.currentTime;
            }
          }
          setPlaybackTime(initialTime, Number.isFinite(d) ? d : 0);
        }}
        onSeeked={(e) => {
          const t = e.currentTarget.currentTime;
          const d = e.currentTarget.duration;
          setPlaybackTime(t, Number.isFinite(d) ? d : undefined);
          syncNativePlaybackState(t);
        }}
        onTimeUpdate={(e) => {
          const t = e.currentTarget.currentTime;
          const d = e.currentTarget.duration;
          // Push to external playbackTimeStore so only subscribed scrubber/time/subtitle leaves re-render
          setPlaybackTime(t, Number.isFinite(d) ? d : undefined);
          // Throttle playback position saves to every 3s
          const now = performance.now();
          if (mediaKey && Number.isFinite(d) && d > 0 && now - lastSavedPosAtRef.current >= 3000) {
            lastSavedPosAtRef.current = now;
            savePlaybackPosition(mediaKey, t, d);
          }
        }}
        onEnded={() => {
          if (mediaKey) clearPlaybackPosition(mediaKey);
          onTrackEnded();
        }}
        style={STATIC_VIDEO_INNER_STYLE}
      />
      </div>

      <AnimatePresence>
        {viewMode === 'full' && (
          <PlayerSheet
            task={task}
            playlist={playlist}
            isAudio={isAudio}
            isSystemPip={isSystemPip}
            isPlaying={isPlaying}
            duration={duration}
            isShuffle={isShuffle}
            repeatMode={repeatMode}
            subtitles={subtitles}
            activeSubLang={activeSubLang}
            activeCues={activeCues}
            playbackRate={playbackRate}
            videoResolution={videoResolution}
            videoRef={videoRef}
            resumePromptTime={resumePromptTime}
            onResumeContinue={() => {
              if (resumePromptTime !== null) seekTo(resumePromptTime);
              const vid = videoRef.current;
              if (vid && vid.paused) {
                userPausedRef.current = false;
                vid.play().catch(() => {});
              }
              setResumePromptTime(null);
            }}
            onResumeStartOver={() => {
              seekTo(0);
              setResumePromptTime(null);
            }}
            onResumeDismiss={() => setResumePromptTime(null)}
            onTogglePlay={togglePlay}
            onSeek={seekTo}
            onSkipBy={skipBy}
            onPrevious={onPrevious}
            onNext={onNext}
            onToggleShuffle={onToggleShuffle}
            onCycleRepeat={onCycleRepeat}
            onChangeSpeed={changePlaybackRate}
            onSelectSubLang={handleSelectSubLang}
            onSelectTask={onSelectTask}
            onShare={() => task.filePath && PlatformService.shareFile(task.filePath)}
            onMinimize={onMinimize}
            onEnterPip={handleEnterPip}
            onStageRectChange={handleFullStageRect}
            onStageDragOffsetChange={handleStageDragOffsetChange}
            onVideoZoomChange={applyVideoZoom}
            onFullscreenGestureChange={applyFullscreenGestureVisual}
            onFullscreenChange={handleFullscreenChange}
            exitFullscreenRef={exitFullscreenRef}
          />
        )}
      </AnimatePresence>

      {/* Full-bleed backdrop for Android OS Picture-in-Picture window */}
      {isSystemPip &&
        createPortal(
          <div className="fixed inset-0 z-[88] bg-black flex items-center justify-center overflow-hidden">
            {isAudio &&
              (task.thumbnail && isSafeMediaImageUrl(task.thumbnail) ? (
                <img
                  src={task.thumbnail}
                  alt={task.title}
                  loading="eager"
                  decoding="sync"
                  className="w-full h-full object-cover"
                />
              ) : (
                <Music className="w-12 h-12 text-rose-400" />
              ))}
          </div>,
          document.body
        )}
    </>
  );
};
