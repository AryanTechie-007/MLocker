---
name: mlocker-release-ship
description: >-
  End-to-end MLocker release workflow: bump versions consistently across desktop,
  Android, extension, docs, and release script; run verification; commit and push
  to main; package Windows installer and Chromium/Firefox extensions; wait for
  GitHub Actions CI and download the Android APK; tag v<version>; publish the
  GitHub Release; and verify all uploaded assets. Use after completing any
  codebase change in MLocker (unless the user asks not to ship yet).
---

# MLocker Release & Ship Skill

Follow this checklist every time code changes are finalized in MLocker (unless the user explicitly opts out of shipping). Docs-, rule-, or skill-only edits commit and push to `main` without bumping the app version or cutting a binary release.

## 1. Choose & Bump the Version

- Use the version the user requests; otherwise default to a **patch** bump for small fixes and a **minor** bump for new features or major fixes.
- Update all release metadata files together:
  1. `package.json` — `"version": "<X.Y.Z>"`
  2. `extension/manifest.json` — `"version": "<X.Y.Z>"`
  3. `android/app/build.gradle.kts` — increment `versionCode` by 1 and set `versionName = "<X.Y.Z>"`
  4. `CHANGELOG.md` — prepend `## [<X.Y.Z>] — <YYYY-MM-DD>` summary
  5. `implementation-plan.md` — update `Status`, `Current position`, and Section 11/12 progress summary
  6. `docs/index.html` — update version pill, download URLs (`v<X.Y.Z>` and `<X.Y.Z>`), and Quick Setup section
  7. `scripts/publish-release.mjs` — update release title and `Highlights in v<X.Y.Z>:` notes
- **Do NOT touch** `android/build.gradle.kts` (`version "2.0.0"` there pins Kotlin/Compose/Serialization/KSP plugins, not the app version).
- Leave `package-lock.json` untouched unless dependencies changed.

## 2. Verify Locally Before Pushing

Run in PowerShell 5.1 (use `;` and check `$LASTEXITCODE`, never `&&`):
1. `npx tsc --noEmit`
2. `npm run lint`
3. `npm test` (re-run any isolated 5s CPU-contention timeout test if one occurs under parallel load, e.g. `tests/api/data-export-import.test.ts`)
4. `npm run build`

Check `git status` and `git diff` to ensure no secrets, `.env` files, `.db` files, or stray artifacts are staged.

## 3. Commit & Push to `main`

```powershell
git add <changed files>
git commit -m "feat(v<X.Y.Z>): <concise summary>"   # or fix(v<X.Y.Z>): ...
git push origin main
```

## 4. Package Local Artifacts & Watch CI in Parallel

1. **Extensions & Windows installer (local):**
   ```powershell
   npm run extension:pack
   npm run extension:pack:firefox
   npm run electron:dist
   ```
   Produces in `dist/`:
   - `media-locker-extension-<X.Y.Z>.zip`
   - `media-locker-extension-firefox-<X.Y.Z>.zip`
   - `Media-Locker-Setup-<X.Y.Z>.exe`
   - `Media-Locker-Setup-<X.Y.Z>.exe.blockmap`
   - `latest.yml`
2. **GitHub Actions CI (`ci.yml`):**
   - Find the run ID for the pushed commit:
     `gh run list --workflow=ci.yml --commit <sha> --json databaseId --jq '.[0].databaseId'`
   - Watch it to completion:
     `gh run watch <run-id> --interval 15`
   - Confirm **all 4 jobs** report `success`:
     - `Build and Test (Linux)`
     - `E2E Smoke Tests (Playwright)`
     - `Electron Windows Package & Runtime Validation`
     - `Android Build & Unit Tests`
   - If any job fails, **stop before tagging or publishing** and report/fix the failure.

## 5. Download CI Android APK, Tag & Publish Release

Because local machines may not have a JDK/Android build environment, pull the APK from the passing CI run:

```powershell
Remove-Item -Recurse -Force "dist\android-ci" -ErrorAction SilentlyContinue
gh run download <run-id> -n mlocker-android-apk -D "dist\android-ci"
Copy-Item -Force "dist\android-ci\app-debug.apk" "dist\Media-Locker-Android-<X.Y.Z>.apk"
git tag -a v<X.Y.Z> -m "Media Locker v<X.Y.Z> — <short title>"
git push origin v<X.Y.Z>
node scripts/publish-release.mjs
```

## 6. Post-Release Verification

Confirm all 6 assets exist, the release is not draft/prerelease, GitHub Pages succeeded, and the working tree is clean:

```powershell
git status -s
gh release view v<X.Y.Z> --json tagName,url,isDraft,isPrerelease,assets --jq '{tag: .tagName, url: .url, draft: .isDraft, prerelease: .isPrerelease, assets: [.assets[] | {name: .name, size: .size}]}'
gh run list --workflow="pages-build-deployment" -L 1 --json status,conclusion
```

Expected assets:
- `Media-Locker-Setup-<X.Y.Z>.exe`
- `Media-Locker-Setup-<X.Y.Z>.exe.blockmap`
- `latest.yml`
- `Media-Locker-Android-<X.Y.Z>.apk`
- `media-locker-extension-<X.Y.Z>.zip`
- `media-locker-extension-firefox-<X.Y.Z>.zip`
