/* global chrome */
const $ = (id) => document.getElementById(id);
let latest = null;

const send = (message) => chrome.runtime.sendMessage(message);

function formatSeconds(total) {
  const mins = Math.floor((total || 0) / 60);
  if (mins < 1) return "under a minute";
  const h = Math.floor(mins / 60);
  return h ? `${h} h ${mins % 60} min` : `${mins} min`;
}

function render(s) {
  latest = s;
  if (!s || s.error) {
    $("connected").hidden = true;
    $("disconnected").hidden = false;
    $("disconnected-text").textContent = s && s.error ? s.error : "Something went wrong.";
    return;
  }
  $("disconnected").hidden = s.connected;
  $("connected").hidden = !s.connected;
  if (!s.connected) {
    $("disconnected-text").textContent = s.revoked
      ? "This browser was disconnected from Media Locker. Pair it again to keep tracking."
      : "Connect this browser to Media Locker to count time on your saved sites.";
    return;
  }

  const c = s.current;
  let dot = "";
  let state = "Not on a tracked site";
  if (s.paused) {
    state = "Tracking paused";
  } else if (!s.trackingEnabled) {
    state = "Session tracking is turned off in Media Locker settings";
    dot = "warn";
  } else if (c && c.status === "active") {
    state = "Tracking";
    dot = "on";
  } else if (c) {
    state = "Paused (tab not in front, window not focused or you're idle)";
    dot = "warn";
  }
  $("dot").className = `dot ${dot}`;
  $("state").textContent = state;
  $("now").textContent = c ? c.title : "";
  $("time").textContent = c ? `${formatSeconds(c.activeSeconds)} this session` : `${s.siteCount} saved site${s.siteCount === 1 ? "" : "s"}`;
  $("pause").textContent = s.paused ? "Resume tracking" : "Pause tracking";
  $("stop").hidden = !c;

  $("choose").hidden = !s.ambiguous;
  if (s.ambiguous) {
    $("choose-domain").textContent = s.ambiguous.domain;
    const select = $("choose-select");
    select.replaceChildren(
      ...s.ambiguous.options.map((o) => {
        const opt = document.createElement("option");
        opt.value = o.userMediaId;
        opt.textContent = o.title;
        return opt;
      })
    );
  }

  $("grant").hidden = s.sitesGranted || s.origins.length === 0;
  $("grant-count").textContent = String(s.siteCount);
  $("error").hidden = !s.lastError;
  $("error").textContent = s.lastError || "";
}

async function refresh() {
  render(await send({ type: "status" }));
}

$("settings").addEventListener("click", () => chrome.runtime.openOptionsPage());
$("connect").addEventListener("click", () => chrome.runtime.openOptionsPage());
$("pause").addEventListener("click", async () => render(await send({ type: "setPaused", paused: !latest.paused })));
$("stop").addEventListener("click", async () => render(await send({ type: "stop" })));
$("choose-save").addEventListener("click", async () => {
  if (!latest || !latest.ambiguous) return;
  render(await send({ type: "choose", domain: latest.ambiguous.domain, userMediaId: $("choose-select").value }));
});
$("grant-button").addEventListener("click", () => {
  // Must be called straight from the click for Chrome to show the prompt.
  chrome.permissions.request({ origins: latest.origins }).then(refresh);
});

refresh();
setInterval(refresh, 5000);
