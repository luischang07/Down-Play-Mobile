import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Trash2 } from 'lucide-react';
import { useLanguage } from '../../app/providers/LanguageContext';

interface HoldToConfirmButtonProps {
  onConfirm: () => void;
  durationMs?: number;
  disabled?: boolean;
  className?: string;
  title?: string;
  holdHint?: string;
  ariaLabel?: string;
  showCountdownInline?: boolean;
  children: React.ReactNode;
}

const CONFIRM_UNLOCK_MS = 1000;

export const HoldToConfirmButton: React.FC<HoldToConfirmButtonProps> = ({
  onConfirm,
  disabled = false,
  className = '',
  title,
  holdHint,
  ariaLabel,
  children
}) => {
  const { language, t } = useLanguage();
  const [isOpen, setIsOpen] = useState(false);
  const [sweepActive, setSweepActive] = useState(false);
  const [isUnlocked, setIsUnlocked] = useState(false);

  const raf1Ref = useRef<number>(0);
  const raf2Ref = useRef<number>(0);
  const unlockTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const backdropMouseDownRef = useRef(false);

  const clearTimers = useCallback(() => {
    if (raf1Ref.current) {
      window.cancelAnimationFrame(raf1Ref.current);
      raf1Ref.current = 0;
    }
    if (raf2Ref.current) {
      window.cancelAnimationFrame(raf2Ref.current);
      raf2Ref.current = 0;
    }
    if (unlockTimerRef.current) {
      clearTimeout(unlockTimerRef.current);
      unlockTimerRef.current = null;
    }
  }, []);

  const closeModal = useCallback(() => {
    clearTimers();
    setIsOpen(false);
    setSweepActive(false);
    setIsUnlocked(false);
  }, [clearTimers]);

  useEffect(() => {
    if (!isOpen) return;
    setSweepActive(false);
    setIsUnlocked(false);

    raf1Ref.current = window.requestAnimationFrame(() => {
      raf2Ref.current = window.requestAnimationFrame(() => {
        setSweepActive(true);
      });
    });

    unlockTimerRef.current = setTimeout(() => {
      unlockTimerRef.current = null;
      setIsUnlocked(true);
    }, CONFIRM_UNLOCK_MS);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeModal();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      clearTimers();
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, clearTimers, closeModal]);

  const isEs = language === 'es';
  const headingText = title || (isEs ? 'Confirmar eliminación' : 'Confirm deletion');
  const messageText = isEs
    ? 'Esta acción eliminará el elemento seleccionado de forma permanente.'
    : 'This action will permanently delete the selected item.';
  const cancelLabel = t.common?.close || (isEs ? 'Cancelar' : 'Cancel');
  const confirmLabel = isEs ? 'Eliminar' : 'Delete';

  return (
    <>
      <button
        type="button"
        data-hold-confirm="true"
        disabled={disabled}
        title={title || holdHint}
        aria-label={ariaLabel || title || holdHint}
        onClick={(e) => {
          e.stopPropagation();
          if (disabled) return;
          setIsOpen(true);
        }}
        className={`relative inline-flex items-center justify-center overflow-hidden select-none active:scale-[0.97] transition-transform ${className}`}
      >
        <span className="relative z-10 inline-flex items-center justify-center gap-1.5">
          {children}
        </span>
      </button>

      {isOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            data-modal="true"
            className="fixed inset-0 z-[90] flex items-center justify-center p-4"
            onTouchStart={(e) => e.stopPropagation()}
            onMouseDown={(e) => {
              backdropMouseDownRef.current = e.target === e.currentTarget;
            }}
            onClick={(e) => {
              e.stopPropagation();
              if (backdropMouseDownRef.current && e.target === e.currentTarget) {
                closeModal();
              }
              backdropMouseDownRef.current = false;
            }}
          >
            <div
              aria-hidden="true"
              className="fixed inset-0 bg-black/70 backdrop-blur-sm pointer-events-none"
            />
            <div
              onClick={(e) => e.stopPropagation()}
              className="relative z-10 w-full max-w-sm rounded-2xl bg-[var(--bg-card)] border border-[var(--border-subtle)] shadow-2xl p-5 space-y-4 animate-dropdown-in"
            >
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center flex-shrink-0">
                  <Trash2 className="w-5 h-5 text-rose-400" />
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <h3 className="text-sm font-bold text-[var(--text-primary)] leading-snug">
                    {headingText}
                  </h3>
                  <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                    {messageText}
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={closeModal}
                  className="min-h-[40px] px-4 py-2 rounded-xl bg-white/[0.06] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-primary)] active:scale-[0.97] transition-transform"
                >
                  {cancelLabel}
                </button>
                <button
                  type="button"
                  disabled={!isUnlocked}
                  onClick={() => {
                    if (!isUnlocked) return;
                    closeModal();
                    onConfirm();
                  }}
                  className={`relative min-h-[40px] px-4 py-2 rounded-xl overflow-hidden text-xs font-semibold border transition-transform ${
                    isUnlocked
                      ? 'border-rose-400/60 text-white active:scale-[0.97] cursor-pointer shadow-lg shadow-rose-500/20'
                      : 'border-rose-500/30 text-white/75 cursor-not-allowed'
                  } bg-rose-500/20`}
                >
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 bg-rose-500"
                    style={{
                      clipPath: sweepActive ? 'inset(0 0% 0 0)' : 'inset(0 100% 0 0)',
                      transition: sweepActive ? `clip-path ${CONFIRM_UNLOCK_MS}ms linear` : 'none',
                    }}
                  />
                  <span className="relative z-10">{confirmLabel}</span>
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
