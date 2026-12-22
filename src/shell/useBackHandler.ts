import { useEffect, useRef } from 'react';
import { BackResolution, BackStackState, resolveBackAction } from './backStack';

export function useBackHandler(
  state: BackStackState,
  onAction: (resolution: BackResolution) => void
): void {
  const stateRef = useRef(state);
  const actionRef = useRef(onAction);
  stateRef.current = state;
  actionRef.current = onAction;

  useEffect(() => {
    let cancelled = false;
    let unlistenTauri: { unregister: () => Promise<void> } | undefined;

    (async () => {
      try {
        const { onBackButtonPress } = await import('@tauri-apps/api/app');
        if (cancelled) return;
        const unlisten = await onBackButtonPress(() => {
          const hasDomModal =
            typeof document !== 'undefined' &&
            Boolean(document.querySelector('[role="dialog"][aria-modal="true"], [data-modal="true"]'));
          const res = resolveBackAction({
            ...stateRef.current,
            hasOpenModal: stateRef.current.hasOpenModal || hasDomModal,
          });
          actionRef.current(res);
        });
        if (cancelled) {
          await unlisten.unregister().catch(() => {});
        } else {
          unlistenTauri = unlisten;
        }
      } catch {
        // Running in desktop browser preview — fall back to popstate/Escape
      }
    })();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        const hasDomModal =
          typeof document !== 'undefined' &&
          Boolean(document.querySelector('[role="dialog"][aria-modal="true"], [data-modal="true"]'));
        const res = resolveBackAction({
          ...stateRef.current,
          hasOpenModal: stateRef.current.hasOpenModal || hasDomModal,
        });
        if (res.action !== 'exit') {
          e.preventDefault();
          actionRef.current(res);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      cancelled = true;
      unlistenTauri?.unregister().catch(() => {});
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);
}
