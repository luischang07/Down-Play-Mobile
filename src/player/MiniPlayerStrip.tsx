import React from 'react';
import { Play, Pause, SkipBack, SkipForward, Music, X } from 'lucide-react';
import { DownloadTask } from '../shared/types';
import { useLanguage } from '../app/providers/LanguageContext';

interface MiniPlayerStripProps {
  task: DownloadTask;
  isPlaying: boolean;
  hasPrevious: boolean;
  hasNext: boolean;
  nextTitle?: string;
  prevTitle?: string;
  onTogglePlay: () => void;
  onPrevious: () => void;
  onNext: () => void;
  onExpand: () => void;
  onCloseWithUndo: () => void;
}

export const MiniPlayerStrip: React.FC<MiniPlayerStripProps> = React.memo(({
  task,
  isPlaying,
  hasPrevious,
  hasNext,
  onTogglePlay,
  onPrevious,
  onNext,
  onExpand,
  onCloseWithUndo,
}) => {
  const { t } = useLanguage();
  return (
    <div
      onClick={onExpand}
      className="relative flex items-center gap-2.5 px-2.5 py-2 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-subtle)] shadow-xl select-none"
    >
      {/* Thumbnail */}
      <div className="w-10 h-10 rounded-xl overflow-hidden bg-black/40 flex-shrink-0 flex items-center justify-center">
        {task.thumbnail ? (
          <img
            src={task.thumbnail}
            alt={task.title}
            className="w-full h-full object-cover"
          />
        ) : (
          <Music className="w-5 h-5 text-rose-400" />
        )}
      </div>

      {/* Title / Artist */}
      <div className="min-w-0 flex-1">
        <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
          {task.title}
        </div>
        <div className="text-[11px] text-[var(--text-secondary)] truncate">
          {task.channel || (task.format === 'audio' ? t.library.typeAudio : t.library.typeVideo)}
        </div>
      </div>

      {/* Steady Transport Controls */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex items-center gap-0.5 flex-shrink-0"
      >
        <button
          type="button"
          disabled={!hasPrevious}
          onClick={onPrevious}
          aria-label={t.common.previous}
          className="w-9 h-9 flex items-center justify-center rounded-xl text-[var(--text-primary)] disabled:opacity-30 active:scale-90 transition-transform"
        >
          <SkipBack className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={onTogglePlay}
          aria-label={isPlaying ? t.common.pause : t.common.play}
          style={{ color: '#ffffff' }}
          className="w-10 h-10 flex items-center justify-center rounded-xl bg-rose-500 text-white active:scale-90 transition-transform shadow-md shadow-rose-500/25"
        >
          {isPlaying ? (
            <Pause className="w-4 h-4" fill="currentColor" />
          ) : (
            <Play className="w-4 h-4 ml-0.5" fill="currentColor" />
          )}
        </button>

        <button
          type="button"
          disabled={!hasNext}
          onClick={onNext}
          aria-label={t.common.next}
          className="w-9 h-9 flex items-center justify-center rounded-xl text-[var(--text-primary)] disabled:opacity-30 active:scale-90 transition-transform"
        >
          <SkipForward className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={onCloseWithUndo}
          aria-label={t.player.closeTitle}
          className="w-8 h-8 flex items-center justify-center rounded-xl text-[var(--text-secondary)] active:scale-90 transition-transform"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
});
