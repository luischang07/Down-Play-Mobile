import React, { useState, useEffect, useRef, useCallback, useMemo, Suspense } from 'react';
import { m } from 'motion/react';
import { usePrefersReducedMotion } from '../shared/hooks/usePrefersReducedMotion';
import {
  getWalkthroughStepTab,
  WALKTHROUGH_SAMPLE_URL,
  WALKTHROUGH_STEPS,
  WelcomeWalkthrough,
} from '../features/onboarding/ui/WelcomeWalkthrough';
import { ToastStack, ToastItem } from '../shared/ui/ToastStack';
import { LongPressTooltip } from '../shared/ui/LongPressTooltip';
import { RubberBandEffect } from '../shared/ui/RubberBandEffect';
import { AnalyzerView, PersistedTrimState } from '../features/analyzer/ui/AnalyzerView';
import type { RepeatMode } from '../shared/types';
import { PlatformService, DownloadProgressEvent, EngineStatusInfo, AppUpdateHandle } from '../infrastructure/platform/platform';
import { DownloadEmaTracker, computeQueueMetrics } from '../features/queue/domain/downloadEma';
import { saveMediaIsMusic } from '../infrastructure/storage/playbackProgress';
import { getAdjacentTask } from '../features/player/domain/playerNavigation';
import { normalizeMediaPathKey } from '../infrastructure/storage/customPlaylists';
import { extractRawErrorMessage } from '../features/playlist-import/domain/importErrors';
import { detectExternalPlaylistSource } from '../features/playlist-import/domain/externalPlaylistUrl';
import { validateMediaUrl } from '../features/analyzer/domain/supportedPlatforms';
import {
  sanitizePersistedDownloadTask,
  sanitizePersistedSettings,
} from '../shared/lib/storageSanitizers';
import { LanguageProvider } from './providers/LanguageContext';
import { getLoadedTranslation, loadTranslation, normalizeLanguage } from '../shared/i18n/translations';
import { GITHUB_REPO } from '../shared/lib/apkVersionCompare';
import { MOBILE_SETTINGS_I18N } from '../shared/i18n/mobileSettingsI18n';
import {
  AuthPromptTarget,
  detectAuthPromptTarget,
  localizeAppError,
} from '../shared/lib/errorMessages';
import {
  buildCustomThemeCssVars,
  CUSTOM_THEME_VAR_KEYS,
  isLightHexColor,
  normalizeThemeMode,
  resolveTheme,
  ResolvedTheme,
  sanitizeCustomTheme,
  ThemeMode,
} from '../shared/lib/theme';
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
const WALKTHROUGH_SEEN_KEY = STORAGE_KEYS.walkthroughSeen;
const HAS_OPENED_APP_KEY = STORAGE_KEYS.hasOpenedApp;
const LIBRARY_HAS_MEDIA_KEY = STORAGE_KEYS.libraryHasMedia;

function readInitialAppOpenedFlag(): boolean {
  try {
    return (
      localStorage.getItem(HAS_OPENED_APP_KEY) === '1' ||
      localStorage.getItem(YOUTUBE_WELCOME_SEEN_KEY) === '1' ||
      localStorage.getItem(SETTINGS_STORAGE_KEY) !== null
    );
  } catch {
    return false;
  }
}

function readCachedLibraryHasMedia(): boolean {
  try {
    return localStorage.getItem(LIBRARY_HAS_MEDIA_KEY) === '1';
  } catch {
    return false;
  }
}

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
  language: 'en',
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

const THEME_META_COLOR: Record<Exclude<ResolvedTheme, 'custom'>, string> = {
  light: '#f8fafc',
  icecream: '#fdf6f0',
  dark: '#0f111a',
  oled: '#000000',
  midnight: '#08101c',
  forest: '#081410',
  amethyst: '#110b1c',
};

