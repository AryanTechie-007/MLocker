/* global chrome */
import { normalizeServerUrl, originPatterns } from "./lib/match.js";

const $ = (id) => document.getElementById(id);
let state = null;
/** Host patterns for the saved sites, ready before the click that requests them. */
let siteOrigins = [];

function showError(message) {
  $("pair-error").hidden = !message;
  $("pair-error").textContent = message || "";
}

async function render() {
  state = await chrome.runtime.sendMessage({ type: "status" });
  const cfg = await chrome.storage.local.get({ serverUrl: null, deviceName: null, sources: [] });
  const connected = Boolean(state && state.connected);
  $("pair-section").hidden = connected;
  $("connected-section").hidden = !connected;
  if (cfg.serverUrl) $("server").value = cfg.serverUrl;
  if (!connected) return;

  $("connected-server").textContent = cfg.serverUrl;
  $("connected-name").textContent = cfg.deviceName || "this browser";
  siteOrigins = originPatterns(cfg.sources);
  const domains = [...new Set(cfg.sources.map((s) => s.domain))].sort();
  $("sites-line").textContent = domains.length
    ? `${domains.length} saved site${domains.length === 1 ? "" : "s"} can be tracked.`
    : "None of your titles have a watch / read / play link yet. Add one on a title's page in Media Locker.";
  $("site-list").replaceChildren(
    ...domains.map((d) => {
      const li = document.createElement("li");
      li.textContent = d;
      return li;
    })
  );
  $("grant").hidden = domains.length === 0 || state.sitesGranted;
  $("grant-note").textContent =
    domains.length === 0 ? "" : state.sitesGranted ? "Access granted to all saved sites." : "Chrome will ask you to confirm access to exactly these sites.";
}

$("pair").addEventListener("click", () => {
  showError("");
  const serverUrl = normalizeServerUrl($("server").value);
  if (!serverUrl) {
    showError("Enter the Media Locker address, e.g. http://localhost:3000 or https://… for a hosted one.");
    return;
  }
  const code = $("code").value.trim();
  const name = $("name").value.trim() || "Chrome";
  if (!code) {
    showError("Enter the pairing code shown in Media Locker.");
    return;
  }
  // Ask for access to Media Locker itself first, straight from the click.
  chrome.permissions.request({ origins: [`${serverUrl}/*`] }).then(async (granted) => {
    if (!granted) {
      showError("The extension needs access to Media Locker's address to connect.");
      return;
    }
    $("pair").disabled = true;
    try {
      const res = await fetch(`${serverUrl}/api/devices/pair`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "omit",
        body: JSON.stringify({ code, name }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body || !body.token) {
        showError((body && body.error) || `Media Locker answered ${res.status}.`);
        return;
      }
      if (body.device && body.device.kind !== "extension") {
        showError("That code is for syncing another Media Locker. Create one under Settings → Browser extension.");
        return;
      }
      await chrome.storage.local.set({ serverUrl, token: body.token, deviceName: name, sources: [], choices: {} });
      $("code").value = "";
      await chrome.runtime.sendMessage({ type: "paired" });
      await chrome.runtime.sendMessage({ type: "refresh" });
      await render();
    } catch {
      showError(`Couldn't reach Media Locker at ${serverUrl}. Is it running?`);
    } finally {
      $("pair").disabled = false;
    }
  });
});

$("grant").addEventListener("click", () => {
  // Called straight from the click (no await before it) so Chrome shows the prompt.
  chrome.permissions.request({ origins: siteOrigins }).then(render);
});
$("refresh").addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "refresh" });
  await render();
});
$("disconnect").addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "disconnect" });
  await render();
});

render();
