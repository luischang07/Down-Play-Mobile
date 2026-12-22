import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence } from 'motion/react';
import { Music } from 'lucide-react';
import { DownloadTask, ResumePlaybackMode } from '../shared/types';
import { PlatformService, SidecarSubtitle } from '../infrastructure/platform/platform';
import { RepeatMode } from '../features/player/ui/AudioPlayerBar';
import { parseVttCues, VttCue } from '../features/player/domain/subtitleStyle';
import {
  loadPlaybackPosition,
  savePlaybackPosition,
  clearPlaybackPosition,
  shouldPromptResume,
  resolveMediaIsMusic,
} from '../infrastructure/storage/playbackProgress';
import { PlayerSheet } from './PlayerSheet';
import { VideoSlotRect } from './FloatingCorner';
import { MiniPlayerStrip } from './MiniPlayerStrip';
import { isSafeLocalSidecarUrl, isSafeMediaImageUrl } from '../shared/lib/safeUrl';
import { getPlaybackTime, resetPlaybackTime, setPlaybackTime } from './playbackTimeStore';
import { prefersReducedMotionNow } from '../shared/hooks/usePrefersReducedMotion';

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

const STATIC_VIDEO_STYLE: React.CSSProperties = {
  position: 'fixed',
  left: 0,
  top: 0,
  willChange: 'transform',
  objectFit: 'contain',
  backgroundColor: '#000',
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
  const videoRef = useRef<HTMLVideoElement | null>(null);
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

  // Keep playing in background when user backgrounds/locks phone (overrules Chromium WebView background auto-pause)
  useEffect(() => {
    const onVisChange = () => {
      if (document.hidden && !userPausedRef.current) {
        const vid = videoRef.current;
        if (vid && vid.paused && !vid.ended && vid.src) {
          vid.play().catch(() => {});
        }
      }
    };
    document.addEventListener('visibilitychange', onVisChange);
    return () => document.removeEventListener('visibilitychange', onVisChange);
  }, []);

  const appliedRef = useRef<{
    el: HTMLVideoElement | null;
    visible: boolean;
    width: string;
    height: string;
    radius: string;
    zIndex: string;
  }>({ el: null, visible: false, width: '', height: '', radius: '', zIndex: '' });

  const src = task?.filePath ? PlatformService.getStreamUrl(task.filePath, streamNonce) : '';
  const mediaKey = task?.filePath || task?.id || '';

  const syncVideoElementStyle = useCallback(() => {
    const vid = videoRef.current;
    if (!vid) return;
    const applied = appliedRef.current;
    if (applied.el !== vid) {
      applied.el = vid;
      applied.visible = false;
      applied.width = '';
      applied.height = '';
      applied.radius = '';
      applied.zIndex = '';
    }
    const hideVideo = () => {
      if (applied.visible || applied.width !== '1px') {
        vid.style.transform = 'translate3d(-9999px, -9999px, 0)';
        vid.style.width = '1px';
        vid.style.height = '1px';
        vid.style.opacity = '0';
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
    let left: number;
    let top: number;
    let widthCss: string;
    let heightCss: string;
    let radius: string;
    let zIndex: string;

    if (isSystemPipRef.current) {
      left = 0;
      top = 0;
      widthCss = '100vw';
      heightCss = '100vh';
      radius = '0px';
      zIndex = '90';
    } else if (mode === 'full' && isFullscreenRef.current) {
      left = 0;
      top = 0;
      widthCss = '100vw';
      heightCss = '100vh';
      radius = '0px';
      zIndex = '60';
    } else {
      const rect = mode === 'full' ? fullStageRectRef.current : null;
      if (!rect) {
        hideVideo();
        return;
      }
      left = rect.left;
      top = rect.top + stageDragOffsetYRef.current;
      widthCss = `${rect.width}px`;
      heightCss = `${rect.height}px`;
      radius = '0px';
      zIndex = '41';
    }

    // Pure GPU transform update every frame; only write layout properties when dimensions/mode actually change
    vid.style.transform = `translate3d(${left}px, ${top}px, 0)`;
    if (!applied.visible) {
      vid.style.opacity = '1';
      applied.visible = true;
    }
    if (applied.width !== widthCss) {
      vid.style.width = widthCss;
      applied.width = widthCss;
    }
    if (applied.height !== heightCss) {
      vid.style.height = heightCss;
      applied.height = heightCss;
    }
    if (applied.radius !== radius) {
      vid.style.borderRadius = radius;
      applied.radius = radius;
    }
    if (applied.zIndex !== zIndex) {
      vid.style.zIndex = zIndex;
      applied.zIndex = zIndex;
    }
  }, []);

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
    const vid = videoRef.current;
    const rect = fullStageRectRef.current;
    if (!vid || !rect) return;
    vid.style.transform = `translate3d(${rect.left}px, ${rect.top + offsetY}px, 0)`;
  }, []);

  const fsTransitionTimerRef = useRef<number | null>(null);
  const bgResumeTimerRef = useRef<number | null>(null);

  const handleFullscreenChange = useCallback(
    (fs: boolean) => {
      stageDragOffsetYRef.current = 0;
      const vid = videoRef.current;
      if (vid && !isAudioRef.current) {
        if (fsTransitionTimerRef.current !== null) {
          window.clearTimeout(fsTransitionTimerRef.current);
          fsTransitionTimerRef.current = null;
        }
        if (prefersReducedMotionNow()) {
          vid.style.transition = '';
        } else {
          // Only transition GPU-composited transform; snap layout width/height cleanly
          vid.style.transition = 'transform 260ms cubic-bezier(0.23, 1, 0.32, 1)';
          fsTransitionTimerRef.current = window.setTimeout(() => {
            fsTransitionTimerRef.current = null;
            if (videoRef.current) {
              videoRef.current.style.transition = '';
            }
          }, 280);
        }
      }
      isFullscreenRef.current = fs;
      syncVideoElementStyle();
    },
    [syncVideoElementStyle]
  );

  useEffect(() => {
    return () => {
      if (fsTransitionTimerRef.current !== null) {
        window.clearTimeout(fsTransitionTimerRef.current);
        fsTransitionTimerRef.current = null;
      }
      if (bgResumeTimerRef.current !== null) {
        window.clearTimeout(bgResumeTimerRef.current);
        bgResumeTimerRef.current = null;
      }
    };
  }, []);

  useLayoutEffect(() => {
    if (viewMode !== 'full') {
      stageDragOffsetYRef.current = 0;
    }
    syncVideoElementStyle();
    const onResize = () => syncVideoElementStyle();
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, [syncVideoElementStyle, viewMode, isAudio, isSystemPip, task?.id]);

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
        artist: task.channel || (isAudio ? 'Audio' : 'Video'),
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
        vid.play().catch(() => {});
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
    const entered = await PlatformService.enterSystemPip(w, h);
    if (entered) {
      setIsSystemPip(true);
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
      {/* Single persistent <video> element — never unmounted/reparented across Full <-> Mini */}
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
          // If WebView auto-paused because the app went to background while playing, resume immediately
          if (document.hidden && !userPausedRef.current && !vid.ended) {
            if (bgResumeTimerRef.current !== null) {
              window.clearTimeout(bgResumeTimerRef.current);
            }
            bgResumeTimerRef.current = window.setTimeout(() => {
              bgResumeTimerRef.current = null;
              if (!userPausedRef.current && videoRef.current?.paused && !videoRef.current.ended) {
                videoRef.current.play().catch(() => {});
              }
            }, 80);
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
        style={STATIC_VIDEO_STYLE}
      />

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
