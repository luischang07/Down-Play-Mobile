import React from 'react';
import { motion } from 'motion/react';
import {
  SlidersHorizontal,
  ListFilter,
  Library,
  Settings,
  Info,
} from 'lucide-react';
import { ActiveTab } from '../shared/types';
import { useLanguage } from '../app/providers/LanguageContext';
import { APP_VERSION } from '../shared/lib/appVersion';

interface PushDrawerProps {
  isOpen: boolean;
  drawerWidth: number;
  currentTab: ActiveTab;
  queueCount: number;
  engineStatus?: {
    ytDlpVersion: string | null;
    ffmpegReady: boolean;
  };
  onSelectTab: (tab: ActiveTab) => void;
  onClose: () => void;
}

const ITEM_SPRING = { type: 'spring' as const, stiffness: 380, damping: 32 };

export const PushDrawer: React.FC<PushDrawerProps> = ({
  isOpen,
  drawerWidth,
  currentTab,
  queueCount,
  engineStatus,
  onSelectTab,
  onClose,
}) => {
  const { t } = useLanguage();

  const navItems: {
    key: string;
    label: string;
    icon: React.ReactNode;
    active: boolean;
    badge?: number;
    onClick: () => void;
  }[] = [
    {
      key: 'analyzer',
      label: t.sidebar.download,
      icon: <SlidersHorizontal className="w-5 h-5" />,
      active: currentTab === 'analyzer',
      onClick: () => {
        onSelectTab('analyzer');
        onClose();
      },
    },
    {
      key: 'queue',
      label: t.sidebar.queue,
      icon: <ListFilter className="w-5 h-5" />,
      active: currentTab === 'queue',
      badge: queueCount > 0 ? queueCount : undefined,
      onClick: () => {
        onSelectTab('queue');
        onClose();
      },
    },
    {
      key: 'library',
      label: t.sidebar.library,
      icon: <Library className="w-5 h-5" />,
      active: currentTab === 'library',
      onClick: () => {
        onSelectTab('library');
        onClose();
      },
    },
    {
      key: 'settings',
      label: t.sidebar.settings,
      icon: <Settings className="w-5 h-5" />,
      active: currentTab === 'settings',
      onClick: () => {
        onSelectTab('settings');
        onClose();
      },
    },
    {
      key: 'about',
      label: t.sidebar.about,
      icon: <Info className="w-5 h-5" />,
      active: currentTab === 'about',
      onClick: () => {
        onSelectTab('about');
        onClose();
      },
    },
  ];

  return (
    <aside
      aria-hidden={!isOpen}
      className={`fixed inset-y-0 left-0 z-0 flex flex-col justify-between px-5 bg-[var(--bg-sidebar)] select-none ${
        isOpen ? 'pointer-events-auto' : 'pointer-events-none'
      }`}
      style={{
        width: `${drawerWidth}px`,
        transform: 'translateZ(0)',
        paddingTop: 'calc(var(--safe-top) + 24px)',
        paddingBottom: 'calc(var(--safe-bottom) + 24px)',
      }}
    >
      <div>
        <motion.div
          initial={false}
          animate={{ opacity: isOpen ? 1 : 0, x: isOpen ? 0 : -14 }}
          transition={{ ...ITEM_SPRING, delay: isOpen ? 0.04 : 0 }}
          className="flex items-center gap-3 mb-8 px-1"
        >
          <img
            src="/logo.png"
            alt="Down-Play"
            className="w-11 h-11 rounded-2xl object-contain shadow-lg"
          />
          <div>
            <div className="text-lg font-bold tracking-tight text-[var(--text-primary)]">
              Down-Play
            </div>
            <div className="text-[11px] font-mono uppercase tracking-wider text-[var(--text-secondary)]">
              v{APP_VERSION}
            </div>
          </div>
        </motion.div>

        <nav className="space-y-1">
          {navItems.map((item, idx) => (
            <motion.button
              key={item.key}
              type="button"
              initial={false}
              animate={{ opacity: isOpen ? 1 : 0, x: isOpen ? 0 : -16 }}
              transition={{
                ...ITEM_SPRING,
                delay: isOpen ? 0.06 + idx * 0.038 : 0,
              }}
              onClick={item.onClick}
              className={`w-full min-h-[48px] flex items-center justify-between px-3 py-2.5 rounded-xl text-[15px] font-medium transition-colors active:scale-[0.98] ${
                item.active
                  ? 'text-rose-400 bg-rose-500/10'
                  : 'text-[var(--text-secondary)] active:bg-white/[0.06]'
              }`}
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <span className={item.active ? 'text-rose-400' : ''}>{item.icon}</span>
                <span className="truncate">{item.label}</span>
              </div>
              {item.badge !== undefined && (
                <span className="text-xs px-2 py-0.5 rounded-full font-semibold bg-rose-500/20 text-rose-300">
                  {item.badge}
                </span>
              )}
            </motion.button>
          ))}
        </nav>
      </div>

      {/* Engine Status Card */}
      <motion.div
        initial={false}
        animate={{ opacity: isOpen ? 1 : 0, y: isOpen ? 0 : 10 }}
        transition={{ ...ITEM_SPRING, delay: isOpen ? 0.28 : 0 }}
        className="ws-panel p-3.5 rounded-2xl space-y-2 border border-[var(--border-subtle)] bg-[var(--bg-card)]"
      >
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium text-[var(--text-secondary)]">
            {t.sidebar.engineTitle}
          </span>
          <span
            className={`flex items-center gap-1.5 font-semibold text-[11px] ${
              engineStatus && !engineStatus.ytDlpVersion && !engineStatus.ffmpegReady
                ? 'text-amber-400'
                : 'text-emerald-400'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full animate-pulse ${
                engineStatus && !engineStatus.ytDlpVersion && !engineStatus.ffmpegReady
                  ? 'bg-amber-400'
                  : 'bg-emerald-400'
              }`}
            />
            {t.sidebar.engineReady}
          </span>
        </div>

        <div className="flex items-center justify-between p-2 rounded-xl bg-black/25 border border-[var(--border-subtle)] text-xs">
          <span className="font-semibold text-[var(--text-primary)] truncate">
            {t.sidebar.engineName}
          </span>
          <span className="text-[11px] font-mono text-[var(--text-secondary)] ml-2">
            {engineStatus?.ytDlpVersion || 'yt-dlp'}
          </span>
        </div>

        <div className="pt-1 border-t border-[var(--border-subtle)] flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
          <span>{t.sidebar.engineQuality}</span>
          <span
            className={`px-2 py-0.5 rounded-md bg-white/[0.06] ${
              engineStatus && !engineStatus.ffmpegReady ? 'text-amber-400' : 'text-emerald-400'
            }`}
          >
            {engineStatus && !engineStatus.ffmpegReady
              ? t.sidebar.ffmpegMissing
              : t.sidebar.ffmpegReady}
          </span>
        </div>
      </motion.div>
    </aside>
  );
};
