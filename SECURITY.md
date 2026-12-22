# Security Policy

## Supported Versions

| Version | Supported |
| :--- | :--- |
| `1.0.x` | Yes |
| `< 1.0.0` | No (please upgrade via the latest release) |

---

## Security Architecture & Trust Boundaries

**Down-Play Mobile** processes untrusted URLs, local media URIs, and third-party login/scraping web pages using explicit isolation boundaries across TypeScript, Rust, and Kotlin:

1. **SSRF & Outbound Network Allowlists** ([`src-tauri/src/application/playlist_import.rs`](./src-tauri/src/application/playlist_import.rs)):
   - External playlist fetching uses `ssrf_safe_client` with HTTP redirects disabled (`redirect::Policy::none()`) and explicit host allowlists for supported providers (Spotify, Amazon Music, Apple Music, Deezer) plus LRCLIB/YouTube endpoints.
2. **Local Media Protocol Confinement** ([`src-tauri/src/infrastructure/media_protocol.rs`](./src-tauri/src/infrastructure/media_protocol.rs)):
   - Custom `local-media://` and `http://local-media.localhost/` requests canonicalize target paths and enforce confinement to registered internal/public media roots alongside origin checks.
3. **Android WebView Scraper & Login Isolation** ([`LoginBrowserActivity.kt`](./plugins/tauri-plugin-downplay/android/src/main/java/com/downplay/plugin/LoginBrowserActivity.kt) & [`ProviderNavigationPolicy.kt`](./plugins/tauri-plugin-downplay/android/src/main/java/com/downplay/plugin/ProviderNavigationPolicy.kt)):
   - Playlist scraping and YouTube/provider sign-in run in a dedicated `LoginBrowserActivity` restricted by `ProviderNavigationPolicy` host allowlists.
   - Exported YouTube Netscape cookies (`cookies/youtube.txt`) live in app-private storage (`filesDir/cookies/`) and can be wiped anytime from **Settings** (`signOutYoutube` / `clearLoginBrowserData`).
4. **Loopback V8 JS Challenge Bridge Authentication** ([`V8ChallengeServer.kt`](./plugins/tauri-plugin-downplay/android/src/main/java/com/downplay/plugin/V8ChallengeServer.kt)):
   - The `yt-dlp` V8 challenge server binds strictly to `127.0.0.1` on an ephemeral port and authenticates requests with a per-launch random `X-DownPlay-Token` secret generated via `SecureRandom` inside a sandboxed `JavaScriptSandbox`.
5. **Safe Command & Deletion Handling** ([`YtDlpBridge.kt`](./plugins/tauri-plugin-downplay/android/src/main/java/com/downplay/plugin/YtDlpBridge.kt) & [`MediaStoreBridge.kt`](./plugins/tauri-plugin-downplay/android/src/main/java/com/downplay/plugin/MediaStoreBridge.kt)):
   - `yt-dlp` and `ffmpeg` invocations pass structured argument lists without shell interpolation, and URL inputs are validated in Rust before execution.
   - Media deletion on Android 11+ delegates to the system `MediaStore.createDeleteRequest` confirmation flow or private-dir unlinking without elevated permissions.

---

## Reporting a Vulnerability

If you discover a security vulnerability, please **do not open a public GitHub issue** with exploit details.

Instead, report it privately via **GitHub Security Advisories** on the repository (or contact the repository maintainer directly) and include:
- A clear description of the vulnerability and affected file/component
- Reproduction steps
- Affected Down-Play Mobile version (e.g., `v1.0.0`) and Android version
