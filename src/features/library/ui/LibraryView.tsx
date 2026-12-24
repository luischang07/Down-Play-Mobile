import React, { useState, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { m } from 'motion/react';
import {
  LayoutGrid,
  List,
  Folder,
  FolderInput,
  FolderOpen,
  Play,
  RotateCw,
  Film,
  Music,
  Mic2,
  MicOff,
  Loader2,
  Plus,
  ArrowLeft,
  Layers,
  ListMusic,
  ListPlus,
  Pencil,
  Trash2,
  X,
  Check,
  CheckSquare,
  Square,
  ArrowUpDown,
  ChevronDown,
  ListOrdered
} from 'lucide-react';
import { HoldToConfirmButton } from '../../../shared/ui/HoldToConfirmButton';
import { DownloadTask } from '../../../shared/types';
import { PlatformService, LibraryScanItem } from '../../../infrastructure/platform/platform';
import { useLanguage } from '../../../app/providers/LanguageContext';
import {
  LibrarySortMode,
  loadLibrarySortMode,
  saveLibrarySortMode,
  sortLibraryItems,
  sortPlaylistGroups
} from '../domain/librarySort';
import {
  CustomPlaylist,
  loadCustomPlaylists,
  saveCustomPlaylists,
  createCustomPlaylist,
  renameCustomPlaylist,
  deleteCustomPlaylist,
  addFileToPlaylist,
  removeFileFromPlaylist,
  normalizeMediaPathKey,
  pruneMissingFiles
} from '../../../infrastructure/storage/customPlaylists';
import { TitleTooltip } from '../../../shared/ui/TitleTooltip';
import { STORAGE_KEYS } from '../../../shared/constants/storageKeys';
import { PlaylistOrderModal } from './PlaylistOrderModal';
import { LyricsBatchResultModal } from './LyricsBatchResultModal';
import { SegmentedPills } from '../../../shared/ui/SegmentedPills';
import { SkeletonHandoff } from '../../../shared/ui/SkeletonHandoff';
import { SwipeableListRow } from './SwipeableListRow';
import { isForbiddenObjectKey } from '../../../shared/lib/safeUrl';
import { prefersReducedMotionNow } from '../../../shared/hooks/usePrefersReducedMotion';
import { ModalSheet } from '../../../shared/ui/ModalSheet';

const LIBRARY_GROUP_KEY = STORAGE_KEYS.libraryGrouping;
const LIBRARY_VIEW_MODE_KEY = STORAGE_KEYS.libraryViewMode;
const LYRICS_BATCH_CACHE_KEY = STORAGE_KEYS.lyricsBatchCache;

interface PersistedLyricsBatchEntry {
  audioSignature: string;
  foundCount: number;
  notFoundKeys: string[];
}

function loadLyricsBatchCache(): Record<string, PersistedLyricsBatchEntry> {
  const safe: Record<string, PersistedLyricsBatchEntry> = Object.create(null);
  try {
    const raw = localStorage.getItem(LYRICS_BATCH_CACHE_KEY);
    if (!raw) return safe;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return safe;
    }
    for (const [key, value] of Object.entries(parsed)) {
      if (isForbiddenObjectKey(key)) continue;
      if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
      const entry = value as Record<string, unknown>;
      if (
        typeof entry.audioSignature !== 'string' ||
        typeof entry.foundCount !== 'number' ||
        !Number.isFinite(entry.foundCount) ||
        entry.foundCount < 0 ||
        !Array.isArray(entry.notFoundKeys)
      ) {
        continue;
      }
      safe[key] = {
        audioSignature: entry.audioSignature,
        foundCount: Math.floor(entry.foundCount),
        notFoundKeys: entry.notFoundKeys.filter((k): k is string => typeof k === 'string'),
      };
    }
    return safe;
  } catch {
    return safe;
  }
}

function saveLyricsBatchCache(cache: Record<string, PersistedLyricsBatchEntry>): void {
  try {
    localStorage.setItem(LYRICS_BATCH_CACHE_KEY, JSON.stringify(cache));
  } catch {
    // ignore storage quota errors
  }
}

function computeAudioSignature(list: DownloadTask[]): string {
  return list
    .filter((it) => it.format === 'audio' && it.filePath)
    .map((it) => normalizeMediaPathKey(it.filePath!))
    .sort()
    .join('|');
}

const SINGLE_GROUP_KEY = '__single__';

type LibraryGroupMode = 'flatten' | 'playlist' | 'custom';

interface LibraryViewProps {
  completedTasks: DownloadTask[];
  downloadPath: string;
  filterQuery?: string;
  publicStorage?: boolean;
  storagePermissionGranted?: boolean;
  onRequestStoragePermission?: () => void;
  onOpenLocation: (filePath?: string) => void;
  onPlayMedia: (task: DownloadTask, playlist?: DownloadTask[], openLyrics?: boolean) => void;
  onGoToAnalyzer?: () => void;
  onUpdatePath?: (newPath: string) => void;
  selectedPlaylistFolder?: string | null;
  onSelectPlaylistFolder?: (folder: string | null) => void;
  selectedCustomId?: string | null;
  onSelectCustomId?: (id: string | null) => void;
  onFileDeleted?: (filePath: string) => void;
}

interface PlaylistGroup {
  key: string;
  label: string;
  isSingle: boolean;
  items: DownloadTask[];
  coverItem: DownloadTask;
  folderPath?: string;
}

function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return `${(bytes / Math.pow(1024, i)).toFixed(1)} ${units[i]}`;
}

function parentFolderPath(filePath?: string): string | undefined {
  if (!filePath) return undefined;
  const idx = Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\'));
  return idx > 0 ? filePath.slice(0, idx) : filePath;
}

const MediaThumbnail: React.FC<{ item: DownloadTask; mode: 'grid' | 'list' }> = ({ item, mode }) => {
  const mediaClass =
    mode === 'grid'
      ? 'w-full h-full object-cover group-hover:scale-105 transition-transform duration-300'
      : 'w-full h-full object-cover';

  if (item.thumbnail) {
    return (
      <SkeletonHandoff
        isLoading={false}
        className="w-full h-full"
        skeleton={<div className="w-full h-full skeleton-box" />}
      >
        <img src={item.thumbnail} alt={item.title} loading="lazy" decoding="async" className={mediaClass} />
      </SkeletonHandoff>
    );
  }

  const iconClass = mode === 'grid' ? 'w-10 h-10 opacity-70' : 'w-4 h-4';
  return (
    <div className="w-full h-full flex items-center justify-center">
      {item.format === 'audio' ? (
        <Music className={`${iconClass} text-sky-400`} />
      ) : (
        <Film className={`${iconClass} text-rose-400`} />
      )}
    </div>
  );
};

