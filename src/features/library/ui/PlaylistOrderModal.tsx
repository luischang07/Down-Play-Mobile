import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  FileJson,
  Film,
  GripVertical,
  ListOrdered,
  Music,
  X
} from 'lucide-react';
import { DownloadTask } from '../../../shared/types';
import { PlatformService } from '../../../infrastructure/platform/platform';
import { useLanguage } from '../../../app/providers/LanguageContext';
import { parseOrderMap, serializeOrderMapToJson } from '../domain/playlistOrder';
import { isForbiddenObjectKey } from '../../../shared/lib/safeUrl';

interface PlaylistOrderModalProps {
  folderPath: string;
  folderLabel: string;
  folderItems: DownloadTask[];
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}

interface OrderRow {
  id: string;
  fileName: string;
  fileKey: string;
  title: string;
  channel?: string;
  thumbnail?: string;
  format: 'audio' | 'video';
}

function getFileName(filePath?: string): string {
  if (!filePath) return '';
  const parts = filePath.split(/[\\/]/);
  return parts[parts.length - 1] || '';
}

function buildRowsFromOrderMap(
  folderItems: DownloadTask[],
  orderMap: Record<string, number>
): OrderRow[] {
  const withKey = folderItems
    .map((item) => {
      const fileName = getFileName(item.filePath);
      const fileKey = fileName.toLowerCase();
      return {
        row: {
          id: item.id,
          fileName,
          fileKey,
          title: item.title,
          channel: item.channel,
          thumbnail: item.thumbnail,
          format: item.format === 'video' ? ('video' as const) : ('audio' as const)
        },
        orderIdx:
          fileKey && Object.prototype.hasOwnProperty.call(orderMap, fileKey)
            ? orderMap[fileKey]
            : typeof item.playlistIndex === 'number'
              ? item.playlistIndex
              : Number.POSITIVE_INFINITY
      };
    })
    .filter((entry) => Boolean(entry.row.fileKey));

  withKey.sort((a, b) => {
    if (a.orderIdx !== b.orderIdx) return a.orderIdx - b.orderIdx;
    return a.row.title.localeCompare(b.row.title, undefined, { numeric: true, sensitivity: 'base' });
  });

  return withKey.map((entry) => entry.row);
}

function serializeRowsToJson(rows: OrderRow[]): string {
  const obj: Record<string, number> = Object.create(null);
  rows.forEach((row, idx) => {
    if (!isForbiddenObjectKey(row.fileKey)) {
      obj[row.fileKey] = idx + 1;
    }
  });
  return JSON.stringify(obj, null, 2) + '\n';
}

