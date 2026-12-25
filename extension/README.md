# Media Locker Companion (browser extension)

Counts **observed active time** on the streaming, reading and game sites you
saved on your titles in Media Locker ("Where to watch / read / play" links).

## Install

1. Download `media-locker-extension-<version>.zip` from the
   [latest release](https://github.com/AryanTechie-007/MLocker/releases/latest) and unzip it.
2. Open `chrome://extensions` (or `edge://extensions`), turn on **Developer mode**
   and click **Load unpacked**. Choose the unzipped folder.
3. In Media Locker open **Settings → Browser extension → Pair a browser**.
4. In the extension's settings page enter the Media Locker address
   (`http://localhost:3000` for the desktop app) and the pairing code.
5. Click **Allow access to these sites**. Chrome asks you to confirm access to
   exactly your saved sites.

Supported:
- **Chromium:** Chrome, Edge, Brave and other Chromium browsers, version 120 or later (`media-locker-extension-<version>.zip`).
- **Firefox:** Firefox 121 or later (`media-locker-extension-firefox-<version>.zip`, load temporarily via `about:debugging` → This Firefox → Load Temporary Add-on).

## How tracking works

- **Quick-link from the popup:** While on any site you want to track, open the Media Locker toolbar popup, pick the title from your library (pre-suggested from the tab title when possible), and click **Link & track** to save the link, grant Chrome permission for that site, and start tracking immediately.
- A session runs while the active tab is on one of your saved sites and its window has focus — **even without mouse or keyboard input**, so watching a full movie or show logs accurately. It only pauses if you switch tabs, unfocus the window, lock your screen, or click Pause.
- The extension sends a heartbeat every 15 seconds. It pauses when you switch tabs/windows, lock your screen, or pause tracking; resumes when you return; and finishes the session after about five minutes away.
- **Cross-chapter & multi-title matching:** If several of your titles use the same site (e.g. a manga reader or streaming site), the extension matches automatically by:
  1. Your saved series path or sibling chapter/episode path (e.g. `/manga/sora-no-otoshimono/chapter-1` → `chapter-2`), then
  2. The browser tab's title on already-approved sites (e.g. MangaDex `/chapter/<uuid>` tabs whose title names the series), then
  3. The toolbar popup's manual picker as a fallback.
- Restarting the browser or the extension picks the open session back up
  instead of starting a duplicate.
- **Offline buffering:** If the Media Locker desktop app isn't open (or is temporarily unreachable), active sessions on your already-saved sites buffer locally in `chrome.storage.local` and sync automatically as soon as Media Locker is running again.

## Privacy

- Permissions: `activeTab` (reads the active tab only when you click the toolbar icon), `storage`, `idle`, `alarms`, plus host access that you grant
  for Media Locker's address and for your saved sites only. Without host access
  Chrome doesn't show the extension other sites' addresses at all.
- No content scripts: page content, form fields and keystrokes are never read.
- Only the matched title and timing are sent, to the Media Locker you paired with.
- The token is scoped to tracking: it can list your trackable sites/titles, link a site to a title you choose, and send session heartbeats, nothing else. Remove the browser in Media Locker's settings to revoke it immediately.

## Known limitations

- Playback state is not detected: a paused video in a focused tab still counts until you switch tabs, close it, lock your screen, or click Pause.
- Background tabs (audio playing while you work elsewhere) are not counted.
- Safari is not supported yet.
- Chrome may stop the extension's service worker between events; it wakes on
  tab and focus changes and every 30 seconds, so a heartbeat can occasionally
  arrive late and earn less credit.

## Development

`extension/lib/match.js` and `extension/lib/tracker.js` are pure modules covered
by `tests/unit/extension-companion.test.ts`; `tests/api/extension-background.test.ts`
runs the service worker against the real API with a fake `chrome`.
`npm run extension:pack` builds the release zip into `dist/`.