export const LibraryView: React.FC<LibraryViewProps> = ({
  completedTasks,
  downloadPath,
  filterQuery,
  publicStorage = true,
  storagePermissionGranted = true,
  onRequestStoragePermission,
  onOpenLocation,
  onPlayMedia,
  onGoToAnalyzer,
  onUpdatePath,
  selectedPlaylistFolder: controlledPlaylistFolder,
  onSelectPlaylistFolder,
  selectedCustomId: controlledCustomId,
  onSelectCustomId,
  onFileDeleted
}) => {
  const { t } = useLanguage();
  const [search, setSearch] = useState(filterQuery ?? '');

  useEffect(() => {
    if (filterQuery !== undefined) {
      setSearch(filterQuery);
    }
  }, [filterQuery]);
  const [typeFilter, setTypeFilter] = useState<'all' | 'video' | 'audio'>('all');
  const [sortMode, setSortMode] = useState<LibrarySortMode>(() => loadLibrarySortMode());
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const [sortMenuAlign, setSortMenuAlign] = useState<'left' | 'right'>('right');
  const sortMenuRef = useRef<HTMLDivElement | null>(null);
  const [viewMode, setViewMode] = useState<'grid' | 'list'>(() => {
    try {
      const saved = localStorage.getItem(LIBRARY_VIEW_MODE_KEY);
      if (saved === 'grid' || saved === 'list') return saved;
    } catch {
      // ignore
    }
    return 'grid';
  });

  const handleToggleViewMode = () => {
    setViewMode((prev) => {
      const next = prev === 'grid' ? 'list' : 'grid';
      try {
        localStorage.setItem(LIBRARY_VIEW_MODE_KEY, next);
      } catch {
        // ignore
      }
      return next;
    });
  };
  const [groupMode, setGroupMode] = useState<LibraryGroupMode>(() => {
    try {
      const saved = localStorage.getItem(LIBRARY_GROUP_KEY);
      if (saved === 'playlist' || saved === 'flatten' || saved === 'custom') return saved;
    } catch {
      // ignore
    }
    return 'flatten';
  });
  const selectedPlaylistFolder = controlledPlaylistFolder ?? null;
  const setSelectedPlaylistFolder = onSelectPlaylistFolder ?? (() => {});
  const [customPlaylists, setCustomPlaylists] = useState<CustomPlaylist[]>(() => loadCustomPlaylists());
  const customPlaylistsRef = useRef(customPlaylists);
  customPlaylistsRef.current = customPlaylists;
  const selectedCustomId = controlledCustomId ?? null;
  const setSelectedCustomId = onSelectCustomId ?? (() => {});
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [openPopoverItemKey, setOpenPopoverItemKey] = useState<string | null>(null);
  const [popoverNewName, setPopoverNewName] = useState('');
  const [openSwipeRowKey, setOpenSwipeRowKey] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [collapsingKeys, setCollapsingKeys] = useState<Set<string>>(() => new Set());
  const [isSelectMode, setIsSelectMode] = useState(false);
  const [selectedFileKeys, setSelectedFileKeys] = useState<Set<string>>(() => new Set());
  const [selectedGroupKeys, setSelectedGroupKeys] = useState<Set<string>>(() => new Set());
  const [selectedCustomIds, setSelectedCustomIds] = useState<Set<string>>(() => new Set());
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);
  const [isMovingFiles, setIsMovingFiles] = useState(false);
  const [moveMenuOpen, setMoveMenuOpen] = useState(false);
  const [lyricsBatchProgress, setLyricsBatchProgress] = useState<{ done: number; total: number } | null>(null);
  const [lyricsBatchCache, setLyricsBatchCache] = useState<Record<string, PersistedLyricsBatchEntry>>(
    loadLyricsBatchCache
  );
  const [lyricsBatchResult, setLyricsBatchResult] = useState<{
    scopeKey: string;
    foundCount: number;
    notFoundItems: DownloadTask[];
  } | null>(null);
  const [lyricsBatchModalOpen, setLyricsBatchModalOpen] = useState(false);
  const lyricsBatchCancelRef = useRef(false);
  const gridNodeRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const prevGridRectsRef = useRef<Map<string, DOMRect>>(new Map());
  const shouldFlipGridRef = useRef(false);
  const [orderEditorTarget, setOrderEditorTarget] = useState<{
    groupKey: string;
    folderPath: string;
    label: string;
  } | null>(null);
  const hasScannedRef = useRef(false);
  const [localFiles, setLocalFiles] = useState<LibraryScanItem[]>([]);
  const [isScanning, setIsScanning] = useState(false);
  const [visibleCount, setVisibleCount] = useState(60);
  const loadMoreRef = useRef<HTMLDivElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [topBarHidden, setTopBarHidden] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);
  const pullContainerRef = useRef<HTMLDivElement | null>(null);
  const pullCircleRef = useRef<HTMLDivElement | null>(null);
  const pullIconRef = useRef<HTMLSpanElement | null>(null);
  const isScanningRef = useRef(isScanning);
  isScanningRef.current = isScanning;
  const longPressTimerRef = useRef<number | null>(null);
  const longPressTriggeredRef = useRef(false);
  const longPressStartRef = useRef<{ x: number; y: number } | null>(null);

  const cancelMediaLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressStartRef.current = null;
  };

  const startLongPressSelect = (onSelect: () => void, e: React.TouchEvent | React.PointerEvent) => {
    if (isSelectMode) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, a, input, [role="button"]')) return;
    cancelMediaLongPress();
    const pt = 'touches' in e && e.touches.length > 0 ? e.touches[0] : (e as React.PointerEvent);
    longPressStartRef.current = { x: pt.clientX, y: pt.clientY };
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTimerRef.current = null;
      longPressTriggeredRef.current = true;
      setIsSelectMode(true);
      onSelect();
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        try {
          navigator.vibrate(18);
        } catch {
          // ignore
        }
      }
    }, 450);
  };

  const startMediaLongPress = (fileKey: string, e: React.TouchEvent | React.PointerEvent) => {
    if (!fileKey) return;
    startLongPressSelect(() => {
      setSelectedFileKeys((prev) => {
        const next = new Set(prev);
        next.add(fileKey);
        return next;
      });
    }, e);
  };

  const moveMediaLongPress = (e: React.TouchEvent | React.PointerEvent) => {
    if (!longPressStartRef.current) return;
    const pt = 'touches' in e && e.touches.length > 0 ? e.touches[0] : (e as React.PointerEvent);
    if (
      Math.abs(pt.clientX - longPressStartRef.current.x) > 10 ||
      Math.abs(pt.clientY - longPressStartRef.current.y) > 10
    ) {
      cancelMediaLongPress();
    }
  };

  useEffect(() => () => cancelMediaLongPress(), []);

  useEffect(() => {
    const scrollEl = rootRef.current?.closest('main') as HTMLElement | null;
    if (!scrollEl) return;
    let lastTop = scrollEl.scrollTop;
    const onScroll = () => {
      const curr = scrollEl.scrollTop;
      const delta = curr - lastTop;
      setIsScrolled(curr > 16);
      if (curr <= 80) {
        setTopBarHidden(false);
      } else if (delta > 12) {
        setTopBarHidden(true);
      } else if (delta < -6) {
        setTopBarHidden(false);
      }
      lastTop = curr;
    };
    scrollEl.addEventListener('scroll', onScroll, { passive: true });
    return () => scrollEl.removeEventListener('scroll', onScroll);
  }, []);

  const handleSetGroupMode = (mode: LibraryGroupMode) => {
    setGroupMode(mode);
    if (mode !== 'playlist') {
      setSelectedPlaylistFolder(null);
    }
    if (mode !== 'custom') {
      setSelectedCustomId(null);
    }
    try {
      localStorage.setItem(LIBRARY_GROUP_KEY, mode);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    saveCustomPlaylists(customPlaylists);
  }, [customPlaylists]);

  useEffect(() => {
    if (!sortMenuOpen) return;
    const handleOutsideClick = (e: MouseEvent) => {
      if (sortMenuRef.current && !sortMenuRef.current.contains(e.target as Node)) {
        setSortMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSortMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [sortMenuOpen]);

  const scanInFlightRef = useRef(false);
  const lastScanAtRef = useRef(0);

  const scanFolder = React.useCallback(async (force = false) => {
    if (scanInFlightRef.current) return;
    if (PlatformService.getPlatform() !== 'tauri' && !downloadPath) return;
    const now = Date.now();
    if (!force && now - lastScanAtRef.current < 2500) return;
    scanInFlightRef.current = true;
    lastScanAtRef.current = now;
    setIsScanning(true);
    try {
      const files =
        PlatformService.getPlatform() === 'tauri'
          ? await PlatformService.scanAndroidLibrary(publicStorage, downloadPath)
          : await PlatformService.getLocalLibrary(downloadPath);
      const scanned = files || [];
      hasScannedRef.current = true;
      setLocalFiles(scanned);
      try {
        localStorage.setItem(STORAGE_KEYS.libraryHasMedia, scanned.length > 0 ? '1' : '0');
      } catch {
        // ignore
      }

      // Prune stale scopes and removed file keys from lyricsBatchCache
      const validFolderKeys = new Set<string>();
      const validFileKeys = new Set<string>();
      for (const f of scanned) {
        validFolderKeys.add(f.folderName || SINGLE_GROUP_KEY);
        if (f.filePath) {
          validFileKeys.add(normalizeMediaPathKey(f.filePath));
        }
      }
      const validCustomIds = new Set(customPlaylistsRef.current.map((pl) => pl.id));
      setLyricsBatchCache((prev) => {
        let changed = false;
        const next: Record<string, PersistedLyricsBatchEntry> = Object.create(null);
        for (const [scopeKey, entry] of Object.entries(prev)) {
          if (scopeKey.startsWith('folder:')) {
            if (!validFolderKeys.has(scopeKey.slice('folder:'.length))) {
              changed = true;
              continue;
            }
          } else if (scopeKey.startsWith('custom:')) {
            if (!validCustomIds.has(scopeKey.slice('custom:'.length))) {
              changed = true;
              continue;
            }
          }
          const filteredNotFound = entry.notFoundKeys.filter((k) => validFileKeys.has(k));
          if (filteredNotFound.length !== entry.notFoundKeys.length) {
            changed = true;
            next[scopeKey] = { ...entry, notFoundKeys: filteredNotFound };
          } else {
            next[scopeKey] = entry;
          }
        }
        if (changed) saveLyricsBatchCache(next);
        return changed ? next : prev;
      });
    } finally {
      scanInFlightRef.current = false;
      setIsScanning(false);
    }
  }, [downloadPath, publicStorage]);

  useEffect(() => {
    scanFolder(true);
  }, [scanFolder, completedTasks.length]);

  useEffect(() => {
    return PlatformService.subscribeLibraryThumbUpdates((updates) => {
      const byPath = new Map<string, string>();
      for (const u of updates) {
        if (u.filePath && u.thumbnail) {
          byPath.set(normalizeMediaPathKey(u.filePath), u.thumbnail);
        }
      }
      if (byPath.size === 0) return;
      setLocalFiles((prev) => {
        let changed = false;
        const next = prev.map((item) => {
          const thumb = item.filePath ? byPath.get(normalizeMediaPathKey(item.filePath)) : undefined;
          if (thumb && thumb !== item.thumbnail) {
            changed = true;
            return { ...item, thumbnail: thumb };
          }
          return item;
        });
        return changed ? next : prev;
      });
    });
  }, []);

  useEffect(() => {
    setOpenSwipeRowKey(null);
  }, [isSelectMode, viewMode, groupMode, selectedPlaylistFolder, selectedCustomId]);

  useEffect(() => {
    const onLyricsSaved = (ev: Event) => {
      const savedPath = (ev as CustomEvent<{ filePath?: string }>).detail?.filePath;
      if (!savedPath) return;
      const targetKey = normalizeMediaPathKey(savedPath);
      setLocalFiles((prev) => {
        let changed = false;
        const next = prev.map((f) => {
          if (f.filePath && normalizeMediaPathKey(f.filePath) === targetKey && f.hasLyrics !== true) {
            changed = true;
            return { ...f, hasLyrics: true };
          }
          return f;
        });
        return changed ? next : prev;
      });
      setLyricsBatchCache((prev) => {
        let changed = false;
        const next: Record<string, PersistedLyricsBatchEntry> = { ...prev };
        for (const [scopeKey, entry] of Object.entries(prev)) {
          if (entry.notFoundKeys.includes(targetKey)) {
            changed = true;
            next[scopeKey] = {
              ...entry,
              foundCount: entry.foundCount + 1,
              notFoundKeys: entry.notFoundKeys.filter((k) => k !== targetKey),
            };
          }
        }
        if (changed) saveLyricsBatchCache(next);
        return changed ? next : prev;
      });
      setLyricsBatchResult((prev) => {
        if (!prev) return prev;
        const had = prev.notFoundItems.some(
          (it) => it.filePath && normalizeMediaPathKey(it.filePath) === targetKey
        );
        if (!had) return prev;
        return {
          ...prev,
          foundCount: prev.foundCount + 1,
          notFoundItems: prev.notFoundItems.filter(
            (it) => !it.filePath || normalizeMediaPathKey(it.filePath) !== targetKey
          ),
        };
      });
    };
    window.addEventListener('downplay:lyrics-saved', onLyricsSaved);
    return () => window.removeEventListener('downplay:lyrics-saved', onLyricsSaved);
  }, []);

  useEffect(() => {
    const handleFocus = () => {
      scanFolder(false);
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        scanFolder(false);
      }
    };
    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [scanFolder]);

  const updatePullIndicatorDom = React.useCallback((distance: number, scanning: boolean) => {
    const container = pullContainerRef.current;
    const circle = pullCircleRef.current;
    const icon = pullIconRef.current;
    if (!container || !circle || !icon) return;
    const height = scanning ? 34 : distance > 6 ? Math.min(42, distance * 0.65) : 0;
    const opacity = scanning ? 1 : Math.min(1, distance / 46);
    container.style.height = `${height}px`;
    container.style.opacity = `${opacity}`;
    container.setAttribute('aria-hidden', String(!scanning && distance <= 6));
    const active = scanning || distance >= 50;
    circle.classList.toggle('bg-rose-500/20', active);
    circle.classList.toggle('border-rose-500/50', active);
    circle.classList.toggle('text-rose-400', active);
    circle.classList.toggle('bg-white/[0.06]', !active);
    circle.classList.toggle('border-white/[0.1]', !active);
    circle.classList.toggle('text-slate-400', !active);
    icon.style.transform = scanning
      ? 'translate3d(0, 0, 0)'
      : `translate3d(0, 0, 0) rotate(${Math.round(distance * 4.2)}deg)`;
  }, []);

  useEffect(() => {
    updatePullIndicatorDom(0, isScanning);
  }, [isScanning, updatePullIndicatorDom]);

  useEffect(() => {
    const scrollEl = rootRef.current?.closest('main') as HTMLElement | null;
    if (!scrollEl) return;
    let pullActive = false;
    let startY = 0;
    let startX = 0;
    let currentPull = 0;

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1 || scanInFlightRef.current) return;
      if (scrollEl.scrollTop <= 1) {
        pullActive = true;
        startY = e.touches[0].clientY;
        startX = e.touches[0].clientX;
        currentPull = 0;
      } else {
        pullActive = false;
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!pullActive || e.touches.length !== 1) return;
      const dy = e.touches[0].clientY - startY;
      const dx = Math.abs(e.touches[0].clientX - startX);
      if (scrollEl.scrollTop > 1 || dy <= 0 || (dy < 16 && dx > dy)) {
        pullActive = false;
        if (currentPull !== 0) {
          currentPull = 0;
          updatePullIndicatorDom(0, isScanningRef.current);
        }
        return;
      }
      if (dy > 8) {
        currentPull = Math.min(84, (dy - 8) * 0.55);
        updatePullIndicatorDom(currentPull, false);
      }
    };

    const onTouchEnd = () => {
      if (!pullActive) return;
      pullActive = false;
      const shouldRefresh = currentPull >= 50;
      currentPull = 0;
      updatePullIndicatorDom(0, shouldRefresh || isScanningRef.current);
      if (shouldRefresh) {
        void scanFolder(true);
      }
    };

    scrollEl.addEventListener('touchstart', onTouchStart, { passive: true });
    scrollEl.addEventListener('touchmove', onTouchMove, { passive: true });
    scrollEl.addEventListener('touchend', onTouchEnd, { passive: true });
    scrollEl.addEventListener('touchcancel', onTouchEnd, { passive: true });
    return () => {
      scrollEl.removeEventListener('touchstart', onTouchStart);
      scrollEl.removeEventListener('touchmove', onTouchMove);
      scrollEl.removeEventListener('touchend', onTouchEnd);
      scrollEl.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [scanFolder, updatePullIndicatorDom]);

  const handlePickFolder = async () => {
    const picked = await PlatformService.pickDownloadFolder(t.common.pickFolderTitle);
    if (picked && onUpdatePath) {
      if (!storagePermissionGranted && onRequestStoragePermission) {
        onRequestStoragePermission();
      }
      onUpdatePath(picked);
    }
  };

  const snapshotGridRects = () => {
    if (viewMode !== 'grid') return;
    const rects = new Map<string, DOMRect>();
    gridNodeRefs.current.forEach((node, key) => {
      if (node.isConnected) {
        rects.set(key, node.getBoundingClientRect());
      }
    });
    prevGridRectsRef.current = rects;
    shouldFlipGridRef.current = true;
  };

  useLayoutEffect(() => {
    if (!shouldFlipGridRef.current || prevGridRectsRef.current.size === 0) return;
    shouldFlipGridRef.current = false;
    if (viewMode !== 'grid' || prefersReducedMotionNow()) {
      prevGridRectsRef.current.clear();
      return;
    }

    const prevRects = prevGridRectsRef.current;
    // Batch all DOM reads before any style writes to avoid layout thrashing
    const moved: Array<{ node: HTMLDivElement; dx: number; dy: number }> = [];
    gridNodeRefs.current.forEach((node, key) => {
      const prev = prevRects.get(key);
      if (!prev || !node.isConnected) return;
      const curr = node.getBoundingClientRect();
      const dx = prev.left - curr.left;
      const dy = prev.top - curr.top;
      if (Math.abs(dx) >= 0.5 || Math.abs(dy) >= 0.5) {
        moved.push({ node, dx, dy });
      }
    });
    prevGridRectsRef.current.clear();

    if (moved.length === 0) return;

    for (const { node, dx, dy } of moved) {
      node.style.transition = 'none';
      node.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
    }

    // Single reflow to commit inverted positions
    void moved[0].node.offsetHeight;

    for (const { node } of moved) {
      node.style.transition = 'transform 260ms var(--ease-out)';
      node.style.transform = 'translate3d(0, 0, 0)';
      const clearAfter = () => {
        node.style.transition = '';
        node.style.transform = '';
      };
      node.addEventListener('transitionend', clearAfter, { once: true });
    }
  }, [localFiles, customPlaylists, viewMode]);

  const clearAllSelections = () => {
    setSelectedFileKeys(new Set());
    setSelectedGroupKeys(new Set());
    setSelectedCustomIds(new Set());
  };

  useEffect(() => {
    clearAllSelections();
  }, [groupMode, selectedPlaylistFolder, selectedCustomId]);

  const toggleSelectedKey = (fileKey: string) => {
    setSelectedFileKeys((prev) => {
      const next = new Set(prev);
      if (next.has(fileKey)) next.delete(fileKey);
      else next.add(fileKey);
      if (next.size === 0) setIsSelectMode(false);
      return next;
    });
  };

  const toggleSelectedGroupKey = (groupKey: string) => {
    setSelectedGroupKeys((prev) => {
      const next = new Set(prev);
      if (next.has(groupKey)) next.delete(groupKey);
      else next.add(groupKey);
      if (next.size === 0) setIsSelectMode(false);
      return next;
    });
  };

  const toggleSelectedCustomId = (customId: string) => {
    setSelectedCustomIds((prev) => {
      const next = new Set(prev);
      if (next.has(customId)) next.delete(customId);
      else next.add(customId);
      if (next.size === 0) setIsSelectMode(false);
      return next;
    });
  };

  const executeDeleteFile = async (item: DownloadTask) => {
    const fp = item.filePath;
    if (!fp) return;
    setDeleteError(null);
    const deletedKey = normalizeMediaPathKey(fp);
    try {
      await PlatformService.deleteMediaFile(fp);
      if (!prefersReducedMotionNow()) {
        setCollapsingKeys((prev) => new Set(prev).add(deletedKey));
        await new Promise((resolve) => window.setTimeout(resolve, 240));
      }
      snapshotGridRects();
      setLocalFiles((prev) =>
        prev.filter((f) => !f.filePath || normalizeMediaPathKey(f.filePath) !== deletedKey)
      );
      setCustomPlaylists((prev) =>
        prev.map((pl) => ({
          ...pl,
          filePaths: pl.filePaths.filter((p) => normalizeMediaPathKey(p) !== deletedKey)
        }))
      );
      setSelectedFileKeys((prev) => {
        if (!prev.has(deletedKey)) return prev;
        const next = new Set(prev);
        next.delete(deletedKey);
        return next;
      });
      setCollapsingKeys((prev) => {
        if (!prev.has(deletedKey)) return prev;
        const next = new Set(prev);
        next.delete(deletedKey);
        return next;
      });
      onFileDeleted?.(fp);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setDeleteError(msg || 'Error');
    }
  };

  const executeDeleteFolder = async (group: PlaylistGroup) => {
    const folderPath = group.folderPath;
    if (group.isSingle || !folderPath) return;
    setDeleteError(null);
    try {
      await PlatformService.deleteMediaFolder(folderPath);
      if (!prefersReducedMotionNow()) {
        setCollapsingKeys((prev) => new Set(prev).add(group.key));
        await new Promise((resolve) => window.setTimeout(resolve, 240));
      }
      snapshotGridRects();
      const deletedSet = new Set(
        group.items
          .map((it) => it.filePath)
          .filter((fp): fp is string => Boolean(fp))
          .map((fp) => normalizeMediaPathKey(fp))
      );
      setLocalFiles((prev) =>
        prev.filter((f) => !f.filePath || !deletedSet.has(normalizeMediaPathKey(f.filePath)))
      );
      setCustomPlaylists((prev) =>
        prev.map((pl) => ({
          ...pl,
          filePaths: pl.filePaths.filter((p) => !deletedSet.has(normalizeMediaPathKey(p)))
        }))
      );
      setCollapsingKeys((prev) => {
        if (!prev.has(group.key)) return prev;
        const next = new Set(prev);
        next.delete(group.key);
        return next;
      });
      if (selectedPlaylistFolder === group.key) {
        setSelectedPlaylistFolder(null);
      }
      for (const it of group.items) {
        if (it.filePath) onFileDeleted?.(it.filePath);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setDeleteError(msg || 'Error');
    }
  };

  const executeBulkDelete = async (mediaList: DownloadTask[]) => {
    if (isBulkDeleting || selectedFileKeys.size === 0) return;
    const targets = mediaList.filter(
      (item) => item.filePath && selectedFileKeys.has(normalizeMediaPathKey(item.filePath))
    );
    if (targets.length === 0) return;

    setIsBulkDeleting(true);
    setDeleteError(null);
    const deletedKeys = new Set<string>();
    const deletedPaths: string[] = [];

    try {
      for (const item of targets) {
        if (!item.filePath) continue;
        try {
          await PlatformService.deleteMediaFile(item.filePath);
          deletedKeys.add(normalizeMediaPathKey(item.filePath));
          deletedPaths.push(item.filePath);
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          setDeleteError(msg || 'Error');
        }
      }

      if (deletedKeys.size > 0) {
        if (!prefersReducedMotionNow()) {
          setCollapsingKeys((prev) => {
            const next = new Set(prev);
            deletedKeys.forEach((k) => next.add(k));
            return next;
          });
          await new Promise((resolve) => window.setTimeout(resolve, 240));
        }
        snapshotGridRects();
        setLocalFiles((prev) =>
          prev.filter((f) => !f.filePath || !deletedKeys.has(normalizeMediaPathKey(f.filePath)))
        );
        setCustomPlaylists((prev) =>
          prev.map((pl) => ({
            ...pl,
            filePaths: pl.filePaths.filter((p) => !deletedKeys.has(normalizeMediaPathKey(p)))
          }))
        );
        setCollapsingKeys((prev) => {
          const next = new Set(prev);
          deletedKeys.forEach((k) => next.delete(k));
          return next;
        });
        setSelectedFileKeys((prev) => {
          const next = new Set(prev);
          deletedKeys.forEach((k) => next.delete(k));
          return next;
        });
        for (const fp of deletedPaths) {
          onFileDeleted?.(fp);
        }
      }
      } finally {
      setIsBulkDeleting(false);
    }
  };

  const executeBulkMove = async (
    mediaList: DownloadTask[],
    targetFolder: string,
    targetGroupKey: string
  ) => {
    if (isMovingFiles || isBulkDeleting || selectedFileKeys.size === 0 || !targetFolder) return;
    const targets = mediaList.filter(
      (item) => item.filePath && selectedFileKeys.has(normalizeMediaPathKey(item.filePath))
    );
    if (targets.length === 0) return;

    setMoveMenuOpen(false);
    setIsMovingFiles(true);
    setDeleteError(null);
    const movedMap = new Map<string, string>();
    const movedKeys = new Set<string>();

    try {
      for (const item of targets) {
        if (!item.filePath) continue;
        try {
          const newPath = await PlatformService.moveMediaFile(item.filePath, targetFolder);
          const oldKey = normalizeMediaPathKey(item.filePath);
          movedMap.set(oldKey, newPath);
          movedKeys.add(oldKey);
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          setDeleteError(msg || 'Error');
        }
      }

      if (movedMap.size > 0) {
        setCustomPlaylists((prev) =>
          prev.map((pl) => ({
            ...pl,
            filePaths: pl.filePaths.map((p) => movedMap.get(normalizeMediaPathKey(p)) ?? p)
          }))
        );
        setIsSelectMode(false);
        clearAllSelections();
        await scanFolder(true);
        setGroupMode('playlist');
        setSelectedCustomId(null);
        setSelectedPlaylistFolder(targetGroupKey);
      }
    } finally {
      setIsMovingFiles(false);
    }
  };

  const executeBulkDeleteFolders = async () => {
    if (isBulkDeleting || selectedGroupKeys.size === 0) return;
    const targets = playlistGroups.filter(
      (g) => !g.isSingle && Boolean(g.folderPath) && selectedGroupKeys.has(g.key)
    );
    if (targets.length === 0) return;

    setIsBulkDeleting(true);
    setDeleteError(null);
    const deletedGroupKeys = new Set<string>();
    const deletedFileKeys = new Set<string>();
    const deletedPaths: string[] = [];

    try {
      for (const group of targets) {
        if (!group.folderPath) continue;
        try {
          await PlatformService.deleteMediaFolder(group.folderPath);
          deletedGroupKeys.add(group.key);
          for (const it of group.items) {
            if (it.filePath) {
              deletedFileKeys.add(normalizeMediaPathKey(it.filePath));
              deletedPaths.push(it.filePath);
            }
          }
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          setDeleteError(msg || 'Error');
        }
      }

      if (deletedGroupKeys.size > 0) {
        if (!prefersReducedMotionNow()) {
          setCollapsingKeys((prev) => {
            const next = new Set(prev);
            deletedGroupKeys.forEach((k) => next.add(k));
            return next;
          });
          await new Promise((resolve) => window.setTimeout(resolve, 240));
        }
        snapshotGridRects();
        setLocalFiles((prev) =>
          prev.filter((f) => !f.filePath || !deletedFileKeys.has(normalizeMediaPathKey(f.filePath)))
        );
        setCustomPlaylists((prev) =>
          prev.map((pl) => ({
            ...pl,
            filePaths: pl.filePaths.filter((p) => !deletedFileKeys.has(normalizeMediaPathKey(p)))
          }))
        );
        setCollapsingKeys((prev) => {
          const next = new Set(prev);
          deletedGroupKeys.forEach((k) => next.delete(k));
          return next;
        });
        setSelectedGroupKeys((prev) => {
          const next = new Set(prev);
          deletedGroupKeys.forEach((k) => next.delete(k));
          return next;
        });
        for (const fp of deletedPaths) {
          onFileDeleted?.(fp);
        }
      }
    } finally {
      setIsBulkDeleting(false);
    }
  };

  const executeBulkDeleteCustomPlaylists = async () => {
    if (isBulkDeleting || selectedCustomIds.size === 0) return;
    const targets = resolvedCustomPlaylists
      .filter((pl) => selectedCustomIds.has(pl.id))
      .map((pl) => pl.id);
    if (targets.length === 0) return;

    setIsBulkDeleting(true);
    try {
      if (!prefersReducedMotionNow()) {
        setCollapsingKeys((prev) => {
          const next = new Set(prev);
          targets.forEach((id) => next.add(id));
          return next;
        });
        await new Promise((resolve) => window.setTimeout(resolve, 240));
      }
      snapshotGridRects();
      setCustomPlaylists((prev) => {
        let next = prev;
        for (const id of targets) {
          next = deleteCustomPlaylist(next, id);
        }
        return next;
      });
      setCollapsingKeys((prev) => {
        const next = new Set(prev);
        targets.forEach((id) => next.delete(id));
        return next;
      });
      setSelectedCustomIds((prev) => {
        const next = new Set(prev);
        targets.forEach((id) => next.delete(id));
        return next;
      });
    } finally {
      setIsBulkDeleting(false);
    }
  };

  const items: DownloadTask[] = useMemo(() => {
    const sessionThumbMap = new Map<string, string>();
    const sessionFolderMap = new Map<string, string>();
    const sessionChannelMap = new Map<string, string>();
    const sessionPlaylistIndexMap = new Map<string, number>();
    for (const task of completedTasks) {
      if (task.filePath) {
        const key = normalizeMediaPathKey(task.filePath);
        if (task.thumbnail) sessionThumbMap.set(key, task.thumbnail);
        const folder = task.folderName || task.outputSubdir;
        if (folder) sessionFolderMap.set(key, folder);
        if (task.channel) sessionChannelMap.set(key, task.channel);
        if (typeof task.playlistIndex === 'number') sessionPlaylistIndexMap.set(key, task.playlistIndex);
      }
    }

    return localFiles.map((f) => {
      const key = f.filePath ? normalizeMediaPathKey(f.filePath) : '';
      return {
        id: f.id,
        url: '',
        title: f.title,
        channel: f.artist || sessionChannelMap.get(key) || undefined,
        thumbnail: f.thumbnail || sessionThumbMap.get(key) || '',
        format: f.format === 'audio' ? 'audio' : 'video',
        quality: 'best',
        folderName: f.folderName || sessionFolderMap.get(key) || undefined,
        playlistIndex: f.playlistIndex ?? sessionPlaylistIndexMap.get(key) ?? undefined,
        hasLyrics: f.hasLyrics ?? undefined,
        status: 'completed',
        progress: 100,
        filePath: f.filePath,
        totalBytes: f.sizeBytes,
        totalSize: formatFileSize(f.sizeBytes),
        createdAt: f.createdAt || Date.now()
      };
    });
  }, [localFiles, completedTasks]);

  const handleDownloadAllMissingLyrics = async (scopeKey: string, scopeItems: DownloadTask[]) => {
    if (lyricsBatchProgress) {
      lyricsBatchCancelRef.current = true;
      return;
    }
    const targets = scopeItems.filter(
      (it) => it.format === 'audio' && it.filePath && it.hasLyrics === false
    );
    if (targets.length === 0) return;

    lyricsBatchCancelRef.current = false;
    setLyricsBatchResult(null);
    setLyricsBatchProgress({ done: 0, total: targets.length });
    let done = 0;
    let foundCount = 0;
    const notFoundItems: DownloadTask[] = [];

    try {
      for (const item of targets) {
        if (lyricsBatchCancelRef.current) break;
        if (!item.filePath) continue;
        let found = false;
        try {
          const lrc = await PlatformService.fetchLyricsForFile(
            item.filePath,
            item.title,
            item.channel,
            item.duration
          );
          if (lrc && lrc.trim().length > 0) {
            found = true;
            foundCount += 1;
            const targetKey = normalizeMediaPathKey(item.filePath);
            setLocalFiles((prev) =>
              prev.map((f) =>
                f.filePath && normalizeMediaPathKey(f.filePath) === targetKey
                  ? { ...f, hasLyrics: true }
                  : f
              )
            );
          }
        } catch {
          // ignore individual failure and continue batch
        }
        if (!found) {
          notFoundItems.push(item);
        }
        done += 1;
        setLyricsBatchProgress({ done, total: targets.length });
      }
    } finally {
      const wasCancelled = lyricsBatchCancelRef.current;
      lyricsBatchCancelRef.current = false;
      setLyricsBatchProgress(null);
      if (!wasCancelled || foundCount > 0 || notFoundItems.length > 0) {
        const audioSignature = computeAudioSignature(scopeItems);
        const notFoundKeys = notFoundItems
          .map((it) => (it.filePath ? normalizeMediaPathKey(it.filePath) : ''))
          .filter(Boolean);
        setLyricsBatchCache((prev) => {
          const next = {
            ...prev,
            [scopeKey]: { audioSignature, foundCount, notFoundKeys }
          };
          saveLyricsBatchCache(next);
          return next;
        });
        setLyricsBatchResult({ scopeKey, foundCount, notFoundItems });
        setLyricsBatchModalOpen(true);
      }
    }
  };

  const handleSetSortMode = (mode: LibrarySortMode) => {
    setSortMode(mode);
    saveLibrarySortMode(mode);
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = items.filter((item) => {
      if (typeFilter !== 'all' && item.format !== typeFilter) return false;
      if (
        q &&
        !item.title.toLowerCase().includes(q) &&
        !(item.channel || '').toLowerCase().includes(q) &&
        !(item.folderName || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
    return sortLibraryItems(list, sortMode);
  }, [items, typeFilter, search, sortMode]);

  const playlistGroups: PlaylistGroup[] = useMemo(() => {
    const map = new Map<string, DownloadTask[]>();
    for (const item of filtered) {
      const key = item.folderName || SINGLE_GROUP_KEY;
      const list = map.get(key);
      if (list) {
        list.push(item);
      } else {
        map.set(key, [item]);
      }
    }

    const groups: (PlaylistGroup & { name: string })[] = [];
    for (const [key, groupItems] of map.entries()) {
      const isSingle = key === SINGLE_GROUP_KEY;
      const label = isSingle ? t.library.singleDownloadsFolder : key;
      const coverItem = groupItems.find((i) => i.thumbnail) || groupItems[0];
      groups.push({
        key,
        label,
        name: label,
        isSingle,
        items: groupItems,
        coverItem,
        folderPath: parentFolderPath(groupItems[0]?.filePath)
      });
    }

    return sortPlaylistGroups(groups, sortMode).map(({ name: _name, ...group }) => ({
      ...group,
      coverItem: group.items.find((i) => i.thumbnail) || group.items[0]
    }));
  }, [filtered, t.library.singleDownloadsFolder, sortMode]);

  const activeGroup = useMemo(
    () => (selectedPlaylistFolder ? playlistGroups.find((g) => g.key === selectedPlaylistFolder) || null : null),
    [playlistGroups, selectedPlaylistFolder]
  );

  useEffect(() => {
    if (hasScannedRef.current && !isScanning && selectedPlaylistFolder && !activeGroup) {
      setSelectedPlaylistFolder(null);
    }
  }, [isScanning, selectedPlaylistFolder, activeGroup, setSelectedPlaylistFolder]);

  // Auto-prune files inside the current scanned downloadPath that were deleted from disk
  useEffect(() => {
    if (!hasScannedRef.current || isScanning || !downloadPath) return;
    const existingPaths = items
      .map((it) => it.filePath)
      .filter((fp): fp is string => Boolean(fp));
    setCustomPlaylists((prev) => pruneMissingFiles(prev, existingPaths, downloadPath));
  }, [items, isScanning, downloadPath]);

  useEffect(() => {
    if (!openPopoverItemKey) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpenPopoverItemKey(null);
      }
    };
    const onCloseModal = (e: Event) => {
      e.preventDefault();
      setOpenPopoverItemKey(null);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('downplay:close-modal', onCloseModal);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('downplay:close-modal', onCloseModal);
    };
  }, [openPopoverItemKey]);

  const itemsByPathKey = useMemo(() => {
    const map = new Map<string, DownloadTask>();
    for (const item of items) {
      if (item.filePath) {
        map.set(normalizeMediaPathKey(item.filePath), item);
      }
    }
    return map;
  }, [items]);

  const resolvedCustomPlaylists = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customPlaylists
      .map((pl) => {
        const tracks = sortLibraryItems(
          pl.filePaths
            .map((fp) => itemsByPathKey.get(normalizeMediaPathKey(fp)))
            .filter((item): item is DownloadTask => {
              if (!item) return false;
              if (typeFilter !== 'all' && item.format !== typeFilter) return false;
              if (q && !item.title.toLowerCase().includes(q) && !pl.name.toLowerCase().includes(q)) {
                return false;
              }
              return true;
            }),
          sortMode,
        );
        return {
          ...pl,
          tracks,
          coverItem: tracks.find((t) => t.thumbnail) || tracks[0]
        };
      })
      .filter((pl) => !q || pl.name.toLowerCase().includes(q) || pl.tracks.length > 0);
  }, [customPlaylists, itemsByPathKey, search, typeFilter, sortMode]);

  const activeCustomPlaylist = useMemo(
    () =>
      selectedCustomId
        ? resolvedCustomPlaylists.find((p) => p.id === selectedCustomId) || null
        : null,
    [resolvedCustomPlaylists, selectedCustomId]
  );

  const handleToggleTrackInPlaylist = (playlistId: string, filePath: string, checked: boolean) => {
    setCustomPlaylists((prev) =>
      checked ? removeFileFromPlaylist(prev, playlistId, filePath) : addFileToPlaylist(prev, playlistId, filePath)
    );
  };

  const handleCreatePlaylistSubmit = (initialFilePath?: string) => {
    const name = initialFilePath ? popoverNewName : newPlaylistName;
    if (!name.trim()) return;
    setCustomPlaylists((prev) => {
      const { playlists } = createCustomPlaylist(prev, name, initialFilePath);
      return playlists;
    });
    if (initialFilePath) {
      setPopoverNewName('');
    } else {
      setNewPlaylistName('');
    }
  };

  const activePopoverItem = useMemo(
    () => (openPopoverItemKey ? itemsByPathKey.get(openPopoverItemKey) ?? null : null),
    [openPopoverItemKey, itemsByPathKey]
  );
  const lastPopoverItemRef = useRef<DownloadTask | null>(null);
  if (activePopoverItem) {
    lastPopoverItemRef.current = activePopoverItem;
  }
  const displayPopoverItem = activePopoverItem ?? lastPopoverItemRef.current;

  const lastOrderEditorTargetRef = useRef(orderEditorTarget);
  if (orderEditorTarget) {
    lastOrderEditorTargetRef.current = orderEditorTarget;
  }
  const displayOrderEditorTarget = orderEditorTarget ?? lastOrderEditorTargetRef.current;

  const renderAddToPlaylistPopover = (
    item: DownloadTask,
    variant: 'icon' | 'swipe-tile' = 'icon'
  ) => {
    if (!item.filePath) return null;
    const itemKey = normalizeMediaPathKey(item.filePath);
    const isOpen = openPopoverItemKey === itemKey;
    return (
      <div
        className={variant === 'swipe-tile' ? 'relative flex-1 min-w-0 h-full flex' : 'relative'}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={() => {
            setOpenPopoverItemKey(isOpen ? null : itemKey);
            setPopoverNewName('');
          }}
          title={t.library.customAddTo}
          className={
            variant === 'swipe-tile'
              ? 'flex-1 min-w-0 h-full rounded-2xl bg-rose-500/15 active:bg-rose-500/25 border border-rose-500/35 text-[var(--text-primary)] flex flex-col items-center justify-center gap-1 px-1.5 overflow-hidden transition-colors'
              : `p-2 rounded-[7px] border transition-colors ${
                  isOpen
                    ? 'bg-rose-500/20 border-rose-500/50 text-rose-300'
                    : 'bg-white/[0.05] hover:bg-white/[0.1] border-white/[0.08] text-slate-300'
                }`
          }
        >
          {variant === 'swipe-tile' ? (
            <>
              <ListPlus className="w-4 h-4 text-rose-400 flex-shrink-0" />
              <span className="text-[10px] font-semibold leading-none truncate max-w-full">
                {t.library.swipePlaylistLabel}
              </span>
            </>
          ) : (
            <ListPlus className="w-3.5 h-3.5" />
          )}
        </button>
      </div>
    );
  };

  useEffect(() => {
    setVisibleCount(60);
  }, [groupMode, selectedPlaylistFolder, selectedCustomId, viewMode, search, typeFilter, sortMode]);

  const activeMediaCount =
    groupMode === 'custom'
      ? activeCustomPlaylist?.tracks.length ?? 0
      : groupMode === 'playlist' && activeGroup
        ? activeGroup.items.length
        : filtered.length;
  const hasMoreMedia = activeMediaCount > visibleCount;

  useEffect(() => {
    if (!hasMoreMedia) return;
    const el = loadMoreRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisibleCount((prev) => prev + 60);
        }
      },
      { rootMargin: '400px 0px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasMoreMedia, visibleCount, viewMode, groupMode, selectedPlaylistFolder, selectedCustomId]);

  const renderBulkActionBar = (
    selectableKeys: string[],
    selectedSet: Set<string>,
    onUpdateSelected: React.Dispatch<React.SetStateAction<Set<string>>>,
    onBulkDelete: () => void,
    onMoveToFolder?: (targetFolder: string, targetGroupKey: string) => void
  ) => {
    if (!isSelectMode || selectableKeys.length === 0) return null;
    const selectedCount = selectableKeys.filter((k) => selectedSet.has(k)).length;
    const allSelected = selectedCount === selectableKeys.length;
    const moveTargets = onMoveToFolder
      ? [
          ...(downloadPath
            ? [{ key: SINGLE_GROUP_KEY, label: t.library.moveFolderRoot, folderPath: downloadPath }]
            : []),
          ...playlistGroups
            .filter((g) => !g.isSingle && Boolean(g.folderPath))
            .map((g) => ({ key: g.key, label: g.label, folderPath: g.folderPath! }))
        ]
      : [];

    return (
      <div className="ws-panel px-3.5 py-2.5 mb-3 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              if (allSelected) {
                onUpdateSelected((prev) => {
                  const next = new Set(prev);
                  selectableKeys.forEach((k) => next.delete(k));
                  return next;
                });
              } else {
                onUpdateSelected((prev) => {
                  const next = new Set(prev);
                  selectableKeys.forEach((k) => next.add(k));
                  return next;
                });
              }
            }}
            className="px-2.5 py-1.5 rounded-[7px] bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-xs font-medium flex items-center gap-1.5 transition-colors"
          >
            {allSelected ? (
              <CheckSquare className="w-3.5 h-3.5 text-rose-400" />
            ) : (
              <Square className="w-3.5 h-3.5 text-slate-400" />
            )}
            <span>{allSelected ? t.library.selectNoneBtn : t.library.selectAllBtn}</span>
          </button>
          <span className="text-xs text-slate-400 font-medium tabular-nums">
            {t.library.selectCountLabel(selectedCount)}
          </span>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {onMoveToFolder && moveTargets.length > 0 && (
            <div className="relative">
              <button
                type="button"
                disabled={selectedCount === 0 || isMovingFiles || isBulkDeleting}
                onClick={() => setMoveMenuOpen((prev) => !prev)}
                className="px-3 py-1.5 rounded-[7px] bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-xs font-medium flex items-center gap-1.5 disabled:opacity-50 transition-colors"
              >
                <FolderInput className="w-3.5 h-3.5 text-amber-400" />
                <span>{t.library.moveFolderBtn}</span>
                <ChevronDown className="w-3 h-3 text-slate-400" />
              </button>
              {moveMenuOpen && selectedCount > 0 && (
                <div className="absolute right-0 top-full mt-1.5 min-w-[200px] max-w-[260px] max-h-64 overflow-y-auto rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] shadow-2xl p-1 z-50 space-y-0.5">
                  {moveTargets.map((target) => (
                    <button
                      key={target.key}
                      type="button"
                      onClick={() => onMoveToFolder(target.folderPath, target.key)}
                      className="w-full px-2.5 py-1.5 rounded-lg text-left text-xs hover:bg-white/[0.08] flex items-center gap-2 transition-colors truncate"
                    >
                      <Folder className="w-3.5 h-3.5 text-amber-400 flex-shrink-0" />
                      <span className="truncate">{target.label}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          <button
            type="button"
            onClick={() => {
              setMoveMenuOpen(false);
              setIsSelectMode(false);
              clearAllSelections();
            }}
            className="px-3 py-1.5 rounded-[7px] bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-xs font-medium transition-colors"
          >
            {t.library.selectModeCancel}
          </button>
          <HoldToConfirmButton
            durationMs={3000}
            showCountdownInline
            disabled={selectedCount === 0 || isBulkDeleting || isMovingFiles}
            onConfirm={onBulkDelete}
            holdHint={t.library.holdToDeleteHint}
            className="px-3 py-1.5 rounded-[7px] bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-200 text-xs font-semibold flex items-center gap-1.5 disabled:opacity-60 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>{t.library.bulkDeleteSelected(selectedCount)}</span>
          </HoldToConfirmButton>
        </div>
      </div>
    );
  };

  const renderMediaItems = (
    mediaList: DownloadTask[],
    showFolderBadge: boolean,
    customPlaylistId?: string
  ) => {
    const visibleList = mediaList.length > visibleCount ? mediaList.slice(0, visibleCount) : mediaList;
    const hasMore = mediaList.length > visibleCount;
    const selectableKeys = mediaList
      .map((it) => (it.filePath ? normalizeMediaPathKey(it.filePath) : ''))
      .filter(Boolean);

    const bulkActionBar = renderBulkActionBar(
      selectableKeys,
      selectedFileKeys,
      setSelectedFileKeys,
      () => void executeBulkDelete(mediaList),
      (targetFolder, targetGroupKey) => void executeBulkMove(mediaList, targetFolder, targetGroupKey)
    );

    if (viewMode === 'grid') {
      return (
        <>
          {bulkActionBar}
          <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-4 gap-3">
            {visibleList.map((item, idx) => {
              const fileKey = item.filePath ? normalizeMediaPathKey(item.filePath) : '';
              const popoverOpen = Boolean(fileKey) && openPopoverItemKey === fileKey;
              const isCollapsing = Boolean(fileKey) && collapsingKeys.has(fileKey);
              const isSelected = Boolean(fileKey) && selectedFileKeys.has(fileKey);
              return (
                <div
                  key={item.id}
                  data-grid-card={fileKey || item.id}
                  data-walkthrough={idx === 0 ? 'library-item' : undefined}
                  ref={(el) => {
                    const refKey = fileKey || item.id;
                    if (el) gridNodeRefs.current.set(refKey, el);
                    else gridNodeRefs.current.delete(refKey);
                  }}
                  onTouchStart={fileKey ? (e) => startMediaLongPress(fileKey, e) : undefined}
                  onTouchMove={fileKey ? moveMediaLongPress : undefined}
                  onTouchEnd={cancelMediaLongPress}
                  onTouchCancel={cancelMediaLongPress}
                  onContextMenu={fileKey ? (e) => e.preventDefault() : undefined}
                  onClick={(e) => {
                    if (longPressTriggeredRef.current) {
                      longPressTriggeredRef.current = false;
                      e.stopPropagation();
                      return;
                    }
                    if (isSelectMode && fileKey) {
                      toggleSelectedKey(fileKey);
                    }
                  }}
                  style={{
                    ...(popoverOpen || isCollapsing
                      ? {}
                      : { contentVisibility: 'auto', containIntrinsicSize: 'auto 240px' }),
                    ...(isCollapsing
                      ? {
                          transform: 'scale(0.92)',
                          opacity: 0,
                          pointerEvents: 'none' as const,
                          transition:
                            'transform 220ms var(--ease-out), opacity 180ms var(--ease-out)'
                        }
                      : {})
                  }}
                  className={`ws-panel flex flex-col group relative ${
                    isSelectMode && fileKey ? 'cursor-pointer' : ''
                  } ${isSelected ? 'ring-2 ring-rose-500/80 bg-rose-500/[0.06]' : ''}`}
                >
              <div
                onClick={(e) => {
                  if (longPressTriggeredRef.current) {
                    longPressTriggeredRef.current = false;
                    e.stopPropagation();
                    return;
                  }
                  if (isSelectMode && fileKey) {
                    e.stopPropagation();
                    toggleSelectedKey(fileKey);
                    return;
                  }
                  onPlayMedia(item, mediaList);
                }}
                className="relative aspect-video bg-black/40 cursor-pointer overflow-hidden rounded-t-[19px]"
              >
                <MediaThumbnail item={item} mode="grid" />
                {isSelectMode && fileKey && (
                  <div
                    className={`absolute top-2 right-2 z-10 w-6 h-6 rounded-[7px] border flex items-center justify-center shadow-md transition-colors ${
                      isSelected
                        ? 'bg-rose-500 border-rose-400 text-white'
                        : 'bg-black/65 border-white/25 text-white/75'
                    }`}
                  >
                    {isSelected ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : (
                      <Square className="w-3.5 h-3.5" />
                    )}
                  </div>
                )}
                {showFolderBadge && item.folderName && (
                  <div className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-black/75 text-[10px] font-medium text-white flex items-center gap-1 max-w-[80%]">
                    <Folder className="w-3 h-3 text-amber-400 flex-shrink-0" />
                    <span className="truncate">{item.folderName}</span>
                  </div>
                )}
                {!isSelectMode && (
                  <div className="absolute inset-0 bg-black/20 [@media(hover:hover)]:bg-black/35 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 transition-opacity flex items-center justify-center">
                    <div className="w-11 h-11 rounded-full bg-rose-500/90 [@media(hover:hover)]:bg-rose-500 text-white flex items-center justify-center shadow-lg">
                      <Play className="w-5 h-5 ml-0.5" />
                    </div>
                  </div>
                )}
              </div>

              <div className="p-3.5 flex-1 flex flex-col justify-between gap-3">
                <div>
                  <TitleTooltip
                    as="h3"
                    text={item.title}
                    className="text-xs font-semibold line-clamp-2 leading-snug"
                  />
                  <p className="text-[11px] text-slate-400 mt-1 flex items-center gap-1.5 flex-wrap">
                    <span>
                      {item.format === 'audio' ? t.library.typeAudio : t.library.typeVideo}
                      {item.totalSize ? ` • ${item.totalSize}` : ''}
                    </span>
                    {item.format === 'audio' && item.hasLyrics === false && (
                      <span
                        title={t.library.missingLyricsBadge}
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white/[0.05] border border-white/[0.08] text-[10px] text-slate-400"
                      >
                        <MicOff className="w-2.5 h-2.5" />
                        <span>{t.library.missingLyricsBadge}</span>
                      </span>
                    )}
                  </p>
                </div>

                <div
                  className="flex items-center gap-2"
                  onClick={(e) => {
                    if (isSelectMode) e.stopPropagation();
                  }}
                >
                  <button
                    type="button"
                    onClick={() => onPlayMedia(item, mediaList)}
                    className="flex-1 py-1.5 rounded-[7px] bg-rose-500 hover:bg-rose-600 text-white text-xs font-medium flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>{t.common.play}</span>
                  </button>
                  {customPlaylistId && item.filePath ? (
                    <button
                      type="button"
                      onClick={() =>
                        setCustomPlaylists((prev) =>
                          removeFileFromPlaylist(prev, customPlaylistId, item.filePath!)
                        )
                      }
                      title={t.library.customRemoveFromPlaylist}
                      className="p-2 rounded-[7px] bg-white/[0.05] hover:bg-rose-500/20 border border-white/[0.08] text-slate-300 hover:text-rose-300 transition-colors"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  ) : (
                    renderAddToPlaylistPopover(item)
                  )}
                  <button
                    type="button"
                    onClick={() => onOpenLocation(item.filePath)}
                    title={t.common.openFolder}
                    className="p-2 rounded-[7px] bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-slate-300 transition-colors"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                  </button>
                  {item.filePath && (
                    <HoldToConfirmButton
                      durationMs={3000}
                      onConfirm={() => void executeDeleteFile(item)}
                      holdHint={t.library.holdToDeleteHint}
                      title={t.library.deleteFileTitle}
                      ariaLabel={t.library.deleteFileTitle}
                      className="p-2 rounded-[7px] bg-white/[0.05] hover:bg-rose-500/20 border border-white/[0.08] text-slate-300 hover:text-rose-300 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </HoldToConfirmButton>
                  )}
                </div>
              </div>
                </div>
              );
            })}
          </div>
          {hasMore && <div ref={loadMoreRef} className="h-8 w-full" aria-hidden="true" />}
        </>
      );
    }

    return (
      <>
        {bulkActionBar}
        <div className="-mx-4 divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]">
          {visibleList.map((item, idx) => {
            const fileKey = item.filePath ? normalizeMediaPathKey(item.filePath) : '';
            const rowKey = fileKey || item.id;
            const popoverOpen = Boolean(fileKey) && openPopoverItemKey === fileKey;
            const isCollapsing = Boolean(fileKey) && collapsingKeys.has(fileKey);
            const isSelected = Boolean(fileKey) && selectedFileKeys.has(fileKey);
            const deleteLabel = t.library.deleteFileConfirmBtn;
            const swipeActions = (
              <>
                {customPlaylistId && item.filePath ? (
                  <button
                    type="button"
                    onClick={() => {
                      setOpenSwipeRowKey(null);
                      setCustomPlaylists((prev) =>
                        removeFileFromPlaylist(prev, customPlaylistId, item.filePath!)
                      );
                    }}
                    title={t.library.customRemoveFromPlaylist}
                    className="flex-1 min-w-0 h-full rounded-2xl bg-rose-500/15 active:bg-rose-500/25 border border-rose-500/35 text-[var(--text-primary)] flex flex-col items-center justify-center gap-1 px-1.5 overflow-hidden transition-colors"
                  >
                    <X className="w-4 h-4 text-rose-400 flex-shrink-0" />
                    <span className="text-[10px] font-semibold leading-none truncate max-w-full">
                      {t.library.swipeRemoveLabel}
                    </span>
                  </button>
                ) : (
                  renderAddToPlaylistPopover(item, 'swipe-tile')
                )}
                {item.filePath && (
                  <HoldToConfirmButton
                    durationMs={3000}
                    onConfirm={() => {
                      setOpenSwipeRowKey(null);
                      void executeDeleteFile(item);
                    }}
                    holdHint={t.library.holdToDeleteHint}
                    title={t.library.deleteFileTitle}
                    ariaLabel={t.library.deleteFileTitle}
                    className="dark-surface flex-1 min-w-0 h-full rounded-2xl bg-rose-500 active:bg-rose-600 text-white flex flex-col items-center justify-center gap-1 px-1.5 overflow-hidden transition-colors"
                  >
                    <span className="flex flex-col items-center justify-center gap-1 min-w-0">
                      <Trash2 className="w-4 h-4 flex-shrink-0" />
                      <span className="text-[10px] font-semibold leading-none truncate max-w-full">
                        {deleteLabel}
                      </span>
                    </span>
                  </HoldToConfirmButton>
                )}
              </>
            );
            return (
              <SwipeableListRow
                key={item.id}
                id={rowKey}
                isOpen={openSwipeRowKey === rowKey}
                disabled={isSelectMode || isCollapsing}
                actionWidth={item.filePath ? 148 : 76}
                actions={swipeActions}
                onOpenChange={setOpenSwipeRowKey}
                onHorizontalSwipeStart={cancelMediaLongPress}
              >
                <div
                  data-walkthrough={idx === 0 ? 'library-item' : undefined}
                  onTouchStart={fileKey ? (e) => startMediaLongPress(fileKey, e) : undefined}
                  onTouchMove={fileKey ? moveMediaLongPress : undefined}
                  onTouchEnd={cancelMediaLongPress}
                  onTouchCancel={cancelMediaLongPress}
                  onContextMenu={fileKey ? (e) => e.preventDefault() : undefined}
                  onClick={(e) => {
                    if (longPressTriggeredRef.current) {
                      longPressTriggeredRef.current = false;
                      e.stopPropagation();
                      return;
                    }
                    if (isSelectMode && fileKey) {
                      toggleSelectedKey(fileKey);
                    }
                  }}
                  style={{
                    ...(popoverOpen || isCollapsing
                      ? {}
                      : { contentVisibility: 'auto', containIntrinsicSize: 'auto 72px' }),
                    ...(isCollapsing
                      ? {
                          transform: 'translate3d(-16px, 0, 0) scale(0.96)',
                          opacity: 0,
                          pointerEvents: 'none' as const,
                          transition:
                            'transform 220ms var(--ease-out), opacity 180ms var(--ease-out)'
                        }
                      : {})
                  }}
                  className={`w-full px-4 py-3 bg-[var(--bg-app)] flex items-center justify-between gap-3 relative ${
                    isSelectMode && fileKey ? 'cursor-pointer' : ''
                  } ${isSelected ? 'bg-rose-500/[0.12]' : ''}`}
                >
              <div className="flex items-center gap-3 min-w-0">
                {isSelectMode && fileKey && (
                  <div
                    className={`w-5 h-5 rounded-[7px] border flex items-center justify-center flex-shrink-0 transition-colors ${
                      isSelected
                        ? 'bg-rose-500 border-rose-400 text-white'
                        : 'bg-white/[0.05] border-white/20 text-transparent'
                    }`}
                  >
                    <Check className="w-3 h-3" />
                  </div>
                )}
                <div
                  onClick={(e) => {
                    if (longPressTriggeredRef.current) {
                      longPressTriggeredRef.current = false;
                      e.stopPropagation();
                      return;
                    }
                    if (isSelectMode && fileKey) {
                      e.stopPropagation();
                      toggleSelectedKey(fileKey);
                      return;
                    }
                    onPlayMedia(item, mediaList);
                  }}
                  className="w-16 h-10 rounded-[7px] bg-black/40 flex items-center justify-center overflow-hidden flex-shrink-0 cursor-pointer"
                >
                  <MediaThumbnail item={item} mode="list" />
                </div>
                <div className="min-w-0">
                  <TitleTooltip
                    as="div"
                    text={item.title}
                    className="text-xs font-semibold truncate"
                  />
                  <div className="text-[11px] text-slate-400 flex items-center gap-1.5 flex-wrap">
                    <span>
                      {item.format === 'audio' ? t.library.typeAudio : t.library.typeVideo}
                      {item.totalSize ? ` • ${item.totalSize}` : ''}
                    </span>
                    {showFolderBadge && item.folderName && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white/[0.05] text-[10px] text-slate-300">
                        <Folder className="w-2.5 h-2.5 text-amber-400" />
                        {item.folderName}
                      </span>
                    )}
                    {item.format === 'audio' && item.hasLyrics === false && (
                      <span
                        title={t.library.missingLyricsBadge}
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white/[0.05] border border-white/[0.08] text-[10px] text-slate-400"
                      >
                        <MicOff className="w-2.5 h-2.5" />
                        <span>{t.library.missingLyricsBadge}</span>
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div
                className="flex items-center gap-2 flex-shrink-0"
                onClick={(e) => {
                  if (isSelectMode) e.stopPropagation();
                }}
              >
                <button
                  type="button"
                  onClick={() => onPlayMedia(item, mediaList)}
                  className="px-3 py-1.5 rounded-[7px] bg-rose-500 hover:bg-rose-600 text-white text-xs font-medium flex items-center gap-1.5 transition-colors"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>{t.common.play}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenLocation(item.filePath)}
                  title={t.common.openFolder}
                  className="p-2 rounded-[7px] bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-slate-300 transition-colors"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                </button>
              </div>
                </div>
              </SwipeableListRow>
            );
          })}
        </div>
        {hasMore && <div ref={loadMoreRef} className="h-8 w-full" aria-hidden="true" />}
      </>
    );
  };

  const hideTopBar = topBarHidden && !sortMenuOpen;

  return (
    <div ref={rootRef} className="max-w-5xl mx-auto space-y-4 pb-20">
      {/* Pull-to-refresh indicator (driven directly via refs on touchmove to avoid 60fps React re-renders) */}
      <div
        ref={pullContainerRef}
        aria-hidden={!isScanning}
        className="flex items-center justify-center overflow-hidden transition-[height,opacity] duration-200 ease-out -mt-3"
        style={{
          height: isScanning ? '34px' : '0px',
          opacity: isScanning ? 1 : 0,
        }}
      >
        <div
          ref={pullCircleRef}
          className={`w-7 h-7 rounded-full flex items-center justify-center border transition-colors ${
            isScanning
              ? 'bg-rose-500/20 border-rose-500/50 text-rose-400'
              : 'bg-white/[0.06] border-white/[0.1] text-slate-400'
          }`}
        >
          <span ref={pullIconRef} className="inline-flex items-center justify-center">
            <RotateCw className={`w-3.5 h-3.5 ${isScanning ? 'animate-spin' : ''}`} />
          </span>
        </div>
      </div>

      {/* Barra superior (compacta en 2 líneas, ancho completo sin tarjeta) */}
      <div
        data-walkthrough="library-bar"
        className={`!mt-0 -mx-4 px-4 py-2.5 bg-[var(--bg-app)]/95 backdrop-blur-md border-b border-[var(--border-subtle)] flex flex-col gap-2 sticky -top-3 z-20 transition-[transform,opacity,background-color] duration-300 ease-out will-change-transform ${
          hideTopBar
            ? '-translate-y-[120%] opacity-0 pointer-events-none'
            : `translate-y-0 opacity-100 ${isScrolled ? 'shadow-xl' : ''}`
        }`}
      >
        {/* Línea 1: Agrupación + Carpeta */}
        <div className="flex items-center justify-between gap-2">
          <SegmentedPills
            value={groupMode}
            onChange={handleSetGroupMode}
            className="min-w-0 flex-1"
            buttonClassName="px-2.5 py-1"
            options={[
              { value: 'flatten', label: t.library.groupFlatten, icon: <Layers className="w-3.5 h-3.5" /> },
              { value: 'playlist', label: t.library.groupByPlaylist, icon: <Folder className="w-3.5 h-3.5" /> },
              { value: 'custom', label: t.library.groupCustom, icon: <ListMusic className="w-3.5 h-3.5" /> }
            ]}
          />

          {onUpdatePath && (
            <button
              type="button"
              onClick={handlePickFolder}
              aria-label={t.library.folderButton}
              className="px-2.5 py-1.5 rounded-[9px] bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-xs font-medium flex items-center gap-1.5 transition-colors flex-shrink-0"
            >
              <FolderOpen className="w-3.5 h-3.5 text-amber-400" />
              <span>{t.library.folderButton}</span>
            </button>
          )}
        </div>

        {/* Línea 2: Todos / Videos / Audio + Orden + Vista */}
        <div className="flex items-center justify-between gap-1.5">
          <SegmentedPills
            value={typeFilter}
            onChange={setTypeFilter}
            className="min-w-0 flex-1"
            buttonClassName="flex-1 px-2 py-1 text-[11px]"
            options={[
              { value: 'all', label: t.library.filterAll },
              { value: 'video', label: t.library.filterVideos },
              { value: 'audio', label: t.library.filterAudio }
            ]}
          />

          <div className="flex items-center gap-1.5 flex-shrink-0">
            <div ref={sortMenuRef} className="relative">
              <button
                type="button"
                aria-label={t.library.sortLabel}
                aria-haspopup="listbox"
                aria-expanded={sortMenuOpen}
                onClick={() => {
                  if (!sortMenuOpen && sortMenuRef.current) {
                    const r = sortMenuRef.current.getBoundingClientRect();
                    const vw = window.innerWidth;
                    setSortMenuAlign(r.right < 192 && vw - r.left >= 184 ? 'left' : 'right');
                  }
                  setSortMenuOpen((prev) => !prev);
                }}
                className={`w-[100px] max-w-[100px] flex items-center justify-between gap-1 rounded-xl px-2 py-1.5 text-[11px] font-medium border transition-colors ${
                  sortMenuOpen
                    ? 'bg-white/[0.08] border-rose-500/50 text-white'
                    : 'bg-white/[0.04] hover:bg-white/[0.08] border-white/[0.08] text-slate-200'
                }`}
              >
                <ArrowUpDown className="w-3 h-3 text-slate-400 flex-shrink-0" />
                <span className="min-w-0 flex-1 truncate text-left">
                  {sortMode === 'playlist'
                    ? t.library.sortPlaylistOrder
                    : sortMode === 'oldest'
                      ? t.library.sortOldest
                      : sortMode === 'name'
                        ? t.library.sortName
                        : sortMode === 'size'
                          ? t.library.sortSize
                          : t.library.sortNewest}
                </span>
                <ChevronDown
                  className={`w-3 h-3 text-slate-400 flex-shrink-0 transition-transform duration-150 ${
                    sortMenuOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {sortMenuOpen && (
                <div
                  role="listbox"
                  aria-label={t.library.sortLabel}
                  style={{ transformOrigin: sortMenuAlign === 'right' ? 'top right' : 'top left' }}
                  className={`absolute ${
                    sortMenuAlign === 'right' ? 'right-0' : 'left-0'
                  } mt-1.5 min-w-[172px] max-w-[calc(100vw-24px)] rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] shadow-2xl p-1.5 z-40 space-y-0.5 animate-dropdown-in`}
                >
                  {(
                    [
                      { value: 'playlist', label: t.library.sortPlaylistOrder },
                      { value: 'newest', label: t.library.sortNewest },
                      { value: 'oldest', label: t.library.sortOldest },
                      { value: 'name', label: t.library.sortName },
                      { value: 'size', label: t.library.sortSize },
                    ] as const
                  ).map((opt) => {
                    const active = sortMode === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="option"
                        aria-selected={active}
                        onClick={() => {
                          handleSetSortMode(opt.value);
                          setSortMenuOpen(false);
                        }}
                        className={`w-full flex items-center justify-between gap-3 px-2.5 py-1.5 rounded-[7px] text-xs transition-colors text-left ${
                          active
                            ? 'bg-rose-500/15 text-rose-300 font-semibold'
                            : 'text-slate-300 hover:bg-white/[0.06] hover:text-white'
                        }`}
                      >
                        <span>{opt.label}</span>
                        {active && <Check className="w-3.5 h-3.5 text-rose-400 flex-shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={handleToggleViewMode}
              title={viewMode === 'grid' ? t.library.gridViewTitle : t.library.listViewTitle}
              aria-label={viewMode === 'grid' ? t.library.gridViewTitle : t.library.listViewTitle}
              className="p-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-slate-200 transition-colors"
            >
              {viewMode === 'grid' ? (
                <LayoutGrid className="w-3.5 h-3.5" />
              ) : (
                <List className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>
      </div>

      {deleteError && (
        <div className="ws-panel px-3.5 py-2.5 border-rose-500/40 bg-rose-500/10 flex items-center justify-between gap-2 text-xs text-rose-200">
          <span className="truncate">{deleteError}</span>
          <button
            type="button"
            onClick={() => setDeleteError(null)}
            className="p-1 rounded-[7px] hover:bg-white/10 text-rose-200"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Contenido */}
      {groupMode === 'custom' ? (
        activeCustomPlaylist ? (
          <div className="space-y-4">
            <div className="ws-panel p-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => setSelectedCustomId(null)}
                  className="px-3 py-1.5 rounded-[7px] bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-xs font-medium flex items-center gap-1.5 transition-colors flex-shrink-0"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>{t.library.allPlaylistsBack}</span>
                </button>
                <div className="flex items-center gap-2 min-w-0">
                  <ListMusic className="w-4 h-4 text-rose-400 flex-shrink-0" />
                  <TitleTooltip
                    as="span"
                    text={activeCustomPlaylist.name}
                    className="text-sm font-semibold truncate"
                  />
                  <span className="text-xs text-slate-400 flex-shrink-0">
                    ({t.library.itemsCount(activeCustomPlaylist.tracks.length)})
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {(() => {
                  const scopeKey = `custom:${activeCustomPlaylist.id}`;
                  const audioSig = computeAudioSignature(activeCustomPlaylist.tracks);
                  const cachedEntry = lyricsBatchCache[scopeKey];
                  const validCached =
                    cachedEntry && cachedEntry.audioSignature === audioSig ? cachedEntry : null;
                  const cachedMissingItems = validCached
                    ? activeCustomPlaylist.tracks.filter(
                        (it) =>
                          it.format === 'audio' &&
                          it.filePath &&
                          it.hasLyrics === false &&
                          validCached.notFoundKeys.includes(normalizeMediaPathKey(it.filePath))
                      )
                    : [];
                  if (!lyricsBatchProgress && cachedMissingItems.length > 0) {
                    return (
                      <button
                        type="button"
                        onClick={() => {
                          setLyricsBatchResult({
                            scopeKey,
                            foundCount: validCached!.foundCount,
                            notFoundItems: cachedMissingItems
                          });
                          setLyricsBatchModalOpen(true);
                        }}
                        className="px-3 py-1.5 rounded-lg border bg-amber-500/15 hover:bg-amber-500/25 border-amber-500/35 text-xs font-medium flex items-center gap-1.5 transition-colors"
                      >
                        <MicOff className="w-3.5 h-3.5 text-amber-500" />
                        <span>
                          {t.library.missingLyricsBadge} ({cachedMissingItems.length})
                        </span>
                      </button>
                    );
                  }
                  const missingInCustom = activeCustomPlaylist.tracks.filter(
                    (it) => it.format === 'audio' && it.filePath && it.hasLyrics === false
                  );
                  if (missingInCustom.length === 0 && !lyricsBatchProgress) return null;
                  return (
                    <button
                      type="button"
                      onClick={() => void handleDownloadAllMissingLyrics(scopeKey, activeCustomPlaylist.tracks)}
                      className={`px-3 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 transition-colors ${
                        lyricsBatchProgress
                          ? 'bg-rose-500/20 border-rose-500/40 text-rose-200'
                          : 'bg-white/[0.05] hover:bg-white/[0.1] border-white/[0.08] text-slate-300'
                      }`}
                    >
                      {lyricsBatchProgress ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Mic2 className="w-3.5 h-3.5 text-rose-400" />
                      )}
                      <span>
                        {lyricsBatchProgress
                          ? t.library.downloadingLyricsProgress(lyricsBatchProgress.done, lyricsBatchProgress.total)
                          : t.library.downloadAllLyricsBtn(missingInCustom.length)}
                      </span>
                    </button>
                  );
                })()}
                <button
                  type="button"
                  disabled={activeCustomPlaylist.tracks.length === 0}
                  onClick={() => onPlayMedia(activeCustomPlaylist.tracks[0], activeCustomPlaylist.tracks)}
                  className="px-3.5 py-1.5 rounded-lg bg-rose-500 hover:bg-rose-600 disabled:opacity-40 text-white text-xs font-medium flex items-center gap-1.5 transition-colors"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>{t.library.playPlaylist}</span>
                </button>
              </div>
            </div>

            {activeCustomPlaylist.tracks.length === 0 ? (
              <div className="ws-panel p-10 text-center text-xs text-slate-400">
                {t.library.customEmptyTracks}
              </div>
            ) : (
              renderMediaItems(activeCustomPlaylist.tracks, false, activeCustomPlaylist.id)
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="ws-panel p-3.5 flex items-center gap-2">
              <ListPlus className="w-4 h-4 text-rose-400 flex-shrink-0" />
              <input
                type="text"
                value={newPlaylistName}
                onChange={(e) => setNewPlaylistName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleCreatePlaylistSubmit();
                  }
                }}
                placeholder={t.library.customNewPlaceholder}
                className="flex-1 px-3 py-1.5 rounded-xl bg-white/[0.04] border border-white/[0.08] text-xs focus:outline-none focus:border-rose-500/60"
              />
              <button
                type="button"
                onClick={() => handleCreatePlaylistSubmit()}
                disabled={!newPlaylistName.trim()}
                className="btn-action-primary px-3.5 py-1.5 text-xs gap-1.5 disabled:opacity-40"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{t.library.customCreate}</span>
              </button>
            </div>

            {resolvedCustomPlaylists.length === 0 ? (
              <div className="ws-panel p-10 text-center space-y-2">
                <ListMusic className="w-8 h-8 text-slate-400 mx-auto" />
                <p className="text-xs text-slate-400 max-w-md mx-auto">{t.library.customEmptyPlaylists}</p>
              </div>
            ) : (
              <>
                {renderBulkActionBar(
                  resolvedCustomPlaylists.map((pl) => pl.id),
                  selectedCustomIds,
                  setSelectedCustomIds,
                  () => void executeBulkDeleteCustomPlaylists()
                )}
                <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                  {resolvedCustomPlaylists.map((pl) => {
                    const isRenaming = renamingId === pl.id;
                    const isCollapsing = collapsingKeys.has(pl.id);
                    const isSelected = selectedCustomIds.has(pl.id);
                    return (
                      <div
                        key={pl.id}
                        data-grid-card={pl.id}
                        ref={(el) => {
                          if (el) gridNodeRefs.current.set(pl.id, el);
                          else gridNodeRefs.current.delete(pl.id);
                        }}
                        onTouchStart={
                          !isRenaming
                            ? (e) =>
                                startLongPressSelect(() => {
                                  setSelectedCustomIds((prev) => new Set(prev).add(pl.id));
                                }, e)
                            : undefined
                        }
                        onTouchMove={!isRenaming ? moveMediaLongPress : undefined}
                        onTouchEnd={cancelMediaLongPress}
                        onTouchCancel={cancelMediaLongPress}
                        onContextMenu={!isRenaming ? (e) => e.preventDefault() : undefined}
                        onClick={(e) => {
                          if (longPressTriggeredRef.current) {
                            longPressTriggeredRef.current = false;
                            e.stopPropagation();
                            return;
                          }
                          if (isSelectMode && !isRenaming) {
                            toggleSelectedCustomId(pl.id);
                          }
                        }}
                        style={
                          isCollapsing
                            ? {
                                transform: 'scale(0.92)',
                                opacity: 0,
                                pointerEvents: 'none' as const,
                                transition:
                                  'transform 220ms var(--ease-out), opacity 180ms var(--ease-out)'
                              }
                            : undefined
                        }
                        className={`ws-panel overflow-hidden flex flex-col group ${
                          isSelectMode && !isRenaming ? 'cursor-pointer' : ''
                        } ${isSelected ? 'ring-2 ring-rose-500/80 bg-rose-500/[0.06]' : ''}`}
                      >
                        <div
                          onClick={(e) => {
                            if (longPressTriggeredRef.current) {
                              longPressTriggeredRef.current = false;
                              e.stopPropagation();
                              return;
                            }
                            if (isSelectMode && !isRenaming) {
                              e.stopPropagation();
                              toggleSelectedCustomId(pl.id);
                              return;
                            }
                            setSelectedCustomId(pl.id);
                          }}
                          className="relative aspect-video bg-black/40 cursor-pointer overflow-hidden"
                        >
                          {pl.coverItem ? (
                            <MediaThumbnail item={pl.coverItem} mode="grid" />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center">
                              <ListMusic className="w-10 h-10 text-slate-500 opacity-70" />
                            </div>
                          )}
                          {isSelectMode && (
                            <div
                              className={`absolute top-2 right-2 z-10 w-6 h-6 rounded-[7px] border flex items-center justify-center shadow-md transition-colors ${
                                isSelected
                                  ? 'bg-rose-500 border-rose-400 text-white'
                                  : 'bg-black/65 border-white/25 text-white/75'
                              }`}
                            >
                              {isSelected ? (
                                <Check className="w-3.5 h-3.5" />
                              ) : (
                                <Square className="w-3.5 h-3.5" />
                              )}
                            </div>
                          )}
                          <div className="absolute top-2 left-2 px-2.5 py-1 rounded-md bg-black/75 text-[11px] font-semibold text-white flex items-center gap-1.5 shadow">
                            <ListMusic className="w-3.5 h-3.5 text-rose-400" />
                            <span>{t.library.itemsCount(pl.tracks.length)}</span>
                          </div>
                        </div>

                        <div className="p-3 flex-1 flex flex-col justify-between gap-3">
                          {isRenaming ? (
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                value={renameDraft}
                                onChange={(e) => setRenameDraft(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    setCustomPlaylists((prev) => renameCustomPlaylist(prev, pl.id, renameDraft));
                                    setRenamingId(null);
                                  } else if (e.key === 'Escape') {
                                    setRenamingId(null);
                                  }
                                }}
                                className="flex-1 px-2 py-1 rounded-lg bg-white/[0.05] border border-white/[0.1] text-xs focus:outline-none focus:border-rose-500/60"
                                autoFocus
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  setCustomPlaylists((prev) => renameCustomPlaylist(prev, pl.id, renameDraft));
                                  setRenamingId(null);
                                }}
                                className="p-1.5 rounded-lg bg-rose-500 text-white"
                              >
                                <Check className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <div
                              onClick={(e) => {
                                if (isSelectMode) {
                                  e.stopPropagation();
                                  toggleSelectedCustomId(pl.id);
                                  return;
                                }
                                setSelectedCustomId(pl.id);
                              }}
                              className="cursor-pointer"
                            >
                              <TitleTooltip
                                as="h3"
                                text={pl.name}
                                className="text-xs font-semibold truncate"
                              />
                              <p className="text-[11px] text-slate-400 mt-1">
                                {t.library.itemsCount(pl.tracks.length)}
                              </p>
                            </div>
                          )}

                          <div
                            className="flex items-center gap-1.5"
                            onClick={(e) => {
                              if (isSelectMode) e.stopPropagation();
                            }}
                          >
                          <button
                            type="button"
                            disabled={pl.tracks.length === 0}
                            onClick={() => onPlayMedia(pl.tracks[0], pl.tracks)}
                            className="flex-1 py-1.5 rounded-[7px] bg-rose-500 hover:bg-rose-600 disabled:opacity-40 text-white text-xs font-medium flex items-center justify-center gap-1.5 transition-colors"
                          >
                            <Play className="w-3.5 h-3.5" />
                            <span>{t.library.playPlaylist}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRenamingId(pl.id);
                              setRenameDraft(pl.name);
                            }}
                            title={t.library.customRename}
                            className="p-2 rounded-[7px] bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-slate-300 transition-colors"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <HoldToConfirmButton
                            durationMs={3000}
                            onConfirm={() =>
                              setCustomPlaylists((prev) => deleteCustomPlaylist(prev, pl.id))
                            }
                            holdHint={t.library.holdToDeleteHint}
                            title={t.library.customDelete}
                            ariaLabel={t.library.customDelete}
                            className="p-2 rounded-[7px] bg-white/[0.05] hover:bg-rose-500/20 border border-white/[0.08] text-slate-300 hover:text-rose-300 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </HoldToConfirmButton>
                        </div>
                      </div>
                    </div>
                  );
                })}
                </div>
              </>
            )}
          </div>
        )
      ) : isScanning && !hasScannedRef.current ? (
        <SkeletonHandoff
          isLoading
          skeleton={
            viewMode === 'grid' ? (
              <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-4 gap-3" aria-hidden="true">
                {Array.from({ length: 6 }).map((_, idx) => (
                  <div key={idx} className="ws-panel overflow-hidden flex flex-col">
                    <div className="aspect-video skeleton-box rounded-t-[19px]" />
                    <div className="p-3 space-y-2.5">
                      <div className="h-3.5 w-3/4 rounded skeleton-box" />
                      <div className="h-2.5 w-1/3 rounded skeleton-box" />
                      <div className="flex gap-2 pt-1">
                        <div className="h-8 flex-1 rounded-[7px] skeleton-box" />
                        <div className="h-8 w-8 rounded-[7px] skeleton-box" />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="-mx-4 divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]" aria-hidden="true">
                {Array.from({ length: 6 }).map((_, idx) => (
                  <div key={idx} className="w-full px-4 py-3 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 flex-1 min-w-0">
                      <div className="w-16 h-10 rounded-[7px] skeleton-box flex-shrink-0" />
                      <div className="space-y-1.5 flex-1">
                        <div className="h-3.5 w-1/2 rounded skeleton-box" />
                        <div className="h-2.5 w-1/4 rounded skeleton-box" />
                      </div>
                    </div>
                    <div className="h-8 w-20 rounded-[7px] skeleton-box flex-shrink-0" />
                  </div>
                ))}
              </div>
            )
          }
        >
          <div />
        </SkeletonHandoff>
      ) : filtered.length === 0 ? (
        <m.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.24, ease: [0.23, 1, 0.32, 1] }}
          className="ws-panel p-12 text-center space-y-3"
        >
          <m.div
            initial={{ opacity: 0, scale: 0.88 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.26, ease: [0.23, 1, 0.32, 1] }}
            className="w-12 h-12 mx-auto rounded-2xl bg-white/[0.04] border border-white/[0.08] flex items-center justify-center"
          >
            <Film className="w-5 h-5 text-slate-400" />
          </m.div>
          <p className="text-sm font-medium text-slate-300">
            {search ? t.library.emptySearch : t.library.emptyLibrary}
          </p>
          <p className="text-xs text-slate-400">
            {t.library.currentFolder}{' '}
            <span className="font-mono text-slate-300">{downloadPath || t.library.downloadsFallback}</span>
          </p>
          {onGoToAnalyzer && !search && (
            <m.button
              type="button"
              data-motion-button="true"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2, delay: 0.04, ease: [0.23, 1, 0.32, 1] }}
              onClick={onGoToAnalyzer}
              className="btn-action-primary px-4 py-2 text-xs gap-1.5 mx-auto"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{t.library.downloadSomething}</span>
            </m.button>
          )}
        </m.div>
      ) : groupMode === 'flatten' ? (
        renderMediaItems(filtered, true)
      ) : activeGroup ? (
        <div className="space-y-4">
          <div className="ws-panel p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setSelectedPlaylistFolder(null)}
                className="px-3 py-1.5 rounded-[7px] bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-xs font-medium flex items-center gap-1.5 transition-colors flex-shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>{t.library.allPlaylistsBack}</span>
              </button>
              <div className="flex items-center gap-2 min-w-0">
                <Folder className="w-4 h-4 text-amber-400 flex-shrink-0" />
                <TitleTooltip
                  as="span"
                  text={activeGroup.label}
                  className="text-sm font-semibold truncate"
                />
                <span className="text-xs text-slate-400 flex-shrink-0">
                  ({t.library.itemsCount(activeGroup.items.length)})
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {(() => {
                const scopeKey = `folder:${activeGroup.key}`;
                const audioSig = computeAudioSignature(activeGroup.items);
                const cachedEntry = lyricsBatchCache[scopeKey];
                const validCached =
                  cachedEntry && cachedEntry.audioSignature === audioSig ? cachedEntry : null;
                const cachedMissingItems = validCached
                  ? activeGroup.items.filter(
                      (it) =>
                        it.format === 'audio' &&
                        it.filePath &&
                        it.hasLyrics === false &&
                        validCached.notFoundKeys.includes(normalizeMediaPathKey(it.filePath))
                    )
                  : [];
                if (!lyricsBatchProgress && cachedMissingItems.length > 0) {
                  return (
                    <button
                      type="button"
                      onClick={() => {
                        setLyricsBatchResult({
                          scopeKey,
                          foundCount: validCached!.foundCount,
                          notFoundItems: cachedMissingItems
                        });
                        setLyricsBatchModalOpen(true);
                      }}
                      className="px-3 py-1.5 rounded-[7px] border bg-amber-500/15 hover:bg-amber-500/25 border-amber-500/35 text-xs font-medium flex items-center gap-1.5 transition-colors"
                    >
                      <MicOff className="w-3.5 h-3.5 text-amber-500" />
                      <span>
                        {t.library.missingLyricsBadge} ({cachedMissingItems.length})
                      </span>
                    </button>
                  );
                }
                const missingInGroup = activeGroup.items.filter(
                  (it) => it.format === 'audio' && it.filePath && it.hasLyrics === false
                );
                if (missingInGroup.length === 0 && !lyricsBatchProgress) return null;
                return (
                  <button
                    type="button"
                    onClick={() => void handleDownloadAllMissingLyrics(scopeKey, activeGroup.items)}
                    className={`px-3 py-1.5 rounded-[7px] border text-xs font-medium flex items-center gap-1.5 transition-colors ${
                      lyricsBatchProgress
                        ? 'bg-rose-500/20 border-rose-500/40 text-rose-200'
                        : 'bg-white/[0.05] hover:bg-white/[0.1] border-white/[0.08] text-slate-300'
                    }`}
                  >
                    {lyricsBatchProgress ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Mic2 className="w-3.5 h-3.5 text-rose-400" />
                    )}
                    <span>
                      {lyricsBatchProgress
                        ? t.library.downloadingLyricsProgress(lyricsBatchProgress.done, lyricsBatchProgress.total)
                        : t.library.downloadAllLyricsBtn(missingInGroup.length)}
                    </span>
                  </button>
                );
              })()}
              <button
                type="button"
                onClick={() => onPlayMedia(activeGroup.items[0], activeGroup.items)}
                className="px-3.5 py-1.5 rounded-[7px] bg-rose-500 hover:bg-rose-600 text-white text-xs font-medium flex items-center gap-1.5 transition-colors"
              >
                <Play className="w-3.5 h-3.5" />
                <span>{t.library.playPlaylist}</span>
              </button>
              {activeGroup.folderPath && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      setOrderEditorTarget({
                        groupKey: activeGroup.key,
                        folderPath: activeGroup.folderPath!,
                        label: activeGroup.label
                      })
                    }
                    title={t.library.editOrderJson}
                    className="px-2.5 py-1.5 rounded-[7px] bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-slate-300 text-xs font-medium flex items-center gap-1.5 transition-colors"
                  >
                    <ListOrdered className="w-3.5 h-3.5" />
                    <span>{t.library.editOrderJson}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenLocation(activeGroup.items[0]?.filePath)}
                    title={t.common.openFolder}
                    className="p-2 rounded-[7px] bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-slate-300 transition-colors"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                  </button>
                  {!activeGroup.isSingle && (
                    <HoldToConfirmButton
                      durationMs={3000}
                      onConfirm={() => void executeDeleteFolder(activeGroup)}
                      holdHint={t.library.holdToDeleteHint}
                      title={t.library.deleteFileTitle}
                      ariaLabel={t.library.deleteFileTitle}
                      className="p-2 rounded-[7px] bg-white/[0.05] hover:bg-rose-500/20 border border-white/[0.08] text-slate-300 hover:text-rose-300 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </HoldToConfirmButton>
                  )}
                </>
              )}
            </div>
          </div>

          {renderMediaItems(activeGroup.items, false)}
        </div>
      ) : viewMode === 'grid' ? (
        <>
          {renderBulkActionBar(
            playlistGroups
              .filter((g) => !g.isSingle && Boolean(g.folderPath))
              .map((g) => g.key),
            selectedGroupKeys,
            setSelectedGroupKeys,
            () => void executeBulkDeleteFolders()
          )}
          <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-4 gap-3">
            {playlistGroups.map((group, idx) => {
              const isSelectable = !group.isSingle && Boolean(group.folderPath);
              const isCollapsing = collapsingKeys.has(group.key);
              const isSelected = isSelectable && selectedGroupKeys.has(group.key);
              return (
                <div
                  key={group.key}
                  data-grid-card={group.key}
                  data-walkthrough={idx === 0 ? 'library-item' : undefined}
                  ref={(el) => {
                    if (el) gridNodeRefs.current.set(group.key, el);
                    else gridNodeRefs.current.delete(group.key);
                  }}
                  onTouchStart={
                    isSelectable
                      ? (e) =>
                          startLongPressSelect(() => {
                            setSelectedGroupKeys((prev) => new Set(prev).add(group.key));
                          }, e)
                      : undefined
                  }
                  onTouchMove={isSelectable ? moveMediaLongPress : undefined}
                  onTouchEnd={cancelMediaLongPress}
                  onTouchCancel={cancelMediaLongPress}
                  onContextMenu={isSelectable ? (e) => e.preventDefault() : undefined}
                  onClick={(e) => {
                    if (longPressTriggeredRef.current) {
                      longPressTriggeredRef.current = false;
                      e.stopPropagation();
                      return;
                    }
                    if (isSelectMode && isSelectable) {
                      toggleSelectedGroupKey(group.key);
                    }
                  }}
                  style={{
                    ...(isCollapsing
                      ? {
                          transform: 'scale(0.92)',
                          opacity: 0,
                          pointerEvents: 'none' as const,
                          transition:
                            'transform 220ms var(--ease-out), opacity 180ms var(--ease-out)'
                        }
                      : { contentVisibility: 'auto', containIntrinsicSize: 'auto 240px' })
                  }}
                  className={`ws-panel overflow-hidden flex flex-col group ${
                    isSelectMode && isSelectable ? 'cursor-pointer' : ''
                  } ${isSelected ? 'ring-2 ring-rose-500/80 bg-rose-500/[0.06]' : ''}`}
                >
                  <div
                    onClick={(e) => {
                      if (longPressTriggeredRef.current) {
                        longPressTriggeredRef.current = false;
                        e.stopPropagation();
                        return;
                      }
                      if (isSelectMode && isSelectable) {
                        e.stopPropagation();
                        toggleSelectedGroupKey(group.key);
                        return;
                      }
                      setSelectedPlaylistFolder(group.key);
                    }}
                    className="relative aspect-video bg-black/40 cursor-pointer overflow-hidden"
                  >
                    <MediaThumbnail item={group.coverItem} mode="grid" />
                    {isSelectMode && isSelectable && (
                      <div
                        className={`absolute top-2 right-2 z-10 w-6 h-6 rounded-[7px] border flex items-center justify-center shadow-md transition-colors ${
                          isSelected
                            ? 'bg-rose-500 border-rose-400 text-white'
                            : 'bg-black/65 border-white/25 text-white/75'
                        }`}
                      >
                        {isSelected ? (
                          <Check className="w-3.5 h-3.5" />
                        ) : (
                          <Square className="w-3.5 h-3.5" />
                        )}
                      </div>
                    )}
                    <div className="absolute top-2 left-2 px-2.5 py-1 rounded-md bg-black/75 text-[11px] font-semibold text-white flex items-center gap-1.5 shadow">
                      <Folder className="w-3.5 h-3.5 text-amber-400" />
                      <span>{t.library.itemsCount(group.items.length)}</span>
                    </div>
                    {!isSelectMode && (
                      <div className="absolute inset-0 bg-black/35 opacity-0 [@media(hover:hover)]:group-hover:opacity-100 transition-opacity flex items-center justify-center p-3">
                        <div className="max-w-full px-3 py-1.5 rounded-full bg-black/75 border border-white/15 text-xs font-semibold text-white flex items-center gap-1.5">
                          <FolderOpen className="w-3.5 h-3.5 text-amber-400 flex-shrink-0" />
                          <span className="truncate">{group.label}</span>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="p-3.5 flex-1 flex flex-col justify-between gap-3">
                    <div
                      onClick={(e) => {
                        if (isSelectMode && isSelectable) {
                          e.stopPropagation();
                          toggleSelectedGroupKey(group.key);
                          return;
                        }
                        setSelectedPlaylistFolder(group.key);
                      }}
                      className="cursor-pointer"
                    >
                      <h3 className="text-xs font-semibold line-clamp-2 leading-snug flex items-center gap-1.5">
                        <Folder className="w-3.5 h-3.5 text-amber-400 flex-shrink-0" />
                        <TitleTooltip as="span" text={group.label} className="truncate" />
                      </h3>
                      <p className="text-[11px] text-slate-400 mt-1">
                        {t.library.itemsCount(group.items.length)}
                      </p>
                    </div>

                    <div
                      className="flex items-center gap-2"
                      onClick={(e) => {
                        if (isSelectMode) e.stopPropagation();
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => onPlayMedia(group.items[0], group.items)}
                        className="flex-1 py-1.5 rounded-[7px] bg-rose-500 hover:bg-rose-600 text-white text-xs font-medium flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <Play className="w-3.5 h-3.5" />
                        <span>{t.library.playPlaylist}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenLocation(group.items[0]?.filePath)}
                        title={t.common.openFolder}
                        className="p-2 rounded-[7px] bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-slate-300 transition-colors"
                      >
                        <FolderOpen className="w-3.5 h-3.5" />
                      </button>
                      {!group.isSingle && group.folderPath && (
                        <HoldToConfirmButton
                          durationMs={3000}
                          onConfirm={() => void executeDeleteFolder(group)}
                          holdHint={t.library.holdToDeleteHint}
                          title={t.library.deleteFileTitle}
                          ariaLabel={t.library.deleteFileTitle}
                          className="p-2 rounded-[7px] bg-white/[0.05] hover:bg-rose-500/20 border border-white/[0.08] text-slate-300 hover:text-rose-300 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </HoldToConfirmButton>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      ) : (
        <>
          {renderBulkActionBar(
            playlistGroups
              .filter((g) => !g.isSingle && Boolean(g.folderPath))
              .map((g) => g.key),
            selectedGroupKeys,
            setSelectedGroupKeys,
            () => void executeBulkDeleteFolders()
          )}
          <div className="-mx-4 divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]">
            {playlistGroups.map((group, idx) => {
              const isSelectable = !group.isSingle && Boolean(group.folderPath);
              const isCollapsing = collapsingKeys.has(group.key);
              const isSelected = isSelectable && selectedGroupKeys.has(group.key);
              const groupRowKey = `group:${group.key}`;
              const rowCard = (
                <div
                  data-walkthrough={idx === 0 ? 'library-item' : undefined}
                  onTouchStart={
                    isSelectable
                      ? (e) =>
                          startLongPressSelect(() => {
                            setSelectedGroupKeys((prev) => new Set(prev).add(group.key));
                          }, e)
                      : undefined
                  }
                  onTouchMove={isSelectable ? moveMediaLongPress : undefined}
                  onTouchEnd={cancelMediaLongPress}
                  onTouchCancel={cancelMediaLongPress}
                  onContextMenu={isSelectable ? (e) => e.preventDefault() : undefined}
                  onClick={(e) => {
                    if (longPressTriggeredRef.current) {
                      longPressTriggeredRef.current = false;
                      e.stopPropagation();
                      return;
                    }
                    if (isSelectMode && isSelectable) {
                      toggleSelectedGroupKey(group.key);
                    }
                  }}
                  style={{
                    ...(isCollapsing
                      ? {
                          transform: 'translate3d(-16px, 0, 0) scale(0.96)',
                          opacity: 0,
                          pointerEvents: 'none' as const,
                          transition:
                            'transform 220ms var(--ease-out), opacity 180ms var(--ease-out)'
                        }
                      : {
                          contentVisibility: 'auto',
                          containIntrinsicSize: 'auto 72px'
                        })
                  }}
                  className={`w-full px-4 py-3 bg-[var(--bg-app)] flex items-center justify-between gap-3 ${
                    isSelectMode && isSelectable ? 'cursor-pointer' : ''
                  } ${isSelected ? 'bg-rose-500/[0.12]' : ''}`}
                >
                  <div
                    onClick={(e) => {
                      if (longPressTriggeredRef.current) {
                        longPressTriggeredRef.current = false;
                        e.stopPropagation();
                        return;
                      }
                      if (isSelectMode && isSelectable) {
                        e.stopPropagation();
                        toggleSelectedGroupKey(group.key);
                        return;
                      }
                      setSelectedPlaylistFolder(group.key);
                    }}
                    className="flex items-center gap-3 min-w-0 flex-1 cursor-pointer"
                  >
                    {isSelectMode && isSelectable && (
                      <div
                        className={`w-5 h-5 rounded-[7px] border flex items-center justify-center flex-shrink-0 transition-colors ${
                          isSelected
                            ? 'bg-rose-500 border-rose-400 text-white'
                            : 'bg-white/[0.05] border-white/20 text-transparent'
                        }`}
                      >
                        <Check className="w-3 h-3" />
                      </div>
                    )}
                    <div className="w-16 h-10 rounded-lg bg-black/40 flex items-center justify-center overflow-hidden flex-shrink-0">
                      <MediaThumbnail item={group.coverItem} mode="list" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold truncate flex items-center gap-1.5">
                        <Folder className="w-3.5 h-3.5 text-amber-400 flex-shrink-0" />
                        <TitleTooltip as="span" text={group.label} className="truncate" />
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {t.library.itemsCount(group.items.length)}
                      </div>
                    </div>
                  </div>

                  <div
                    className="flex items-center gap-2 flex-shrink-0"
                    onClick={(e) => {
                      if (isSelectMode) e.stopPropagation();
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => onPlayMedia(group.items[0], group.items)}
                      className="px-3 py-1.5 rounded-[7px] bg-rose-500 hover:bg-rose-600 text-white text-xs font-medium flex items-center gap-1.5 transition-colors"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>{t.library.playPlaylist}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenLocation(group.items[0]?.filePath)}
                      title={t.common.openFolder}
                      className="p-2 rounded-[7px] bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-slate-300 transition-colors"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
              if (!isSelectable) {
                return <React.Fragment key={group.key}>{rowCard}</React.Fragment>;
              }
              return (
                <SwipeableListRow
                  key={group.key}
                  id={groupRowKey}
                  isOpen={openSwipeRowKey === groupRowKey}
                  disabled={isSelectMode || isCollapsing}
                  actionWidth={76}
                  onOpenChange={setOpenSwipeRowKey}
                  onHorizontalSwipeStart={cancelMediaLongPress}
                  actions={
                    <HoldToConfirmButton
                      durationMs={3000}
                      onConfirm={() => {
                        setOpenSwipeRowKey(null);
                        void executeDeleteFolder(group);
                      }}
                      holdHint={t.library.holdToDeleteHint}
                      title={t.library.deleteFileTitle}
                      ariaLabel={t.library.deleteFileTitle}
                      className="dark-surface flex-1 min-w-0 h-full rounded-2xl bg-rose-500 active:bg-rose-600 text-white flex flex-col items-center justify-center gap-1 px-1.5 overflow-hidden transition-colors"
                    >
                      <span className="flex flex-col items-center justify-center gap-1 min-w-0">
                        <Trash2 className="w-4 h-4 flex-shrink-0" />
                        <span className="text-[10px] font-semibold leading-none truncate max-w-full">
                          {t.library.deleteFileConfirmBtn}
                        </span>
                      </span>
                    </HoldToConfirmButton>
                  }
                >
                  {rowCard}
                </SwipeableListRow>
              );
            })}
          </div>
        </>
      )}

      <ModalSheet
        open={Boolean(activePopoverItem)}
        onClose={() => setOpenPopoverItemKey(null)}
        ariaLabel={t.library.customAddTo}
        zIndexClassName="z-50"
        backdropClassName="bg-black/60 backdrop-blur-sm"
        panelClassName="w-full max-w-xs rounded-2xl bg-[var(--bg-card)] border border-[var(--border-subtle)] shadow-2xl p-3.5 space-y-2.5"
      >
        {displayPopoverItem?.filePath && (() => {
          const itemKey = normalizeMediaPathKey(displayPopoverItem.filePath);
          return (
            <div onTouchStart={(e) => e.stopPropagation()} className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                  {t.library.customAddTo}
                </div>
                <button
                  type="button"
                  onClick={() => setOpenPopoverItemKey(null)}
                  aria-label={t.common.close}
                  className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.08]"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              {customPlaylists.length > 0 && (
                <div className="max-h-48 overflow-y-auto space-y-1">
                  {customPlaylists.map((pl) => {
                    const checked = pl.filePaths.some((fp) => normalizeMediaPathKey(fp) === itemKey);
                    return (
                      <label
                        key={pl.id}
                        className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-white/[0.06] cursor-pointer text-xs"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => handleToggleTrackInPlaylist(pl.id, displayPopoverItem.filePath!, checked)}
                          className="w-4 h-4 accent-rose-500 flex-shrink-0"
                        />
                        <span className="truncate flex-1">{pl.name}</span>
                      </label>
                    );
                  })}
                </div>
              )}
              <div className="flex items-center gap-1.5 pt-1.5 border-t border-white/[0.08]">
                <input
                  type="text"
                  value={popoverNewName}
                  onChange={(e) => setPopoverNewName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleCreatePlaylistSubmit(displayPopoverItem.filePath);
                    }
                  }}
                  placeholder={t.library.customNewPlaceholder}
                  className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-white/[0.05] border border-white/[0.08] text-xs focus:outline-none focus:border-rose-500/60"
                />
                <button
                  type="button"
                  onClick={() => handleCreatePlaylistSubmit(displayPopoverItem.filePath)}
                  disabled={!popoverNewName.trim()}
                  className="px-2.5 py-1.5 rounded-lg bg-rose-500 hover:bg-rose-600 disabled:opacity-40 text-white text-xs font-medium"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          );
        })()}
      </ModalSheet>

      {lyricsBatchResult && (
        <LyricsBatchResultModal
          isOpen={lyricsBatchModalOpen}
          foundCount={lyricsBatchResult.foundCount}
          notFoundItems={lyricsBatchResult.notFoundItems}
          onPlayWithLyrics={(item) => {
            setLyricsBatchModalOpen(false);
            const scopePlaylist =
              activeGroup?.items || activeCustomPlaylist?.tracks || [item];
            onPlayMedia(item, scopePlaylist, true);
          }}
          onLyricsApplied={(filePath) => {
            const targetKey = normalizeMediaPathKey(filePath);
            setLocalFiles((prev) =>
              prev.map((f) =>
                f.filePath && normalizeMediaPathKey(f.filePath) === targetKey
                  ? { ...f, hasLyrics: true }
                  : f
              )
            );
            setLyricsBatchCache((prev) => {
              const entry = prev[lyricsBatchResult.scopeKey];
              if (!entry) return prev;
              const next = {
                ...prev,
                [lyricsBatchResult.scopeKey]: {
                  ...entry,
                  foundCount: entry.foundCount + 1,
                  notFoundKeys: entry.notFoundKeys.filter((k) => k !== targetKey)
                }
              };
              saveLyricsBatchCache(next);
              return next;
            });
            setLyricsBatchResult((prev) =>
              prev
                ? {
                    ...prev,
                    foundCount: prev.foundCount + 1,
                    notFoundItems: prev.notFoundItems.filter(
                      (it) => !it.filePath || normalizeMediaPathKey(it.filePath) !== targetKey
                    )
                  }
                : null
            );
          }}
          onClose={() => setLyricsBatchModalOpen(false)}
        />
      )}

      {displayOrderEditorTarget && (
        <PlaylistOrderModal
          isOpen={Boolean(orderEditorTarget)}
          folderPath={displayOrderEditorTarget.folderPath}
          folderLabel={displayOrderEditorTarget.label}
          folderItems={items.filter(
            (it) => (it.folderName || SINGLE_GROUP_KEY) === displayOrderEditorTarget.groupKey
          )}
          onClose={() => setOrderEditorTarget(null)}
          onSaved={async () => {
            handleSetSortMode('playlist');
            await scanFolder(true);
          }}
        />
      )}
    </div>
  );
};
