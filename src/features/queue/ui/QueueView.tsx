import React, { memo, useCallback, useMemo, useRef, useState } from 'react';
import { DownloadTask } from '../../../shared/types';
import { computeQueueMetrics } from '../domain/downloadEma';
import { useLanguage } from '../../../app/providers/LanguageContext';
import { localizeAppError } from '../../../shared/lib/errorMessages';
import { TitleTooltip } from '../../../shared/ui/TitleTooltip';
import { SegmentedPills } from '../../../shared/ui/SegmentedPills';
import {
  Zap,
  Clock,
  Download,
  CheckCircle2,
  AlertCircle,
  Trash2,
  FolderOpen,
  Play,
  Pause,
  Plus,
  X,
  RotateCw,
  ChevronsUp,
  ChevronUp,
  ChevronDown
} from 'lucide-react';

interface QueueViewProps {
  tasks: DownloadTask[];
  filterQuery?: string;
  queueSpeed?: string;
  queueEta?: string;
  maxConcurrentDownloads?: number;
  onClearCompleted: () => void;
  onClearCancelled?: () => void;
  onCancelTask: (taskId: string) => void;
  onPauseTask?: (taskId: string) => void;
  onResumeTask?: (taskId: string) => void;
  onCancelAllTasks?: () => void;
  onPauseAllTasks?: () => void;
  onResumeAllTasks?: () => void;
  onRetryTask: (taskId: string) => void;
  onRemoveTask: (taskId: string) => void;
  onMoveTaskToTop: (taskId: string) => void;
  onMoveTaskUp: (taskId: string) => void;
  onMoveTaskDown: (taskId: string) => void;
  onOpenLocation: (filePath?: string) => void;
  onPlayMedia: (task: DownloadTask, playlist?: DownloadTask[]) => void;
  onGoToAnalyzer?: () => void;
}

interface QueueTaskRowProps {
  task: DownloadTask;
  isFirstPending: boolean;
  isLastPending: boolean;
  canReorderPending: boolean;
  onMoveTaskToTop: (taskId: string) => void;
  onMoveTaskUp: (taskId: string) => void;
  onMoveTaskDown: (taskId: string) => void;
  onPauseTask?: (taskId: string) => void;
  onResumeTask?: (taskId: string) => void;
  onCancelTask: (taskId: string) => void;
  onRetryTask: (taskId: string) => void;
  onRemoveTask: (taskId: string) => void;
  onOpenLocation: (filePath?: string) => void;
  onPlayCompletedTask: (task: DownloadTask) => void;
}

