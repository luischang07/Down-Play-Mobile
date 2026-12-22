# Architecture & Implementation Notes

## Overview

**Down-Play Mobile** follows a **Feature-Sliced Clean Architecture** on the React frontend (`src/app`, `src/shell`, `src/player`, `src/shared`, `src/infrastructure`, `src/features`), a **Layered Rust Core** (`src-tauri/src/{application,infrastructure,delivery,engine}`), and a **Tauri v2 Kotlin Plugin** ([`plugins/tauri-plugin-downplay`](./plugins/tauri-plugin-downplay)) bridging Android system services.

---

## Key Subsystems

### 1. Mobile App Shell, Navigation & Gestures (`src/shell`)
- **3D Push-Aside Drawer**: [`MobileShell.tsx`](./src/shell/MobileShell.tsx) and [`PushDrawer.tsx`](./src/shell/PushDrawer.tsx) animate GPU-composited card transforms (`translate3d`, `scale`, `rotateY`) while ignoring horizontal swipe gestures on scrollable pill controls (`SegmentedPills`) and swipeable recent URL cards (`[data-no-drawer-swipe="true"]`).
- **Context Bottom Bar**: [`BottomStack.tsx`](./src/shell/BottomStack.tsx) and [`ContextSearchBar.tsx`](./src/shell/ContextSearchBar.tsx) render an auto-growing multiline URL/filter input above keyboard insets (`useKeyboardInset.ts`) and swipe-to-delete recent URL cards.
- **Android Hardware Back Stack**: [`backStack.ts`](./src/shell/backStack.ts) and [`useBackHandler.ts`](./src/shell/useBackHandler.ts) resolve back presses across open fullscreen overlays, `[role="dialog"]` modals, library playlist folders, player sheet minimization, drawer close, and double-back-to-exit confirmation.

### 2. Android Media Engine & V8 JS Solver (`plugins/tauri-plugin-downplay`)
- **Engine Adapter**: [`src-tauri/src/engine/android.rs`](./src-tauri/src/engine/android.rs) routes `MediaEngine` trait calls to `DownPlayPlugin.kt` via Tauri IPC channels (`on_line` streaming).
- **V8 JIT Challenge Server**: [`V8ChallengeServer.kt`](./plugins/tauri-plugin-downplay/android/src/main/java/com/downplay/plugin/V8ChallengeServer.kt) hosts a loopback `127.0.0.1` HTTP server backed by `androidx.javascriptengine` (`JavaScriptSandbox` + warm `JavaScriptIsolate`, `globalThis.require` / `structuredClone` shims, UTF-16LE `provideNamedData`, and RAM/disk `v8-players` caching) alongside a bundled `yt-dlp` extractor plugin (`downplay_v8_jcp.py`). If `JavaScriptSandbox` is unavailable, `yt-dlp` falls back cleanly to QuickJS.
- **IPv4 Preference & Persistent Cache**: [`YtDlpBridge.kt`](./plugins/tauri-plugin-downplay/android/src/main/java/com/downplay/plugin/YtDlpBridge.kt) overrides `youtubedl-android`'s `--no-cache-dir` with `cacheDir/ytdlp-cache` and adds `--force-ipv4` when the active network has IPv4 connectivity so Python's `urllib` does not hang on IPv6 blackholes.
- **Background Downloads & Clipboard**: [`DownloadService.kt`](./plugins/tauri-plugin-downplay/android/src/main/java/com/downplay/plugin/DownloadService.kt) maintains a `DATA_SYNC` foreground notification and partial wake lock; [`DownPlayPlugin.kt`](./plugins/tauri-plugin-downplay/android/src/main/java/com/downplay/plugin/DownPlayPlugin.kt) provides native `readClipboard`, `getNetworkStatus`, orientation fullscreen (`setFullscreen`), folder opening, and APK install helpers.

