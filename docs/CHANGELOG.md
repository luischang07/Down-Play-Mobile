# Changelog

All notable changes to **Down-Play Mobile** are documented here.

---

## `[1.0.0]` — Initial Mobile Release

### Added
- **Standalone Android Architecture (`tauri-plugin-downplay`)**: Bundled `youtubedl-android` (`yt-dlp` + `FFmpeg`), `DownloadService` foreground download runner, `MediaStoreBridge` public/private library publishing, and HTTP Range `local-media` streaming.
- **V8 JIT Challenge Solver & Fast Download Startup (`V8ChallengeServer.kt`, `YtDlpBridge.kt`)**: Added an embedded Chromium V8 JS solver over localhost (`androidx.javascriptengine`) with RAM/disk player caching, persistent `yt-dlp` `--cache-dir`, `player_skip=js` on info/filename probes, and automatic `--force-ipv4` when IPv4 is available.
- **Touch-First Shell & Navigation (`MobileShell.tsx`, `ContextSearchBar.tsx`, `PushDrawer.tsx`)**: Added 3D push-aside drawer navigation, auto-growing multiline bottom search/URL bar, swipe-to-delete recent URL cards, Android hardware back-button navigation stack, and native clipboard/share-intent auto-paste.
- **Unified Player, PiP & Media Notifications (`PlayerHost.tsx`, `PlayerSheet.tsx`, `PlaybackService.kt`)**: Added persistent playback across tabs & app restarts, Android OS auto-PiP, `Media3` lock-screen/notification controls (auto-reposted if dismissed while playing), horizontal swipe scrub HUD, double-tap `±5s` seek, and persistent subtitle selection across tracks.
- **Synced Lyrics & Fullscreen Modes (`LyricsStage.tsx`, `useSyncedLyrics.ts`)**: Added embedded ID3/LRC + `.lrc` persistence across restarts, 9-language translation (**Original** / **Dual** / **Translated**), `±0.5s` offset nudge, LRCLIB search, `.lrc` import, and unified lyrics sizing across media fullscreen and standalone lyrics fullscreen.
- **Library, Playlists & Error Handling (`LibraryView.tsx`, `PlaylistImportModal.tsx`, `PlaylistOrderModal.tsx`)**: Added swipe-left row actions with guarded delete confirmation, persisted grid/list views, touch drag-and-drop & JSON playlist ordering, WebView sign-in for YouTube/Spotify/Apple/Amazon Music, and friendly offline/network error messages.
- **Themes & Languages (`index.css`, `translations.ts`)**: Full parity with Desktop across 7 themes (**Dark**, **Light**, **Ice Cream**, **OLED**, **Midnight**, **Forest**, **Amethyst** + **System**) and 9 UI languages (`EN`, `ES`, `ZH`, `HI`, `AR`, `FR`, `PT`, `KO`, `JA`).
