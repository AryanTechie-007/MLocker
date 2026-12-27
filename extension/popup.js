/* global chrome */
const $ = (id) => document.getElementById(id);
let latest = null;
let linkPanelExpanded = false;
let qaPrefilledForUrl = null;

const send = (message) => chrome.runtime.sendMessage(message);

function formatSeconds(total) {
  const mins = Math.floor((total || 0) / 60);
  if (mins < 1) return "under a minute";
  const h = Math.floor(mins / 60);
  return h ? `${h} h ${mins % 60} min` : `${mins} min`;
}

function renderLinkOptions(titles, suggestedId, filterText) {
  const query = String(filterText || "").trim().toLowerCase();
  const filtered = query ? titles.filter((t) => t.title.toLowerCase().includes(query)) : titles;
  const select = $("link-select");
  const prev = select.value;
  select.replaceChildren(
    ...filtered.map((t) => {
      const opt = document.createElement("option");
      opt.value = t.userMediaId;
      opt.textContent = `${t.title} (${t.mediaType})`;
      return opt;
    })
  );
  if (prev && filtered.some((t) => t.userMediaId === prev)) {
    select.value = prev;
  } else if (suggestedId && filtered.some((t) => t.userMediaId === suggestedId)) {
    select.value = suggestedId;
  }
  $("link-save").disabled = filtered.length === 0;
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
  let nowText = c ? c.title : "";
  let timeText = `${s.siteCount} saved site${s.siteCount === 1 ? "" : "s"}`;

  if (s.paused) {
    state = "Tracking paused";
    if (s.matched) nowText = s.matched.title;
  } else if (!s.trackingEnabled) {
    state = "Session tracking is turned off in Media Locker settings";
    dot = "warn";
    if (s.matched) nowText = s.matched.title;
  } else if (c && c.status === "active") {
    state = c.offline ? "Tracking offline (queued)" : "Tracking";
    dot = c.offline ? "warn" : "on";
    timeText = c.offline
      ? `${formatSeconds(c.activeSeconds)} buffered · will sync when Media Locker opens`
      : `${formatSeconds(c.activeSeconds)} this session`;
  } else if (c) {
    state = c.offline
      ? "Paused offline (tab not in front, window not focused or you're idle)"
      : "Paused (tab not in front, window not focused or you're idle)";
    dot = "warn";
    timeText = c.offline
      ? `${formatSeconds(c.activeSeconds)} buffered · will sync when Media Locker opens`
      : `${formatSeconds(c.activeSeconds)} this session`;
  } else if (s.ambiguous) {
    state = "Choose which title you're on";
    dot = "warn";
    nowText = s.ambiguous.domain;
  } else if (s.matched) {
    nowText = s.matched.title;
    if (!s.sitesGranted) {
      state = "Allow access below to track";
      dot = "warn";
    } else if (s.appOffline || s.lastError) {
      state = "Media Locker isn't open";
      dot = "bad";
      timeText = "Tracking starts once Media Locker is open or window is focused";
    } else {
      state = "Tracked site ready (window not focused or idle)";
      dot = "warn";
    }
  } else if (s.appOffline) {
    timeText = `${s.siteCount} saved site${s.siteCount === 1 ? "" : "s"} · Media Locker closed (offline queue active)`;
  }

  $("dot").className = `dot ${dot}`;
  $("state").textContent = state;
  $("now").textContent = nowText;
  $("time").textContent = timeText;
  $("pause").textContent = s.paused ? "Resume tracking" : "Pause tracking";
  $("stop").hidden = !c;

  const pendingCount = Number(s.pendingCount) || 0;
  $("pending").hidden = pendingCount === 0;
  if (pendingCount > 0) {
    $("pending-text").textContent = s.appOffline
      ? `${pendingCount} offline session${pendingCount === 1 ? "" : "s"} queued — will sync automatically when Media Locker opens.`
      : `${pendingCount} offline session${pendingCount === 1 ? "" : "s"} waiting to sync.`;
  }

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

  const canLinkTab = Boolean(s.activeTab && s.activeTab.url);
  const titles = Array.isArray(s.libraryTitles) ? s.libraryTitles : [];
  const defaultLinkOpen = canLinkTab && !c && !s.ambiguous && !s.matched;
  const showLinkPanel = canLinkTab && (defaultLinkOpen || linkPanelExpanded);
  $("link-toggle-row").hidden = !canLinkTab || (!c && !s.matched) || showLinkPanel;
  $("link").hidden = !showLinkPanel;
  $("link-cancel").hidden = defaultLinkOpen;
  if (showLinkPanel) {
    $("link-domain").textContent = s.activeTab.domain;
    $("link-empty").hidden = titles.length > 0;
    $("link-filter").hidden = titles.length === 0;
    $("link-select").hidden = titles.length === 0;
    renderLinkOptions(titles, s.activeTab.suggestedUserMediaId, $("link-filter").value);
  }

  $("quick-add").hidden = !showLinkPanel;
  if (showLinkPanel && s.activeTab) {
    $("qa-domain").textContent = s.activeTab.domain;
    if (qaPrefilledForUrl !== s.activeTab.url) {
      qaPrefilledForUrl = s.activeTab.url;
      $("qa-title").value = s.activeTab.guessedTitle || "";
      $("qa-type").value = s.activeTab.guessedMediaType || "movie";
      $("qa-attach").checked = true;
      $("qa-notice").hidden = true;
    }
  }

  $("grant").hidden = s.sitesGranted || s.origins.length === 0;
  $("grant-count").textContent = String(s.siteCount);
  $("error").hidden = !s.lastError;
  $("error").textContent = s.lastError || "";
}