export const MobileApp: React.FC = () => {
  const wasOpenedBeforeRef = useRef<boolean>(readInitialAppOpenedFlag());
  const userNavigatedRef = useRef<boolean>(false);
  const [currentTab, setCurrentTab] = useState<ActiveTab>(() =>
    wasOpenedBeforeRef.current && readCachedLibraryHasMedia() ? 'library' : 'analyzer'
  );
  const currentTabRef = useRef<ActiveTab>(currentTab);
  currentTabRef.current = currentTab;
  const lastBackExitRef = useRef<number>(0);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [currentUrl, setCurrentUrl] = useState('');
  const [externalImportRequest, setExternalImportRequest] = useState<{
    url: string;
    nonce: number;
  } | null>(null);
  const [filterQuery, setFilterQuery] = useState('');
  const [recentUrls, setRecentUrls] = useState<string[]>(loadRecentUrls);
  const [metadata, setMetadata] = useState<VideoMetadata | null>(null);
  const [tasks, setTasks] = useState<DownloadTask[]>(loadPersistedQueue);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [engineStatus, setEngineStatus] = useState<EngineStatusInfo | undefined>(undefined);
  const [storageGranted, setStorageGranted] = useState(true);
  const [walkthroughOpen, setWalkthroughOpen] = useState(false);
  const [walkthroughStep, setWalkthroughStep] = useState(0);
  const [walkthroughLoadError, setWalkthroughLoadError] = useState(false);
  const [analyzerAuthPrompt, setAnalyzerAuthPrompt] = useState<{
    url: string;
    target: AuthPromptTarget;
    message: string;
  } | null>(null);
  const [signingInSite, setSigningInSite] = useState(false);
  const walkthroughOpenRef = useRef(false);
  walkthroughOpenRef.current = walkthroughOpen;
  const walkthroughStepRef = useRef(0);
  walkthroughStepRef.current = walkthroughStep;
  const walkthroughTaskIdRef = useRef<string | null>(null);
  const [youtubeSignedIn, setYoutubeSignedIn] = useState(false);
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
  const activeLanguageRef = useRef<Language>(activeLanguage);
  activeLanguageRef.current = activeLanguage;
  useEffect(() => {
    void loadTranslation(activeLanguage);
  }, [activeLanguage]);
  const activeThemeMode: ThemeMode = normalizeThemeMode(settings.theme);
  const customTheme = useMemo(() => sanitizeCustomTheme(settings.customTheme), [settings.customTheme]);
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
      'theme-amethyst',
      'theme-custom'
    );
    for (const key of CUSTOM_THEME_VAR_KEYS) {
      document.body.style.removeProperty(key);
    }

    let isLightTheme = resolvedTheme === 'light' || resolvedTheme === 'icecream';
    let metaColor = THEME_META_COLOR[resolvedTheme as Exclude<ResolvedTheme, 'custom'>] || '#0f111a';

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
    } else if (resolvedTheme === 'custom') {
      const customIsLight = isLightHexColor(customTheme.bgApp);
      isLightTheme = customIsLight;
      metaColor = customTheme.bgApp;
      document.body.classList.add('theme-custom');
      if (customIsLight) {
        document.body.classList.add('light-theme');
      }
      const vars = buildCustomThemeCssVars(customTheme);
      for (const [k, v] of Object.entries(vars)) {
        document.body.style.setProperty(k, v);
      }
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', metaColor);
    }
    PlatformService.setStatusBarStyle(isLightTheme);
  }, [
    resolvedTheme,
    customTheme.bgApp,
    customTheme.bgSurface,
    customTheme.textPrimary,
    customTheme.accent,
  ]);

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
    settingsRef.current = next;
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

  const [appUpdateBanner, setAppUpdateBanner] = useState<{
    version: string;
    status: 'downloading' | 'ready' | 'error';
    percent: number | null;
    error?: string;
    handle: AppUpdateHandle;
  } | null>(null);

  const runMobileUpdateInstall = useCallback(async (handle: AppUpdateHandle) => {
    setAppUpdateBanner({
      version: handle.version,
      status: 'downloading',
      percent: 0,
      handle,
    });
    try {
      await handle.downloadAndInstall((pct) => {
        setAppUpdateBanner((prev) =>
          prev && prev.version === handle.version
            ? { ...prev, status: 'downloading', percent: pct }
            : prev
        );
      });
      try {
        localStorage.setItem('downplay_auto_update_attempt', handle.version);
      } catch {
        // ignore
      }
      setAppUpdateBanner({
        version: handle.version,
        status: 'ready',
        percent: 100,
        handle,
      });
    } catch (err: unknown) {
      const msg = typeof err === 'string' ? err : err instanceof Error ? err.message : '';
      setAppUpdateBanner({
        version: handle.version,
        status: 'error',
        percent: null,
        error: msg || getLoadedTranslation(activeLanguageRef.current).about.updateCheckFailed,
        handle,
      });
    }
  }, []);

  // Auto-update: check GitHub on launch, show live progress banner, download APK, and open installer
  useEffect(() => {
    if (!GITHUB_REPO || PlatformService.getPlatform() !== 'tauri') return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const net = await PlatformService.getNetworkStatus().catch(() => null);
        if (net && (!net.connected || net.isMetered)) return;
        const update = await PlatformService.checkForAppUpdate();
        if (!update || cancelled) {
          await update?.close().catch(() => {});
          return;
        }
        let attempted: string | null = null;
        try {
          attempted = localStorage.getItem('downplay_auto_update_attempt');
        } catch {
          // ignore
        }
        if (attempted === update.version) return;
        void runMobileUpdateInstall(update);
      } catch {
        // Silent network check failure; manual check remains available in About
      }
    }, 4500);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [runMobileUpdateInstall]);

  // Mark app as opened and, for returning users, open directly on Library when media exists
  useEffect(() => {
    try {
      localStorage.setItem(HAS_OPENED_APP_KEY, '1');
    } catch {
      // ignore
    }
    if (!wasOpenedBeforeRef.current) return;

    let cancelled = false;
    const scanPromise =
      PlatformService.getPlatform() === 'tauri'
        ? PlatformService.scanAndroidLibrary(
            settingsRef.current.publicStorage ?? true,
            settingsRef.current.downloadPath
          )
        : settingsRef.current.downloadPath
          ? PlatformService.getLocalLibrary(settingsRef.current.downloadPath)
          : Promise.resolve([]);

    scanPromise
      .then((files) => {
        if (cancelled) return;
        const hasMedia = Array.isArray(files) && files.length > 0;
        try {
          localStorage.setItem(LIBRARY_HAS_MEDIA_KEY, hasMedia ? '1' : '0');
        } catch {
          // ignore
        }
        if (userNavigatedRef.current) return;
        if (hasMedia && currentTabRef.current !== 'library') {
          setCurrentTab('library');
        } else if (!hasMedia && currentTabRef.current === 'library') {
          setCurrentTab('analyzer');
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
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
        setYoutubeSignedIn(Boolean(st.signedIn));
        if (st.signedIn && st.cookiesFile) {
          const curCookies = settingsRef.current.cookiesFile || '';
          if (!curCookies || curCookies.endsWith('/youtube_cookies.txt')) {
            handleSaveSettings({ ...settingsRef.current, cookiesFile: st.cookiesFile });
          }
        }
        try {
          const seen =
            localStorage.getItem(WALKTHROUGH_SEEN_KEY) === '1' ||
            localStorage.getItem(YOUTUBE_WELCOME_SEEN_KEY) === '1';
          if (!seen) {
            setWalkthroughStep(0);
            setWalkthroughOpen(true);
          }
        } catch {
          // ignore
        }
      })
      .catch(() => {});

    return () => unsubEngine();
  }, [refreshEngineStatus, handleSaveSettings]);

  const dismissWalkthrough = useCallback(() => {
    setWalkthroughOpen(false);
    try {
      localStorage.setItem(WALKTHROUGH_SEEN_KEY, '1');
      localStorage.setItem(YOUTUBE_WELCOME_SEEN_KEY, '1');
    } catch {
      // ignore
    }
  }, []);

  const startWalkthrough = useCallback(() => {
    PlatformService.getYoutubeCookieStatus()
      .then((st) => setYoutubeSignedIn(Boolean(st.signedIn)))
      .catch(() => {});
    walkthroughTaskIdRef.current = null;
    setWalkthroughLoadError(false);
    setWalkthroughStep(0);
    setWalkthroughOpen(true);
  }, []);

  useEffect(() => {
    if (!walkthroughOpen) return;
    const onCloseModal = () => dismissWalkthrough();
    window.addEventListener('downplay:close-modal', onCloseModal);
    return () => window.removeEventListener('downplay:close-modal', onCloseModal);
  }, [walkthroughOpen, dismissWalkthrough]);

  const handleWelcomeYoutubeSignIn = useCallback(async () => {
    if (signingInWelcomeYt) return;
    setSigningInWelcomeYt(true);
    const ms = MOBILE_SETTINGS_I18N[activeLanguage] || MOBILE_SETTINGS_I18N.en;
    try {
      const res = await PlatformService.openLoginBrowser(
        'youtube',
        'https://accounts.google.com/ServiceLogin?service=youtube'
      );
      if (res.success && res.cookiesFile) {
        setYoutubeSignedIn(true);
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
  }, [signingInWelcomeYt, activeLanguage, handleSaveSettings, showToast]);

  const navigateToTab = useCallback(
    (next: ActiveTab) => {
      userNavigatedRef.current = true;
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

      if (detectExternalPlaylistSource(trimmed)) {
        userNavigatedRef.current = true;
        setCurrentTab('analyzer');
        setFilterQuery('');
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
        setExternalImportRequest({ url: trimmed, nonce: Date.now() });
        return;
      }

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
      setAnalyzerAuthPrompt(null);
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
        setWalkthroughLoadError(false);
      } catch (e: unknown) {
        const raw = extractRawErrorMessage(e, '');
        if (
          walkthroughOpenRef.current &&
          WALKTHROUGH_STEPS[walkthroughStepRef.current] === 'analyzer-load'
        ) {
          setWalkthroughLoadError(true);
        }
        const localized = localizeAppError(raw, activeLanguage, 'ERR_GENERIC_DOWNLOAD', trimmed);
        const target = detectAuthPromptTarget(raw, trimmed);
        if (target) {
          setAnalyzerAuthPrompt({ url: trimmed, target, message: localized });
        }
        showToast(localized, 'error');
      } finally {
        setIsLoading(false);
      }
    },
    [activeLanguage, showToast]
  );

  const handleLoadWalkthroughSample = useCallback(() => {
    setWalkthroughLoadError(false);
    setPersistedFormat('video');
    setCurrentUrl(WALKTHROUGH_SAMPLE_URL);
    void handleSearch(WALKTHROUGH_SAMPLE_URL, { noPlaylist: true });
  }, [handleSearch]);

  const handleWalkthroughStepChange = useCallback(
    (nextIndex: number) => {
      const clamped = Math.max(0, Math.min(WALKTHROUGH_STEPS.length - 1, nextIndex));
      const nextStepId = WALKTHROUGH_STEPS[clamped];
      setIsDrawerOpen(false);

      if (nextStepId === 'analyzer-load') {
        userNavigatedRef.current = true;
        setCurrentTab('analyzer');
        setFilterQuery('');
        setPersistedFormat('video');
        if (metadata && !metadata.isPlaylist) {
          setWalkthroughStep(WALKTHROUGH_STEPS.indexOf('analyzer-format'));
          return;
        }
        setWalkthroughStep(clamped);
        handleLoadWalkthroughSample();
        return;
      }

      setWalkthroughStep(clamped);
      const targetTab = getWalkthroughStepTab(nextStepId);
      if (targetTab) {
        userNavigatedRef.current = true;
        setCurrentTab(targetTab);
        setFilterQuery('');
      }
    },
    [metadata, handleLoadWalkthroughSample]
  );

  // Auto-advance from analyzer-load into the guided options showcase once sample metadata is ready
  useEffect(() => {
    if (!walkthroughOpen) return;
    if (WALKTHROUGH_STEPS[walkthroughStep] !== 'analyzer-load') return;
    if (!isLoading && metadata && !metadata.isPlaylist) {
      setWalkthroughStep(WALKTHROUGH_STEPS.indexOf('analyzer-format'));
    }
  }, [walkthroughOpen, walkthroughStep, isLoading, metadata]);

  // Share-to-app listener (cold start + warm start)
  useEffect(() => {
    PlatformService.getInitialSharedUrl().then((url) => {
      if (url) {
        userNavigatedRef.current = true;
        setCurrentTab('analyzer');
        handleSearch(url);
      }
    });
    return PlatformService.subscribeSharedUrl((url) => {
      userNavigatedRef.current = true;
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
        try {
          localStorage.setItem(LIBRARY_HAS_MEDIA_KEY, '1');
        } catch {
          // ignore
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
        const failedTask = tasksRef.current.find((t) => t.id === taskId);
        const localized = localizeAppError(
          error,
          activeLanguage,
          'ERR_GENERIC_DOWNLOAD',
          failedTask?.url
        );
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
      if (
        walkthroughOpenRef.current &&
        WALKTHROUGH_STEPS[walkthroughStepRef.current] === 'analyzer-download'
      ) {
        walkthroughTaskIdRef.current = task.id;
        setWalkthroughStep(WALKTHROUGH_STEPS.indexOf('queue-wait'));
      }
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

  const finishWalkthrough = useCallback(() => {
    dismissWalkthrough();
    userNavigatedRef.current = true;
    setCurrentTab('library');
    setFilterQuery('');
    const completed = tasksRef.current.filter((t) => t.status === 'completed' && Boolean(t.filePath));
    const sampleTask =
      (walkthroughTaskIdRef.current
        ? completed.find((t) => t.id === walkthroughTaskIdRef.current)
        : null) ??
      completed.find((t) => t.url.includes('eHHQaoEW30Q') || t.url === WALKTHROUGH_SAMPLE_URL) ??
      completed[0];
    if (sampleTask) {
      handlePlayMedia(sampleTask, completed);
    }
  }, [dismissWalkthrough, handlePlayMedia]);

  const navigatePlaybackTrack = useCallback(
    (direction: 1 | -1) => {
      setPlaybackSession((prev) => {
        if (!prev || prev.playlist.length === 0) return null;
        if (direction === 1 && playbackForwardRef.current.length > 0) {
          const next = playbackForwardRef.current.pop()!;
          playbackHistoryRef.current.push(prev.task);
          return { ...prev, task: next, streamNonce: Date.now(), autoPlay: true };
        }
        if (direction === -1 && playbackHistoryRef.current.length > 0) {
          const prevTask = playbackHistoryRef.current.pop()!;
          playbackForwardRef.current.push(prev.task);
          return { ...prev, task: prevTask, streamNonce: Date.now(), autoPlay: true };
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
        return { ...prev, task: nextTask, streamNonce: Date.now(), autoPlay: true };
      });
    },
    [isShuffle]
  );

  const handleTrackEnded = useCallback(() => {
    if (repeatMode === 'one') {
      setPlaybackSession((prev) => (prev ? { ...prev, streamNonce: Date.now(), autoPlay: true } : null));
      return;
    }
    if (!playbackSession || playbackSession.playlist.length <= 1) {
      if (repeatMode === 'all' && playbackSession) {
        setPlaybackSession({ ...playbackSession, streamNonce: Date.now(), autoPlay: true });
      }
      return;
    }
    navigatePlaybackTrack(1);
  }, [repeatMode, playbackSession, navigatePlaybackTrack]);

  // Android Back Button Priority Stack
  useBackHandler(
    {
      isKeyboardOpen,
      hasOpenModal: walkthroughOpen,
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
  const handleSignInForSite = useCallback(
    async (target: AuthPromptTarget, onAfterSignIn?: () => void) => {
      if (signingInSite) return;
      setSigningInSite(true);
      const ms = MOBILE_SETTINGS_I18N[activeLanguage] || MOBILE_SETTINGS_I18N.en;
      try {
        const res =
          target.domain === 'youtube.com'
            ? await PlatformService.openLoginBrowser('youtube', target.loginUrl)
            : await PlatformService.signInSite(target.loginUrl, target.domain);
        if (res.success && res.cookiesFile) {
          handleSaveSettings({ ...settingsRef.current, cookiesFile: res.cookiesFile });
          if (target.domain === 'youtube.com') {
            setYoutubeSignedIn(true);
          }
          showToast(ms.siteSignedInToast(target.label), 'success');
          onAfterSignIn?.();
        } else if (res.error) {
          showToast(localizeAppError(res.error, activeLanguage), 'error');
        }
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : typeof e === 'string' ? e : '';
        showToast(msg ? localizeAppError(msg, activeLanguage) : ms.youtubeLoginFailed, 'error');
      } finally {
        setSigningInSite(false);
      }
    },
    [signingInSite, activeLanguage, handleSaveSettings, showToast]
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
        {appUpdateBanner && (
          <div className="mx-3 mt-2 mb-1 p-3 rounded-xl border border-emerald-500/35 bg-emerald-500/12 flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0 flex-1 text-xs font-medium text-[var(--text-primary)] truncate">
                {appUpdateBanner.status === 'downloading'
                  ? getLoadedTranslation(activeLanguage).about.downloadingUpdate(appUpdateBanner.percent)
                  : appUpdateBanner.status === 'ready'
                    ? getLoadedTranslation(activeLanguage).about.updateAvailable(appUpdateBanner.version)
                    : appUpdateBanner.error || getLoadedTranslation(activeLanguage).about.updateCheckFailed}
              </div>
              <div className="flex items-center gap-1.5 flex-shrink-0">
                {appUpdateBanner.status !== 'downloading' && (
                  <button
                    type="button"
                    onClick={() => void runMobileUpdateInstall(appUpdateBanner.handle)}
                    className="btn-action-primary px-3 py-1 text-xs font-semibold"
                  >
                    {getLoadedTranslation(activeLanguage).about.installUpdate}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    try {
                      localStorage.setItem('downplay_auto_update_attempt', appUpdateBanner.version);
                    } catch {
                      // ignore
                    }
                    setAppUpdateBanner(null);
                  }}
                  aria-label={getLoadedTranslation(activeLanguage).common.close}
                  className="px-1.5 py-0.5 rounded-md text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  ✕
                </button>
              </div>
            </div>
            {appUpdateBanner.status === 'downloading' && (
              <div className="h-1.5 w-full rounded-full bg-black/20 overflow-hidden">
                <div
                  className="h-full bg-emerald-500 transition-[width] duration-200"
                  style={{ width: `${Math.max(4, Math.min(100, appUpdateBanner.percent ?? 10))}%` }}
                />
              </div>
            )}
          </div>
        )}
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
            externalImportRequest={externalImportRequest}
            onConsumeExternalImport={() => setExternalImportRequest(null)}
            authPrompt={analyzerAuthPrompt}
            signingInSite={signingInSite}
            onSignInForAuthPrompt={() => {
              if (!analyzerAuthPrompt) return;
              const retryUrl = analyzerAuthPrompt.url;
              void handleSignInForSite(analyzerAuthPrompt.target, () => {
                setAnalyzerAuthPrompt(null);
                void handleSearch(retryUrl);
              });
            }}
            onDismissAuthPrompt={() => setAnalyzerAuthPrompt(null)}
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
              onSignInAndRetry={(task, target) => {
                void handleSignInForSite(target, () => handleRetryTask(task.id));
              }}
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
              onStartWalkthrough={startWalkthrough}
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
                return { ...prev, task: nextTask, streamNonce: Date.now(), autoPlay: true };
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

      <WelcomeWalkthrough
        open={walkthroughOpen}
        stepIndex={walkthroughStep}
        language={activeLanguage}
        onChangeLanguage={handleChangeLanguage}
        youtubeSignedIn={youtubeSignedIn}
        signingInYoutube={signingInWelcomeYt}
        analyzerLoading={isLoading}
        analyzerLoadError={walkthroughLoadError}
        queueDownloadStatus={(() => {
          const tracked =
            (walkthroughTaskIdRef.current
              ? tasks.find((t) => t.id === walkthroughTaskIdRef.current)
              : null) ?? tasks[0];
          if (!tracked) return 'idle';
          if (tracked.status === 'completed') return 'completed';
          if (tracked.status === 'error' || tracked.status === 'cancelled') return 'error';
          return 'downloading';
        })()}
        queueDownloadProgress={(() => {
          const tracked =
            (walkthroughTaskIdRef.current
              ? tasks.find((t) => t.id === walkthroughTaskIdRef.current)
              : null) ?? tasks[0];
          return tracked?.progress ?? 0;
        })()}
        onStepChange={handleWalkthroughStepChange}
        onDismiss={dismissWalkthrough}
        onFinish={finishWalkthrough}
        onSignInYoutube={() => void handleWelcomeYoutubeSignIn()}
        onRetryLoadSample={handleLoadWalkthroughSample}
      />
    </LanguageProvider>
  );
};
