/* SoundTime Listing — directory rendering and interaction. */
(() => {
  "use strict";

  const REFRESH_INTERVAL = 60_000;
  const SEARCH_DELAY = 150;
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const systemTheme = matchMedia("(prefers-color-scheme: light)");

  const elements = {
    nodes: document.getElementById("nodes-list"),
    empty: document.getElementById("empty-state"),
    error: document.getElementById("error-state"),
    summary: document.getElementById("results-summary"),
    search: document.getElementById("search-input"),
    searchClear: document.getElementById("search-clear"),
    sort: document.getElementById("sort-select"),
    theme: document.getElementById("theme-toggle"),
    themeColor: document.getElementById("theme-color"),
    language: document.getElementById("language-select"),
    statsPanel: document.getElementById("stats-panel"),
    copyStatus: document.getElementById("copy-status")
  };

  const state = {
    nodes: [],
    stats: null,
    status: "loading",
    hasLoaded: false,
    statsAnimated: false,
    refreshError: false,
    search: "",
    openOnly: false,
    p2pOnly: false,
    showOffline: false,
    sort: "tracks"
  };

  let searchTimer = 0;
  let loadPromise = null;
  let statsAnimation = 0;
  const copyTimers = new WeakMap();

  const copyIcon = '<svg class="icon-copy" viewBox="0 0 20 20" fill="none" aria-hidden="true"><rect x="7" y="7" width="9" height="9" rx="2" stroke="currentColor" stroke-width="1.5"/><path d="M13 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2" stroke="currentColor" stroke-width="1.5"/></svg>';
  const checkIcon = '<svg class="icon-check" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="m4 10 4 4 8-8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  function locale() {
    return getLanguage() === "fr" ? "fr-FR" : "en";
  }

  function escapeHtml(value) {
    const entities = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
    return String(value ?? "").replace(/[&<>"']/g, (character) => entities[character]);
  }

  function numeric(value) {
    const number = Number(value);
    return Number.isFinite(number) && number > 0 ? number : 0;
  }

  function formatNumber(value) {
    const number = numeric(value);
    const compact = new Intl.NumberFormat(locale(), { maximumFractionDigits: 1 });
    if (number >= 1_000_000) return `${compact.format(number / 1_000_000)}M`;
    if (number >= 1_000) return `${compact.format(number / 1_000)}K`;
    return new Intl.NumberFormat(locale(), { maximumFractionDigits: 0 }).format(number);
  }

  function parseUTC(value) {
    if (!value) return null;
    let normalized = String(value).trim().replace(" ", "T");
    if (!/(?:Z|[+-]\d{2}:?\d{2})$/i.test(normalized)) normalized += "Z";
    const date = new Date(normalized);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  function timeAgo(value) {
    const date = parseUTC(value);
    if (!date) return t("time.unknown");

    const elapsed = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
    if (elapsed < 45) return t("time.justNow");

    const units = [
      ["year", 31_536_000],
      ["month", 2_592_000],
      ["week", 604_800],
      ["day", 86_400],
      ["hour", 3_600],
      ["minute", 60],
      ["second", 1]
    ];
    const [unit, size] = units.find(([, seconds]) => elapsed >= seconds) || units[units.length - 1];
    return new Intl.RelativeTimeFormat(locale(), { numeric: "always" }).format(-Math.floor(elapsed / size), unit);
  }

  function downDuration(value) {
    const date = parseUTC(value);
    if (!date) return "";

    const elapsedMinutes = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60_000));
    const hours = Math.floor(elapsedMinutes / 60);
    if (hours < 1) return t("time.lessThanHour");
    if (hours < 24) return t("time.hours", { count: hours });

    const days = Math.floor(hours / 24);
    const remainingHours = hours % 24;
    return remainingHours
      ? t("time.daysHours", { days, hours: remainingHours })
      : t("time.days", { count: days });
  }

  function plural(count, singular, pluralForm) {
    const category = new Intl.PluralRules(locale()).select(count);
    return t(category === "one" ? singular : pluralForm, { count });
  }

  function nodeName(node) {
    return String(node.name || node.domain || "SoundTime");
  }

  function nodeTimestamp(node) {
    return node.last_seen || node.last_healthy || "";
  }

  function renderNodeTime(node, isOnline) {
    if (isOnline) {
      const seen = nodeTimestamp(node);
      const label = parseUTC(seen)
        ? t("node.lastSeen", { time: timeAgo(seen) })
        : t("node.seenUnknown");
      return `<span class="node-time">${escapeHtml(label)}</span>`;
    }

    const duration = downDuration(node.down_since);
    const label = duration ? t("node.downFor", { duration }) : t("node.downUnknown");
    return `<span class="node-time down-info">${escapeHtml(label)}</span>`;
  }

  function renderNode(node) {
    const isOnline = node.is_online === true;
    const isOpen = node.open_registration === true;
    const hasP2p = node.p2p_enabled === true;
    const name = nodeName(node);
    const domain = String(node.domain || "");
    const description = String(node.description || "").trim();
    const version = String(node.version || "").trim().replace(/^v/i, "");
    const peerId = hasP2p ? String(node.p2p_node_id || "") : "";
    const protocol = /^(?:localhost|127(?:\.\d{1,3}){3}|\[::1\])(?::\d+)?$/i.test(domain) ? "http" : "https";
    const visitUrl = `${protocol}://${domain}`;
    const tracks = numeric(node.track_count);
    const users = numeric(node.user_count);

    const tags = [];
    if (version) {
      tags.push(`<span class="tag version" aria-label="${escapeHtml(t("node.version", { version }))}">${escapeHtml(t("node.versionTag", { version }))}</span>`);
    }
    tags.push(`<span class="tag ${isOpen ? "open" : "closed"}">${escapeHtml(t(isOpen ? "node.open" : "node.inviteOnly"))}</span>`);
    if (hasP2p) tags.push('<span class="tag p2p">P2P</span>');

    const peerBlock = peerId ? `
      <div class="node-peer-id">
        <span class="peer-id-label">${escapeHtml(t("node.peerId"))}</span>
        <div class="peer-id-row">
          <code class="peer-id-value" title="${escapeHtml(peerId)}">${escapeHtml(peerId)}</code>
          <button class="copy-btn" type="button" data-peer-id="${escapeHtml(peerId)}" aria-label="${escapeHtml(t("node.copyPeerId"))}" title="${escapeHtml(t("node.copyPeerId"))}">
            ${copyIcon}${checkIcon}
          </button>
        </div>
      </div>` : "";

    return `
      <article class="node-card${isOnline ? "" : " offline"}">
        <div class="node-header">
          <div class="node-identity">
            <h3 class="node-name">${escapeHtml(name)}</h3>
            <code class="node-domain">${escapeHtml(domain)}</code>
          </div>
          <span class="node-status ${isOnline ? "online" : "offline"}">
            <span class="status-dot" aria-hidden="true"></span>${escapeHtml(t(isOnline ? "node.online" : "node.offline"))}
          </span>
        </div>

        <p class="node-description${description ? "" : " no-description"}">${escapeHtml(description || t("node.noDescription"))}</p>
        <div class="node-tags">${tags.join("")}</div>

        <div class="node-stats">
          <span class="node-stat"><strong>${escapeHtml(formatNumber(tracks))}</strong><span>${escapeHtml(plural(tracks, "node.track", "node.tracks"))}</span></span>
          <span class="node-stat"><strong>${escapeHtml(formatNumber(users))}</strong><span>${escapeHtml(plural(users, "node.user", "node.users"))}</span></span>
        </div>
        ${peerBlock}

        <div class="node-footer">
          ${renderNodeTime(node, isOnline)}
          <a class="visit-btn" href="${escapeHtml(visitUrl)}" target="_blank" rel="noopener noreferrer" aria-label="${escapeHtml(t("node.visitLabel", { name }))}">
            ${escapeHtml(t("node.visit"))}
            <svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M4 12 12 4M5 4h7v7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </a>
        </div>
      </article>`;
  }

  function normalize(value) {
    return String(value || "")
      .toLocaleLowerCase(locale())
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
  }

  function getFilteredNodes() {
    const query = normalize(state.search).trim();
    const collator = new Intl.Collator(locale(), { sensitivity: "base", numeric: true });
    const compareNames = (a, b) => collator.compare(nodeName(a), nodeName(b)) || collator.compare(a.domain || "", b.domain || "");

    return state.nodes
      .filter((node) => {
        if (!state.showOffline && node.is_online !== true) return false;
        if (state.openOnly && node.open_registration !== true) return false;
        if (state.p2pOnly && node.p2p_enabled !== true) return false;
        if (query && !normalize(`${node.name || ""} ${node.domain || ""} ${node.description || ""}`).includes(query)) return false;
        return true;
      })
      .sort((a, b) => {
        let difference = 0;
        if (state.sort === "users") difference = numeric(b.user_count) - numeric(a.user_count);
        if (state.sort === "name") return compareNames(a, b);
        if (state.sort === "recent") {
          const aDate = parseUTC(nodeTimestamp(a));
          const bDate = parseUTC(nodeTimestamp(b));
          difference = (bDate ? bDate.getTime() : 0) - (aDate ? aDate.getTime() : 0);
        }
        if (state.sort === "tracks") difference = numeric(b.track_count) - numeric(a.track_count);
        return difference || compareNames(a, b);
      });
  }

  function updateSummary(count) {
    if (state.refreshError) {
      elements.summary.textContent = t("results.refreshFailed");
      return;
    }
    const key = new Intl.PluralRules(locale()).select(count) === "one" ? "results.countOne" : "results.countOther";
    elements.summary.textContent = t(key, { count: new Intl.NumberFormat(locale()).format(count) });
  }

  function renderNodes() {
    if (state.status !== "ready") return;
    const filtered = getFilteredNodes();

    elements.nodes.setAttribute("aria-busy", "true");
    elements.error.hidden = true;
    elements.empty.hidden = filtered.length > 0;
    elements.nodes.hidden = filtered.length === 0;
    elements.nodes.innerHTML = filtered.map(renderNode).join("");
    elements.nodes.setAttribute("aria-busy", "false");
    updateSummary(filtered.length);
  }

  function renderSkeletons() {
    state.status = "loading";
    elements.error.hidden = true;
    elements.empty.hidden = true;
    elements.nodes.hidden = false;
    elements.nodes.setAttribute("aria-busy", "true");
    elements.summary.textContent = t("results.loading");
    elements.nodes.innerHTML = Array.from({ length: 6 }, () => `
      <article class="node-card skeleton-card" aria-hidden="true">
        <div class="sk-head"><div class="skeleton sk-title"></div><div class="skeleton sk-status"></div></div>
        <div class="skeleton sk-domain"></div>
        <div class="skeleton sk-description"></div>
        <div class="skeleton sk-tags"></div>
        <div class="skeleton sk-stats"></div>
        <div class="skeleton sk-peer"></div>
        <div class="skeleton sk-footer"></div>
      </article>`).join("");
  }

  function renderError() {
    state.status = "error";
    elements.nodes.innerHTML = "";
    elements.nodes.hidden = true;
    elements.nodes.setAttribute("aria-busy", "false");
    elements.empty.hidden = true;
    elements.error.hidden = false;
    elements.summary.textContent = "";
  }

  function updateStats(stats, allowAnimation = false) {
    state.stats = stats;
    if (statsAnimation) cancelAnimationFrame(statsAnimation);
    statsAnimation = 0;

    const targets = [
      [document.getElementById("stat-nodes"), numeric(stats.online_nodes)],
      [document.getElementById("stat-tracks"), numeric(stats.total_tracks)],
      [document.getElementById("stat-users"), numeric(stats.total_users)]
    ];
    const shouldAnimate = allowAnimation && !state.statsAnimated && !reducedMotion.matches;
    state.statsAnimated = true;

    if (!shouldAnimate) {
      targets.forEach(([element, value]) => { element.textContent = formatNumber(value); });
      elements.statsPanel.setAttribute("aria-busy", "false");
      return;
    }

    elements.statsPanel.setAttribute("aria-busy", "true");
    const startedAt = performance.now();
    const duration = 1100;

    function frame(now) {
      if (reducedMotion.matches) {
        targets.forEach(([element, value]) => { element.textContent = formatNumber(value); });
        elements.statsPanel.setAttribute("aria-busy", "false");
        statsAnimation = 0;
        return;
      }

      const progress = Math.min(1, (now - startedAt) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      targets.forEach(([element, value]) => { element.textContent = formatNumber(Math.round(value * eased)); });
      if (progress < 1) {
        statsAnimation = requestAnimationFrame(frame);
      } else {
        statsAnimation = 0;
        elements.statsPanel.setAttribute("aria-busy", "false");
      }
    }

    statsAnimation = requestAnimationFrame(frame);
  }

  async function fetchJson(path) {
    const response = await fetch(path, {
      headers: { Accept: "application/json" },
      cache: "no-store"
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  }

  function loadData() {
    if (loadPromise) return loadPromise;
    if (!state.hasLoaded) renderSkeletons();

    loadPromise = (async () => {
      const [nodesResult, statsResult] = await Promise.allSettled([
        fetchJson("/api/nodes?include_offline=true"),
        fetchJson("/api/stats")
      ]);

      if (statsResult.status === "fulfilled" && statsResult.value && typeof statsResult.value === "object") {
        updateStats(statsResult.value, !state.statsAnimated);
      } else {
        console.error("Failed to load network statistics:", statsResult.reason);
      }

      if (nodesResult.status === "fulfilled" && nodesResult.value && Array.isArray(nodesResult.value.nodes)) {
        state.nodes = nodesResult.value.nodes;
        state.hasLoaded = true;
        state.status = "ready";
        state.refreshError = false;
        renderNodes();
      } else {
        console.error("Failed to load nodes:", nodesResult.reason || new Error("Invalid API response"));
        state.refreshError = state.hasLoaded;
        if (state.hasLoaded) {
          state.status = "ready";
          renderNodes();
        } else {
          renderError();
        }
      }
    })().finally(() => {
      loadPromise = null;
    });

    return loadPromise;
  }

  function renderLocalizedContent() {
    if (state.status === "ready") renderNodes();
    if (state.status === "loading") elements.summary.textContent = t("results.loading");
    if (state.status === "error") elements.summary.textContent = "";
    if (state.stats) updateStats(state.stats, false);
  }

  async function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return;
    }

    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.readOnly = true;
    textarea.style.cssText = "position:fixed;left:-9999px;opacity:0";
    document.body.appendChild(textarea);
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const copied = document.execCommand("copy");
    textarea.remove();
    if (!copied) throw new Error("Clipboard unavailable");
  }

  function showCopyFeedback(button, success) {
    const previousTimer = copyTimers.get(button);
    if (previousTimer) clearTimeout(previousTimer);

    const isPeer = button.hasAttribute("data-peer-id");
    const defaultLabel = t(isPeer ? "node.copyPeerId" : "actions.copyCode");
    const feedbackLabel = success
      ? t(isPeer ? "node.copied" : "actions.copied")
      : t("actions.copyFailed");

    button.classList.remove("is-copied", "copy-failed");
    button.classList.add(success ? "is-copied" : "copy-failed");
    button.setAttribute("aria-label", feedbackLabel);
    button.title = feedbackLabel;
    const textLabel = button.querySelector("[data-copy-label]");
    if (textLabel) textLabel.textContent = feedbackLabel;
    elements.copyStatus.textContent = feedbackLabel;

    const timer = setTimeout(() => {
      button.classList.remove("is-copied", "copy-failed");
      button.setAttribute("aria-label", defaultLabel);
      button.title = defaultLabel;
      if (textLabel) textLabel.textContent = t("actions.copy");
      copyTimers.delete(button);
    }, 2000);
    copyTimers.set(button, timer);
  }

  function applyTheme(theme, persist = false) {
    const nextTheme = theme === "light" ? "light" : "dark";
    document.documentElement.dataset.theme = nextTheme;
    elements.theme.setAttribute("aria-pressed", String(nextTheme === "light"));
    elements.themeColor.content = nextTheme === "light" ? "#f7f7fb" : "#0a0a0b";
    if (persist) {
      try { localStorage.setItem("st-theme", nextTheme); } catch (_) { /* Theme remains active for this session. */ }
    }
  }

  function storedTheme() {
    try { return localStorage.getItem("st-theme"); } catch (_) { return null; }
  }

  function resetFilters() {
    clearTimeout(searchTimer);
    Object.assign(state, { search: "", openOnly: false, p2pOnly: false, showOffline: false, sort: "tracks" });
    elements.search.value = "";
    elements.searchClear.hidden = true;
    elements.sort.value = "tracks";
    document.querySelectorAll("[data-filter]").forEach((button) => button.setAttribute("aria-pressed", "false"));
    renderNodes();
    elements.search.focus({ preventScroll: true });
  }

  // Controls and search remain session-local; only theme and language are persisted.
  elements.search.addEventListener("input", () => {
    state.search = elements.search.value;
    elements.searchClear.hidden = !state.search;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(renderNodes, SEARCH_DELAY);
  });

  elements.searchClear.addEventListener("click", () => {
    clearTimeout(searchTimer);
    state.search = "";
    elements.search.value = "";
    elements.searchClear.hidden = true;
    renderNodes();
    elements.search.focus();
  });

  document.querySelectorAll("[data-filter]").forEach((button) => {
    button.addEventListener("click", () => {
      const active = button.getAttribute("aria-pressed") !== "true";
      button.setAttribute("aria-pressed", String(active));
      if (button.dataset.filter === "open") state.openOnly = active;
      if (button.dataset.filter === "p2p") state.p2pOnly = active;
      if (button.dataset.filter === "offline") state.showOffline = active;
      renderNodes();
    });
  });

  elements.sort.addEventListener("change", () => {
    state.sort = elements.sort.value;
    renderNodes();
  });

  document.getElementById("reset-filters").addEventListener("click", resetFilters);
  document.getElementById("retry-button").addEventListener("click", loadData);

  elements.theme.addEventListener("click", () => {
    applyTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark", true);
  });

  elements.language.addEventListener("change", () => setLanguage(elements.language.value));

  document.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-peer-id], [data-copy-target]");
    if (!button) return;

    let text = button.dataset.peerId || "";
    if (button.dataset.copyTarget) {
      const target = document.getElementById(button.dataset.copyTarget);
      text = target ? target.textContent : "";
    }
    if (!text) return;

    try {
      await copyText(text);
      showCopyFeedback(button, true);
    } catch (error) {
      console.error("Clipboard error:", error);
      showCopyFeedback(button, false);
    }
  });

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) loadData();
  });

  setInterval(() => {
    if (!document.hidden) loadData();
  }, REFRESH_INTERVAL);

  const onSystemThemeChange = (event) => {
    if (!storedTheme()) applyTheme(event.matches ? "light" : "dark");
  };
  if (typeof systemTheme.addEventListener === "function") systemTheme.addEventListener("change", onSystemThemeChange);
  else systemTheme.addListener(onSystemThemeChange);

  document.getElementById("current-year").textContent = String(new Date().getFullYear());
  applyTheme(document.documentElement.dataset.theme || (systemTheme.matches ? "light" : "dark"));
  window.SoundTimeDirectory = { render: renderLocalizedContent };
  applyI18n();
  loadData();
})();
