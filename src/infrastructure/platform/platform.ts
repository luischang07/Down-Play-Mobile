import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import { openUrl, revealItemInDir } from '@tauri-apps/plugin-opener';
import { PlatformType, VideoMetadata, DownloadTask, PlaylistEntry } from '../../shared/types';
import { validateMediaUrl } from '../../features/analyzer/domain/supportedPlatforms';
import { APP_VERSION } from '../../shared/lib/appVersion';
import { isValidLoginProvider, resolveSafeLoginBrowserUrl } from '../../shared/lib/safeUrl';

const ALLOWED_PLAYBACK_ACTIONS = new Set<'play' | 'pause' | 'next' | 'previous' | 'seekTo'>([
  'play',
  'pause',
  'next',
  'previous',
  'seekTo',
]);

export interface ImportedTrack {
  title: string;
  artist: string;
  album?: string;
  durationSecs?: number;
  coverUrl?: string;
  isrc?: string;
}

export interface ExternalPlaylist {
  source: string;
  title: string;
  coverUrl?: string;
  truncated?: boolean;
  totalTracksHint?: number;
  tracks: ImportedTrack[];
}

export interface ConnectedSite {
  domain: string;
  label: string;
  cookieCount: number;
  updatedAtMs: number;
}

export interface ConnectedSitesStatus {
  cookiesFile?: string | null;
  sites: ConnectedSite[];
}

export interface CookieTestResult {
  ok: boolean;
  source: string;
  message: string;
}

export interface MatchedTrack {
  index: number;
  source: ImportedTrack;
  matched?: PlaylistEntry;
  alternatives?: PlaylistEntry[];
  confidence: number;
  matchMode: 'audio' | 'video' | string;
}

export interface MatchProgressEvent {
  sessionId: string;
  completed: number;
  total: number;
  item: MatchedTrack;
}

export interface AppUpdateHandle {
  currentVersion: string;
  version: string;
  body?: string;
  date?: string;
  downloadAndInstall: (onProgress?: (percent: number | null) => void) => Promise<void>;
  close: () => Promise<void>;
}

export interface DownloadProgressEvent {
  taskId: string;
  progress: number;
  speed: string;
  eta: string;
  downloadedBytes?: number;
  totalBytes?: number;
  speedBytes?: number;
  stage?: 'downloading' | 'merging';
}

export interface EngineStatusInfo {
  ytDlpVersion: string | null;
  ffmpegReady: boolean;
}

export interface SidecarSubtitle {
  lang: string;
  url: string;
}

export interface SidecarMediaInfo {
  subtitles: SidecarSubtitle[];
  lrcUrl: string | null;
  lrcText?: string | null;
}

export interface LyricsSearchCandidate {
  id: number;
  trackName: string;
  artistName: string;
  albumName?: string;
  duration?: number;
  syncedLyrics: string;
  preview: string;
}

export interface LibraryScanItem {
  id: string;
  title: string;
  fileName: string;
  filePath: string;
  thumbnail: string;
  format: string;
  quality: string;
  ext: string;
  sizeBytes: number;
  createdAt: number;
  folderName?: string | null;
  artist?: string | null;
  playlistIndex?: number | null;
  hasLyrics?: boolean | null;
}

import { DEFAULT_VIDEO_CODEC } from '../../shared/constants/app';

export class PlatformService {
  public static getPlatform(): PlatformType {
    return isTauri() ? 'tauri' : 'web';
  }

  public static subscribeDownloadEvents(handlers: {
    onProgress: (data: DownloadProgressEvent) => void;
    onComplete: (data: { taskId: string; filePath: string; isMusic?: boolean }) => void;
    onError: (data: { taskId: string; error: string }) => void;
    onCancelled?: (data: { taskId: string }) => void;
    onPaused?: (data: { taskId: string }) => void;
  }): () => void {
    if (isTauri()) {
      const unlistenPromises = [
        listen<DownloadProgressEvent>('download-progress', (e) =>
          handlers.onProgress(e.payload)
        ),
        listen<{ taskId: string; filePath: string; isMusic?: boolean }>('download-complete', (e) =>
          handlers.onComplete(e.payload)
        ),
        listen<{ taskId: string; error: string }>('download-error', (e) =>
          handlers.onError(e.payload)
        ),
        listen<{ taskId: string }>('download-cancelled', (e) =>
          handlers.onCancelled?.(e.payload)
        ),
        listen<{ taskId: string }>('download-paused', (e) =>
          handlers.onPaused?.(e.payload)
        )
      ];
      return () => {
        unlistenPromises.forEach((p) => p.then((unlisten) => unlisten()).catch(() => {}));
      };
    }

    return () => {};
  }

