export type BackResolution =
  | { action: 'dismiss-keyboard' }
  | { action: 'close-modal' }
  | { action: 'minimize-player' }
  | { action: 'close-drawer' }
  | { action: 'clear-search' }
  | { action: 'exit-library-folder' }
  | { action: 'navigate-back' }
  | { action: 'exit' };

export interface BackStackState {
  isKeyboardOpen: boolean;
  hasOpenModal: boolean;
  playerMode: 'closed' | 'mini' | 'full';
  isDrawerOpen: boolean;
  searchQuery: string;
  inLibraryFolder?: boolean;
  tabHistoryLength: number;
}

/**
 * Resolves the Android hardware/gesture Back action according to the confirmed priority order:
 * Keyboard -> open menu/modal -> full player (-> mini) -> drawer -> search text (clear) -> library folder -> previous section -> exit.
 */
export function resolveBackAction(state: BackStackState): BackResolution {
  if (state.isKeyboardOpen) {
    return { action: 'dismiss-keyboard' };
  }
  if (state.hasOpenModal) {
    return { action: 'close-modal' };
  }
  if (state.playerMode === 'full') {
    return { action: 'minimize-player' };
  }
  if (state.isDrawerOpen) {
    return { action: 'close-drawer' };
  }
  if (state.searchQuery.trim().length > 0) {
    return { action: 'clear-search' };
  }
  if (state.inLibraryFolder) {
    return { action: 'exit-library-folder' };
  }
  if (state.tabHistoryLength > 0) {
    return { action: 'navigate-back' };
  }
  return { action: 'exit' };
}
