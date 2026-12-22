import type { Language } from '../types/index.ts';
import { es } from './locales/es.ts';

export const LANGUAGE_OPTIONS: readonly { id: Language; label: string; badge: string }[] = [
  { id: 'es', label: 'Español', badge: 'ES' },
  { id: 'en', label: 'English', badge: 'EN' },
  { id: 'zh', label: '中文', badge: 'ZH' },
  { id: 'hi', label: 'हिन्दी', badge: 'HI' },
  { id: 'ar', label: 'العربية', badge: 'AR' },
  { id: 'fr', label: 'Français', badge: 'FR' },
  { id: 'pt', label: 'Português', badge: 'PT' },
  { id: 'ko', label: '한국어', badge: 'KO' },
  { id: 'ja', label: '日本語', badge: 'JA' },
];

export function normalizeLanguage(raw?: string | null): Language {
  if (raw && LANGUAGE_OPTIONS.some((opt) => opt.id === raw)) {
    return raw as Language;
  }
  return 'es';
}

export interface TranslationSchema {
  common: {
    downloading: string;
    calculating: string;
    openFolder: string;
    play: string;
    close: string;
    pickFolderTitle: string;
    previous: string;
    next: string;
    pause: string;
    share: string;
    allow: string;
    expand: string;
    collapse: string;
  };
  app: {
    downloadComplete: string;
    downloadCompleteNamed: (title: string) => string;
    downloadError: (error: string) => string;
    downloadErrorNamed: (title: string, error: string) => string;
    downloadStartError: string;
    analyzeSuccess: string;
    analyzeError: string;
    addedToQueue: string;
    clearedCompleted: string;
    clearedCancelled: string;
    pressBackAgainToExit: string;
    openFolderError: string;
    playerClosed: string;
    clearAllToasts: (count: number) => string;
  };
  navbar: {
    minimize: string;
    maximize: string;
    close: string;
    switchLanguageTitle: string;
  };
  sidebar: {
    navigation: string;
    download: string;
    queue: string;
    library: string;
    settings: string;
    about: string;
    engineTitle: string;
    engineReady: string;
    engineName: string;
    engineQuality: string;
    ffmpegReady: string;
    ffmpegMissing: string;
    menu: string;
    closeDrawer: string;
  };
  analyzer: {
    inputPlaceholder: string;
    clearTitle: string;
    pasteTitle: string;
    searching: string;
    search: string;
    validationEmpty: string;
    validationProtocol: string;
    validationInvalidUrl: string;
    emptyTitle: string;
    emptyDescription: string;
    loadingInfo: string;
    fileNameLabel: string;
    restoreOriginal: string;
    uploadedOn: (date: string) => string;
    whatToDownload: string;
    videoMp4: string;
    audioMp3: string;
    videoQuality: string;
    qualityBest: string;
    compatibility: string;
    codecH264: string;
    codecVp9: string;
    codecAv1: string;
    saveTo: string;
    downloadsFolderFallback: string;
    change: string;
    downloadNow: string;
    playlistBadge: (count: number) => string;
    playlistAnalyzeSuccess: (count: number) => string;
    playlistAddedToQueue: (count: number) => string;
    playlistSubfolderLabel: string;
    playlistOnlyThisVideo: string;
    playlistLoadFull: string;
    playlistSelectAll: string;
    playlistDeselectAll: string;
    playlistSelectedCount: (selected: number, total: number) => string;
    playlistDownloadSelected: (count: number) => string;
    trimClipToggle: string;
    trimStartLabel: string;
    trimEndLabel: string;
    trimInvalidError: string;
    trimZoomIn: string;
    trimZoomReset: string;
    splitChaptersLabel: (count: number) => string;
    splitChaptersHint: string;
    subtitlesLabel: string;
    subtitlesNone: string;
    subtitlesSelectAll: string;
    playlistSubtitlesAll: string;
    batchDetectedTitle: (count: number) => string;
    batchQueueAll: (count: number) => string;
    batchClear: string;
    batchDropHint: string;
    batchAddedToast: (count: number) => string;
    importPlaylistButton: string;
    recentLabel: string;
    analyzeTitle: string;
    trimHours: string;
    trimMinutes: string;
    trimSeconds: string;
    trimMilliseconds: string;
  };
  queue: {
    speedLabel: string;
    remainingTimeLabel: string;
    inProgressLabel: string;
    completedLabel: string;
    filterAll: string;
    filterActive: string;
    filterPending: string;
    filterCompleted: string;
    filterError: string;
    clearCompleted: string;
    clearCancelled: string;
    pauseAll: string;
    resumeAll: string;
    cancelAll: string;
    emptyMessage: string;
    newDownload: string;
    audioMp3: string;
    videoPrefix: string;
    remainingPrefix: (eta: string) => string;
    waiting: string;
    completed: string;
    downloadErrorFallback: string;
    queuedStatus: string;
    pausedStatus: string;
    downloadingStatus: string;
    mergingStatus: string;
    cancelledStatus: string;
    cancelTitle: string;
    pauseTitle: string;
    resumeTitle: string;
    retryTitle: string;
    removeTitle: string;
    moveToTopTitle: string;
    moveUpTitle: string;
    moveDownTitle: string;
    searchPlaceholder: string;
  };
  library: {
    searchPlaceholder: string;
    filterAll: string;
    filterVideos: string;
    filterAudio: string;
    groupFlatten: string;
    groupByPlaylist: string;
    groupCustom: string;
    singleDownloadsFolder: string;
    allPlaylistsBack: string;
    itemsCount: (count: number) => string;
    playPlaylist: string;
    gridViewTitle: string;
    listViewTitle: string;
    refreshTitle: string;
    folderButton: string;
    emptySearch: string;
    emptyLibrary: string;
    currentFolder: string;
    downloadsFallback: string;
    downloadSomething: string;
    typeAudio: string;
    typeVideo: string;
    customNewPlaceholder: string;
    customCreate: string;
    customDelete: string;
    deleteFileTitle: string;
    deleteFileConfirm: (title: string) => string;
    deleteFileConfirmBtn: string;
    holdToDeleteHint: string;
    selectModeBtn: string;
    selectModeCancel: string;
    moveFolderBtn: string;
    moveFolderRoot: string;
    missingLyricsBadge: string;
    downloadAllLyricsBtn: (count: number) => string;
    downloadingLyricsProgress: (done: number, total: number) => string;
    lyricsBatchTitle: string;
    lyricsBatchSummary: (found: number, missing: number) => string;
    lyricsBatchAllFound: (found: number) => string;
    selectAllBtn: string;
    selectNoneBtn: string;
    selectCountLabel: (count: number) => string;
    bulkDeleteSelected: (count: number) => string;
    deleteFileCancelBtn: string;
    customRename: string;
    customAddTo: string;
    customRemoveFromPlaylist: string;
    swipePlaylistLabel: string;
    swipeRemoveLabel: string;
    customEmptyPlaylists: string;
    customEmptyTracks: string;
    sortLabel: string;
    sortPlaylistOrder: string;
    sortNewest: string;
    sortOldest: string;
    sortName: string;
    sortSize: string;
    editOrderJson: string;
    editOrderJsonTitle: string;
    editOrderJsonHint: string;
    editOrderJsonSave: string;
    editOrderJsonCancel: string;
    editOrderJsonInvalid: string;
    editOrderJsonSaved: string;
    editOrderVisualTab: string;
    editOrderJsonTab: string;
    editOrderDragHint: string;
    editOrderSortAZ: string;
    editOrderReverse: string;
    editOrderMoveUp: string;
    editOrderMoveDown: string;
    deleteConfirmHeading: string;
    deleteConfirmPermanentBody: string;
    storagePermissionBanner: string;
    editOrderPositionTitle: string;
  };
  mediaModal: {
    closeTitle: string;
    localAudioPlayback: string;
    noPreview: string;
    openFolder: string;
    close: string;
  };
  player: {
    muted: string;
    pipLabel: string;
    unsupportedTitle: string;
    unsupportedDesc: string;
    openWithSystemPlayer: string;
    pipActiveBadge: string;
    pauseTitle: string;
    playTitle: string;
    previousTitle: string;
    nextTitle: string;
    unmuteTitle: string;
    muteTitle: string;
    volumeTitle: (pct: number) => string;
    normalSpeed: string;
    pipTitle: string;
    exitFullscreenTitle: string;
    fullscreenTitle: string;
    resumePromptQuestion: (time: string) => string;
    resumeContinue: string;
    resumeStartOver: string;
    shuffleTitle: string;
    repeatOffTitle: string;
    repeatAllTitle: string;
    repeatOneTitle: string;
    maximizeTitle: string;
    ccTitle: string;
    ccOff: string;
    lyricsTitle: string;
    lyricsLoading: string;
    lyricsNotFound: string;
    lyricsFetchBtn: string;
    lyricsFullscreenTitle: string;
    lyricsExitFullscreenTitle: string;
    lyricsOffsetMinusTitle: string;
    lyricsOffsetPlusTitle: string;
    lyricsOffsetResetTitle: string;
    lyricsManualSearchTitle: string;
    lyricsTranslateTitle: string;
    lyricsTranslateOriginal: string;
    lyricsTranslateDual: string;
    lyricsTranslateOnly: string;
    lyricsTranslating: string;
    lyricsTranslateOffline: string;
    lyricsImportLrcBtn: string;
    lyricsEmptyFileError: string;
    lyricsFileTooLargeError: string;
    lyricsSearchPlaceholder: string;
    lyricsSearchBtn: string;
    lyricsSearchEmpty: string;
    lyricsApplyBtn: string;
    settingsTitle: string;
    subtitlesMenuLabel: string;
    speedMenuLabel: string;
    qualityMenuLabel: string;
    subOptionsBtn: string;
    subNoTracks: string;
    subFontFamily: string;
    subFontColor: string;
    subFontSize: string;
    subBgColor: string;
    subBgOpacity: string;
    subWindowColor: string;
    subWindowOpacity: string;
    subEdgeStyle: string;
    subFontOpacity: string;
    subReset: string;
    qualityAuto: string;
    upNext: (count: number) => string;
    minimizeTitle: string;
    closeTitle: string;
    fullscreenLabel: string;
    exitFullscreenLabel: string;
    subValueLabels: Record<string, string>;
  };
  settings: {
    appearanceTitle: string;
    appearanceLightActive: string;
    appearanceDarkActive: string;
    appearanceThemeActive: (themeLabel: string) => string;
    appearanceSystemActive: (resolvedLabel: string) => string;
    themeTooltip: (label: string) => string;
    themeSwitchAria: (label: string) => string;
    darkLabel: string;
    lightLabel: string;
    icecreamLabel: string;
    oledLabel: string;
    midnightLabel: string;
    forestLabel: string;
    amethystLabel: string;
    systemLabel: string;
    languageTitle: string;
    languageSubtitle: string;
    languageSpanish: string;
    languageEnglish: string;
    resumePlaybackTitle: string;
    resumePlaybackSubtitle: string;
    resumeOff: string;
    resumeNonMusic: string;
    resumeOn: string;
    folderSectionTitle: string;
    systemDownloadsFallback: string;
    changeFolder: string;
    preferencesTitle: string;
    concurrentLabel: string;
    unlimited: string;
    concurrentOption: (n: number) => string;
    speedLimitLabel: string;
    speedLimitPlaceholder: string;
    embedMetadataTitle: string;
    embedMetadataDesc: string;
    sponsorBlockTitle: string;
    sponsorBlockSubtitle: string;
    sponsorBlockOff: string;
    sponsorBlockSponsor: string;
    sponsorBlockMusic: string;
    sponsorBlockAll: string;
    cookiesBrowserTitle: string;
    cookiesBrowserSubtitle: string;
    cookiesBrowserNone: string;
    cookiesBrowserFirefoxRecommended: string;
    cookiesFileTitle: string;
    cookiesFileSubtitle: string;
    cookiesFilePlaceholder: string;
    cookiesFilePickBtn: string;
    cookiesTestBtn: string;
    cookiesTestingBtn: string;
    cookiesTestOk: string;
    cookiesTestNone: string;
    clearWebviewLoginsTitle: string;
    clearWebviewLoginsSubtitle: string;
    clearWebviewLoginsBtn: string;
    clearWebviewLoginsDone: string;
    engineTitle: string;
    engineDesc: string;
    updatingEngine: string;
    updateEngine: string;
    engineUpdatedToast: string;
    engineUpdateErrorToast: string;
    autoSavedHint: string;
    internalStorageLabel: string;
  };
  about: {
    version: (version: string) => string;
    descriptionPrefix: string;
    descriptionSuffix: string;
    technologies: string;
    checkUpdates: string;
    checkingUpdates: string;
    upToDate: string;
    updateAvailable: (version: string) => string;
    installUpdate: string;
    downloadingUpdate: (percent: number | null) => string;
    updateInstalled: string;
    restartNow: string;
    updateCheckFailed: string;
    techDescriptions: {
      rust: string;
      tauri: string;
      react: string;
      typescript: string;
      tailwind: string;
    };
  };
  importModal: {
    title: string;
    subtitle: string;
    tabUrl: string;
    tabText: string;
    urlPlaceholder: string;
    fetchBtn: string;
    fetching: string;
    supportedSourcesHint: string;
    textPlaceholder: string;
    pickFileBtn: string;
    parseTextBtn: string;
    modeLabel: string;
    modeAudio: string;
    modeAudioHint: string;
    modeVideo: string;
    modeVideoHint: string;
    matchingProgress: (completed: number, total: number) => string;
    cancelMatch: string;
    rematchBtn: string;
    folderNameLabel: string;
    matchedBadge: string;
    unmatchedBadge: string;
    selectAll: string;
    deselectAll: string;
    downloadSelected: (count: number) => string;
    backToInput: string;
    truncatedBanner: string;
    truncatedBannerPartial: (loaded: number, total: number) => string;
    truncatedCsvBtn: string;
    officialMvBadge: string;
    fallbackAudioBadge: string;
    alreadyInLibraryBadge: string;
    skipExistingLabel: (count: number) => string;
    includeExistingLabel: (count: number) => string;
    swapMatchBtn: string;
    pickMatchBtn: string;
    alternativesTitle: string;
    signInAmazonBtn: string;
    signInSpotifyBtn: string;
    signInAppleBtn: string;
    retryLoadBtn: string;
    incompleteMatchError: (completed: number, total: number) => string;
    errors: {
      ERR_IMPORT_URL_EMPTY: string;
      ERR_IMPORT_URL_INVALID: string;
      ERR_IMPORT_URL_HTTPS_ONLY: string;
      ERR_IMPORT_URL_CREDENTIALS: string;
      ERR_IMPORT_URL_LOCAL_BLOCKED: string;
      ERR_IMPORT_UNSUPPORTED_SOURCE: string;
      ERR_IMPORT_SPOTIFY_PATH: string;
      ERR_IMPORT_AMAZON_PATH: string;
      ERR_IMPORT_APPLE_PATH: string;
      ERR_IMPORT_DEEZER_PATH: string;
      ERR_AMAZON_AUTH_REQUIRED: string;
      ERR_AMAZON_EMPTY_PLAYLIST: string;
      ERR_AMAZON_TIMEOUT: string;
      ERR_AMAZON_WEBVIEW_CLOSED: string;
      ERR_AMAZON_WEBVIEW_INIT: string;
      ERR_AMAZON_INVALID_URL: string;
      ERR_AMAZON_PARSE_FAILED: string;
      ERR_SPOTIFY_AUTH_REQUIRED: string;
      ERR_SPOTIFY_PRIVATE_OR_EMPTY: string;
      ERR_SPOTIFY_TIMEOUT: string;
      ERR_SPOTIFY_WEBVIEW_CLOSED: string;
      ERR_SPOTIFY_WEBVIEW_INIT: string;
      ERR_SPOTIFY_INVALID_URL: string;
      ERR_SPOTIFY_PARSE_FAILED: string;
      ERR_DEEZER_EMPTY: string;
      ERR_APPLE_EMPTY: string;
      ERR_APPLE_AUTH_REQUIRED: string;
      ERR_APPLE_TIMEOUT: string;
      ERR_APPLE_WEBVIEW_CLOSED: string;
      ERR_APPLE_WEBVIEW_INIT: string;
      ERR_APPLE_INVALID_URL: string;
      ERR_APPLE_PARSE_FAILED: string;
      ERR_TEXT_EMPTY: string;
      ERR_TEXT_NO_TRACKS: string;
      ERR_NO_INTERNET?: string;
      genericImport: string;
      genericParse: string;
      genericMatch: string;
    };
  };
}