  public static subscribeEngineStatus(onUpdated: () => void): () => void {
    if (!isTauri()) return () => {};
    const unlistenPromise = listen('engine-status-updated', () => onUpdated());
    return () => {
      unlistenPromise.then((unlisten) => unlisten()).catch(() => {});
    };
  }

  public static subscribeLibraryThumbUpdates(
    onUpdates: (updates: { filePath: string; thumbnail: string }[]) => void
  ): () => void {
    if (!isTauri()) return () => {};
    const unlistenPromise = listen<{ filePath: string; thumbnail: string }[]>(
      'library-thumbs-ready',
      (event) => {
        if (Array.isArray(event.payload) && event.payload.length > 0) {
          onUpdates(event.payload);
        }
      }
    );
    return () => {
      unlistenPromise.then((unlisten) => unlisten()).catch(() => {});
    };
  }

  public static async getEngineStatus(): Promise<EngineStatusInfo> {
    if (isTauri()) {
      try {
        return await invoke<EngineStatusInfo>('get_engine_status');
      } catch {
        return { ytDlpVersion: null, ffmpegReady: false };
      }
    }
    return { ytDlpVersion: null, ffmpegReady: false };
  }

  public static async updateEngine(): Promise<string> {
    if (isTauri()) {
      return await invoke<string>('update_yt_dlp');
    }
    throw new Error('Android runtime required');
  }

  public static async testCookies(cookiesBrowser?: string, cookiesFile?: string): Promise<CookieTestResult> {
    const cleanBrowser = cookiesBrowser && cookiesBrowser !== 'none' ? cookiesBrowser : undefined;
    const cleanFile = cookiesFile?.trim() ? cookiesFile.trim() : undefined;
    if (isTauri()) {
      return await invoke<CookieTestResult>('test_cookies', {
        cookiesBrowser: cleanBrowser,
        cookiesFile: cleanFile
      });
    }
    return { ok: false, source: 'none', message: 'Android runtime required' };
  }

  public static async cancelDownload(taskId: string): Promise<void> {
    if (isTauri()) {
      await invoke('cancel_download', { taskId }).catch(() => {});
      return;
    }
  }

  public static async pauseDownload(taskId: string): Promise<void> {
    if (isTauri()) {
      await invoke('pause_download', { taskId }).catch(() => {});
      return;
    }
  }

  public static async openExternalUrl(url: string): Promise<void> {
    let parsed: URL;
    try {
      parsed = new URL(url);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return;
    } catch {
      return;
    }
    if (isTauri()) {
      await openUrl(parsed.toString());
      return;
    }
  }

  public static async fetchVideoInfo(
    url: string,
    _serverUrl?: string,
    options?: { noPlaylist?: boolean; cookiesBrowser?: string; cookiesFile?: string }
  ): Promise<VideoMetadata> {
    const noPlaylist = options?.noPlaylist ?? false;
    const cookiesBrowser =
      options?.cookiesBrowser && options.cookiesBrowser !== 'none'
        ? options.cookiesBrowser
        : undefined;

    if (this.getPlatform() === 'tauri') {
      return await invoke<VideoMetadata>('get_video_info', {
        url,
        noPlaylist,
        cookiesBrowser,
        cookiesFile: options?.cookiesFile?.trim() || undefined
      });
    }
    throw new Error('Android runtime required');
  }

