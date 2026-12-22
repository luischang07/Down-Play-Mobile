# Development & Build Guide

Technical reference for developing, testing, and building **Down-Play Mobile**.

For deeper documentation, see:
- [Architecture & Implementation Notes](./ARCHITECTURE.md)
- [Themes Reference](./THEMES.md)
- [Releasing Guide](./RELEASING.md)
- [Changelog](./CHANGELOG.md)
- [Security Policy](../SECURITY.md)

---

## Tech Stack

### Frontend
| Technology | Version | Purpose |
| :--- | :--- | :--- |
| **React** | 18.3.1 | Component-based reactive UI |
| **TypeScript** | 5.7.3 | Static typing between UI and backend |
| **Vite** | 6.1.0 | Frontend bundler & HMR dev server |
| **Motion (`motion`)** | 12.x | Spring sheets, drawer push, swipe gestures |
| **Tailwind CSS** | 3.4.19 | Utility styling and CSS theme variables |
| **Lucide React** | 0.475.0 | Vector icon set |

### Native Backend & Android Plugin
| Technology | Version | Purpose |
| :--- | :--- | :--- |
| **Rust** | Edition 2024 | Native backend, HTTP/SSRF clients, metadata & media streaming |
| **Tauri** | 2.12.5 | Android WebView host & IPC bridge (`dialog`, `opener`, `log`) |
| **Kotlin / Android SDK** | Compile SDK 36 / Min SDK 26 | `tauri-plugin-downplay` native Android integrations |
| **youtubedl-android** | 0.18.1 | Embedded Python runtime, `yt-dlp`, and `FFmpeg` for Android |
| **AndroidX Media3** | 1.5.1 | `MediaSessionService` notification & lock-screen playback controls |
| **AndroidX JavaScriptEngine** | 1.0.0 | Sandboxed Chromium V8 JIT runtime for YouTube JS challenges |

---

## Project Structure

```text
Down-Play-Mobile/
├── docs/                               # Mobile documentation & changelog
├── scripts/
│   └── bump-version.mjs                # Syncs version across package.json, tauri.conf.json, Cargo.toml/lock
├── tests/                              # Node unit tests (pnpm test)
├── plugins/
│   └── tauri-plugin-downplay/          # Custom Tauri v2 Android plugin
│       ├── src/                        # Rust plugin interface & models
│       └── android/src/
│           ├── main/assets/scrapers/   # Injected WebView JS scrapers (spotify, apple, amazon)
│           ├── main/java/com/downplay/plugin/
│           │   ├── DownPlayPlugin.kt   # Plugin commands (exec, storage, clipboard, PiP, fullscreen)
│           │   ├── V8ChallengeServer.kt# Localhost V8 JIT solver + yt-dlp plugin bridge
│           │   ├── YtDlpBridge.kt      # Persistent cache-dir, smart IPv4, update/version
│           │   ├── PlaybackService.kt  # Media3 foreground notification & audio focus
│           │   ├── DownloadService.kt  # Background download foreground service
│           │   ├── MediaStoreBridge.kt # Android MediaStore publishing & deletion
│           │   └── LoginBrowserActivity.kt # Isolated provider sign-in & cookie export
│           └── test/                   # Kotlin JUnit tests
├── src/                                # Frontend source
│   ├── app/                            # App composition root, CSS themes & i18n provider
│   ├── shell/                          # 3D PushDrawer, BottomStack, ContextSearchBar, back handler
│   ├── player/                         # Persistent PlayerHost, PlayerSheet, MiniPlayerStrip, drag/PiP
│   ├── features/                       # Feature slices (analyzer, playlist-import, queue, library, player, settings)
│   ├── infrastructure/                 # PlatformService adapter & storage helpers
│   └── shared/                         # Constants, i18n (9 locales), shared UI & utilities
└── src-tauri/                          # Tauri Rust crate + Android Gradle project (gen/android)
    └── src/
        ├── application/                # downloader.rs, lyrics.rs, playlist_import.rs
        ├── engine/                     # MediaEngine trait (android.rs / stub.rs)
        ├── infrastructure/             # media_protocol.rs
        └── delivery/                   # tauri.rs commands
```

---

## Prerequisites & Local Setup

### System Requirements
1. **Node.js** (v22.18+ or v24+) and **pnpm**
2. **Rust & Cargo** (`1.90+`, Edition 2024) with Android targets:
   - `aarch64-linux-android`
   - `armv7-linux-androideabi`
   - `i686-linux-android`
   - `x86_64-linux-android`
3. **Android SDK & NDK** (Compile SDK 36, Min SDK 26, NDK r27+, `adb`) and **JDK 17**

### Running on a Connected Device

```powershell
pnpm install
pnpm tauri:android:dev
```

---

## Testing & Verification

```powershell
# Node frontend & domain unit tests (78 tests)
pnpm test

# TypeScript typecheck & Vite build
pnpm exec tsc --noEmit
pnpm build

# Rust unit tests (45 active tests)
cargo test --lib --manifest-path src-tauri/Cargo.toml

# Bump version across manifests
pnpm version:bump patch --dry-run
pnpm version:bump patch
```

---

## Building APKs

```powershell
# Universal debug APK (all ABIs, easiest for sideloading & adb debugging)
pnpm tauri:android:build

# Split-per-ABI release build
pnpm tauri:android:release
```

Generated universal debug APK path:
- `src-tauri/gen/android/app/build/outputs/apk/universal/debug/app-universal-debug.apk`