### 3. URL Analysis, Playlist Import & Scraper Activity (`features/analyzer`, `features/playlist-import`)
- **URL Auto-Paste & Share Intent**: [`AnalyzerView.tsx`](./src/features/analyzer/ui/AnalyzerView.tsx) and [`ShareIntentHandler.kt`](./plugins/tauri-plugin-downplay/android/src/main/java/com/downplay/plugin/ShareIntentHandler.kt) accept Android `ACTION_SEND` intents and clipboard links without re-triggering already-seen or deleted recent links.
- **Downloader Pipeline**: [`src-tauri/src/application/downloader.rs`](./src-tauri/src/application/downloader.rs) handles metadata extraction (skipping JS player execution via `player_skip=js` during info/filename probes), format filtering, millisecond clip trimming, SponsorBlock, subtitles, and user-friendly error mapping (including Android offline/DNS `[Errno 7]` errors).
- **Playlist Importer & WebView Login**: [`src-tauri/src/application/playlist_import.rs`](./src-tauri/src/application/playlist_import.rs) handles Spotify/Apple/Amazon/Deezer HTTP parsing, CSV/M3U/TXT tracklist parsing, and YouTube/YTM candidate matching; [`LoginBrowserActivity.kt`](./plugins/tauri-plugin-downplay/android/src/main/java/com/downplay/plugin/LoginBrowserActivity.kt) manages authenticated WebView scraping and Netscape YouTube cookie export (`NetscapeCookieWriter.kt`).

### 4. Local Library & MediaStore Integration (`features/library`)
- **Storage & Streaming**: [`MediaStoreBridge.kt`](./plugins/tauri-plugin-downplay/android/src/main/java/com/downplay/plugin/MediaStoreBridge.kt) publishes downloaded media and sidecars (`.vtt`, `.srt`, `.lrc`) to public `Music/Down-Play` / `Movies/Down-Play` or private storage; [`src-tauri/src/infrastructure/media_protocol.rs`](./src-tauri/src/infrastructure/media_protocol.rs) serves files over `http://local-media.localhost/file/<path>` with HTTP `206 Partial Content` streaming.
- **Mobile Library UI**: [`LibraryView.tsx`](./src/features/library/ui/LibraryView.tsx), [`SwipeableListRow.tsx`](./src/features/library/ui/SwipeableListRow.tsx), and [`PlaylistOrderModal.tsx`](./src/features/library/ui/PlaylistOrderModal.tsx) provide persisted Grid/List modes, swipe-left actions, multi-select, batch lyrics fetching, and touch-drag/JSON reordering (`.downplay-order.json`).

### 5. Persistent Player, PiP, Notifications & Synced Lyrics (`src/player`, `features/player`)
- **Host & Overlay Geometry**: [`PlayerHost.tsx`](./src/player/PlayerHost.tsx) keeps a single shared `<video>` element synced cleanly across minimized strip (`MiniPlayerStrip.tsx`), expanded `PlayerSheet.tsx`, horizontal fullscreen portal, and Android OS Picture-in-Picture (`setAutoPip` / `enterPip`).
- **Media3 Session Service**: [`PlaybackService.kt`](./plugins/tauri-plugin-downplay/android/src/main/java/com/downplay/plugin/PlaybackService.kt) syncs title, artist, scaled local/remote artwork, duration, position, audio focus, noisy/unplug pause, and transport actions, automatically re-posting the notification if swiped away while playing.
- **Lyrics & Subtitles**: [`LyricsStage.tsx`](./src/features/player/ui/LyricsStage.tsx) and [`useSyncedLyrics.ts`](./src/features/player/hooks/useSyncedLyrics.ts) unify standalone and embedded fullscreen lyrics sizing, alignment, translation, `±0.5s` sync offsets, and `.lrc` persistence; [`PlayerHost.tsx`](./src/player/PlayerHost.tsx) preserves subtitle enabled state and preferred language across tracks.

---

## Testing

- **Frontend / Domain (`node --test tests/*.test.ts`)**: 78 tests across 23 test files covering APK semver comparison, Android back stack, batch URLs, custom playlists, EMA download estimation, duplicate & error localization, library sorting, LRC parsing & offsets, playback progress, player gestures & navigation, volume, playlist matching, search context bar modes, queue ordering, speed limits, subtitle styles, supported platforms, themes, UI zoom, and video quality normalization.
- **Rust Backend (`cargo test --lib --manifest-path src-tauri/Cargo.toml`)**: 45 active unit tests (1 ignored live cookie diagnostic) covering `downloader.rs`, `lyrics.rs`, `playlist_import.rs`, and `media_protocol.rs`.
- **Android Kotlin Plugin**: Unit tests in `plugins/tauri-plugin-downplay/android/src/test/` covering chunk assembly, Netscape cookie serialization, provider navigation policy, shared URL extraction, and `YtDlpBridge` argument splitting.