  public static async startDownload(
    task: DownloadTask,
    outputDir: string,
    _serverUrl?: string,
    _onProgress?: (data: Omit<DownloadProgressEvent, 'taskId'>) => void,
    _onComplete?: (filePath: string, isMusic?: boolean) => void,
    _onError?: (error: string) => void,
    settings?: {
      speedLimit?: string;
      embedMetadata?: boolean;
      sponsorBlock?: string;
      cookiesBrowser?: string;
      cookiesFile?: string;
      publicStorage?: boolean;
    },
    _onCancelled?: () => void,
    _onPaused?: () => void
  ): Promise<void> {
    if (this.getPlatform() === 'tauri') {
      await invoke('start_download', {
        options: {
          taskId: task.id,
          url: task.url,
          outputDir,
          format: task.format,
          quality: task.quality,
          codec: task.codec || DEFAULT_VIDEO_CODEC,
          speedLimit: settings?.speedLimit,
          embedMetadata: settings?.embedMetadata,
          customTitle: task.customTitle,
          title: task.title,
          playlistIndex: task.playlistIndex,
          sponsorBlock: settings?.sponsorBlock,
          cookiesBrowser: settings?.cookiesBrowser,
          cookiesFile: settings?.cookiesFile,
          clipStart: task.clipStart,
          clipEnd: task.clipEnd,
          splitChapters: task.splitChapters,
          subtitleLang: task.subtitleLang,
          publicStorage: settings?.publicStorage ?? true,
          subdir: task.outputSubdir
        }
      });
      return;
    }
    throw new Error('Android runtime required');
  }

  public static async shareOrOpenFile(filePath: string): Promise<void> {
    if (this.getPlatform() === 'tauri') {
      if (typeof navigator !== 'undefined' && navigator.userAgent.includes('Android')) {
        await invoke('plugin:downplay|open_folder', { path: filePath });
        return;
      }
      await revealItemInDir(filePath);
      return;
    }
    throw new Error('Android runtime required');
  }

  public static async deleteMediaFolder(folderPath: string): Promise<void> {
    if (isTauri()) {
      await invoke('delete_media_folder', { folderPath });
      return;
    }
    throw new Error('Android runtime required');
  }

  public static async getPlaylistOrderJson(dirPath: string): Promise<string> {
    if (isTauri()) {
      return await invoke<string>('get_playlist_order_json', { dirPath });
    }
    throw new Error('Android runtime required');
  }

  public static async savePlaylistOrderJson(dirPath: string, json: string): Promise<void> {
    if (isTauri()) {
      await invoke('save_playlist_order_json', { dirPath, json });
      return;
    }
    throw new Error('Android runtime required');
  }

  public static async deleteMediaFile(filePath: string): Promise<void> {
    if (isTauri()) {
      await invoke('delete_media_file', { filePath });
      return;
    }
    throw new Error('Android runtime required');
  }

  public static async moveMediaFile(filePath: string, targetFolder: string): Promise<string> {
    if (isTauri()) {
      return await invoke<string>('move_media_file', { filePath, targetFolder });
    }
    throw new Error('Android runtime required');
  }

  public static async pickCookiesFile(dialogTitle = 'Seleccionar cookies.txt'): Promise<string | null> {
    if (isTauri()) {
      const selected = await openDialog({
        directory: false,
        multiple: false,
        title: dialogTitle,
        filters: [{ name: 'Cookies (.txt)', extensions: ['txt'] }]
      });
      return typeof selected === 'string' ? selected : null;
    }
    return null;
  }

  public static async pickDownloadFolder(dialogTitle = 'Seleccionar carpeta de descargas'): Promise<string | null> {
    if (isTauri()) {
      if (typeof navigator !== 'undefined' && navigator.userAgent.includes('Android')) {
        const res = await invoke<{ path?: string | null }>('plugin:downplay|pick_folder').catch(
          () => ({ path: null })
        );
        return typeof res?.path === 'string' && res.path.trim() ? res.path : null;
      }
      const selected = await openDialog({
        directory: true,
        multiple: false,
        title: dialogTitle
      });
      return typeof selected === 'string' ? selected : null;
    }
    return null;
  }

  public static async getDefaultPath(): Promise<string> {
    if (isTauri()) {
      try {
        return await invoke<string>('get_default_dir');
      } catch {
        return 'Descargas';
      }
    }
    return 'Descargas';
  }

  public static async getLocalLibrary(dirPath: string): Promise<LibraryScanItem[]> {
    try {
      return await invoke<LibraryScanItem[]>('scan_library_folder', { dirPath });
    } catch (e) {
      console.warn('Error reading tauri library:', e);
      return [];
    }
  }

