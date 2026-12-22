import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';

export interface ThemedDropdownOption<T extends string> {
  value: T;
  label: string;
}

interface ThemedDropdownProps<T extends string> {
  value: T;
  options: readonly ThemedDropdownOption<T>[];
  onChange: (value: T) => void;
  disabled?: boolean;
  ariaLabel?: string;
  align?: 'left' | 'right';
  className?: string;
  buttonClassName?: string;
  menuClassName?: string;
}

export function ThemedDropdown<T extends string>({
  value,
  options,
  onChange,
  disabled = false,
  ariaLabel,
  align = 'right',
  className = '',
  buttonClassName = '',
  menuClassName = '',
}: ThemedDropdownProps<T>) {
  const [open, setOpen] = useState(false);
  const [resolvedAlign, setResolvedAlign] = useState<'left' | 'right'>(align);
  const rootRef = useRef<HTMLDivElement | null>(null);

  const toggleOpen = () => {
    if (disabled) return;
    if (!open && rootRef.current) {
      const r = rootRef.current.getBoundingClientRect();
      const vw = window.innerWidth;
      if (align === 'right' && r.right < 200) {
        setResolvedAlign('left');
      } else if (align === 'left' && vw - r.left < 200) {
        setResolvedAlign('right');
      } else {
        setResolvedAlign(align);
      }
    }
    setOpen((prev) => !prev);
  };

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const idx = options.findIndex((o) => o.value === value);
        const delta = e.key === 'ArrowDown' ? 1 : -1;
        const nextIdx = (idx + delta + options.length) % options.length;
        if (options[nextIdx]) onChange(options[nextIdx].value);
      } else if (e.key === 'Enter') {
        setOpen(false);
      }
    };
    const onCloseModal = (e: Event) => {
      e.preventDefault();
      setOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('downplay:close-modal', onCloseModal);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('downplay:close-modal', onCloseModal);
    };
  }, [open, options, value, onChange]);

  const activeOpt = options.find((o) => o.value === value) ?? options[0];

  return (
    <div ref={rootRef} className={`relative ${className}`.trim()}>
      <button
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={toggleOpen}
        className={`w-full flex items-center justify-between gap-2 rounded-[7px] px-3 py-2 text-xs font-medium border transition-colors focus:outline-none disabled:opacity-50 disabled:pointer-events-none ${
          open
            ? 'bg-white/[0.08] border-rose-500/50 text-white'
            : 'bg-white/[0.04] hover:bg-white/[0.08] border-white/[0.08] text-slate-200'
        } ${buttonClassName}`.trim()}
      >
        <span className="truncate">{activeOpt?.label}</span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-slate-400 flex-shrink-0 transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          data-modal="true"
          aria-label={ariaLabel}
          style={{ transformOrigin: resolvedAlign === 'right' ? 'top right' : 'top left' }}
          className={`absolute ${
            resolvedAlign === 'right' ? 'right-0' : 'left-0'
          } mt-1.5 min-w-full w-max max-w-[min(260px,calc(100vw-24px))] max-h-60 overflow-y-auto rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] shadow-2xl p-1 z-[60] space-y-0.5 animate-dropdown-in ${menuClassName}`.trim()}
        >
          {options.map((opt) => {
            const active = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={`w-full flex items-center justify-between gap-3 px-2.5 py-1.5 rounded-[7px] text-xs transition-colors text-left ${
                  active
                    ? 'bg-rose-500/15 text-rose-300 font-semibold'
                    : 'text-slate-300 hover:bg-white/[0.06] hover:text-white'
                }`}
              >
                <span className="truncate">{opt.label}</span>
                {active && <Check className="w-3.5 h-3.5 text-rose-400 flex-shrink-0" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
