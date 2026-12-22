<div align="center">

<img src="./src-tauri/icons/128x128@2x.png" alt="Down-Play Mobile" width="88" height="88" />

# Down-Play Mobile

Android application for downloading, organizing, and playing video and audio with synced lyrics.

[![Latest Release](https://img.shields.io/github/v/release/luischang07/Down-Play-Mobile?style=for-the-badge&color=f43f5e&label=Download)](https://github.com/luischang07/Down-Play-Mobile/releases/latest)
[![Total Downloads](https://img.shields.io/github/downloads/luischang07/Down-Play-Mobile/total?style=for-the-badge&color=334155)](https://github.com/luischang07/Down-Play-Mobile/releases)
[![Android](https://img.shields.io/badge/Android-8.0%2B%20(API%2026)-3DDC84?style=for-the-badge&logo=android&logoColor=white)](https://github.com/luischang07/Down-Play-Mobile/releases/latest)
[![Languages](https://img.shields.io/badge/Languages-9-10b981?style=for-the-badge)](#-themes--languages)

[**⬇ Download APK (Android)**](https://github.com/luischang07/Down-Play-Mobile/releases/latest) &nbsp;·&nbsp; [**📋 Changelog**](./docs/CHANGELOG.md) &nbsp;·&nbsp; [**🖥️ Desktop Version (Windows)**](https://github.com/Fasutto/Down-Play)

</div>

---

## 🎵 Mobile Player & Synced Lyrics

Built-in touch-first audio and video player with a swipe-minimizable sheet, docked mini-player strip, floating PiP corner, Android Picture-in-Picture (including auto-PiP on app switch), and lock-screen / notification transport controls (`Media3`):

- **Synced lyrics:** Embedded ID3/LRC tags, sidecar `.lrc` persistence across restarts, and LRCLIB search with **Original**, **Dual** (translation beneath each line), or **Translated** view across 9 languages.
- **Fullscreen modes:** Horizontal video & audio fullscreen with smooth rotation and double-tap `±5s` / horizontal swipe scrubbing, plus standalone orientation-aware synced lyrics fullscreen.
- **Sync & manual lyrics:** Per-track `±0.5s` offset adjustment, LRCLIB manual search, and `.lrc` file import.
- **Persistent playback state:** Saves playback position (`Resume from` swipeable prompt), subtitle toggle & preferred language across tracks, shuffle history, repeat modes, and minimized player state across app restarts.

---

## ⬇ Downloads & Android Engine

- **Fast YouTube challenge solving:** Uses Android's Chromium **V8 JIT** (`androidx.javascriptengine`) over an ephemeral localhost bridge with RAM/disk player caching, persistent `yt-dlp` cache, and automatic IPv4 preference (`--force-ipv4`) to prevent Android IPv6 timeouts.
- **Video & audio:** Download up to 4K UHD (2160p) `MP4` video or `MP3` audio with embedded cover art, metadata, and optional subtitle sidecars (`VTT`/`SRT`).
- **Mobile workflow:** Android Share-to-app intent support, automatic clipboard link detection, auto-growing bottom URL/search bar, swipe-to-dismiss recent links, millisecond (`MM:SS.mmm`) clip trimming, SponsorBlock, chapter splitting, batch URLs, and background foreground-service downloads (`1`–`5`, `10`, `15` concurrent tasks or pause/resume).

---

## 📥 Playlist Import & Library

- **External playlist import:** Import public or signed-in playlists from **Spotify**, **Apple Music**, **Amazon Music**, **Deezer**, or local **CSV / M3U / M3U8 / TXT** files with format-aware matching and duplicate detection.
- **Public & private storage:** Saves downloads via Android `MediaStore` into public `Music/Down-Play` and `Movies/Down-Play` folders (or app-private storage) and streams local files over `http://local-media.localhost/` with HTTP Range seeking.
- **Library management:** Persisted grid and list views, swipe-left actions (add to playlist / 1s guarded confirm delete), custom playlists, and touch drag-and-drop / JSON playlist ordering (`.downplay-order.json`).

---

## 🎨 Themes & Languages

Includes **7 themes** (**Dark**, **Light**, **Ice Cream**, **OLED**, **Midnight**, **Forest**, **Amethyst**) plus **System** auto-detection, and **9 languages** (`EN`, `ES`, `ZH`, `HI`, `AR`, `FR`, `PT`, `KO`, `JA`) — see [Themes Reference](./docs/THEMES.md).

---

## 🚀 Getting Started

1. Open the [**Latest Release**](https://github.com/luischang07/Down-Play-Mobile/releases/latest) page on your Android device (Android 8.0 / API 26 or newer).
2. Download the APK (`app-universal-debug.apk` or ABI-split APK) and allow installing from unknown sources if prompted.
3. Grant media/storage and notification permissions so downloads appear in `Music/Down-Play` & `Movies/Down-Play` and background notifications stay visible.
4. Share a link from YouTube/social apps, copy a supported URL to your clipboard, or open **Import playlist**.

---

<details>
<summary><b>👆 Mobile Gestures</b></summary>

<br />

| Gesture | Where | Action |
| :--- | :--- | :--- |
| Swipe down on player header | Player Sheet | Minimize to mini-player strip |
| Swipe left / right horizontally | Video / Audio Stage | Scrub playback timeline |
| Double-tap left / right side | Video / Audio Stage | Seek `-5s` / `+5s` |
| Swipe left on row | Library List View | Reveal Playlist / Delete actions |
| Long-press card | Library View | Enter multi-select mode |
| Long-press or grip drag | Edit Order Modal | Reorder playlist tracks |
| Swipe left or right | Recent URL Cards / Resume Prompt | Dismiss or remove item |
| Drag edge or swipe right | Workspace | Open 3D push-aside navigation drawer |

</details>

<details>
<summary><b>💡 Tips & Troubleshooting</b></summary>

<br />

- **Preventing YouTube bot checks or age-restricted errors:** Open **Settings → YouTube account** and sign in with the built-in browser (`cookies.txt` export), or clear logins anytime from Settings.
- **Private Spotify / Apple Music / Amazon Music playlists:** Use the **Sign in** button inside **Import playlist**, then retry.
- **Engine updates:** You can update `yt-dlp` inside **Settings** without waiting for a new APK release.

</details>

---

## 🖥️ Platform Support

- **Android (8.0+ / API 26):** Available now ([**Download APK**](https://github.com/luischang07/Down-Play-Mobile/releases/latest)).
- **Windows (10 / 11):** Available via [**Down-Play Desktop**](https://github.com/Fasutto/Down-Play) ([**Download Desktop Release**](https://github.com/Fasutto/Down-Play/releases/latest)).

---

<div align="center">

<sub>
  <b>For Developers:</b>
  <a href="./docs/DEVELOPMENT.md">Development &amp; Build</a> ·
  <a href="./docs/ARCHITECTURE.md">Architecture</a> ·
  <a href="./docs/RELEASING.md">Releasing</a> ·
  <a href="./docs/CHANGELOG.md">Changelog</a> ·
  <a href="./SECURITY.md">Security</a>
</sub>

</div>
