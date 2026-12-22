# Releasing Down-Play Mobile

This guide covers version bumping, pre-release verification, and publishing Android APK releases for **Down-Play Mobile**.

---

## 1. Pre-Release Verification

Before bumping or publishing a release, verify tests and TypeScript compilation pass cleanly:

```powershell
# Node domain & UI tests (78 tests)
pnpm test

# Frontend TypeScript check & Vite bundle
pnpm exec tsc --noEmit
pnpm build

# Rust library unit tests (45 active tests)
cargo test --lib --manifest-path src-tauri/Cargo.toml
```

---

## 2. Bump Version & Update Changelog

Use `scripts/bump-version.mjs` via `pnpm version:bump` to update all versioned files together (`package.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, and `src-tauri/Cargo.lock`):

```powershell
# Preview changes without modifying files
pnpm version:bump patch --dry-run

# Apply a patch, minor, major, or explicit version bump
pnpm version:bump patch
```

Then update [`docs/CHANGELOG.md`](./CHANGELOG.md) with the release notes and commit:

```powershell
git add package.json src-tauri/tauri.conf.json src-tauri/Cargo.toml src-tauri/Cargo.lock docs/CHANGELOG.md
git commit -m "chore(release): vX.Y.Z"
```

---

## 3. Build & Publish Android APK

```powershell
# Universal APK (compatible with arm64-v8a, armeabi-v7a, x86, and x86_64)
pnpm tauri:android:build
```

Create and upload the GitHub Release (using GitHub CLI):

```powershell
git tag vX.Y.Z
git push origin HEAD vX.Y.Z
gh release create vX.Y.Z ./src-tauri/gen/android/app/build/outputs/apk/universal/debug/app-universal-debug.apk --title "Down-Play Mobile vX.Y.Z" --notes-file ./docs/CHANGELOG.md
```
