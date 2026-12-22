import React from 'react';
import { Gauge, Menu } from 'lucide-react';
import { ActiveTab } from '../shared/types';
import { useLanguage } from '../app/providers/LanguageContext';

interface MobileHeaderProps {
  currentTab: ActiveTab;
  globalSpeed: string;
  onOpenDrawer: () => void;
}

export const MobileHeader: React.FC<MobileHeaderProps> = ({
  currentTab,
  globalSpeed,
  onOpenDrawer,
}) => {
  const { t } = useLanguage();

  const titleByTab: Record<ActiveTab, string> = {
    analyzer: t.sidebar.download,
    queue: t.sidebar.queue,
    library: t.sidebar.library,
    settings: t.sidebar.settings,
    about: t.sidebar.about,
  };

  return (
    <header
      className="flex-shrink-0 flex items-center justify-between px-4 pb-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)]"
      style={{ paddingTop: 'calc(var(--safe-top) + 10px)' }}
    >
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenDrawer}
          aria-label={t.sidebar.menu}
          className="w-11 h-11 -ml-2 flex items-center justify-center rounded-xl text-[var(--text-primary)] active:scale-95 active:bg-white/[0.08] transition-transform"
        >
          <Menu className="w-5 h-5" />
        </button>
        <div className="flex items-center gap-2 min-w-0">
          <img
            src="/logo.png"
            alt="Down-Play"
            className="w-6 h-6 rounded-lg object-contain flex-shrink-0"
          />
          <h1 className="text-base font-bold tracking-tight truncate">
            {titleByTab[currentTab]}
          </h1>
        </div>
      </div>

      <div className="speed-pill flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-mono shadow-sm flex-shrink-0">
        <Gauge className="w-3.5 h-3.5" />
        <span className="font-medium tracking-tight">{globalSpeed}</span>
      </div>
    </header>
  );
};