async function refresh(forceSync = false) {
  render(await send({ type: "status", forceSync }));
}

$("settings").addEventListener("click", () => chrome.runtime.openOptionsPage());
$("connect").addEventListener("click", () => chrome.runtime.openOptionsPage());
$("pause").addEventListener("click", async () => render(await send({ type: "setPaused", paused: !latest.paused })));
$("stop").addEventListener("click", async () => render(await send({ type: "stop" })));
$("sync-now").addEventListener("click", async () => {
  $("sync-now").disabled = true;
  try {
    render(await send({ type: "sync" }));
  } finally {
    $("sync-now").disabled = false;
  }
});
$("choose-save").addEventListener("click", async () => {
  if (!latest || !latest.ambiguous) return;
  render(await send({ type: "choose", domain: latest.ambiguous.domain, userMediaId: $("choose-select").value }));
});
$("choose-link-toggle").addEventListener("click", () => {
  linkPanelExpanded = true;
  if (latest) render(latest);
});
$("link-toggle").addEventListener("click", () => {
  linkPanelExpanded = true;
  if (latest) render(latest);
});
$("link-cancel").addEventListener("click", () => {
  linkPanelExpanded = false;
  if (latest) render(latest);
});
$("link-filter").addEventListener("input", () => {
  if (!latest || !latest.activeTab) return;
  renderLinkOptions(latest.libraryTitles || [], latest.activeTab.suggestedUserMediaId, $("link-filter").value);
});
$("link-save").addEventListener("click", () => {
  if (!latest || !latest.activeTab) return;
  const userMediaId = $("link-select").value;
  const { url, domain, origins } = latest.activeTab;
  if (!userMediaId || !url) return;
  $("link-save").disabled = true;
  // Must be called straight from the click before any await so Chrome shows the prompt.
  chrome.permissions.request({ origins }).then(async (granted) => {
    if (!granted) {
      $("error").hidden = false;
      $("error").textContent = `Access to ${domain} is required before Media Locker can track it.`;
      $("link-save").disabled = false;
      return;
    }
    const res = await send({ type: "linkSource", userMediaId, url, name: domain });
    $("link-save").disabled = false;
    if (res && res.error) {
      $("error").hidden = false;
      $("error").textContent = res.error;
      return;
    }
    linkPanelExpanded = false;
    $("link-filter").value = "";
    render(res);
  });
});
$("qa-save").addEventListener("click", () => {
  if (!latest || !latest.activeTab) return;
  const title = $("qa-title").value.trim();
  const mediaType = $("qa-type").value;
  const status = $("qa-status").value;
  const attachSource = $("qa-attach").checked;
  const { url, domain, origins } = latest.activeTab;
  if (!title) {
    $("error").hidden = false;
    $("error").textContent = "Enter a title before adding.";
    return;
  }
  $("qa-save").disabled = true;
  $("error").hidden = true;
  const runAdd = async (doAttach) => {
    const res = await send({ type: "quickAdd", title, mediaType, status, url, name: domain, attachSource: doAttach });
    $("qa-save").disabled = false;
    if (res && res.error) {
      $("error").hidden = false;
      $("error").textContent = res.error;
      return;
    }
    const info = res && res.quickAddResult;
    if (info) {
      $("qa-notice").hidden = false;
      $("qa-notice").textContent =
        `${info.created ? "Added" : "Matched"} "${info.title}"` +
        (info.sourceAttached ? " and linked this tab." : info.sourceReason ? ` (${info.sourceReason})` : ".");
    }
    qaPrefilledForUrl = null;
    linkPanelExpanded = false;
    render(res);
  };
  if (attachSource && origins && origins.length > 0) {
    // Call permissions.request synchronously from click handler so Chrome/Firefox prompts properly.
    chrome.permissions.request({ origins }).then((granted) => {
      if (!granted) {
        $("error").hidden = false;
        $("error").textContent = `Access to ${domain} was denied; adding title without automatic tracking.`;
        $("qa-attach").checked = false;
        return runAdd(false);
      }
      return runAdd(true);
    });
  } else {
    void runAdd(attachSource);
  }
});
$("grant-button").addEventListener("click", () => {
  // Must be called straight from the click for Chrome to show the prompt.
  chrome.permissions.request({ origins: latest.origins }).then(() => refresh(true));
});

refresh(true);
setInterval(() => refresh(false), 5000);
