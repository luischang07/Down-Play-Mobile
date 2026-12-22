import React, { useState, useEffect, useRef, useCallback, useMemo, Suspense } from 'react';
import { m } from 'motion/react';
import { LogIn, X } from 'lucide-react';
import { ModalSheet } from '../shared/ui/ModalSheet';
import { usePrefersReducedMotion } from '../shared/hooks/usePrefersReducedMotion';
import { ToastStack, ToastItem } from '../shared/ui/ToastStack';
import { LongPressTooltip } from '../shared/ui/LongPressTooltip';
import { RubberBandEffect } from '../shared/ui/RubberBandEffect';
import { AnalyzerView, PersistedTrimState } from '../features/analyzer/ui/AnalyzerView';
import type { RepeatMode } from '../shared/types';
import { PlatformService, DownloadProgressEvent, EngineStatusInfo } from '../infrastructure/platform/platform';
import { DownloadEmaTracker, computeQueueMetrics } from '../features/queue/domain/downloadEma';
import { saveMediaIsMusic } from '../infrastructure/storage/playbackProgress';
import { getAdjacentTask } from '../features/player/domain/playerNavigation';
import { normalizeMediaPathKey } from '../infrastructure/storage/customPlaylists';
import { extractRawErrorMessage } from '../features/playlist-import/domain/importErrors';
import { validateMediaUrl } from '../features/analyzer/domain/supportedPlatforms';
import {
  sanitizePersistedDownloadTask,
  sanitizePersistedSettings,
} from '../shared/lib/storageSanitizers';
import { LanguageProvider } from './providers/LanguageContext';
import { getLoadedTranslation, loadTranslation, normalizeLanguage } from '../shared/i18n/translations';
import { MOBILE_SETTINGS_I18N } from '../shared/i18n/mobileSettingsI18n';
import { localizeAppError } from '../shared/lib/errorMessages';
import { normalizeThemeMode, resolveTheme, ResolvedTheme, ThemeMode } from '../shared/lib/theme';
import { joinDownloadPath } from '../features/analyzer/domain/playlist';
import { deriveFallbackTitleFromUrl } from '../features/analyzer/domain/batchUrls';
import { movePendingTaskStep, movePendingTaskToTop } from '../features/queue/domain/queueOrder';
import { MobileShell } from '../shell/MobileShell';
import { useKeyboardInset } from '../shell/useKeyboardInset';
import { useBackHandler } from '../shell/useBackHandler';
import {
  VideoMetadata,
  DownloadTask,
  AppSettings,
  ActiveTab,
  DownloadFormat,
  VideoQuality,
  VideoCodec,
  Language,
} from '../shared/types';
import { STORAGE_KEYS } from '../shared/constants/storageKeys';
import {
  DEFAULT_SERVER_URL,
  MAX_PERSISTED_QUEUE_TASKS,
} from '../shared/constants/app';

const QueueView = React.lazy(() =>
  import('../features/queue/ui/QueueView').then((m) => ({ default: m.QueueView }))
);
const LibraryView = React.lazy(() =>
  import('../features/library/ui/LibraryView').then((m) => ({ default: m.LibraryView }))
);
const PlayerHost = React.lazy(() =>
  import('../player/PlayerHost').then((m) => ({ default: m.PlayerHost }))
);
const SettingsView = React.lazy(() =>
  import('../features/settings/ui/SettingsView').then((m) => ({ default: m.SettingsView }))
);
const AboutView = React.lazy(() =>
  import('../features/settings/ui/AboutView').then((m) => ({ default: m.AboutView }))
);

const SETTINGS_STORAGE_KEY = STORAGE_KEYS.settings;
const QUEUE_STORAGE_KEY = STORAGE_KEYS.queueTasks;
const RECENT_URLS_KEY = STORAGE_KEYS.recentUrls;
const MINIMIZED_PLAYER_KEY = STORAGE_KEYS.minimizedPlayer;
const YOUTUBE_WELCOME_SEEN_KEY = STORAGE_KEYS.youtubeWelcomeSeen;

interface PlaybackSessionState {
  task: DownloadTask;
  playlist: DownloadTask[];
  viewMode: 'full' | 'mini';
  streamNonce: number;
  autoPlay?: boolean;
}