  public static async getSidecarMedia(filePath: string): Promise<SidecarMediaInfo> {
    if (!filePath) return { subtitles: [], lrcUrl: null, lrcText: null };
    if (this.getPlatform() === 'tauri') {
      try {
        const res = await invoke<{
          subtitles?: SidecarSubtitle[];
          lrcUrl?: string | null;
          lrcText?: string | null;
        }>('find_sidecar_media', { filePath });
        return {
          subtitles: res?.subtitles ?? [],
          lrcUrl: res?.lrcUrl ?? null,
          lrcText: res?.lrcText ?? null,
        };
      } catch {
        return { subtitles: [], lrcUrl: null, lrcText: null };
      }
    }
    return { subtitles: [], lrcUrl: null, lrcText: null };
  }

  public static async fetchLyricsForFile(
    filePath: string,
    track?: string,
    artist?: string,
    duration?: number
  ): Promise<string | null> {
    if (!filePath) return null;
    if (this.getPlatform() === 'tauri') {
      try {
        const saved = await invoke<boolean | string | null>('fetch_lyrics_for_file', {
          filePath,
          title: track,
          artist,
          durationSecs:
            typeof duration === 'number' && Number.isFinite(duration) && duration > 0
              ? duration
              : undefined,
        });
        if (typeof saved === 'string' && saved.trim()) {
          return saved;
        }
        if (saved === true) {
          const sidecars = await this.getSidecarMedia(filePath);
          return sidecars.lrcText || sidecars.lrcUrl || null;
        }
        return null;
      } catch {
        return null;
      }
    }
    return null;
  }

  public static async searchLyricsCandidates(
    query: string,
    artist?: string
  ): Promise<LyricsSearchCandidate[]> {
    if (!query.trim()) return [];
    if (this.getPlatform() === 'tauri') {
      return await invoke<LyricsSearchCandidate[]>('search_lyrics_candidates', {
        query,
        artistName: artist || undefined
      });
    }
    return [];
  }

  public static async saveManualLyricsForFile(
    filePath: string,
    lrcContent: string
  ): Promise<string | null> {
    if (!filePath || !lrcContent.trim()) return null;
    if (this.getPlatform() === 'tauri') {
      return await invoke<string | null>('save_manual_lyrics_for_file', {
        filePath,
        lrcContent
      });
    }
    return null;
  }

  public static async translateLyrics(
    lines: string[],
    targetLang: string
  ): Promise<string[]> {
    if (this.getPlatform() === 'tauri') {
      return await invoke<string[]>('translate_lyrics', {
        lines,
        targetLang
      });
    }
    throw new Error('Android runtime required');
  }

  public static async openLoginBrowser(
    provider: 'youtube' | 'spotify' | 'amazon' | 'apple',
    url: string
  ): Promise<{
    success: boolean;
    cancelled: boolean;
    cookiesFile?: string | null;
    scrapedJson?: string | null;
    error?: string | null;
  }> {
    if (!isValidLoginProvider(provider)) {
      return { success: false, cancelled: true, error: 'Unsupported login provider' };
    }
    if (!isTauri()) {
      return { success: false, cancelled: true, error: 'Android runtime required' };
    }
    const safeUrl = resolveSafeLoginBrowserUrl(provider, url);
    return await invoke('plugin:downplay|open_login_browser', { provider, url: safeUrl });
  }

  public static async signInSite(
    loginUrl: string,
    domain: string
  ): Promise<{
    success: boolean;
    cancelled: boolean;
    cookiesFile?: string | null;
    error?: string | null;
  }> {
    if (!isTauri()) {
      return { success: false, cancelled: true, error: 'Android runtime required' };
    }
    const safeUrl = resolveSafeLoginBrowserUrl('site', loginUrl);
    return await invoke('plugin:downplay|open_login_browser', {
      provider: 'site',
      url: safeUrl,
      siteDomain: domain,
    });
  }

  public static async getConnectedSites(): Promise<ConnectedSitesStatus> {
    if (!isTauri()) return { sites: [] };
    return await invoke<ConnectedSitesStatus>('plugin:downplay|get_connected_sites').catch(() => ({
      sites: [],
    }));
  }

  public static async signOutSite(domain: string): Promise<ConnectedSitesStatus> {
    if (!isTauri()) return { sites: [] };
    return await invoke<ConnectedSitesStatus>('plugin:downplay|sign_out_site', { domain }).catch(
      () => ({ sites: [] })
    );
  }

