import React, { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, m } from 'motion/react';
import { Settings, Subtitles, Gauge, ChevronLeft, ChevronRight, Check, PictureInPicture2 } from 'lucide-react';
import { useLanguage } from '../../../app/providers/LanguageContext';
import { SidecarSubtitle } from '../../../infrastructure/platform/platform';
import {
  SubtitleStyleConfig,
  DEFAULT_SUBTITLE_STYLE,
  SUB_COLOR_OPTIONS,
  SUB_FONT_FAMILY_OPTIONS,
  SUB_FONT_SIZE_OPTIONS,
  SUB_OPACITY_OPTIONS,
  SUB_FONT_OPACITY_OPTIONS,
  SUB_EDGE_OPTIONS,
  formatSubtitleLangLabel
} from '../domain/subtitleStyle';

export type SettingsMenuView =
  | null
  | 'main'
  | 'subtitles'
  | 'speed'
  | 'sub-options'
  | 'sub-opt:fontFamily'
  | 'sub-opt:fontColor'
  | 'sub-opt:fontSize'
  | 'sub-opt:bgColor'
  | 'sub-opt:bgOpacity'
  | 'sub-opt:windowColor'
  | 'sub-opt:windowOpacity'
  | 'sub-opt:edgeStyle'
  | 'sub-opt:fontOpacity';

interface PlayerSettingsMenuProps {
  settingsView: SettingsMenuView;
  setSettingsView: React.Dispatch<React.SetStateAction<SettingsMenuView>>;
  isAudio: boolean;
  availableSubs: SidecarSubtitle[];
  selectedSubLang: string;
  onSelectSubtitle: (lang: string) => void;
  playbackRate: number;
  speedOptions: readonly number[];
  onChangeSpeed: (rate: number) => void;
  videoResolution: string;
  subtitleStyle: SubtitleStyleConfig;
  onUpdateSubtitleStyle: (patch: Partial<SubtitleStyleConfig>) => void;
  onResetSubtitleStyle: () => void;
  onEnterPip?: () => void;
  buttonClassName?: string;
}

const EASE_OUT: [number, number, number, number] = [0.23, 1, 0.32, 1];

function settingsViewDepth(view: SettingsMenuView): number {
  if (!view || view === 'main') return 0;
  if (view === 'subtitles' || view === 'speed') return 1;
  if (view === 'sub-options') return 2;
  return 3;
}

