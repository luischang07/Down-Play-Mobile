# Changelog

All notable changes to **Down-Play Mobile** are documented here.

---

## `[1.0.7]` — Player Gestures, Seamless Background Video, Full i18n & Audits

### Added
- **YouTube-Style Player Gestures (`PlayerSheet.tsx`, `PlayerHost.tsx`, `playerGestureMath.ts`)**:
  - Swipe up on video/audio to enter fullscreen with live zoom animation and swipe down in fullscreen to drag the video out before exiting.
  - Press-and-hold on the player stage for temporary `2x` playback speed while held.
  - Focal-point two-finger pinch-to-zoom (up to `4x`) with single-finger panning clamped to rendered video bounds and edge rubber-banding.
- **Search Bar Marquee Hint (`ContextSearchBar.tsx`, `MarqueeText.tsx`)**: Added single-line scrolling marquee placeholder when hint text overflows, and eliminated empty-state scrollbar artifacts.
- **Complete 9-Locale Coverage (`translations.ts`, `locales/*.ts`)**: Localized search bar placeholders/labels, Resume prompt card & actions, Up Next tab, Delete confirmation modal, player/header/drawer/toast tooltips, storage permission banner, subtitle language/auto-generated labels, and error notifications across `en`, `es`, `zh`, `hi`, `ar`, `fr`, `pt`, `ko`, and `ja`.

### Improved
- **Security Hardening (`v1.0.1`)**: Hardened Android manifest/network security config, FileProvider paths, internal `PlaybackService` intents, `LoginBrowserActivity` navigation/scraper isolation, `V8ChallengeServer` bounds/auth, Rust media protocol path/range checks, and frontend URL/storage sanitizers + 1-tap clipboard paste banner.
- **App Size & Bundle Splitting (`v1.0.2`)**: Added release LTO/size profile, Android resource shrinking and locale filters, self-hosted WOFF2 fonts, compressed app logo, lazy-loaded i18n locales, `<LazyMotion strict>`, and route/vendor code splitting (`-43%` initial JS).
- **Performance & Memory (`v1.0.3`)**: Async `local-media` streaming, `spawn_blocking` offloaded I/O, lazy `V8ChallengeServer` with idle isolate teardown, bounded artwork decoding, `playbackTimeStore` eliminating 4 Hz sheet/lyrics re-renders, debounced queue persistence, and LRU caches.
- **Motion & Code Cleanup (`v1.0.4`–`v1.0.6`)**: Added reduced-motion guards, GPU-composited sheet/drawer/pill/toast/settings animations, drag-linked scrim opacity, touch ergonomics, and removed ~6.7k lines of dead desktop code.

### Fixed
- **Seamless Background Video Audio (`MainActivity.kt`, `DownPlayPlugin.kt`, `PlaybackService.kt`)**: Prevented WebView pause and hidden-window visibility signals while media is actively playing so background/PiP video audio continues without cutting.
- **Cookie-Authenticated Downloads (`V8ChallengeServer.kt`, `downloader.rs`, `ProviderNavigationPolicy.kt`)**: Restored 512 MB V8 isolate heap for YouTube `base.js` AST solving, broadened Android cookies path & Google auth host validation, and added retry fallbacks for YouTube challenge/reload errors.
- **Player Settings Toggle & Marquee (`PlayerSettingsMenu.tsx`, `index.css`)**: Clicking the settings button while open now closes the menu cleanly, and `MarqueeText` scrolling in the Download tab and Playlist Import modal is restored.
- **Fullscreen Orientation & Synced Lyrics Handoff (`PlayerSheet.tsx`, `DownPlayPlugin.kt`)**: Fixed synced lyrics fullscreen-to-video handoff keeping vertical fullscreen with free OS rotation, kept direct video fullscreen defaulting to horizontal with vertical fullscreen support (sensor unlock when auto-rotate is on, floating rotate prompt on first vertical tilt when auto-rotate is off), and added safe-area insets for vertical fullscreen controls.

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