  public static async clearWebviewLogins(): Promise<void> {
    if (!isTauri()) return;
    await invoke('plugin:downplay|clear_login_browser_data');
  }

  public static async getYoutubeCookieStatus(): Promise<{
    signedIn: boolean;
    cookiesFile?: string | null;
    updatedAtMs?: number | null;
  }> {
    if (!isTauri()) return { signedIn: false };
    return await invoke<{
      signedIn: boolean;
      cookiesFile?: string | null;
      updatedAtMs?: number | null;
    }>('plugin:downplay|get_youtube_cookie_status').catch(() => ({
      signedIn: false
    }));
  }

  public static async signOutYoutube(): Promise<void> {
    if (!isTauri()) return;
    await invoke('plugin:downplay|sign_out_youtube');
  }

  public static async checkStoragePermission(): Promise<{
    granted: boolean;
    canRequest: boolean;
    sdkInt: number;
  }> {
    if (!isTauri()) return { granted: true, canRequest: false, sdkInt: 0 };
    return await invoke<{
      granted: boolean;
      canRequest: boolean;
      sdkInt: number;
    }>('plugin:downplay|check_storage_permission').catch(() => ({
      granted: true,
      canRequest: false,
      sdkInt: 0
    }));
  }

  public static async requestStoragePermission(): Promise<{
    granted: boolean;
    canRequest: boolean;
    sdkInt: number;
  }> {
    if (!isTauri()) return { granted: true, canRequest: false, sdkInt: 0 };
    return await invoke<{
      granted: boolean;
      canRequest: boolean;
      sdkInt: number;
    }>('plugin:downplay|request_storage_permission');
  }

  public static async scanAndroidLibrary(
    publicStorage: boolean,
    customDir?: string | null
  ): Promise<LibraryScanItem[]> {
    if (!isTauri()) return [];
    return await invoke<LibraryScanItem[]>('scan_android_library', {
      publicStorage,
      customDir: customDir?.trim() || null,
    });
  }

  public static async enterSystemPip(aspectW = 16, aspectH = 9): Promise<boolean> {
    if (!isTauri()) return false;
    try {
      const res = await invoke<{ entered?: boolean }>('plugin:downplay|enter_pip', {
        aspectW,
        aspectH,
      });
      return Boolean(res?.entered);
    } catch {
      return false;
    }
  }

  public static async setAutoPip(enabled: boolean): Promise<void> {
    if (!isTauri()) return;
    await invoke('plugin:downplay|set_auto_pip', { enabled }).catch(() => {});
  }

  public static async setStatusBarStyle(light: boolean): Promise<void> {
    if (!isTauri()) return;
    await invoke('plugin:downplay|set_status_bar_style', { light }).catch(() => {});
  }