export const PlaylistOrderModal: React.FC<PlaylistOrderModalProps> = ({
  folderPath,
  folderLabel,
  folderItems,
  onClose,
  onSaved
}) => {
  const { t } = useLanguage();
  const [mode, setMode] = useState<'visual' | 'json'>('visual');
  const [rows, setRows] = useState<OrderRow[]>([]);
  const [jsonDraft, setJsonDraft] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const isSavingRef = useRef(isSaving);
  isSavingRef.current = isSaving;
  const [error, setError] = useState<string | null>(null);

  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const dragIndexRef = useRef<number | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const backdropMouseDownRef = useRef(false);
  const touchHoldCleanupRef = useRef<(() => void) | null>(null);
  const activeDragCleanupRef = useRef<(() => void) | null>(null);
  const settleTimerRef = useRef<number | null>(null);
  const beginDragRef = useRef<(startIndex: number, startY: number, isTouch: boolean) => void>(() => {});
  const [editingPosIdx, setEditingPosIdx] = useState<number | null>(null);
  const [editingPosValue, setEditingPosValue] = useState('');
  const folderItemsRef = useRef(folderItems);
  folderItemsRef.current = folderItems;

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setError(null);
    const currentItems = folderItemsRef.current;
    PlatformService.getPlaylistOrderJson(folderPath)
      .then((raw) => {
        if (cancelled) return;
        const parsed = parseOrderMap(raw) || {};
        const initialRows = buildRowsFromOrderMap(currentItems, parsed);
        setRows(initialRows);
        setJsonDraft(raw.trim() ? raw : serializeRowsToJson(initialRows));
      })
      .catch((err: any) => {
        if (cancelled) return;
        const initialRows = buildRowsFromOrderMap(currentItems, {});
        setRows(initialRows);
        setJsonDraft(serializeRowsToJson(initialRows));
        setError(err?.message || 'Error');
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [folderPath]);

  useEffect(() => {
    return () => {
      if (settleTimerRef.current !== null) {
        window.clearTimeout(settleTimerRef.current);
        settleTimerRef.current = null;
      }
      touchHoldCleanupRef.current?.();
      activeDragCleanupRef.current?.();
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSaving) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isSaving, onClose]);

  const moveRow = (fromIndex: number, toIndex: number) => {
    if (fromIndex === toIndex) return;
    setRows((prev) => {
      if (fromIndex < 0 || fromIndex >= prev.length || toIndex < 0 || toIndex >= prev.length) {
        return prev;
      }
      const next = [...prev];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return next;
    });
  };

  const beginDrag = (startIndex: number, startY: number, isTouch: boolean) => {
    if (isSaving || dragIndexRef.current !== null) return;
    const container = listRef.current;
    if (!container) return;
    const rowNodes = Array.from(container.querySelectorAll<HTMLElement>('[data-order-row]'));
    const draggedNode = rowNodes[startIndex];
    if (!draggedNode || rowNodes.length === 0) return;

    dragIndexRef.current = startIndex;
    setDragIndex(startIndex);
    document.body.style.userSelect = 'none';
    document.body.style.cursor = 'grabbing';

    const startScrollTop = container.scrollTop;
    const containerRect = container.getBoundingClientRect();
    const rects = rowNodes.map((node) => node.getBoundingClientRect());
    const slotTops = rects.map((r) => r.top + startScrollTop);
    const slotMids = rects.map((r) => r.top + startScrollTop + r.height / 2);
    const slotStride =
      rects.length > 1
        ? rects[1].top - rects[0].top
        : rects[0].height + 4;
    const initialDraggedMid = slotMids[startIndex];

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    draggedNode.style.position = 'relative';
    draggedNode.style.zIndex = '20';
    draggedNode.style.willChange = 'transform, box-shadow';
    draggedNode.style.transition = prefersReducedMotion
      ? 'none'
      : 'box-shadow 160ms var(--ease-out)';
    draggedNode.style.boxShadow =
      '0 18px 40px -10px rgba(0, 0, 0, 0.55), 0 6px 16px -4px rgba(0, 0, 0, 0.35)';
    draggedNode.style.transform = prefersReducedMotion
      ? 'translate3d(0, 0, 0)'
      : 'translate3d(0, 0, 0) scale(1.025)';

    rowNodes.forEach((node, idx) => {
      if (idx === startIndex) return;
      node.style.transition = prefersReducedMotion
        ? 'none'
        : 'transform 200ms var(--ease-out)';
    });

    let overIndex = startIndex;
    let lastClientY = startY;
    let autoScrollRaf = 0;

    const updateDrag = (clientY: number) => {
      lastClientY = clientY;
      const dy = clientY - startY + (container.scrollTop - startScrollTop);
      draggedNode.style.transform = prefersReducedMotion
        ? `translate3d(0, ${dy}px, 0)`
        : `translate3d(0, ${dy}px, 0) scale(1.025)`;

      const draggedMid = initialDraggedMid + dy;
      let targetIdx = startIndex;
      let bestDist = Number.POSITIVE_INFINITY;
      for (let i = 0; i < slotMids.length; i++) {
        const dist = Math.abs(draggedMid - slotMids[i]);
        if (dist < bestDist) {
          bestDist = dist;
          targetIdx = i;
        }
      }

      if (targetIdx !== overIndex) {
        overIndex = targetIdx;
        const viewTop = containerRect.top + container.scrollTop - slotStride;
        const viewBottom = containerRect.bottom + container.scrollTop + slotStride;
        rowNodes.forEach((node, idx) => {
          if (idx === startIndex) return;
          let shift = 0;
          if (startIndex < overIndex && idx > startIndex && idx <= overIndex) {
            shift = -slotStride;
          } else if (startIndex > overIndex && idx >= overIndex && idx < startIndex) {
            shift = slotStride;
          }
          const isVisible = slotTops[idx] >= viewTop && slotTops[idx] <= viewBottom;
          node.style.willChange = shift !== 0 && isVisible ? 'transform' : '';
          node.style.transform = shift === 0 ? '' : `translate3d(0, ${shift}px, 0)`;
        });
      }
    };

    const tickAutoScroll = () => {
      if (dragIndexRef.current === null) return;
      const edge = 44;
      let delta = 0;
      if (lastClientY < containerRect.top + edge) {
        delta = -10;
      } else if (lastClientY > containerRect.bottom - edge) {
        delta = 10;
      }
      if (delta !== 0) {
        const prevTop = container.scrollTop;
        container.scrollTop += delta;
        if (container.scrollTop !== prevTop) {
          updateDrag(lastClientY);
        }
        autoScrollRaf = window.requestAnimationFrame(tickAutoScroll);
      } else {
        autoScrollRaf = 0;
      }
    };

    const handleMoveY = (clientY: number) => {
      updateDrag(clientY);
      const edge = 44;
      if (
        (clientY < containerRect.top + edge || clientY > containerRect.bottom - edge) &&
        !autoScrollRaf
      ) {
        autoScrollRaf = window.requestAnimationFrame(tickAutoScroll);
      }
    };

    const onPointerMove = (ev: PointerEvent) => handleMoveY(ev.clientY);
    const onTouchMove = (ev: TouchEvent) => {
      if (ev.touches.length === 0) return;
      if (ev.cancelable) ev.preventDefault();
      handleMoveY(ev.touches[0].clientY);
    };

    const finishCleanup = () => {
      container.style.overflowY = '';
      container.style.touchAction = '';
      rowNodes.forEach((node) => {
        node.style.transform = '';
        node.style.transition = '';
        node.style.zIndex = '';
        node.style.position = '';
        node.style.willChange = '';
        node.style.boxShadow = '';
      });
      if (overIndex !== startIndex) {
        moveRow(startIndex, overIndex);
      }
      dragIndexRef.current = null;
      setDragIndex(null);
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
    };

    const detachListeners = () => {
      if (isTouch) {
        window.removeEventListener('touchmove', onTouchMove);
        window.removeEventListener('touchend', stopDrag);
        window.removeEventListener('touchcancel', stopDrag);
      } else {
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', stopDrag);
        window.removeEventListener('pointercancel', stopDrag);
      }
      if (autoScrollRaf) {
        window.cancelAnimationFrame(autoScrollRaf);
        autoScrollRaf = 0;
      }
    };

    const stopDrag = () => {
      detachListeners();
      activeDragCleanupRef.current = null;

      if (prefersReducedMotion) {
        finishCleanup();
        return;
      }

      const settleDy = slotTops[overIndex] - slotTops[startIndex];
      draggedNode.style.transition =
        'transform 180ms var(--ease-out), box-shadow 180ms var(--ease-out)';
      draggedNode.style.transform = `translate3d(0, ${settleDy}px, 0) scale(1)`;
      draggedNode.style.boxShadow = '';

      if (settleTimerRef.current !== null) {
        window.clearTimeout(settleTimerRef.current);
      }
      settleTimerRef.current = window.setTimeout(() => {
        settleTimerRef.current = null;
        finishCleanup();
      }, 180);
    };

    activeDragCleanupRef.current = () => {
      if (settleTimerRef.current !== null) {
        window.clearTimeout(settleTimerRef.current);
        settleTimerRef.current = null;
      }
      detachListeners();
      finishCleanup();
    };

    if (isTouch) {
      container.style.overflowY = 'hidden';
      container.style.touchAction = 'none';
      window.addEventListener('touchmove', onTouchMove, { passive: false });
      window.addEventListener('touchend', stopDrag);
      window.addEventListener('touchcancel', stopDrag);
    } else {
      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', stopDrag);
      window.addEventListener('pointercancel', stopDrag);
    }
  };
  beginDragRef.current = beginDrag;

  const handleRowPointerDown = (e: React.PointerEvent<HTMLDivElement>, startIndex: number) => {
    if (e.pointerType === 'touch' || isSaving || e.button !== 0 || dragIndexRef.current !== null) return;
    const target = e.target as HTMLElement | null;
    if (target && target.closest('button, input, textarea, a')) return;
    e.preventDefault();
    beginDrag(startIndex, e.clientY, false);
  };

  useEffect(() => {
    const container = listRef.current;
    if (!container || mode !== 'visual' || isLoading) return;

    // Non-passive listener ONLY on drag handles so the scroll container stays on the compositor thread
    const onHandleTouchStart = (e: TouchEvent) => {
      if (isSavingRef.current || dragIndexRef.current !== null || e.touches.length !== 1) return;
      const handleEl = e.currentTarget as HTMLElement | null;
      const rowEl = handleEl?.closest<HTMLElement>('[data-order-row]');
      if (!rowEl) return;
      const index = Number(rowEl.getAttribute('data-order-row'));
      if (!Number.isInteger(index) || index < 0) return;
      if (e.cancelable) e.preventDefault();
      beginDragRef.current(index, e.touches[0].clientY, true);
    };

    const handles = Array.from(container.querySelectorAll<HTMLElement>('[data-drag-handle="true"]'));
    for (const handle of handles) {
      handle.addEventListener('touchstart', onHandleTouchStart, { passive: false });
    }

    // Passive listener on scroll container for long-press row reorder (never blocks native scroll)
    const onContainerTouchStart = (e: TouchEvent) => {
      if (isSavingRef.current || dragIndexRef.current !== null || e.touches.length !== 1) return;
      const target = e.target as HTMLElement | null;
      if (!target || target.closest('button, input, textarea, a, [data-drag-handle="true"]')) return;
      const rowEl = target.closest<HTMLElement>('[data-order-row]');
      if (!rowEl) return;
      const index = Number(rowEl.getAttribute('data-order-row'));
      if (!Number.isInteger(index) || index < 0) return;

      const touch = e.touches[0];
      const startX = touch.clientX;
      const startY = touch.clientY;
      let latestY = startY;

      touchHoldCleanupRef.current?.();
      let cancelled = false;
      const cancelHold = () => {
        if (cancelled) return;
        cancelled = true;
        window.clearTimeout(timer);
        window.removeEventListener('touchmove', onPreMove);
        window.removeEventListener('touchend', cancelHold);
        window.removeEventListener('touchcancel', cancelHold);
        touchHoldCleanupRef.current = null;
      };
      const onPreMove = (ev: TouchEvent) => {
        if (ev.touches.length !== 1) {
          cancelHold();
          return;
        }
        const pt = ev.touches[0];
        latestY = pt.clientY;
        if (Math.abs(pt.clientX - startX) > 8 || Math.abs(pt.clientY - startY) > 8) {
          cancelHold();
        }
      };
      const timer = window.setTimeout(() => {
        window.removeEventListener('touchmove', onPreMove);
        window.removeEventListener('touchend', cancelHold);
        window.removeEventListener('touchcancel', cancelHold);
        touchHoldCleanupRef.current = null;
        if (cancelled) return;
        try {
          navigator.vibrate?.(15);
        } catch {
          // ignore
        }
        beginDragRef.current(index, latestY, true);
      }, 220);

      touchHoldCleanupRef.current = cancelHold;
      window.addEventListener('touchmove', onPreMove, { passive: true });
      window.addEventListener('touchend', cancelHold);
      window.addEventListener('touchcancel', cancelHold);
    };

    container.addEventListener('touchstart', onContainerTouchStart, { passive: true });
    return () => {
      for (const handle of handles) {
        handle.removeEventListener('touchstart', onHandleTouchStart);
      }
      container.removeEventListener('touchstart', onContainerTouchStart);
      touchHoldCleanupRef.current?.();
    };
  }, [mode, isLoading, rows.length]);

  const commitPositionInput = (fromIndex: number) => {
    const num = parseInt(editingPosValue, 10);
    setEditingPosIdx(null);
    if (Number.isNaN(num)) return;
    const clamped = Math.max(1, Math.min(rows.length, num));
    moveRow(fromIndex, clamped - 1);
  };

  const handleSortAZ = () => {
    setEditingPosIdx(null);
    setRows((prev) => {
      const sorted = [...prev].sort((a, b) =>
        a.title.trim().localeCompare(b.title.trim(), undefined, { numeric: true, sensitivity: 'base' })
      );
      const alreadyAZ = prev.every((row, idx) => row.fileKey === sorted[idx]?.fileKey);
      return alreadyAZ ? sorted.reverse() : sorted;
    });
  };

  const handleReverse = () => {
    setRows((prev) => [...prev].reverse());
  };

  const handleSwitchMode = (nextMode: 'visual' | 'json') => {
    if (nextMode === mode) return;
    setError(null);
    if (nextMode === 'json') {
      setJsonDraft(serializeRowsToJson(rows));
      setMode('json');
    } else {
      const parsed = parseOrderMap(jsonDraft);
      if (!parsed) {
        setError(t.library.editOrderJsonInvalid);
        return;
      }
      setRows(buildRowsFromOrderMap(folderItems, parsed));
      setMode('visual');
    }
  };

  const handleSave = async () => {
    if (isSaving || isLoading) return;
    let payload: string;
    if (mode === 'visual') {
      payload = serializeRowsToJson(rows);
    } else {
      const parsed = parseOrderMap(jsonDraft);
      if (!parsed) {
        setError(t.library.editOrderJsonInvalid);
        return;
      }
      payload = serializeOrderMapToJson(parsed);
    }

    setIsSaving(true);
    setError(null);
    try {
      await PlatformService.savePlaylistOrderJson(folderPath, payload);
      await onSaved();
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Error');
    } finally {
      setIsSaving(false);
    }
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      data-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      onTouchStart={(e) => e.stopPropagation()}
      onMouseDown={(e) => {
        backdropMouseDownRef.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (!isSaving && backdropMouseDownRef.current && e.target === e.currentTarget) {
          onClose();
        }
        backdropMouseDownRef.current = false;
      }}
    >
      <div
        aria-hidden="true"
        className="fixed inset-0 bg-black/70 backdrop-blur-sm pointer-events-none"
      />
      <div
        className="relative z-10 isolate [transform:translateZ(0)] [backface-visibility:hidden] ws-panel w-full max-w-2xl max-h-[85vh] flex flex-col border border-white/[0.1] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-white/[0.08] flex items-start justify-between gap-3 flex-shrink-0">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold flex items-center gap-2">
              <ListOrdered className="w-4 h-4 text-rose-400 flex-shrink-0" />
              <span className="truncate">{t.library.editOrderJsonTitle}</span>
              <span className="text-xs font-normal text-slate-400 truncate">
                — {folderLabel} ({rows.length})
              </span>
            </h3>
            <p className="text-xs text-slate-400 mt-1">{t.library.editOrderJsonHint}</p>
          </div>
          <div className="flex items-center gap-2 flex-shrink-0">
            <button
              type="button"
              disabled={isLoading || isSaving}
              onClick={() => handleSwitchMode(mode === 'visual' ? 'json' : 'visual')}
              className="px-2.5 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-[11px] font-medium text-slate-200 flex items-center gap-1.5 transition-colors disabled:opacity-40"
            >
              {mode === 'visual' ? (
                <>
                  <FileJson className="w-3.5 h-3.5 text-rose-400" />
                  <span>{t.library.editOrderJsonTab}</span>
                </>
              ) : (
                <>
                  <ListOrdered className="w-3.5 h-3.5 text-rose-400" />
                  <span>{t.library.editOrderVisualTab}</span>
                </>
              )}
            </button>
            <button
              type="button"
              disabled={isSaving}
              onClick={onClose}
              className="p-1.5 rounded-[7px] text-slate-400 hover:text-white hover:bg-white/[0.08] transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        {mode === 'visual' ? (
          <div className="flex-1 min-h-0 flex flex-col">
            <div className="px-4 py-2 border-b border-white/[0.06] bg-white/[0.02] flex items-center justify-between gap-2 flex-shrink-0">
              <span className="text-[11px] text-slate-400">{t.library.editOrderDragHint}</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={isLoading || isSaving || rows.length < 2}
                  onClick={handleSortAZ}
                  className="px-2.5 py-1 rounded-[7px] bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-[11px] font-medium text-slate-300 transition-colors disabled:opacity-40"
                >
                  {t.library.editOrderSortAZ}
                </button>
                <button
                  type="button"
                  disabled={isLoading || isSaving || rows.length < 2}
                  onClick={handleReverse}
                  className="px-2.5 py-1 rounded-[7px] bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-[11px] font-medium text-slate-300 flex items-center gap-1 transition-colors disabled:opacity-40"
                >
                  <ArrowUpDown className="w-3 h-3" />
                  <span>{t.library.editOrderReverse}</span>
                </button>
              </div>
            </div>

            <div ref={listRef} className="flex-1 overflow-y-auto p-3 space-y-1">
              {isLoading ? (
                <div className="py-12 text-center text-xs text-slate-400">...</div>
              ) : (
                rows.map((row, index) => {
                  const isDragging = dragIndex === index;
                  return (
                    <div
                      key={row.fileKey}
                      data-order-row={index}
                      onPointerDown={(e) => handleRowPointerDown(e, index)}
                      onContextMenu={(e) => e.preventDefault()}
                      className={`group flex items-center gap-2.5 px-2.5 py-2 rounded-xl border transition-colors select-none cursor-grab active:cursor-grabbing ${
                        isDragging
                          ? 'bg-rose-500/20 border-rose-500/70 shadow-lg ring-1 ring-rose-500/40'
                          : 'bg-white/[0.025] hover:bg-white/[0.05] border-white/[0.06]'
                      }`}
                    >
                      <span data-drag-handle="true" className="p-1 -ml-1 touch-none flex-shrink-0">
                        <GripVertical className="w-4 h-4 text-slate-500 group-hover:text-slate-300" />
                      </span>

                      {editingPosIdx === index ? (
                        <input
                          type="number"
                          min={1}
                          max={rows.length}
                          autoFocus
                          value={editingPosValue}
                          onChange={(e) => setEditingPosValue(e.target.value)}
                          onBlur={() => commitPositionInput(index)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitPositionInput(index);
                            if (e.key === 'Escape') {
                              e.stopPropagation();
                              setEditingPosIdx(null);
                            }
                          }}
                          className="w-10 px-1 py-0.5 rounded bg-[var(--bg-card-subtle)] border border-rose-500/60 text-center text-xs font-mono text-[var(--text-primary)] focus:outline-none flex-shrink-0"
                        />
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingPosIdx(index);
                            setEditingPosValue(String(index + 1));
                          }}
                          title="Click to edit position"
                          className="w-8 h-6 rounded-md bg-white/[0.05] hover:bg-white/[0.12] text-[11px] font-mono text-slate-300 flex items-center justify-center flex-shrink-0 transition-colors"
                        >
                          {index + 1}
                        </button>
                      )}

                      <div className="w-8 h-8 rounded-lg overflow-hidden bg-white/[0.05] flex items-center justify-center flex-shrink-0">
                        {row.thumbnail ? (
                          <img
                            src={row.thumbnail}
                            alt=""
                            loading="lazy"
                            decoding="async"
                            className="w-full h-full object-cover"
                            draggable={false}
                          />
                        ) : row.format === 'video' ? (
                          <Film className="w-3.5 h-3.5 text-slate-400" />
                        ) : (
                          <Music className="w-3.5 h-3.5 text-slate-400" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-medium text-[var(--text-primary)] truncate">{row.title}</p>
                        <p className="text-[11px] text-[var(--text-secondary)] truncate">
                          {row.channel || row.fileName}
                        </p>
                      </div>

                      <div className="flex items-center gap-1 flex-shrink-0">
                        <button
                          type="button"
                          disabled={index === 0 || isSaving}
                          onClick={() => moveRow(index, index - 1)}
                          title={t.library.editOrderMoveUp}
                          className="p-1.5 rounded-[7px] bg-white/[0.04] hover:bg-white/[0.1] text-slate-300 disabled:opacity-25 disabled:pointer-events-none transition-colors"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={index === rows.length - 1 || isSaving}
                          onClick={() => moveRow(index, index + 1)}
                          title={t.library.editOrderMoveDown}
                          className="p-1.5 rounded-[7px] bg-white/[0.04] hover:bg-white/[0.1] text-slate-300 disabled:opacity-25 disabled:pointer-events-none transition-colors"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        ) : (
          <div className="flex-1 min-h-0 p-4 flex flex-col">
            <textarea
              value={jsonDraft}
              onChange={(e) => {
                setJsonDraft(e.target.value);
                if (error) setError(null);
              }}
              disabled={isLoading || isSaving}
              spellCheck={false}
              rows={14}
              className="w-full flex-1 min-h-[260px] rounded-xl bg-[var(--bg-card-subtle)] border border-[var(--border-subtle)] focus:border-rose-500/60 focus:outline-none p-3 text-xs font-mono text-[var(--text-primary)] resize-y"
            />
          </div>
        )}

        {/* Footer */}
        <div className="p-4 border-t border-white/[0.08] flex items-center justify-between gap-3 flex-shrink-0">
          <div className="min-w-0 flex-1">
            {error && <p className="text-xs text-rose-400 break-words">{error}</p>}
          </div>
          <div className="flex items-center gap-2 flex-shrink-0">
            <button
              type="button"
              disabled={isSaving}
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-[7px] bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-xs font-medium transition-colors disabled:opacity-40"
            >
              {t.library.editOrderJsonCancel}
            </button>
            <button
              type="button"
              disabled={isLoading || isSaving}
              onClick={handleSave}
              className="px-3.5 py-1.5 rounded-[7px] bg-rose-500 hover:bg-rose-600 text-white text-xs font-semibold transition-colors disabled:opacity-40"
            >
              {t.library.editOrderJsonSave}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