function loadMinimizedPlayerSession(): PlaybackSessionState | null {
  try {
    const raw = localStorage.getItem(MINIMIZED_PLAYER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    const task = sanitizePersistedDownloadTask(parsed.task, { requireFilePath: true });
    if (!task) return null;

    const rawPlaylist = Array.isArray(parsed.playlist) ? parsed.playlist.slice(0, 100) : [];
    const sanitizedPlaylist = rawPlaylist
      .map((item: unknown) => sanitizePersistedDownloadTask(item, { requireFilePath: true }))
      .filter((item: DownloadTask | null): item is DownloadTask => item !== null);
    const playlist = sanitizedPlaylist.length > 0 ? sanitizedPlaylist : [task];

    return {
      task,
      playlist,
      viewMode: 'mini',
      streamNonce: Date.now(),
      autoPlay: false,
    };
  } catch {
    return null;
  }
}

const QUEUE_PERSIST_DEBOUNCE_MS = 1500;

function serializePersistedQueue(tasks: DownloadTask[]): DownloadTask[] {
  return tasks
    .filter((t) => t.status !== 'completed')
    .slice(0, MAX_PERSISTED_QUEUE_TASKS)
    .map((task) => {
      const {
        emaSpeedBps: _emaSpeedBps,
        remainingBytes: _remainingBytes,
        speed: _speed,
        eta: _eta,
        stage: _stage,
        etaSeconds: _etaSeconds,
        ...persisted
      } = task;
      return persisted;
    });
}

function computeQueueStructuralFingerprint(tasks: DownloadTask[]): string {
  const parts: string[] = [];
  let count = 0;
  for (const t of tasks) {
    if (t.status === 'completed') continue;
    if (count >= MAX_PERSISTED_QUEUE_TASKS) break;
    count++;
    parts.push(
      [
        t.id,
        t.status,
        t.url,
        t.title,
        t.customTitle ?? '',
        t.format,
        t.quality,
        t.qualityLabel ?? '',
        t.codec ?? '',
        t.outputSubdir ?? '',
        t.clipStart ?? '',
        t.clipEnd ?? '',
        t.splitChapters ? '1' : '0',
        t.subtitleLang ?? '',
        t.error ?? '',
        t.filePath ?? '',
        t.channel ?? '',
        t.playlistIndex ?? '',
      ].join('\u001f')
    );
  }
  return parts.join('\u001e');
}

function loadPersistedQueue(): DownloadTask[] {
  try {
    const raw = localStorage.getItem(QUEUE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .slice(0, MAX_PERSISTED_QUEUE_TASKS)
      .map((item: unknown) => sanitizePersistedDownloadTask(item, { requireMediaUrl: true }))
      .filter((item): item is DownloadTask => item !== null && item.status !== 'completed')
      .map((item) =>
        item.status === 'downloading'
          ? { ...item, status: 'pending', progress: 0, speed: undefined, eta: undefined, stage: undefined }
          : item
      );
  } catch {
    return [];
  }
}

function loadRecentUrls(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_URLS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    const result: string[] = [];
    for (const item of parsed) {
      if (typeof item !== 'string') continue;
      const check = validateMediaUrl(item);
      if (check.valid) {
        result.push(check.url);
        if (result.length >= 8) break;
      }
    }
    return result;
  } catch {
    return [];
  }
}

const DEFAULT_SETTINGS: AppSettings = {
  theme: 'system',
  language: 'es',
  downloadPath: '',
  serverUrl: DEFAULT_SERVER_URL,
  maxConcurrentDownloads: 5,
  speedLimit: 'unlimited',
  embedMetadata: true,
  resumePlayback: 'non-music',
  sponsorBlock: 'off',
  cookiesBrowser: 'none',
  publicStorage: true,
  wifiOnlyDownloads: false,
};

const THEME_META_COLOR: Record<ResolvedTheme, string> = {
  light: '#f8fafc',
  icecream: '#fdf6f0',
  dark: '#0f111a',
  oled: '#000000',
  midnight: '#08101c',
  forest: '#081410',
  amethyst: '#110b1c',
};

export const MobileApp: React.FC = () => {
  const [currentTab, setCurrentTab] = useState<ActiveTab>('analyzer');
  const lastBackExitRef = useRef<number>(0);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [currentUrl, setCurrentUrl] = useState('');
  const [filterQuery, setFilterQuery] = useState('');
  const [recentUrls, setRecentUrls] = useState<string[]>(loadRecentUrls);
  const [metadata, setMetadata] = useState<VideoMetadata | null>(null);
  const [tasks, setTasks] = useState<DownloadTask[]>(loadPersistedQueue);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [engineStatus, setEngineStatus] = useState<EngineStatusInfo | undefined>(undefined);
  const [storageGranted, setStorageGranted] = useState(true);
  const [showYoutubeWelcome, setShowYoutubeWelcome] = useState(false);
  const [signingInWelcomeYt, setSigningInWelcomeYt] = useState(false);

  // Persistent selections
  const [persistedFormat, setPersistedFormat] = useState<DownloadFormat | null>('video');
  const [persistedQuality, setPersistedQuality] = useState<VideoQuality | null>('best');
  const [persistedCodec, setPersistedCodec] = useState<VideoCodec>('VP9');
  const [customTitle, setCustomTitle] = useState<string>('');
  const [persistedTrim, setPersistedTrim] = useState<PersistedTrimState>({
    enabled: false,
    startSec: 0,
    endSec: 0,
    splitChapters: false,
  });

  // Library selection
  const [selectedLibraryPlaylist, setSelectedLibraryPlaylist] = useState<string | null>(null);
  const [selectedLibraryCustomId, setSelectedLibraryCustomId] = useState<string | null>(null);

  // Player session (restores minimized player across app restarts)
  const [playbackSession, setPlaybackSession] = useState<PlaybackSessionState | null>(
    loadMinimizedPlayerSession
  );
  const [miniPlayerStrip, setMiniPlayerStrip] = useState<React.ReactNode>(null);
  const lastClosedSessionRef = useRef<typeof playbackSession>(null);
  const exitPlayerFullscreenRef = useRef<(() => boolean) | null>(null);
  const [isShuffle, setIsShuffle] = useState(false);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>('off');
  const playbackHistoryRef = useRef<DownloadTask[]>([]);
  const playbackForwardRef = useRef<DownloadTask[]>([]);

  // Settings
  const [settings, setSettings] = useState<AppSettings>(() => {
    try {
      const saved = localStorage.getItem(SETTINGS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        return sanitizePersistedSettings(parsed, DEFAULT_SETTINGS);
      }
    } catch {
      // ignore
    }
    return DEFAULT_SETTINGS;
  });

  const activeLanguage: Language = normalizeLanguage(settings.language);
  useEffect(() => {
    void loadTranslation(activeLanguage);
  }, [activeLanguage]);
  const activeThemeMode: ThemeMode = normalizeThemeMode(settings.theme);
  const [systemPrefersDark, setSystemPrefersDark] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : true
  );
  const resolvedTheme: ResolvedTheme = resolveTheme(activeThemeMode, systemPrefersDark);

  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const tasksRef = useRef(tasks);
  tasksRef.current = tasks;
  const emaTrackerRef = useRef(new DownloadEmaTracker());
  const activeDownloadsRef = useRef<Set<string>>(new Set());
  const toastIdRef = useRef(1);
  const toastTimersRef = useRef<Map<string, number>>(new Map());
  const lastPersistedQueueFingerprintRef = useRef<string | null>(null);
  const queuePersistTimerRef = useRef<number | null>(null);
  const queuePersistDirtyRef = useRef(false);
  const [globalSpeed, setGlobalSpeed] = useState('0.0 MB/s');
  const [globalEta, setGlobalEta] = useState('--:--');

  const { isKeyboardOpen } = useKeyboardInset();
  const reducedMotion = usePrefersReducedMotion();

  useEffect(() => {
    if (!window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemPrefersDark(e.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  useEffect(() => {
    document.body.classList.remove(
      'light-theme',
      'theme-icecream',
      'theme-oled',
      'theme-midnight',
      'theme-forest',
      'theme-amethyst'
    );
    if (resolvedTheme === 'light') {
      document.body.classList.add('light-theme');
    } else if (resolvedTheme === 'icecream') {
      document.body.classList.add('light-theme', 'theme-icecream');
    } else if (resolvedTheme === 'oled') {
      document.body.classList.add('theme-oled');
    } else if (resolvedTheme === 'midnight') {
      document.body.classList.add('theme-midnight');
    } else if (resolvedTheme === 'forest') {
      document.body.classList.add('theme-forest');
    } else if (resolvedTheme === 'amethyst') {
      document.body.classList.add('theme-amethyst');
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', THEME_META_COLOR[resolvedTheme] || '#0f111a');
    }
    const isLightTheme = resolvedTheme === 'light' || resolvedTheme === 'icecream';
    PlatformService.setStatusBarStyle(isLightTheme);
  }, [resolvedTheme]);

  const flushPersistedQueue = useCallback(() => {
    if (queuePersistTimerRef.current !== null) {
      window.clearTimeout(queuePersistTimerRef.current);
      queuePersistTimerRef.current = null;
    }
    if (!queuePersistDirtyRef.current) return;
    queuePersistDirtyRef.current = false;
    try {
      const toPersist = serializePersistedQueue(tasksRef.current);
      localStorage.setItem(QUEUE_STORAGE_KEY, JSON.stringify(toPersist));
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    const fingerprint = computeQueueStructuralFingerprint(tasks);
    if (lastPersistedQueueFingerprintRef.current === null) {
      lastPersistedQueueFingerprintRef.current = fingerprint;
      return;
    }
    if (fingerprint === lastPersistedQueueFingerprintRef.current) {
      return;
    }
    lastPersistedQueueFingerprintRef.current = fingerprint;
    queuePersistDirtyRef.current = true;
    if (queuePersistTimerRef.current !== null) {
      window.clearTimeout(queuePersistTimerRef.current);
    }
    queuePersistTimerRef.current = window.setTimeout(() => {
      queuePersistTimerRef.current = null;
      flushPersistedQueue();
    }, QUEUE_PERSIST_DEBOUNCE_MS);
  }, [tasks, flushPersistedQueue]);

  useEffect(() => {
    const onPageHide = () => flushPersistedQueue();
    const onVisChange = () => {
      if (document.visibilityState === 'hidden') {
        flushPersistedQueue();
      }
    };
    window.addEventListener('pagehide', onPageHide);
    document.addEventListener('visibilitychange', onVisChange);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      document.removeEventListener('visibilitychange', onVisChange);
      flushPersistedQueue();
    };
  }, [flushPersistedQueue]);

  useEffect(() => {
    if (!playbackSession) {
      setMiniPlayerStrip(null);
    }
    try {
      if (playbackSession && playbackSession.viewMode === 'mini' && playbackSession.task.filePath) {
        localStorage.setItem(
          MINIMIZED_PLAYER_KEY,
          JSON.stringify({
            task: playbackSession.task,
            playlist: playbackSession.playlist.slice(0, 100),
          })
        );
      } else {
        localStorage.removeItem(MINIMIZED_PLAYER_KEY);
      }
    } catch {
      // ignore
    }
  }, [playbackSession]);

  const showToast = useCallback(
    (message: string, type: 'success' | 'error' = 'success', durationMs?: number) => {
      const effectiveDuration = durationMs ?? (type === 'error' ? 12000 : 3500);
      const id = String(toastIdRef.current++);
      setToasts((prev) => {
        const kept = prev.slice(-3);
        const keptIds = new Set(kept.map((item) => item.id));
        for (const item of prev) {
          if (!keptIds.has(item.id)) {
            const oldTimer = toastTimersRef.current.get(item.id);
            if (oldTimer !== undefined) {
              window.clearTimeout(oldTimer);
              toastTimersRef.current.delete(item.id);
            }
          }
        }
        return [
          ...kept,
          { id, message, type, createdAt: Date.now(), durationMs: effectiveDuration },
        ];
      });
      const timerId = window.setTimeout(() => {
        toastTimersRef.current.delete(id);
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, effectiveDuration);
      toastTimersRef.current.set(id, timerId);
    },
    []
  );

  const dismissToast = useCallback((id: string) => {
    const timerId = toastTimersRef.current.get(id);
    if (timerId !== undefined) {
      window.clearTimeout(timerId);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const clearAllToasts = useCallback(() => {
    for (const timerId of toastTimersRef.current.values()) {
      window.clearTimeout(timerId);
    }
    toastTimersRef.current.clear();
    setToasts([]);
  }, []);

  useEffect(() => {
    return () => {
      for (const timerId of toastTimersRef.current.values()) {
        window.clearTimeout(timerId);
      }
      toastTimersRef.current.clear();
    };
  }, []);

  const handleSaveSettings = useCallback((next: AppSettings) => {
    setSettings(next);
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  }, []);

  const handleChangeLanguage = useCallback(
    (lang: Language) => {
      handleSaveSettings({ ...settingsRef.current, language: lang });
    },
    [handleSaveSettings]
  );

  const refreshEngineStatus = useCallback(() => {
    PlatformService.getEngineStatus()
      .then((st) => setEngineStatus(st))
      .catch(() => {});
  }, []);

  // Init default dir, storage permissions, engine status, and YouTube cookies
  useEffect(() => {
    refreshEngineStatus();
    const unsubEngine = PlatformService.subscribeEngineStatus(refreshEngineStatus);

    PlatformService.getDefaultPath()
      .then((dir) => {
        const cur = settingsRef.current.downloadPath;
        const isPrivateAndroidPath = cur.includes('/Android/data/');
        const wantsPublic = settingsRef.current.publicStorage ?? true;
        if (dir && (!cur || (wantsPublic && isPrivateAndroidPath))) {
          handleSaveSettings({ ...settingsRef.current, downloadPath: dir });
        }
      })
      .catch(() => {});

    PlatformService.checkStoragePermission()
      .then((st) => {
        setStorageGranted(st.granted);
        if (!st.granted && st.canRequest) {
          PlatformService.requestStoragePermission()
            .then((req) => setStorageGranted(req.granted))
            .catch(() => {});
        }
      })
      .catch(() => {});

    PlatformService.getYoutubeCookieStatus()
      .then((st) => {
        if (st.signedIn && st.cookiesFile) {
          if (!settingsRef.current.cookiesFile) {
            handleSaveSettings({ ...settingsRef.current, cookiesFile: st.cookiesFile });
          }
          return;
        }
        try {
          if (localStorage.getItem(YOUTUBE_WELCOME_SEEN_KEY) !== '1') {
            setShowYoutubeWelcome(true);
          }
        } catch {
          // ignore
        }
      })
      .catch(() => {});

    return () => unsubEngine();
  }, [refreshEngineStatus, handleSaveSettings]);

  const dismissYoutubeWelcome = useCallback(() => {
    setShowYoutubeWelcome(false);
    try {
      localStorage.setItem(YOUTUBE_WELCOME_SEEN_KEY, '1');
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (!showYoutubeWelcome) return;
    const onCloseModal = () => dismissYoutubeWelcome();
    window.addEventListener('downplay:close-modal', onCloseModal);
    return () => window.removeEventListener('downplay:close-modal', onCloseModal);
  }, [showYoutubeWelcome, dismissYoutubeWelcome]);

  const handleWelcomeYoutubeSignIn = useCallback(async () => {
    if (signingInWelcomeYt) return;
    setSigningInWelcomeYt(true);
    dismissYoutubeWelcome();
    const ms = MOBILE_SETTINGS_I18N[activeLanguage] || MOBILE_SETTINGS_I18N.en;
    try {
      const res = await PlatformService.openLoginBrowser(
        'youtube',
        'https://accounts.google.com/ServiceLogin?service=youtube'
      );
      if (res.success && res.cookiesFile) {
        handleSaveSettings({ ...settingsRef.current, cookiesFile: res.cookiesFile });
        showToast(ms.youtubeCookiesSaved, 'success');
      } else if (!res.cancelled) {
        showToast(
          res.error ? localizeAppError(res.error, activeLanguage) : ms.youtubeLoginFailed,
          'error'
        );
      }
    } catch (e: unknown) {
      showToast(localizeAppError(e, activeLanguage), 'error');
    } finally {
      setSigningInWelcomeYt(false);
    }
  }, [signingInWelcomeYt, dismissYoutubeWelcome, activeLanguage, handleSaveSettings, showToast]);

  const navigateToTab = useCallback(
    (next: ActiveTab) => {
      if (next === currentTab) return;
      setCurrentTab(next);
      setFilterQuery('');
    },
    [currentTab]
  );

  const handleDeleteRecentUrl = useCallback((url: string) => {
    setRecentUrls((prev) => {
      const next = prev.filter((u) => u !== url);
      try {
        localStorage.setItem(RECENT_URLS_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const handleSearch = useCallback(
    async (url: string, options?: { noPlaylist?: boolean }) => {
      const trimmed = url.trim();
      if (!trimmed) return;
      const err = validateMediaUrl(trimmed);
      if (!err.valid) {
        showToast(getLoadedTranslation(activeLanguage).analyzer.validationInvalidUrl, 'error');
        return;
      }

      setCurrentUrl(trimmed);
      setRecentUrls((prev) => {
        const next = [trimmed, ...prev.filter((u) => u !== trimmed)].slice(0, 8);
        try {
          localStorage.setItem(RECENT_URLS_KEY, JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });

      setIsLoading(true);
      try {
        const info = await PlatformService.fetchVideoInfo(
          trimmed,
          settingsRef.current.serverUrl,
          {
            noPlaylist: options?.noPlaylist,
            cookiesBrowser: settingsRef.current.cookiesBrowser,
            cookiesFile: settingsRef.current.cookiesFile,
          }
        );
        setMetadata(info);
        setCustomTitle(info.title || '');
        setPersistedTrim({ enabled: false, startSec: 0, endSec: info.duration || 0, splitChapters: false });
      } catch (e: unknown) {
        const raw = extractRawErrorMessage(e, '');
        showToast(localizeAppError(raw, activeLanguage), 'error');
      } finally {
        setIsLoading(false);
      }
    },
    [activeLanguage, showToast]
  );

  // Share-to-app listener (cold start + warm start)
  useEffect(() => {
    PlatformService.getInitialSharedUrl().then((url) => {
      if (url) {
        setCurrentTab('analyzer');
        handleSearch(url);
      }
    });
    return PlatformService.subscribeSharedUrl((url) => {
      setCurrentTab('analyzer');
      handleSearch(url);
    });
  }, [handleSearch]);

  // Subscribe to download events
  useEffect(() => {
    return PlatformService.subscribeDownloadEvents({
      onProgress: (data: DownloadProgressEvent) => {
        const existingTask = tasksRef.current.find((t) => t.id === data.taskId);
        const ema = emaTrackerRef.current.update({
          taskId: data.taskId,
          downloadedBytes: data.downloadedBytes,
          totalBytes: data.totalBytes,
          speedBytes: data.speedBytes,
          speedText: data.speed,
          etaText: data.eta,
          stage: data.stage,
          format: existingTask?.format,
          duration: existingTask?.duration,
        });
        setTasks((prev) =>
          prev.map((t) =>
            t.id === data.taskId
              ? {
                  ...t,
                  status: 'downloading',
                  progress: data.progress,
                  speed: ema.formattedSpeed || data.speed,
                  eta: ema.formattedEta || data.eta,
                  stage: data.stage,
                  emaSpeedBps: ema.emaSpeedBps,
                  remainingBytes: ema.remainingBytes,
                  totalBytes: ema.totalBytes,
                  etaSeconds: ema.etaSeconds,
                }
              : t
          )
        );
      },
      onComplete: ({ taskId, filePath, isMusic }) => {
        activeDownloadsRef.current.delete(taskId);
        emaTrackerRef.current.remove(taskId);
        if (filePath && typeof isMusic === 'boolean') {
          saveMediaIsMusic(filePath, isMusic);
        }
        const finished = tasksRef.current.find((t) => t.id === taskId);
        if (finished?.title) {
          lastFinishedTitleRef.current = finished.title;
        }
        setTasks((prev) =>
          prev.map((t) =>
            t.id === taskId
              ? { ...t, status: 'completed', progress: 100, filePath, speed: undefined, eta: undefined, stage: undefined }
              : t
          )
        );
        showToast(getLoadedTranslation(activeLanguage).app.downloadComplete, 'success');
      },
      onError: ({ taskId, error }) => {
        activeDownloadsRef.current.delete(taskId);
        emaTrackerRef.current.remove(taskId);
        const localized = localizeAppError(error, activeLanguage);
        setTasks((prev) =>
          prev.map((t) =>
            t.id === taskId ? { ...t, status: 'error', error: error || localized, speed: undefined, eta: undefined, stage: undefined } : t
          )
        );
        showToast(localized, 'error');
      },
      onCancelled: ({ taskId }) => {
        activeDownloadsRef.current.delete(taskId);
        emaTrackerRef.current.remove(taskId);
        setTasks((prev) =>
          prev.map((t) =>
            t.id === taskId ? { ...t, status: 'cancelled', speed: undefined, eta: undefined, stage: undefined } : t
          )
        );
      },
      onPaused: ({ taskId }) => {
        activeDownloadsRef.current.delete(taskId);
        emaTrackerRef.current.remove(taskId);
        setTasks((prev) =>
          prev.map((t) =>
            t.id === taskId ? { ...t, status: 'paused', speed: undefined, eta: undefined, stage: undefined } : t
          )
        );
      },
    });
  }, [activeLanguage, showToast]);

  const lastNotifAtRef = useRef<number>(0);
  const lastFinishedTitleRef = useRef<string | null>(null);
  const prevActiveCountRef = useRef<number>(0);

  // Sync live download progress & completion notifications to Android notification shade
  useEffect(() => {
    const active = tasks.filter((t) => t.status === 'downloading');
    const activeCount = active.length;
    const now = Date.now();
    if (activeCount > 0) {
      if (now - lastNotifAtRef.current < 650 && prevActiveCountRef.current === activeCount) {
        return;
      }
      lastNotifAtRef.current = now;
      prevActiveCountRef.current = activeCount;
      const primary = active[0];
      const avgProgress =
        active.reduce((sum, t) => sum + (Number.isFinite(t.progress) ? t.progress : 0), 0) /
        activeCount;
      PlatformService.updateDownloadNotification({
        activeCount,
        title: primary.title || getLoadedTranslation(activeLanguage).common.downloading,
        progress: Math.round(avgProgress),
        speed: globalSpeed || primary.speed || '',
      });
    } else if (prevActiveCountRef.current > 0) {
      prevActiveCountRef.current = 0;
      const finished = lastFinishedTitleRef.current;
      lastFinishedTitleRef.current = null;
      PlatformService.updateDownloadNotification({
        activeCount: 0,
        title: '',
        progress: 100,
        speed: '',
        finishedTitle: finished,
      });
    }
  }, [tasks, globalSpeed]);

  // Queue scheduler + Wi-Fi-only guard + global speed
  useEffect(() => {
    const active = tasks.filter((t) => t.status === 'downloading');
    const pending = tasks.filter((t) => t.status === 'pending');
    const agg = computeQueueMetrics(active, pending.length);
    setGlobalSpeed(agg.formattedSpeed);
    setGlobalEta(agg.formattedEta);

    const rawConc = settings.maxConcurrentDownloads ?? 5;
    const maxConc = rawConc <= 0 ? 15 : Math.min(15, rawConc);
    const slots = maxConc - activeDownloadsRef.current.size;
    if (slots <= 0 || pending.length === 0) return;

    const toStart = pending.filter((t) => !activeDownloadsRef.current.has(t.id)).slice(0, slots);
    if (toStart.length === 0) return;

    let cancelled = false;
    (async () => {
      if (settings.wifiOnlyDownloads) {
        const net = await PlatformService.getNetworkStatus();
        if (cancelled || !net.connected || !net.isWifi) {
          return;
        }
      }
      if (cancelled) return;
      for (const task of toStart) {
        if (cancelled || activeDownloadsRef.current.has(task.id)) continue;
        activeDownloadsRef.current.add(task.id);
        setTasks((prev) =>
          prev.map((t) => (t.id === task.id ? { ...t, status: 'downloading', progress: t.progress || 0 } : t))
        );
        const targetDir = task.outputSubdir
          ? joinDownloadPath(settings.downloadPath, task.outputSubdir)
          : settings.downloadPath;
        PlatformService.startDownload(
          task,
          targetDir,
          settings.serverUrl,
          undefined,
          undefined,
          undefined,
          {
            speedLimit: settings.speedLimit,
            embedMetadata: settings.embedMetadata,
            sponsorBlock: settings.sponsorBlock,
            cookiesBrowser: settings.cookiesBrowser,
            cookiesFile: settings.cookiesFile,
            publicStorage: settings.publicStorage ?? true,
          }
        ).catch((err: unknown) => {
          activeDownloadsRef.current.delete(task.id);
          setTasks((prev) =>
            prev.map((t) =>
              t.id === task.id ? { ...t, status: 'error', error: String(err) } : t
            )
          );
        });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [tasks, settings]);

  // Add download handlers
  const handleAddDownload = useCallback(
    (opts: Parameters<React.ComponentProps<typeof AnalyzerView>['onAddDownload']>[0]) => {
      const task: DownloadTask = {
        id: `dl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        url: opts.url,
        title: opts.customTitle || opts.title,
        customTitle: opts.customTitle,
        thumbnail: opts.thumbnail,
        duration: opts.duration,
        format: opts.format,
        quality: opts.quality,
        qualityLabel: opts.qualityLabel,
        codec: opts.codec,
        clipStart: opts.clipStart,
        clipEnd: opts.clipEnd,
        splitChapters: opts.splitChapters,
        subtitleLang: opts.subtitleLang,
        outputSubdir: opts.outputSubdir,
        status: 'pending',
        progress: 0,
        createdAt: Date.now(),
      };
      setTasks((prev) => [task, ...prev]);
      setCurrentTab('queue');
      setFilterQuery('');
      showToast(getLoadedTranslation(activeLanguage).app.addedToQueue, 'success');
    },
    [activeLanguage, showToast]
  );

  const handleAddPlaylistDownloads = useCallback(
    (opts: Parameters<React.ComponentProps<typeof AnalyzerView>['onAddPlaylistDownloads']>[0]) => {
      const now = Date.now();
      const newTasks: DownloadTask[] = opts.entries.map((entry, idx) => ({
        id: `dl_${now}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
        url: entry.url,
        title: entry.title,
        thumbnail: entry.thumbnail || '',
        duration: entry.duration,
        format: entry.format || opts.format,
        quality: opts.quality,
        qualityLabel: opts.qualityLabel,
        codec: opts.codec,
        subtitleLang: opts.subtitleLang,
        outputSubdir: opts.outputSubdir,
        channel: entry.channel,
        playlistIndex: entry.playlistIndex ?? idx + 1,
        status: 'pending',
        progress: 0,
        createdAt: now + idx,
      }));
      setTasks((prev) => [...newTasks, ...prev]);
      setCurrentTab('queue');
      setFilterQuery('');
      showToast(getLoadedTranslation(activeLanguage).analyzer.playlistAddedToQueue(newTasks.length), 'success');
    },
    [activeLanguage, showToast]
  );

  const handleAddBatchDownloads = useCallback(
    (opts: { urls: string[]; format: DownloadFormat; quality: VideoQuality; codec: VideoCodec }) => {
      const now = Date.now();
      const newTasks: DownloadTask[] = opts.urls.map((url, idx) => ({
        id: `dl_${now}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
        url,
        title: deriveFallbackTitleFromUrl(url),
        thumbnail: '',
        format: opts.format,
        quality: opts.quality,
        codec: opts.codec,
        status: 'pending',
        progress: 0,
        createdAt: now + idx,
      }));
      setTasks((prev) => [...newTasks, ...prev]);
      setCurrentTab('queue');
      setFilterQuery('');
      showToast(getLoadedTranslation(activeLanguage).analyzer.batchAddedToast(newTasks.length), 'success');
    },
    [activeLanguage, showToast]
  );

  // Playback navigation
  const isSamePlaybackTask = (a: DownloadTask, b: DownloadTask): boolean => {
    if (a.filePath && b.filePath) {
      return normalizeMediaPathKey(a.filePath) === normalizeMediaPathKey(b.filePath);
    }
    return a.id === b.id;
  };

  const handlePlayMedia = useCallback((task: DownloadTask, playlist?: DownloadTask[]) => {
    const list = playlist && playlist.length > 0 ? playlist : [task];
    setPlaybackSession((prev) => {
      if (prev && isSamePlaybackTask(prev.task, task)) {
        return {
          ...prev,
          playlist: list,
          viewMode: 'full',
        };
      }
      playbackHistoryRef.current = [];
      playbackForwardRef.current = [];
      return {
        task,
        playlist: list,
        viewMode: 'full',
        streamNonce: Date.now(),
        autoPlay: true,
      };
    });
  }, []);

  const navigatePlaybackTrack = useCallback(
    (direction: 1 | -1) => {
      setPlaybackSession((prev) => {
        if (!prev || prev.playlist.length === 0) return null;
        if (direction === 1 && playbackForwardRef.current.length > 0) {
          const next = playbackForwardRef.current.pop()!;
          playbackHistoryRef.current.push(prev.task);
          return { ...prev, task: next, streamNonce: Date.now() };
        }
        if (direction === -1 && playbackHistoryRef.current.length > 0) {
          const prevTask = playbackHistoryRef.current.pop()!;
          playbackForwardRef.current.push(prev.task);
          return { ...prev, task: prevTask, streamNonce: Date.now() };
        }
        let nextTask: DownloadTask | null = null;
        if (isShuffle && prev.playlist.length > 1) {
          const others = prev.playlist.filter((t) => t.id !== prev.task.id);
          nextTask = others[Math.floor(Math.random() * others.length)] ?? null;
        } else {
          nextTask = getAdjacentTask(prev.playlist, prev.task, direction);
        }
        if (!nextTask) return prev;
        if (direction === 1) playbackHistoryRef.current.push(prev.task);
        return { ...prev, task: nextTask, streamNonce: Date.now() };
      });
    },
    [isShuffle]
  );

  const handleTrackEnded = useCallback(() => {
    if (repeatMode === 'one') {
      setPlaybackSession((prev) => (prev ? { ...prev, streamNonce: Date.now() } : null));
      return;
    }
    if (!playbackSession || playbackSession.playlist.length <= 1) {
      if (repeatMode === 'all' && playbackSession) {
        setPlaybackSession({ ...playbackSession, streamNonce: Date.now() });
      }
      return;
    }
    navigatePlaybackTrack(1);
  }, [repeatMode, playbackSession, navigatePlaybackTrack]);

  // Android Back Button Priority Stack
  useBackHandler(
    {
      isKeyboardOpen,
      hasOpenModal: false,
      playerMode: playbackSession ? playbackSession.viewMode : 'closed',
      isDrawerOpen,
      searchQuery: currentTab === 'analyzer' ? '' : filterQuery,
      inLibraryFolder:
        currentTab === 'library' &&
        (selectedLibraryPlaylist !== null || selectedLibraryCustomId !== null),
      tabHistoryLength: 0,
    },
    (res) => {
      switch (res.action) {
        case 'dismiss-keyboard':
          (document.activeElement as HTMLElement | null)?.blur?.();
          break;
        case 'close-modal': {
          const evt = new CustomEvent('downplay:close-modal', { cancelable: true });
          window.dispatchEvent(evt);
          if (!evt.defaultPrevented) {
            window.dispatchEvent(
              new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
            );
          }
          break;
        }
        case 'minimize-player': {
          const lyricsFsEvt = new CustomEvent('downplay:back-exit-fullscreen', { cancelable: true });
          window.dispatchEvent(lyricsFsEvt);
          if (lyricsFsEvt.defaultPrevented || exitPlayerFullscreenRef.current?.()) {
            break;
          }
          setPlaybackSession((prev) => (prev ? { ...prev, viewMode: 'mini' } : null));
          break;
        }
        case 'close-drawer':
          setIsDrawerOpen(false);
          break;
        case 'clear-search':
          setFilterQuery('');
          break;
        case 'exit-library-folder':
          setSelectedLibraryPlaylist(null);
          setSelectedLibraryCustomId(null);
          break;
        case 'navigate-back':
        case 'exit': {
          const now = Date.now();
          if (now - lastBackExitRef.current < 2000) {
            lastBackExitRef.current = 0;
            PlatformService.exitApp();
          } else {
            lastBackExitRef.current = now;
            showToast(
              getLoadedTranslation(activeLanguage).app.pressBackAgainToExit,
              'success',
              2000
            );
          }
          break;
        }
      }
    }
  );

  const handleClearCompleted = useCallback(
    () => setTasks((prev) => prev.filter((t) => t.status !== 'completed')),
    []
  );
  const handleClearCancelled = useCallback(
    () => setTasks((prev) => prev.filter((t) => t.status !== 'cancelled')),
    []
  );
  const handleCancelTask = useCallback((id: string) => PlatformService.cancelDownload(id), []);
  const handlePauseTask = useCallback((id: string) => PlatformService.pauseDownload(id), []);
  const handleResumeTask = useCallback(
    (id: string) =>
      setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, status: 'pending' } : t))),
    []
  );
  const handleRetryTask = useCallback(
    (id: string) =>
      setTasks((prev) =>
        prev.map((t) =>
          t.id === id ? { ...t, status: 'pending', error: undefined, progress: 0 } : t
        )
      ),
    []
  );
  const handleRemoveTask = useCallback(
    (id: string) => setTasks((prev) => prev.filter((t) => t.id !== id)),
    []
  );
  const handleMoveTaskToTop = useCallback(
    (id: string) => setTasks((prev) => movePendingTaskToTop(prev, id)),
    []
  );
  const handleMoveTaskUp = useCallback(
    (id: string) => setTasks((prev) => movePendingTaskStep(prev, id, -1)),
    []
  );
  const handleMoveTaskDown = useCallback(
    (id: string) => setTasks((prev) => movePendingTaskStep(prev, id, 1)),
    []
  );
  const handleOpenLocation = useCallback(
    (path?: string) => {
      if (!path) return;
      PlatformService.shareOrOpenFile(path).catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        showToast(
          msg
            ? localizeAppError(msg, activeLanguage)
            : getLoadedTranslation(activeLanguage).app.openFolderError,
          'error'
        );
      });
    },
    [activeLanguage, showToast]
  );
  const handleGoToAnalyzer = useCallback(() => navigateToTab('analyzer'), [navigateToTab]);

  const completedTasks = useMemo(
    () => tasks.filter((t) => t.status === 'completed'),
    [tasks]
  );
  const pendingCount = useMemo(
    () => tasks.filter((t) => t.status === 'pending' || t.status === 'downloading' || t.status === 'paused').length,
    [tasks]
  );

  return (
    <LanguageProvider language={activeLanguage} onChangeLanguage={handleChangeLanguage}>
      <ToastStack toasts={toasts} onDismiss={dismissToast} onClearAll={clearAllToasts} />
      <LongPressTooltip />
      <RubberBandEffect />

      <MobileShell
        currentTab={currentTab}
        isDrawerOpen={isDrawerOpen}
        isKeyboardOpen={isKeyboardOpen}
        queueCount={pendingCount}
        globalSpeed={globalSpeed}
        engineStatus={engineStatus}
        urlValue={currentUrl}
        filterQuery={filterQuery}
        recentUrls={recentUrls}
        isLoading={isLoading}
        onOpenDrawer={() => setIsDrawerOpen(true)}
        onCloseDrawer={() => setIsDrawerOpen(false)}
        onSelectTab={navigateToTab}
        onUrlChange={setCurrentUrl}
        onAnalyzeUrl={(u) => handleSearch(u)}
        onFilterChange={setFilterQuery}
        onDeleteRecentUrl={handleDeleteRecentUrl}
        miniPlayerStrip={playbackSession ? miniPlayerStrip : null}
      >
        <m.div
          key={currentTab}
          initial={reducedMotion ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: reducedMotion ? 0 : 0.14 }}
        >
        {currentTab === 'analyzer' && (
          <AnalyzerView
            metadata={metadata}
            currentUrl={currentUrl}
            recentUrls={recentUrls}
            isLoading={isLoading}
            onSearch={handleSearch}
            onAddDownload={handleAddDownload}
            onAddPlaylistDownloads={handleAddPlaylistDownloads}
            onAddBatchDownloads={handleAddBatchDownloads}
            cookiesBrowser={settings.cookiesBrowser}
            cookiesFile={settings.cookiesFile}
            downloadPath={settings.downloadPath}
            onUpdatePath={(path) => handleSaveSettings({ ...settings, downloadPath: path })}
            format={persistedFormat}
            onFormatChange={setPersistedFormat}
            quality={persistedQuality}
            onQualityChange={setPersistedQuality}
            codec={persistedCodec}
            onCodecChange={setPersistedCodec}
            customTitle={customTitle}
            onCustomTitleChange={setCustomTitle}
            trimState={persistedTrim}
            onTrimStateChange={setPersistedTrim}
          />
        )}

        {currentTab === 'queue' && (
          <Suspense fallback={null}>
            <QueueView
              tasks={tasks}
              filterQuery={filterQuery}
              queueSpeed={globalSpeed}
              queueEta={globalEta}
              maxConcurrentDownloads={settings.maxConcurrentDownloads}
              onClearCompleted={handleClearCompleted}
              onClearCancelled={handleClearCancelled}
              onCancelTask={handleCancelTask}
              onPauseTask={handlePauseTask}
              onResumeTask={handleResumeTask}
              onRetryTask={handleRetryTask}
              onRemoveTask={handleRemoveTask}
              onMoveTaskToTop={handleMoveTaskToTop}
              onMoveTaskUp={handleMoveTaskUp}
              onMoveTaskDown={handleMoveTaskDown}
              onOpenLocation={handleOpenLocation}
              onPlayMedia={handlePlayMedia}
              onGoToAnalyzer={handleGoToAnalyzer}
            />
          </Suspense>
        )}

        {currentTab === 'library' && (
          <div className="space-y-3">
            {!storageGranted && (
              <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-between gap-3">
                <p className="text-xs text-amber-200">
                  {getLoadedTranslation(activeLanguage).library.storagePermissionBanner}
                </p>
                <button
                  type="button"
                  onClick={() =>
                    PlatformService.requestStoragePermission().then((r) => setStorageGranted(r.granted))
                  }
                  className="px-3 py-1.5 rounded-xl bg-amber-500 text-black text-xs font-semibold flex-shrink-0"
                >
                  {getLoadedTranslation(activeLanguage).common.allow}
                </button>
              </div>
            )}
            <Suspense fallback={null}>
              <LibraryView
                completedTasks={completedTasks}
                downloadPath={settings.downloadPath}
                filterQuery={filterQuery}
                publicStorage={settings.publicStorage ?? true}
                onOpenLocation={(path) => {
                if (!path) return;
                PlatformService.shareOrOpenFile(path).catch((err: unknown) => {
                  const msg = err instanceof Error ? err.message : String(err);
                  showToast(
                    msg
                      ? localizeAppError(msg, activeLanguage)
                      : getLoadedTranslation(activeLanguage).app.openFolderError,
                    'error'
                  );
                });
              }}
                onPlayMedia={handlePlayMedia}
                onGoToAnalyzer={() => navigateToTab('analyzer')}
                onUpdatePath={(path) => handleSaveSettings({ ...settings, downloadPath: path })}
                selectedPlaylistFolder={selectedLibraryPlaylist}
                onSelectPlaylistFolder={setSelectedLibraryPlaylist}
                selectedCustomId={selectedLibraryCustomId}
                onSelectCustomId={setSelectedLibraryCustomId}
                onFileDeleted={(deletedPath) => {
                  const norm = normalizeMediaPathKey(deletedPath);
                  setTasks((prev) =>
                    prev.filter((t) => !t.filePath || normalizeMediaPathKey(t.filePath) !== norm)
                  );
                  setPlaybackSession((prev) => {
                    if (!prev) return null;
                    if (prev.task.filePath && normalizeMediaPathKey(prev.task.filePath) === norm) {
                      return null;
                    }
                    return prev;
                  });
                }}
              />
            </Suspense>
          </div>
        )}

        {currentTab === 'settings' && (
          <Suspense fallback={null}>
            <SettingsView
              settings={settings}
              theme={activeThemeMode}
              resolvedTheme={resolvedTheme}
              onSelectTheme={(nextTheme) =>
                handleSaveSettings({ ...settingsRef.current, theme: nextTheme })
              }
              onSave={handleSaveSettings}
              onShowToast={showToast}
              onEngineUpdated={refreshEngineStatus}
            />
          </Suspense>
        )}

        {currentTab === 'about' && (
          <Suspense fallback={null}>
            <AboutView />
          </Suspense>
        )}
        </m.div>
      </MobileShell>

      {playbackSession && (
        <Suspense fallback={null}>
          <PlayerHost
            task={playbackSession.task}
            playlist={playbackSession.playlist}
            viewMode={playbackSession.viewMode}
            streamNonce={playbackSession.streamNonce}
            autoPlay={playbackSession.autoPlay ?? true}
            resumePlayback={settings.resumePlayback}
            isShuffle={isShuffle}
            repeatMode={repeatMode}
            onToggleShuffle={() => setIsShuffle((s) => !s)}
            onCycleRepeat={() =>
              setRepeatMode((r) => (r === 'off' ? 'all' : r === 'all' ? 'one' : 'off'))
            }
            onSelectTask={(nextTask) =>
              setPlaybackSession((prev) => {
                if (!prev) return null;
                if (isSamePlaybackTask(prev.task, nextTask)) {
                  return prev;
                }
                playbackHistoryRef.current.push(prev.task);
                return { ...prev, task: nextTask, streamNonce: Date.now() };
              })
            }
            onPrevious={() => navigatePlaybackTrack(-1)}
            onNext={() => navigatePlaybackTrack(1)}
            onTrackEnded={handleTrackEnded}
            onMinimize={() =>
              setPlaybackSession((prev) => (prev ? { ...prev, viewMode: 'mini' } : null))
            }
            onExpand={() =>
              setPlaybackSession((prev) => (prev ? { ...prev, viewMode: 'full' } : null))
            }
            onClose={() => {
              lastClosedSessionRef.current = playbackSession;
              setPlaybackSession(null);
            }}
            onCloseWithUndo={() => {
              lastClosedSessionRef.current = playbackSession;
              setPlaybackSession(null);
              showToast(getLoadedTranslation(activeLanguage).app.playerClosed, 'success', 2500);
            }}
            onStripReady={setMiniPlayerStrip}
            exitFullscreenRef={exitPlayerFullscreenRef}
          />
        </Suspense>
      )}

      <ModalSheet
        open={showYoutubeWelcome}
        onClose={dismissYoutubeWelcome}
        ariaLabel={(MOBILE_SETTINGS_I18N[activeLanguage] || MOBILE_SETTINGS_I18N.en).youtubeWelcomeTitle}
        zIndexClassName="z-[75]"
        backdropClassName="p-5 backdrop-blur-sm"
        panelClassName="w-full max-w-sm rounded-2xl bg-[var(--bg-card)] border border-[var(--border-subtle)] p-5 shadow-2xl space-y-4"
      >
        <div onTouchStart={(e) => e.stopPropagation()} className="space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <m.div
                initial={{ scale: 0.85, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ duration: 0.24, ease: [0.23, 1, 0.32, 1] }}
                className="w-9 h-9 rounded-xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center flex-shrink-0 text-rose-400"
              >
                <LogIn className="w-4 h-4" />
              </m.div>
              <h2 className="text-base font-bold text-[var(--text-primary)] leading-tight">
                {(MOBILE_SETTINGS_I18N[activeLanguage] || MOBILE_SETTINGS_I18N.en).youtubeWelcomeTitle}
              </h2>
            </div>
            <button
              type="button"
              onClick={dismissYoutubeWelcome}
              aria-label={getLoadedTranslation(activeLanguage).common.close}
              className="p-1.5 rounded-lg text-[var(--text-secondary)] active:bg-white/10"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
            {(MOBILE_SETTINGS_I18N[activeLanguage] || MOBILE_SETTINGS_I18N.en).youtubeWelcomeBody}
          </p>
          <m.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18, delay: 0.03, ease: [0.23, 1, 0.32, 1] }}
            className="flex items-center justify-end gap-2 pt-1"
          >
            <button
              type="button"
              onClick={dismissYoutubeWelcome}
              className="px-3.5 py-2 rounded-xl bg-white/[0.06] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-secondary)] active:scale-95 transition-transform"
            >
              {(MOBILE_SETTINGS_I18N[activeLanguage] || MOBILE_SETTINGS_I18N.en).youtubeWelcomeLater}
            </button>
            <button
              type="button"
              disabled={signingInWelcomeYt}
              onClick={() => void handleWelcomeYoutubeSignIn()}
              className="btn-action-primary px-4 py-2 text-xs font-semibold gap-1.5 disabled:opacity-50"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>{(MOBILE_SETTINGS_I18N[activeLanguage] || MOBILE_SETTINGS_I18N.en).youtubeWelcomeSignIn}</span>
            </button>
          </m.div>
        </div>
      </ModalSheet>
    </LanguageProvider>
  );
};