const QueueTaskRow = memo<QueueTaskRowProps>(({
  task,
  isFirstPending,
  isLastPending,
  canReorderPending,
  onMoveTaskToTop,
  onMoveTaskUp,
  onMoveTaskDown,
  onPauseTask,
  onResumeTask,
  onCancelTask,
  onRetryTask,
  onRemoveTask,
  onOpenLocation,
  onPlayCompletedTask,
}) => {
  const { language, t } = useLanguage();
  return (
    <div className="ws-panel p-3.5 flex flex-col sm:flex-row sm:items-center gap-4">
      <div className="flex items-center gap-3.5 flex-1 min-w-0">
        {task.thumbnail ? (
          <img
            src={task.thumbnail}
            alt={task.title}
            loading="lazy"
            decoding="async"
            className="w-20 h-12 rounded-[7px] object-cover bg-black/40 flex-shrink-0"
          />
        ) : (
          <div className="w-20 h-12 rounded-[7px] bg-black/40 border border-white/[0.06] flex items-center justify-center flex-shrink-0">
            <Download className="w-4 h-4 text-rose-400/70" />
          </div>
        )}
        <div className="min-w-0 flex-1 space-y-1">
          <TitleTooltip
            as="div"
            text={task.title}
            className="text-sm font-semibold truncate"
          />
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
            <span className="uppercase font-medium text-slate-300">
              {task.format === 'audio'
                ? t.queue.audioMp3
                : `${t.queue.videoPrefix} ${task.qualityLabel || (task.quality === 'best' ? t.analyzer.qualityBest : `${task.quality}p`)}`}
            </span>
            {task.status === 'downloading' && (
              <>
                <span>•</span>
                {task.stage === 'merging' ? (
                  <span className="text-amber-400 font-medium">{t.queue.mergingStatus}</span>
                ) : (
                  <>
                    <span className="text-sky-400 font-mono">{task.speed || t.common.downloading}</span>
                    {task.eta && (
                      <>
                        <span>•</span>
                        <span className="font-mono">{t.queue.remainingPrefix(task.eta)}</span>
                      </>
                    )}
                  </>
                )}
              </>
            )}
            {task.status === 'pending' && <span>• {t.queue.waiting}</span>}
            {task.status === 'paused' && (
              <span className="text-amber-400 font-medium">• {t.queue.pausedStatus}</span>
            )}
            {task.status === 'completed' && (
              <span className="text-emerald-400 font-medium">• {t.queue.completed}</span>
            )}
            {task.status === 'cancelled' && (
              <span className="text-slate-400 font-medium">• {t.queue.cancelledStatus}</span>
            )}
            {task.status === 'error' && (
              <span className="text-rose-400 flex items-center gap-1 truncate">
                <AlertCircle className="w-3 h-3 flex-shrink-0" />
                <TitleTooltip
                  as="span"
                  text={task.error ? localizeAppError(task.error, language) : t.queue.downloadErrorFallback}
                  className="truncate"
                />
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Progreso o acciones */}
      <div className="flex items-center gap-2 sm:w-80 justify-end flex-shrink-0">
        {(task.status === 'downloading' || task.status === 'pending' || task.status === 'paused') && (
          <>
            <div className="flex-1 min-w-0 space-y-1">
              <div className="flex justify-between text-[11px] font-mono text-slate-300">
                <span>
                  {task.status === 'paused'
                    ? t.queue.pausedStatus
                    : task.status === 'pending'
                      ? t.queue.queuedStatus
                      : task.stage === 'merging'
                        ? t.queue.mergingStatus
                        : t.queue.downloadingStatus}
                </span>
                <span>{Math.round(task.progress)}%</span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-white/[0.08] overflow-hidden">
                <div
                  className={`h-full transition-all duration-300 ${
                    task.status === 'paused' ? 'bg-amber-400' : 'bg-rose-500'
                  }`}
                  style={{ width: `${Math.min(100, Math.max(0, task.progress))}%` }}
                />
              </div>
            </div>
            {task.status === 'pending' && canReorderPending && (
              <div className="flex items-center gap-1 flex-shrink-0">
                <button
                  type="button"
                  disabled={isFirstPending}
                  onClick={() => onMoveTaskToTop(task.id)}
                  title={t.queue.moveToTopTitle}
                  aria-label={t.queue.moveToTopTitle}
                  className="p-1.5 rounded-[7px] bg-white/[0.05] hover:bg-white/[0.12] border border-white/[0.08] text-slate-300 hover:text-white disabled:opacity-30 disabled:pointer-events-none transition-colors"
                >
                  <ChevronsUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={isFirstPending}
                  onClick={() => onMoveTaskUp(task.id)}
                  title={t.queue.moveUpTitle}
                  aria-label={t.queue.moveUpTitle}
                  className="p-1.5 rounded-[7px] bg-white/[0.05] hover:bg-white/[0.12] border border-white/[0.08] text-slate-300 hover:text-white disabled:opacity-30 disabled:pointer-events-none transition-colors"
                >
                  <ChevronUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={isLastPending}
                  onClick={() => onMoveTaskDown(task.id)}
                  title={t.queue.moveDownTitle}
                  aria-label={t.queue.moveDownTitle}
                  className="p-1.5 rounded-[7px] bg-white/[0.05] hover:bg-white/[0.12] border border-white/[0.08] text-slate-300 hover:text-white disabled:opacity-30 disabled:pointer-events-none transition-colors"
                >
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
            {onPauseTask && (task.status === 'pending' || (task.status === 'downloading' && task.stage !== 'merging')) && (
              <button
                type="button"
                onClick={() => onPauseTask(task.id)}
                title={t.queue.pauseTitle}
                aria-label={t.queue.pauseTitle}
                className="p-2 rounded-[7px] bg-white/[0.05] hover:bg-amber-500/20 border border-white/[0.08] hover:border-amber-500/40 text-slate-300 hover:text-amber-300 transition-colors flex-shrink-0"
              >
                <Pause className="w-3.5 h-3.5" />
              </button>
            )}
            {onResumeTask && task.status === 'paused' && (
              <button
                type="button"
                onClick={() => onResumeTask(task.id)}
                title={t.queue.resumeTitle}
                aria-label={t.queue.resumeTitle}
                className="p-2 rounded-[7px] bg-amber-500/15 hover:bg-emerald-500/20 border border-amber-500/30 hover:border-emerald-500/40 text-amber-300 hover:text-emerald-300 transition-colors flex-shrink-0"
              >
                <Play className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => onCancelTask(task.id)}
              title={t.queue.cancelTitle}
              className="p-2 rounded-[7px] bg-white/[0.05] hover:bg-rose-500/20 border border-white/[0.08] hover:border-rose-500/40 text-slate-300 hover:text-rose-300 transition-colors flex-shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </>
        )}

        {(task.status === 'error' || task.status === 'cancelled') && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onRetryTask(task.id)}
              title={t.queue.retryTitle}
              className="px-3 py-1.5 rounded-[7px] bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-slate-200 text-xs font-medium flex items-center gap-1.5 transition-colors"
            >
              <RotateCw className="w-3.5 h-3.5 text-rose-400" />
              <span>{t.queue.retryTitle}</span>
            </button>
            <button
              type="button"
              onClick={() => onRemoveTask(task.id)}
              title={t.queue.removeTitle}
              className="p-2 rounded-[7px] bg-white/[0.05] hover:bg-rose-500/20 border border-white/[0.08] hover:border-rose-500/40 text-slate-300 hover:text-rose-300 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {task.status === 'completed' && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onPlayCompletedTask(task)}
              className="px-3 py-1.5 rounded-[7px] bg-rose-500 hover:bg-rose-600 text-white text-xs font-medium flex items-center gap-1.5 transition-colors"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{t.common.play}</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenLocation(task.filePath)}
              title={t.common.openFolder}
              className="p-2 rounded-[7px] bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-slate-300 transition-colors"
            >
              <FolderOpen className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onRemoveTask(task.id)}
              title={t.queue.removeTitle}
              className="p-2 rounded-[7px] bg-white/[0.05] hover:bg-rose-500/20 border border-white/[0.08] hover:border-rose-500/40 text-slate-300 hover:text-rose-300 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
});
QueueTaskRow.displayName = 'QueueTaskRow';

export const QueueView: React.FC<QueueViewProps> = ({
  tasks,
  filterQuery = '',
  queueSpeed,
  queueEta,
  maxConcurrentDownloads = 5,
  onClearCompleted,
  onClearCancelled,
  onCancelTask,
  onPauseTask,
  onResumeTask,
  onCancelAllTasks,
  onPauseAllTasks,
  onResumeAllTasks,
  onRetryTask,
  onRemoveTask,
  onMoveTaskToTop,
  onMoveTaskUp,
  onMoveTaskDown,
  onOpenLocation,
  onPlayMedia,
  onGoToAnalyzer
}) => {
  const { t } = useLanguage();
  const [filter, setFilter] = useState<'all' | 'active' | 'pending' | 'completed' | 'error'>('all');
  const [cardsExpanded, setCardsExpanded] = useState(false);
  const rootRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    const scrollParent = rootRef.current?.closest('.mobile-scroll');
    if (!scrollParent) return;
    const onScroll = () => {
      setCardsExpanded(scrollParent.scrollTop > 24);
    };
    scrollParent.addEventListener('scroll', onScroll, { passive: true });
    return () => scrollParent.removeEventListener('scroll', onScroll);
  }, []);

  const {
    activeTasks,
    completedTasks,
    countActive,
    countPending,
    countCompleted,
    countCancelled,
    countPaused,
    countPausable,
    countCancellable,
    countError,
    filteredTasks,
    pendingIds,
    firstPendingId,
    lastPendingId,
  } = useMemo(() => {
    const active: DownloadTask[] = [];
    const completed: DownloadTask[] = [];
    const filtered: DownloadTask[] = [];
    const pending: string[] = [];
    let cPending = 0;
    let cCancelled = 0;
    let cPaused = 0;
    let cPausable = 0;
    let cCancellable = 0;
    let cError = 0;

    const q = filterQuery.trim().toLowerCase();
    for (const task of tasks) {
      const s = task.status;
      const matchesSearch =
        !q ||
        task.title.toLowerCase().includes(q) ||
        task.url.toLowerCase().includes(q);
      if (s === 'downloading') {
        active.push(task);
        cCancellable++;
        if (task.stage !== 'merging') cPausable++;
      } else if (s === 'pending') {
        cPending++;
        cPausable++;
        cCancellable++;
        pending.push(task.id);
      } else if (s === 'paused') {
        cPending++;
        cPaused++;
        cCancellable++;
      } else if (s === 'completed') {
        completed.push(task);
      } else if (s === 'cancelled') {
        cCancelled++;
        cError++;
      } else if (s === 'error') {
        cError++;
      }

      if (
        matchesSearch &&
        (filter === 'all' ||
        (filter === 'active' && s === 'downloading') ||
        (filter === 'pending' && (s === 'pending' || s === 'paused')) ||
        (filter === 'completed' && s === 'completed') ||
        (filter === 'error' && (s === 'error' || s === 'cancelled')))
      ) {
        filtered.push(task);
      }
    }

    return {
      activeTasks: active,
      completedTasks: completed,
      countActive: active.length,
      countPending: cPending,
      countCompleted: completed.length,
      countCancelled: cCancelled,
      countPaused: cPaused,
      countPausable: cPausable,
      countCancellable: cCancellable,
      countError: cError,
      filteredTasks: filtered,
      pendingIds: pending,
      firstPendingId: pending[0],
      lastPendingId: pending[pending.length - 1],
    };
  }, [tasks, filter, filterQuery]);

  const fallbackMetrics =
    !queueSpeed || !queueEta ? computeQueueMetrics(activeTasks, countPending) : null;
  const completedTasksRef = useRef<DownloadTask[]>(completedTasks);
  completedTasksRef.current = completedTasks;
  const handlePlayCompletedTask = useCallback(
    (task: DownloadTask) => {
      onPlayMedia(task, completedTasksRef.current);
    },
    [onPlayMedia]
  );
  const currentSpeed =
    queueSpeed ||
    fallbackMetrics?.formattedSpeed ||
    activeTasks.find((task) => task.speed)?.speed ||
    (countActive > 0 ? t.common.downloading : '0.0 MB/s');
  const currentEta =
    queueEta ||
    fallbackMetrics?.formattedEta ||
    activeTasks.find((task) => task.eta)?.eta ||
    (countActive > 0 ? t.common.calculating : '--:--');

  const filters: { id: typeof filter; label: string; count: number }[] = [
    { id: 'all', label: t.queue.filterAll, count: tasks.length },
    { id: 'active', label: t.queue.filterActive, count: countActive },
    { id: 'pending', label: t.queue.filterPending, count: countPending },
    { id: 'completed', label: t.queue.filterCompleted, count: countCompleted },
    { id: 'error', label: t.queue.filterError, count: countError }
  ];

  return (
    <div ref={rootRef} className="max-w-5xl mx-auto py-3 px-1 space-y-4 pb-20">
      {/* Resumen superior (compacto por defecto, grande al hacer scroll) */}
      <div
        onClick={() => setCardsExpanded((v) => !v)}
        className={`grid grid-cols-2 lg:grid-cols-4 transition-all duration-200 ${
          cardsExpanded ? 'gap-3' : 'gap-2'
        }`}
      >
        <div
          className={`ws-panel flex items-center justify-between gap-2 overflow-hidden transition-all duration-200 ${
            cardsExpanded ? 'p-3.5' : 'px-2.5 py-2'
          }`}
        >
          <div className="min-w-0 flex-1">
            <span className="text-[10px] font-medium text-slate-400 block truncate">
              {t.queue.speedLabel}
            </span>
            <div
              className={`font-bold font-mono truncate ${
                cardsExpanded ? 'text-base mt-0.5' : 'text-xs'
              }`}
            >
              {currentSpeed}
            </div>
          </div>
          <div
            className={`rounded-xl bg-sky-500/10 border border-sky-500/20 flex items-center justify-center text-sky-400 flex-shrink-0 ${
              cardsExpanded ? 'w-9 h-9' : 'w-7 h-7'
            }`}
          >
            <Zap className={cardsExpanded ? 'w-4 h-4' : 'w-3.5 h-3.5'} />
          </div>
        </div>

        <div
          className={`ws-panel flex items-center justify-between gap-2 overflow-hidden transition-all duration-200 ${
            cardsExpanded ? 'p-3.5' : 'px-2.5 py-2'
          }`}
        >
          <div className="min-w-0 flex-1">
            <span className="text-[10px] font-medium text-slate-400 block truncate">
              {t.queue.remainingTimeLabel}
            </span>
            <div
              className={`font-bold font-mono truncate ${
                cardsExpanded ? 'text-base mt-0.5' : 'text-xs'
              }`}
            >
              {currentEta}
            </div>
          </div>
          <div
            className={`rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400 flex-shrink-0 ${
              cardsExpanded ? 'w-9 h-9' : 'w-7 h-7'
            }`}
          >
            <Clock className={cardsExpanded ? 'w-4 h-4' : 'w-3.5 h-3.5'} />
          </div>
        </div>

        <div
          className={`ws-panel flex items-center justify-between gap-2 overflow-hidden transition-all duration-200 ${
            cardsExpanded ? 'p-3.5' : 'px-2.5 py-2'
          }`}
        >
          <div className="min-w-0 flex-1">
            <span className="text-[10px] font-medium text-slate-400 block truncate">
              {t.queue.inProgressLabel}
            </span>
            <div
              className={`font-bold font-mono truncate ${
                cardsExpanded ? 'text-base mt-0.5' : 'text-xs'
              }`}
            >
              {countActive}{' '}
              <span className="text-[11px] text-slate-400 font-normal">
                / {maxConcurrentDownloads <= 0 ? 15 : Math.min(15, maxConcurrentDownloads)}
              </span>
            </div>
          </div>
          <div
            className={`rounded-xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-center text-rose-400 flex-shrink-0 ${
              cardsExpanded ? 'w-9 h-9' : 'w-7 h-7'
            }`}
          >
            <Download className={cardsExpanded ? 'w-4 h-4' : 'w-3.5 h-3.5'} />
          </div>
        </div>

        <div
          className={`ws-panel flex items-center justify-between gap-2 overflow-hidden transition-all duration-200 ${
            cardsExpanded ? 'p-3.5' : 'px-2.5 py-2'
          }`}
        >
          <div className="min-w-0 flex-1">
            <span className="text-[10px] font-medium text-slate-400 block truncate">
              {t.queue.completedLabel}
            </span>
            <div
              className={`font-bold font-mono truncate ${
                cardsExpanded ? 'text-base mt-0.5' : 'text-xs'
              }`}
            >
              {countCompleted}
            </div>
          </div>
          <div
            className={`rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400 flex-shrink-0 ${
              cardsExpanded ? 'w-9 h-9' : 'w-7 h-7'
            }`}
          >
            <CheckCircle2 className={cardsExpanded ? 'w-4 h-4' : 'w-3.5 h-3.5'} />
          </div>
        </div>
      </div>

      {/* Filtros y acciones */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedPills
          value={filter}
          onChange={setFilter}
          wrap
          buttonClassName="px-3 py-1.5"
          options={filters.map((f) => ({
            value: f.id,
            label: f.label,
            badge: <span className="text-[10px] opacity-75">({f.count})</span>
          }))}
        />

        <div className="flex flex-wrap items-center gap-2">
          {onPauseAllTasks && countPausable > 0 && (
            <button
              type="button"
              onClick={onPauseAllTasks}
              className="px-3 py-1.5 rounded-lg bg-white/[0.04] hover:bg-amber-500/15 border border-white/[0.08] hover:border-amber-500/35 text-xs font-medium text-slate-300 hover:text-amber-300 flex items-center gap-1.5 transition-colors"
            >
              <Pause className="w-3.5 h-3.5 text-amber-400" />
              <span>{t.queue.pauseAll}</span>
            </button>
          )}
          {onResumeAllTasks && countPaused > 0 && (
            <button
              type="button"
              onClick={onResumeAllTasks}
              className="px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-emerald-500/15 border border-amber-500/30 hover:border-emerald-500/35 text-xs font-medium text-amber-200 hover:text-emerald-300 flex items-center gap-1.5 transition-colors"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{t.queue.resumeAll}</span>
            </button>
          )}
          {onCancelAllTasks && countCancellable > 0 && (
            <button
              type="button"
              onClick={onCancelAllTasks}
              className="px-3 py-1.5 rounded-lg bg-white/[0.04] hover:bg-rose-500/15 border border-white/[0.08] hover:border-rose-500/35 text-xs font-medium text-slate-300 hover:text-rose-300 flex items-center gap-1.5 transition-colors"
            >
              <X className="w-3.5 h-3.5 text-rose-400" />
              <span>{t.queue.cancelAll}</span>
            </button>
          )}
          {countCompleted > 0 && (
            <button
              type="button"
              onClick={onClearCompleted}
              className="px-3 py-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-xs font-medium text-slate-300 flex items-center gap-1.5 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5 text-rose-400" />
              <span>{t.queue.clearCompleted}</span>
            </button>
          )}
          {onClearCancelled && countCancelled > 0 && (
            <button
              type="button"
              onClick={onClearCancelled}
              className="px-3 py-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-xs font-medium text-slate-300 flex items-center gap-1.5 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5 text-slate-400" />
              <span>{t.queue.clearCancelled}</span>
            </button>
          )}
        </div>
      </div>

      {/* Lista de descargas */}
      {filteredTasks.length === 0 ? (
        <div className="ws-panel p-12 text-center space-y-3">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-white/[0.04] border border-white/[0.08] flex items-center justify-center">
            <Download className="w-5 h-5 text-slate-400" />
          </div>
          <p className="text-sm font-medium text-slate-300">{t.queue.emptyMessage}</p>
          {onGoToAnalyzer && (
            <button
              type="button"
              onClick={onGoToAnalyzer}
              className="btn-action-primary px-4 py-2 text-xs gap-1.5 mx-auto"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{t.queue.newDownload}</span>
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredTasks.map((task) => (
            <QueueTaskRow
              key={task.id}
              task={task}
              isFirstPending={task.id === firstPendingId}
              isLastPending={task.id === lastPendingId}
              canReorderPending={pendingIds.length > 1}
              onMoveTaskToTop={onMoveTaskToTop}
              onMoveTaskUp={onMoveTaskUp}
              onMoveTaskDown={onMoveTaskDown}
              onPauseTask={onPauseTask}
              onResumeTask={onResumeTask}
              onCancelTask={onCancelTask}
              onRetryTask={onRetryTask}
              onRemoveTask={onRemoveTask}
              onOpenLocation={onOpenLocation}
              onPlayCompletedTask={handlePlayCompletedTask}
            />
          ))}
        </div>
      )}
    </div>
  );
};