  public static subscribePipModeChanged(onChanged: (active: boolean) => void): () => void {
    if (typeof window === 'undefined') return () => {};
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<{ active?: unknown; inPip?: unknown }>).detail;
      if (!detail || typeof detail !== 'object') return;
      if (typeof detail.active === 'boolean') {
        onChanged(detail.active);
      } else if (typeof detail.inPip === 'boolean') {
        onChanged(detail.inPip);
      }
    };
    window.addEventListener('downplay:pip-mode-changed', handler);
    return () => {
      window.removeEventListener('downplay:pip-mode-changed', handler);
    };
  }

  public static subscribeRotateSuggestion(onChanged: (visible: boolean) => void): () => void {
    const handler = (ev: Event) => {
      const detail = (ev as CustomEvent<{ visible?: boolean }>).detail;
      if (detail && typeof detail.visible === 'boolean') {
        onChanged(detail.visible);
      }
    };
    window.addEventListener('downplay:rotate-suggestion', handler);
    return () => {
      window.removeEventListener('downplay:rotate-suggestion', handler);
    };
  }

  public static async setNativeFullscreen(
    enabled: boolean,
    landscape = true,
    orientation?: 'landscape' | 'portrait' | 'auto'
  ): Promise<void> {
    if (!isTauri()) return;
    await invoke('plugin:downplay|set_fullscreen', {
      enabled,
      landscape,
      ...(orientation ? { orientation } : {}),
    }).catch(() => {});
  }

  public static async exitApp(): Promise<void> {
    if (!isTauri()) return;
    await invoke('plugin:downplay|exit_app').catch(() => {});
  }

  public static async updateDownloadNotification(payload: {
    activeCount: number;
    title: string;
    progress: number;
    speed: string;
    finishedTitle?: string | null;
  }): Promise<void> {
    if (!isTauri()) return;
    await invoke('plugin:downplay|update_download_notification', {
      payload: {
        activeCount: payload.activeCount,
        title: payload.title,
        progress: Math.round(payload.progress),
        speed: payload.speed,
        finishedTitle: payload.finishedTitle ?? null,
      },
    }).catch(() => {});
  }

  public static async updatePlaybackState(payload: {
    title: string;
    artist: string;
    artworkUrl?: string | null;
    durationMs: number;
    positionMs: number;
    isPlaying: boolean;
    hasPrevious: boolean;
    hasNext: boolean;
  }): Promise<void> {
    if (!isTauri()) return;
    await invoke('plugin:downplay|update_playback_state', { payload }).catch(() => {});
  }

  public static async stopPlaybackService(): Promise<void> {
    if (!isTauri()) return;
    await invoke('plugin:downplay|stop_playback_service').catch(() => {});
  }

  public static subscribePlaybackActions(
    onAction: (action: 'play' | 'pause' | 'next' | 'previous' | 'seekTo', positionMs?: number) => void
  ): () => void {
    if (typeof window === 'undefined') return () => {};
    const handler = (e: Event) => {
      const detail = (
        e as CustomEvent<{
          action?: unknown;
          positionMs?: unknown;
        }>
      ).detail;
      if (!detail || typeof detail !== 'object') return;
      if (
        typeof detail.action !== 'string' ||
        !ALLOWED_PLAYBACK_ACTIONS.has(detail.action as 'play' | 'pause' | 'next' | 'previous' | 'seekTo')
      ) {
        return;
      }
      const action = detail.action as 'play' | 'pause' | 'next' | 'previous' | 'seekTo';
      if (action === 'seekTo') {
        if (typeof detail.positionMs !== 'number' || !Number.isFinite(detail.positionMs) || detail.positionMs < 0) {
          return;
        }
        onAction(action, detail.positionMs);
        return;
      }
      onAction(action, undefined);
    };
    window.addEventListener('downplay:playback-action', handler);
    return () => {
      window.removeEventListener('downplay:playback-action', handler);
    };
  }

  public static subscribeSharedUrl(onUrl: (url: string) => void): () => void {
    if (typeof window === 'undefined') return () => {};
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<{ url?: unknown }>).detail;
      if (!detail || typeof detail !== 'object' || typeof detail.url !== 'string') return;
      const check = validateMediaUrl(detail.url);
      if (check.valid) {
        onUrl(check.url);
      }
    };
    window.addEventListener('downplay:shared-url', handler);
    return () => {
      window.removeEventListener('downplay:shared-url', handler);
    };
  }

  public static async getInitialSharedUrl(): Promise<string | null> {
    if (!isTauri()) return null;
    const res = await invoke<{ url?: string | null }>('plugin:downplay|get_initial_shared_url').catch(() => null);
    if (typeof res?.url !== 'string') return null;
    const check = validateMediaUrl(res.url);
    return check.valid ? check.url : null;
  }

  public static async readClipboardText(): Promise<string> {
    if (isTauri()) {
      const res = await invoke<{ text?: string }>('plugin:downplay|read_clipboard').catch(() => null);
      if (res?.text) return res.text;
    }
    try {
      return (await navigator.clipboard?.readText?.()) || '';
    } catch {
      return '';
    }
  }

  public static async getNetworkStatus(): Promise<{
    connected: boolean;
    isWifi: boolean;
    isMetered: boolean;
  }> {
    if (!isTauri()) return { connected: true, isWifi: true, isMetered: false };
    return await invoke<{
      connected: boolean;
      isWifi: boolean;
      isMetered: boolean;
    }>('plugin:downplay|get_network_status').catch(() => ({
      connected: true,
      isWifi: true,
      isMetered: false
    }));
  }

  public static async shareFile(filePath: string): Promise<void> {
    if (!isTauri()) return;
    await invoke('plugin:downplay|share_file', { path: filePath });
  }

  public static async importExternalPlaylist(url: string): Promise<ExternalPlaylist> {
    if (this.getPlatform() === 'tauri') {
      try {
        return await invoke<ExternalPlaylist>('import_external_playlist', { url });
      } catch (err) {
        throw err instanceof Error ? err : new Error(typeof err === 'string' ? err : String(err));
      }
    }
    throw new Error('Android runtime required');
  }

  public static async parseScrapedPlaylist(
    json: string,
    source: string
  ): Promise<ExternalPlaylist> {
    if (this.getPlatform() === 'tauri') {
      try {
        return await invoke<ExternalPlaylist>('parse_scraped_playlist', { json, source });
      } catch (err) {
        throw err instanceof Error ? err : new Error(typeof err === 'string' ? err : String(err));
      }
    }
    throw new Error('Android runtime required');
  }

  public static async parsePlaylistText(
    content: string,
    filename?: string
  ): Promise<ExternalPlaylist> {
    if (this.getPlatform() === 'tauri') {
      try {
        return await invoke<ExternalPlaylist>('parse_playlist_text', { content, fileName: filename });
      } catch (err) {
        throw err instanceof Error ? err : new Error(typeof err === 'string' ? err : String(err));
      }
    }
    throw new Error('Android runtime required');
  }

  public static async matchImportedTracks(
    tracks: ImportedTrack[],
    mode: 'audio' | 'video',
    sessionId: string,
    onProgress: (ev: MatchProgressEvent) => void,
    options?: { cookiesBrowser?: string; cookiesFile?: string; signal?: AbortSignal }
  ): Promise<MatchedTrack[]> {
    if (this.getPlatform() === 'tauri') {
      const unlisten = await listen<MatchProgressEvent>('import-match-progress', (e) => {
        if (e.payload?.sessionId === sessionId) {
          onProgress(e.payload);
        }
      });
      try {
        return await invoke<MatchedTrack[]>('match_imported_tracks', {
          tracks,
          mode,
          sessionId,
          cookiesBrowser: options?.cookiesBrowser,
          cookiesFile: options?.cookiesFile?.trim() || undefined
        });
      } catch (err) {
        throw err instanceof Error ? err : new Error(typeof err === 'string' ? err : String(err));
      } finally {
        unlisten();
      }
    }
    throw new Error('Android runtime required');
  }

  public static async cancelPlaylistImport(sessionId: string): Promise<void> {
    if (!sessionId) return;
    if (this.getPlatform() === 'tauri') {
      await invoke('cancel_playlist_import', { sessionId }).catch(() => {});
      return;
    }
  }

  public static async checkForAppUpdate(): Promise<AppUpdateHandle | null> {
    if (this.getPlatform() !== 'tauri') return null;
    const info = await invoke<{ version: string; url: string; size: number; notes: string } | null>(
      'check_app_update'
    );
    if (!info) return null;
    return {
      currentVersion: APP_VERSION,
      version: info.version,
      body: info.notes || undefined,
      downloadAndInstall: async (onProgress) => {
        const unlisten = await listen<number>('app-update-progress', (event) => {
          onProgress?.(typeof event.payload === 'number' ? event.payload : null);
        });
        try {
          await invoke('download_and_install_app_update', {
            url: info.url,
            version: info.version
          });
        } finally {
          unlisten();
        }
      },
      close: async () => {}
    };
  }

  public static async relaunchApp(): Promise<void> {
    // No-op on mobile
  }

  public static getStreamUrl(filePath: string, cacheKey?: string | number): string {
    if (!filePath) return '';
    const suffix =
      cacheKey !== undefined && cacheKey !== ''
        ? `v=${encodeURIComponent(String(cacheKey))}`
        : '';
    if (this.getPlatform() === 'tauri') {
      const encoded = encodeURIComponent(filePath);
      const isWinOrAndroid =
        navigator.userAgent.includes('Windows') || navigator.userAgent.includes('Android');
      const base = isWinOrAndroid
        ? `http://local-media.localhost/file/${encoded}`
        : `local-media://file/${encoded}`;
      return suffix ? `${base}?${suffix}` : base;
    }
    return '';
  }
}