export const PlayerSettingsMenu: React.FC<PlayerSettingsMenuProps> = React.memo(({
  settingsView,
  setSettingsView,
  isAudio,
  availableSubs,
  selectedSubLang,
  onSelectSubtitle,
  playbackRate,
  speedOptions,
  onChangeSpeed,
  videoResolution,
  subtitleStyle,
  onUpdateSubtitleStyle,
  onResetSubtitleStyle,
  onEnterPip,
  buttonClassName = ''
}) => {
  const { t, language } = useLanguage();
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const lastBackdropCloseOnBtnAtRef = useRef<number>(0);
  const prevDepthRef = useRef<number>(0);
  const currDepth = settingsViewDepth(settingsView);
  const slideDir = currDepth >= prevDepthRef.current ? 1 : -1;
  prevDepthRef.current = currDepth;
  const [anchorPos, setAnchorPos] = useState<{
    top?: number;
    bottom?: number;
    right: number;
    maxHeight: number;
    origin: 'top right' | 'bottom right';
  } | null>(null);

  useLayoutEffect(() => {
    if (settingsView === null) {
      return;
    }
    const updatePos = () => {
      const btn = buttonRef.current;
      if (!btn) return;
      const r = btn.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const spaceAbove = r.top - 12;
      const spaceBelow = vh - r.bottom - 12;
      const right = Math.max(8, vw - r.right);

      if (spaceBelow >= spaceAbove) {
        setAnchorPos({
          top: Math.round(r.bottom + 8),
          right: Math.round(right),
          maxHeight: Math.max(160, Math.min(Math.floor(spaceBelow - 8), Math.floor(vh * 0.56))),
          origin: 'top right',
        });
      } else {
        setAnchorPos({
          bottom: Math.round(vh - r.top + 8),
          right: Math.round(right),
          maxHeight: Math.max(160, Math.min(Math.floor(spaceAbove - 8), Math.floor(vh * 0.65))),
          origin: 'bottom right',
        });
      }
    };
    updatePos();
    window.addEventListener('resize', updatePos);
    window.addEventListener('scroll', updatePos, true);
    return () => {
      window.removeEventListener('resize', updatePos);
      window.removeEventListener('scroll', updatePos, true);
    };
  }, [settingsView]);

  return (
    <div className="relative">
      <button
        ref={buttonRef}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          if (performance.now() - lastBackdropCloseOnBtnAtRef.current < 350) return;
          setSettingsView((v) => (v === null ? 'main' : null));
        }}
        style={{ color: '#ffffff' }}
        className={`h-9 w-9 rounded-lg flex items-center justify-center transition-[background-color,color,border-color] duration-150 border ${
          settingsView !== null
            ? 'bg-rose-500/25 text-rose-300 border-rose-500/50'
            : 'bg-black/45 hover:bg-white/15 text-white border-white/15'
        } ${buttonClassName}`.trim()}
        title={t.player.settingsTitle}
        aria-label={t.player.settingsTitle}
      >
        <Settings className={`w-4 h-4 transition-transform duration-200 ${settingsView !== null ? 'rotate-45' : ''}`} />
      </button>

      {createPortal(
        <>
          {settingsView !== null && (
            <div
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                const btnRect = buttonRef.current?.getBoundingClientRect();
                if (
                  btnRect &&
                  e.clientX >= btnRect.left &&
                  e.clientX <= btnRect.right &&
                  e.clientY >= btnRect.top &&
                  e.clientY <= btnRect.bottom
                ) {
                  lastBackdropCloseOnBtnAtRef.current = performance.now();
                }
                setSettingsView(null);
              }}
              onClick={(e) => {
                e.stopPropagation();
                setSettingsView(null);
              }}
              className="fixed inset-0 z-[94]"
            />
          )}
          <AnimatePresence>
            {settingsView !== null && anchorPos && (
              <m.div
                key="player-settings-dropdown"
                initial={{
                  opacity: 0,
                  scale: 0.96,
                  y: anchorPos.origin === 'bottom right' ? 4 : -4,
                }}
                animate={{
                  opacity: 1,
                  scale: 1,
                  y: 0,
                  transition: { duration: 0.16, ease: [0.23, 1, 0.32, 1] },
                }}
                exit={{
                  opacity: 0,
                  scale: 0.98,
                  transition: { duration: 0.12, ease: [0.23, 1, 0.32, 1] },
                }}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                style={{
                  position: 'fixed',
                  top: anchorPos.top !== undefined ? `${anchorPos.top}px` : undefined,
                  bottom: anchorPos.bottom !== undefined ? `${anchorPos.bottom}px` : undefined,
                  right: `${anchorPos.right}px`,
                  maxHeight: `${anchorPos.maxHeight}px`,
                  transformOrigin: anchorPos.origin,
                }}
                className="dark-surface w-[min(18rem,calc(100vw-24px))] mobile-scroll overflow-x-hidden bg-[#101726]/[0.96] border border-white/15 rounded-2xl shadow-2xl z-[95] text-xs text-white"
              >
                <AnimatePresence mode="wait" initial={false}>
                  <m.div
                    key={settingsView}
                    initial={{ opacity: 0, x: slideDir * 10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: slideDir * -8 }}
                    transition={{ duration: 0.16, ease: EASE_OUT }}
                  >
          {settingsView === 'main' && (
            <div className="py-1.5">
              {!isAudio && (
                <button
                  type="button"
                  onClick={() => setSettingsView('subtitles')}
                  className="w-full px-3.5 py-2.5 flex items-center justify-between hover:bg-white/10 transition-colors"
                >
                  <span className="flex items-center gap-2.5 font-medium">
                    <Subtitles className="w-4 h-4 text-slate-300" />
                    <span>{t.player.subtitlesMenuLabel}</span>
                  </span>
                  <span className="flex items-center gap-1 text-slate-300">
                    <span className="truncate max-w-[100px]">
                      {selectedSubLang ? formatSubtitleLangLabel(selectedSubLang, language) : t.player.ccOff}
                    </span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setSettingsView('speed')}
                className="w-full px-3.5 py-2.5 flex items-center justify-between hover:bg-white/10 transition-colors"
              >
                <span className="flex items-center gap-2.5 font-medium">
                  <Gauge className="w-4 h-4 text-slate-300" />
                  <span>{t.player.speedMenuLabel}</span>
                </span>
                <span className="flex items-center gap-1 text-slate-300">
                  <span>{playbackRate === 1 ? t.player.normalSpeed : `${playbackRate}x`}</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </span>
              </button>
              {!isAudio && (
                <div className="w-full px-3.5 py-2.5 flex items-center justify-between text-slate-300">
                  <span className="font-medium text-white">{t.player.qualityMenuLabel}</span>
                  <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-white/10 text-white">
                    {videoResolution || t.player.qualityAuto}
                  </span>
                </div>
              )}
              {onEnterPip && (
                <button
                  type="button"
                  onClick={() => {
                    setSettingsView(null);
                    onEnterPip();
                  }}
                  className="w-full px-3.5 py-2.5 flex items-center justify-between hover:bg-white/10 transition-colors border-t border-white/10"
                >
                  <span className="flex items-center gap-2.5 font-medium">
                    <PictureInPicture2 className="w-4 h-4 text-slate-300" />
                    <span>{t.player.pipLabel}</span>
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 text-slate-300" />
                </button>
              )}
            </div>
          )}

          {settingsView === 'subtitles' && (
            <div>
              <div className="px-3 py-2.5 border-b border-white/10 flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setSettingsView('main')}
                  className="flex items-center gap-1.5 font-semibold hover:text-rose-300 transition-colors"
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span>{t.player.subtitlesMenuLabel}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSettingsView('sub-options')}
                  className="text-[11px] underline text-slate-300 hover:text-white transition-colors"
                >
                  {t.player.subOptionsBtn}
                </button>
              </div>
              <div className="py-1 max-h-60 overflow-y-auto">
                <button
                  type="button"
                  onClick={() => {
                    onSelectSubtitle('');
                    setSettingsView(null);
                  }}
                  className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-white/10 transition-colors text-left"
                >
                  <Check className={`w-3.5 h-3.5 ${!selectedSubLang ? 'opacity-100 text-rose-400' : 'opacity-0'}`} />
                  <span>{t.player.ccOff}</span>
                </button>
                {availableSubs.length === 0 ? (
                  <div className="px-3.5 py-2 text-[11px] text-slate-400">{t.player.subNoTracks}</div>
                ) : (
                  availableSubs.map((sub) => (
                    <button
                      key={sub.lang}
                      type="button"
                      onClick={() => {
                        onSelectSubtitle(sub.lang);
                        setSettingsView(null);
                      }}
                      className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-white/10 transition-colors text-left"
                    >
                      <Check className={`w-3.5 h-3.5 ${selectedSubLang === sub.lang ? 'opacity-100 text-rose-400' : 'opacity-0'}`} />
                      <span>{formatSubtitleLangLabel(sub.lang, language)}</span>
                    </button>
                  ))
                )}
              </div>
            </div>
          )}

          {settingsView === 'speed' && (
            <div>
              <div className="px-3 py-2.5 border-b border-white/10 flex items-center">
                <button
                  type="button"
                  onClick={() => setSettingsView('main')}
                  className="flex items-center gap-1.5 font-semibold hover:text-rose-300 transition-colors"
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span>{t.player.speedMenuLabel}</span>
                </button>
              </div>
              <div className="py-1 max-h-60 overflow-y-auto">
                {speedOptions.map((rate) => (
                  <button
                    key={rate}
                    type="button"
                    onClick={() => onChangeSpeed(rate)}
                    className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-white/10 transition-colors text-left"
                  >
                    <Check className={`w-3.5 h-3.5 ${playbackRate === rate ? 'opacity-100 text-rose-400' : 'opacity-0'}`} />
                    <span>{rate === 1 ? t.player.normalSpeed : `${rate}x`}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {settingsView === 'sub-options' && (
            <div>
              <div className="px-3 py-2.5 border-b border-white/10 flex items-center">
                <button
                  type="button"
                  onClick={() => setSettingsView('subtitles')}
                  className="flex items-center gap-1.5 font-semibold hover:text-rose-300 transition-colors"
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span>{t.player.subOptionsBtn}</span>
                </button>
              </div>
              <div className="py-1 max-h-64 overflow-y-auto">
                {(
                  [
                    ['sub-opt:fontFamily', t.player.subFontFamily, t.player.subValueLabels[subtitleStyle.fontFamily] || SUB_FONT_FAMILY_OPTIONS.find((o) => o.value === subtitleStyle.fontFamily)?.label],
                    ['sub-opt:fontColor', t.player.subFontColor, t.player.subValueLabels[subtitleStyle.fontColor] || SUB_COLOR_OPTIONS.find((o) => o.value === subtitleStyle.fontColor)?.label],
                    ['sub-opt:fontSize', t.player.subFontSize, `${subtitleStyle.fontSize}%`],
                    ['sub-opt:bgColor', t.player.subBgColor, t.player.subValueLabels[subtitleStyle.bgColor] || SUB_COLOR_OPTIONS.find((o) => o.value === subtitleStyle.bgColor)?.label],
                    ['sub-opt:bgOpacity', t.player.subBgOpacity, `${subtitleStyle.bgOpacity}%`],
                    ['sub-opt:windowColor', t.player.subWindowColor, t.player.subValueLabels[subtitleStyle.windowColor] || SUB_COLOR_OPTIONS.find((o) => o.value === subtitleStyle.windowColor)?.label],
                    ['sub-opt:windowOpacity', t.player.subWindowOpacity, `${subtitleStyle.windowOpacity}%`],
                    ['sub-opt:edgeStyle', t.player.subEdgeStyle, t.player.subValueLabels[subtitleStyle.edgeStyle] || SUB_EDGE_OPTIONS.find((o) => o.value === subtitleStyle.edgeStyle)?.label],
                    ['sub-opt:fontOpacity', t.player.subFontOpacity, `${subtitleStyle.fontOpacity}%`]
                  ] as [SettingsMenuView, string, string | undefined][]
                ).map(([viewKey, label, val]) => (
                  <button
                    key={String(viewKey)}
                    type="button"
                    onClick={() => setSettingsView(viewKey)}
                    className="w-full px-3.5 py-2 flex items-center justify-between hover:bg-white/10 transition-colors text-left"
                  >
                    <span>{label}</span>
                    <span className="flex items-center gap-1 text-slate-300">
                      <span className="truncate max-w-[110px]">{val}</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </span>
                  </button>
                ))}
                <button
                  type="button"
                  onClick={onResetSubtitleStyle}
                  className="w-full px-3.5 py-2 text-left text-rose-300 hover:bg-white/10 transition-colors border-t border-white/10 mt-1"
                >
                  {t.player.subReset}
                </button>
              </div>
            </div>
          )}

          {settingsView.startsWith('sub-opt:') && (() => {
            const key = settingsView.slice('sub-opt:'.length) as keyof SubtitleStyleConfig;
            const titleMap: Record<string, string> = {
              fontFamily: t.player.subFontFamily,
              fontColor: t.player.subFontColor,
              fontSize: t.player.subFontSize,
              bgColor: t.player.subBgColor,
              bgOpacity: t.player.subBgOpacity,
              windowColor: t.player.subWindowColor,
              windowOpacity: t.player.subWindowOpacity,
              edgeStyle: t.player.subEdgeStyle,
              fontOpacity: t.player.subFontOpacity
            };
            const items: { value: string | number; label: string }[] =
              key === 'fontFamily'
                ? SUB_FONT_FAMILY_OPTIONS.map((o) => ({ value: o.value, label: t.player.subValueLabels[o.value] || o.label }))
                : key === 'fontColor' || key === 'bgColor' || key === 'windowColor'
                  ? SUB_COLOR_OPTIONS.map((o) => ({ value: o.value, label: t.player.subValueLabels[o.value] || o.label }))
                  : key === 'fontSize'
                    ? SUB_FONT_SIZE_OPTIONS.map((v) => ({ value: v, label: `${v}%` }))
                    : key === 'bgOpacity' || key === 'windowOpacity'
                      ? SUB_OPACITY_OPTIONS.map((v) => ({ value: v, label: `${v}%` }))
                      : key === 'fontOpacity'
                        ? SUB_FONT_OPACITY_OPTIONS.map((v) => ({ value: v, label: `${v}%` }))
                        : SUB_EDGE_OPTIONS.map((o) => ({ value: o.value, label: t.player.subValueLabels[o.value] || o.label }));
            return (
              <div>
                <div className="px-3 py-2.5 border-b border-white/10 flex items-center">
                  <button
                    type="button"
                    onClick={() => setSettingsView('sub-options')}
                    className="flex items-center gap-1.5 font-semibold hover:text-rose-300 transition-colors"
                  >
                    <ChevronLeft className="w-4 h-4" />
                    <span>{titleMap[key]}</span>
                  </button>
                </div>
                <div className="py-1 max-h-60 overflow-y-auto">
                  {items.map((opt) => (
                    <button
                      key={String(opt.value)}
                      type="button"
                      onClick={() => {
                        onUpdateSubtitleStyle({ [key]: opt.value } as Partial<SubtitleStyleConfig>);
                        setSettingsView('sub-options');
                      }}
                      className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-white/10 transition-colors text-left"
                    >
                      <Check className={`w-3.5 h-3.5 ${subtitleStyle[key] === opt.value ? 'opacity-100 text-rose-400' : 'opacity-0'}`} />
                      <span>{opt.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            );
          })()}
                  </m.div>
                </AnimatePresence>
              </m.div>
            )}
          </AnimatePresence>
        </>,
        document.body
      )}
    </div>
  );
});

export { DEFAULT_SUBTITLE_STYLE };
