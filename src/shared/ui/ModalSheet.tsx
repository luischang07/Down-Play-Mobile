import React from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, m } from 'motion/react';

const EASE_OUT: [number, number, number, number] = [0.23, 1, 0.32, 1];

export interface ModalSheetProps {
  open: boolean;
  onClose?: () => void;
  ariaLabel?: string;
  children: React.ReactNode;
  portal?: boolean;
  backdropClassName?: string;
  panelClassName?: string;
  zIndexClassName?: string;
  align?: 'center' | 'bottom';
  closeOnBackdrop?: boolean;
}

export const ModalSheet: React.FC<ModalSheetProps> = ({
  open,
  onClose,
  ariaLabel,
  children,
  portal = true,
  backdropClassName = '',
  panelClassName = '',
  zIndexClassName = 'z-[95]',
  align = 'center',
  closeOnBackdrop = true,
}) => {
  const content = (
    <AnimatePresence>
      {open && (
        <m.div
          key="modal-sheet-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={ariaLabel}
          data-modal="true"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16, ease: EASE_OUT }}
          onClick={
            closeOnBackdrop && onClose
              ? (e) => {
                  if (e.target === e.currentTarget) onClose();
                }
              : undefined
          }
          className={`fixed inset-0 ${zIndexClassName} bg-black/70 flex ${
            align === 'bottom' ? 'items-end justify-center' : 'items-center justify-center p-4'
          } ${backdropClassName}`}
        >
          <m.div
            key="modal-sheet-panel"
            initial={{ opacity: 0, y: align === 'bottom' ? 24 : 10, scale: align === 'bottom' ? 1 : 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: align === 'bottom' ? 14 : 6, scale: align === 'bottom' ? 1 : 0.985 }}
            transition={{ duration: 0.2, ease: EASE_OUT }}
            onClick={(e) => e.stopPropagation()}
            className={panelClassName}
          >
            {children}
          </m.div>
        </m.div>
      )}
    </AnimatePresence>
  );

  if (portal && typeof document !== 'undefined') {
    return createPortal(content, document.body);
  }
  return content;
};