const localeLoaders: Record<Language, () => Promise<TranslationSchema>> = {
  es: async () => es,
  en: () => import('./locales/en.ts').then((m) => m.en),
  zh: () => import('./locales/zh.ts').then((m) => m.zh),
  hi: () => import('./locales/hi.ts').then((m) => m.hi),
  ar: () => import('./locales/ar.ts').then((m) => m.ar),
  fr: () => import('./locales/fr.ts').then((m) => m.fr),
  pt: () => import('./locales/pt.ts').then((m) => m.pt),
  ko: () => import('./locales/ko.ts').then((m) => m.ko),
  ja: () => import('./locales/ja.ts').then((m) => m.ja),
};

export const defaultTranslation: TranslationSchema = es;

const loadedTranslations: Partial<Record<Language, TranslationSchema>> = {
  es,
};

const pendingLoads: Partial<Record<Language, Promise<TranslationSchema>>> = {};

export function isTranslationLoaded(lang?: Language | null): boolean {
  const normalized = normalizeLanguage(lang);
  return Boolean(loadedTranslations[normalized]);
}

export function getLoadedTranslation(lang?: Language | null): TranslationSchema {
  const normalized = normalizeLanguage(lang);
  return loadedTranslations[normalized] ?? es;
}

export async function loadTranslation(lang?: Language | null): Promise<TranslationSchema> {
  const normalized = normalizeLanguage(lang);
  const cached = loadedTranslations[normalized];
  if (cached) return cached;

  const inFlight = pendingLoads[normalized];
  if (inFlight) return inFlight;

  const promise = localeLoaders[normalized]()
    .then((dict) => {
      loadedTranslations[normalized] = dict;
      delete pendingLoads[normalized];
      return dict;
    })
    .catch((err) => {
      delete pendingLoads[normalized];
      throw err;
    });

  pendingLoads[normalized] = promise;
  return promise;
}
