# Setup and maintenance

## One-time: add the signing key to GitHub

The APK is signed with a release key so each new version installs over the old one
and keeps your garden. The key lives in GitHub as Actions secrets; it is never
committed to the repo.

1. On GitHub, open the repo → **Settings** → **Secrets and variables** → **Actions** →
   **New repository secret**.
2. Add these secrets (values are in the `signing-key-secrets.txt` file from Claude):
   - `ANDROID_KEYSTORE_BASE64`: the long base64 text
   - `ANDROID_KEYSTORE_PASSWORD`: the password
   - `ANDROID_KEY_ALIAS`: `garden`
3. Go to **Actions** → **Build APK** → **Run workflow**.

Keep a private backup of the secrets file (a password manager is ideal). If the key is
lost, future versions can't install over the existing app: you'd have to save a backup
file, uninstall, install the new version and restore.

## Getting the app

Each build publishes a GitHub Release named "Garden Planner 1.0.N" with the APK attached.
Open **Releases** on the phone, download the `.apk` and open it. Android asks once to
allow installs from the browser.

## Where the data lives

- The planner keeps everything in the app's own storage on the phone. It never goes online
  (the app has no internet permission).
- `web/seed.json` is the starting garden, used only the first time the app opens on a phone
  with no saved garden. It was exported from the Claude-hosted planner on 2026-12-01.
- **Frost dates & yard → Backup** saves or copies everything; **Restore** replaces it.

## Repo layout

- `web/`: the app (one HTML file plus `fonts.css` and `seed.json`). Open `web/index.html`
  through a local web server to try it in a desktop browser.
- `android/`: the minimal Android shell (one WebView activity).
- `.github/workflows/build-apk.yml`: builds the signed APK and publishes the Release.
  It also bundles the Alegreya Sans font so the app looks right offline.
