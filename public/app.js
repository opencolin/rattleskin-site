const SUPPORTED = ["en", "zh", "ko", "pt", "ru"];
const urlLang = new URLSearchParams(location.search).get("lang");
const savedLang = localStorage.getItem("rattleskin_lang");
const initialLang = SUPPORTED.includes(urlLang)
  ? urlLang
  : SUPPORTED.includes(savedLang)
    ? savedLang
    : "en";

const state = {
  lang: initialLang,
  kind: ["pr", "issue"].includes(new URLSearchParams(location.search).get("kind") || "") ? new URLSearchParams(location.search).get("kind") : "all",
  repo: "",
  q: "",
  translateTitles: true,
  translations: {}, // { [lang]: { [origText]: { translated, source, changed } } }
  items: [],
  overview: null,
};

function t(key) {
  const dict = (window.RATTLESKIN_I18N && window.RATTLESKIN_I18N[state.lang]) || window.RATTLESKIN_I18N.en;
  return dict[key] ?? window.RATTLESKIN_I18N.en[key] ?? key;
}

function applyTranslations() {
  document.documentElement.lang = state.lang;
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    const key = el.getAttribute("data-i18n");
    if (key) el.textContent = t(key);
  });
  document.querySelectorAll("[data-i18n-html]").forEach((el) => {
    const key = el.getAttribute("data-i18n-html");
    if (key) el.innerHTML = t(key);
  });
  document.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
    const key = el.getAttribute("data-i18n-placeholder");
    if (key) el.setAttribute("placeholder", t(key));
  });
  const translateBtn = document.getElementById("translate-btn");
  if (translateBtn) {
    translateBtn.classList.toggle("active", state.translateTitles);
    translateBtn.textContent = state.translateTitles ? t("queue.showingTranslated") : t("queue.translateBtn");
  }
}

function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function relTime(iso) {
  if (!iso) return "never";
  const diff = Math.max(0, Date.now() - Date.parse(iso));
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

function boundaryClass(boundary) {
  if (boundary === "Verified to x86") return "verified";
  if (boundary === "AnTT Kernel Checked" || boundary === "Spec Check Only") return "antt";
  return "unproved";
}

function renderOverview() {
  const data = state.overview;
  if (!data) return;

  const totalStars = (data.repos || []).reduce((acc, r) => acc + (Number(r.stars) || 0), 0);
  const totalForks = (data.repos || []).reduce((acc, r) => acc + (Number(r.forks) || 0), 0);
  const elStars = document.getElementById("stat-stars");
  const elForks = document.getElementById("stat-forks");
  if (elStars) elStars.textContent = totalStars.toLocaleString();
  if (elForks) elForks.textContent = totalForks.toLocaleString();
  document.getElementById("stat-repos").textContent = data.counts.repos;
  document.getElementById("stat-prs").textContent = data.counts.openPrs;
  document.getElementById("stat-issues").textContent = data.counts.openIssues;
  document.getElementById("stat-projects").textContent = data.counts.projects;

  const select = document.getElementById("repo-filter");
  const prev = select.value;
  select.innerHTML = `<option value="">${esc(t("queue.allRepos"))} (${data.repos.length})</option>` +
    data.repos.map((r) => `<option value="${esc(r.full_name)}">${esc(r.full_name)}</option>`).join("");
  select.value = prev;

  const reposGrid = document.getElementById("repos-grid");
  reposGrid.innerHTML = data.repos.map((r) => `
    <article class="card">
      <div class="card-top">
        <a class="repo-name" href="${esc(r.html_url)}" target="_blank" rel="noreferrer">${esc(r.full_name)} ↗</a>
        ${r.is_upstream ? `<span class="badge verified">${esc(t("repos.upstream"))}</span>` : `<span class="badge unproved">${esc(t("repos.community"))}</span>`}
      </div>
      <p class="card-desc">${esc(r.description || "No description provided on GitHub.")}</p>
      <div class="card-foot">
        <span>★ ${Number(r.stars || 0).toLocaleString()} · ${Number(r.open_issues_count || 0)} ${esc(t("repos.open"))}</span>
        <span>${esc(t("repos.synced"))} ${relTime(r.last_synced_at)}</span>
      </div>
    </article>
  `).join("");

  const projectsGrid = document.getElementById("projects-grid");
  const boundaryGlyph = (b) =>
    b === "Verified to x86" ? "◈◈◈" :
    b === "AnTT Kernel Checked" ? "◈◈" :
    b === "Spec Check Only" ? "◈" : "◇";

  projectsGrid.innerHTML = data.projects.map((p) => `
    <article class="card ${p.proof_boundary === "Verified to x86" ? "scale-corner" : ""}">
      <div class="card-top">
        <a class="repo-name" href="${esc(p.repo_url)}" target="_blank" rel="noreferrer">${esc(p.name)} ↗</a>
        <span class="badge ${boundaryClass(p.proof_boundary)}"><span class="badge-glyph">${boundaryGlyph(p.proof_boundary)}</span>${esc(p.proof_boundary)}</span>
      </div>
      <p class="card-desc"><strong>${esc(p.tagline)}</strong> — ${esc(p.description)}</p>
      ${p.proof_notes ? `<div class="proof-note">${esc(p.proof_notes)}</div>` : ""}
      <div class="card-foot">
        <span>${esc(p.category)}</span>
        <span>${p.author_handle ? `@${esc(p.author_handle)}` : "community"}</span>
      </div>
    </article>
  `).join("");
}

const expandedIds = new Set();

function renderQueue() {
  const list = document.getElementById("queue-list");
  const items = state.items;
  if (!items || items.length === 0) {
    list.innerHTML = `<div class="empty-state">${esc(t("queue.empty"))}</div>`;
    return;
  }

  const langCache = state.translations[state.lang] || {};
  list.innerHTML = items.map((it) => {
    const key = `${it.repo_full_name}#${it.number}`;
    const isExpanded = expandedIds.has(key);
    const trTitle = state.translateTitles ? langCache[it.title] : null;
    const displayTitle = trTitle && trTitle.changed ? trTitle.translated : it.title;
    const origLine = trTitle && trTitle.changed
      ? `<span class="item-orig">${esc(t("queue.originalPrefix"))} ${esc(it.title)}</span>`
      : "";

    const rawSummary = it.summary || "";
    const trSummary = state.translateTitles && rawSummary ? langCache[rawSummary] : null;
    const displaySummary = trSummary && trSummary.changed ? trSummary.translated : rawSummary;
    const bodyText = (it.body || "").trim() || "(No description body provided on GitHub.)";

    return `
      <div class="queue-item ${isExpanded ? "expanded" : ""}" data-key="${esc(key)}">
        <div class="queue-row" role="button" tabindex="0">
          <span class="kind-pill ${it.kind}">${it.kind === "pr" ? (it.draft ? "DRAFT" : "PR") : "ISSUE"}</span>
          <div>
            <span class="item-title">${esc(displayTitle)}</span>
            ${origLine}
            ${displaySummary ? `<p class="item-summary">${esc(displaySummary)}</p>` : ""}
            <div class="item-meta">
              <span>${esc(key)}</span>
              <span>by @${esc(it.author)}</span>
              <span>${relTime(it.updated_at)}</span>
              ${(it.labels || []).slice(0, 3).map((l) => `<span class="label-tag">${esc(l)}</span>`).join("")}
            </div>
          </div>
          <div class="item-right">
            <span>${it.comments_count} ${esc(it.comments_count === 1 ? t("queue.comment") : t("queue.comments"))}</span>
            <a class="btn btn-sm" href="${esc(it.html_url)}" target="_blank" rel="noreferrer" onclick="event.stopPropagation()">GitHub ↗</a>
          </div>
        </div>
        <div class="item-drawer">
          <div class="item-body">${esc(bodyText)}</div>
          <div class="item-drawer-actions">
            <span>Click row to collapse</span>
            <a class="btn btn-sm btn-primary" href="${esc(it.html_url)}" target="_blank" rel="noreferrer">Comment / Review on GitHub ↗</a>
          </div>
        </div>
      </div>
    `;
  }).join("");

  list.querySelectorAll(".queue-item .queue-row").forEach((row) => {
    const toggle = () => {
      const parent = row.closest(".queue-item");
      const key = parent.dataset.key;
      if (expandedIds.has(key)) {
        expandedIds.delete(key);
        parent.classList.remove("expanded");
      } else {
        expandedIds.add(key);
        parent.classList.add("expanded");
      }
    };
    row.addEventListener("click", toggle);
    row.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        toggle();
      }
    });
  });
}

async function translateVisibleTitles() {
  const btn = document.getElementById("translate-btn");
  const langCache = (state.translations[state.lang] ||= {});
  const texts = [];
  for (const it of state.items) {
    if (it.title && !langCache[it.title]) texts.push(it.title);
    if (it.summary && !langCache[it.summary]) texts.push(it.summary);
  }
  const nonAscii = (str) => /[^\x00-\x7F]/.test(str);
  const uniqueMissing = Array.from(new Set(texts)).filter((str) =>
    state.lang === "en" ? nonAscii(str) : true
  );

  if (uniqueMissing.length === 0) {
    renderQueue();
    return;
  }

  btn.disabled = true;
  btn.textContent = t("queue.translating");
  try {
    for (let i = 0; i < uniqueMissing.length; i += 30) {
      const chunk = uniqueMissing.slice(i, i + 30);
      const res = await fetch("/api/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ texts: chunk, target: state.lang }),
      });
      if (res.ok) {
        const data = await res.json();
        Object.assign(langCache, data.translations || {});
      }
    }
  } finally {
    btn.disabled = false;
    btn.classList.toggle("active", state.translateTitles);
    btn.textContent = state.translateTitles ? t("queue.showingTranslated") : t("queue.translateBtn");
    renderQueue();
  }
}

async function loadOverview() {
  const res = await fetch("/api/overview");
  state.overview = await res.json();
  renderOverview();
}

async function loadQueue() {
  const params = new URLSearchParams({ kind: state.kind, limit: "60" });
  if (state.repo) params.set("repo", state.repo);
  if (state.q) params.set("q", state.q);

  const res = await fetch(`/api/items?${params.toString()}`);
  const { items } = await res.json();
  state.items = items || [];
  renderQueue();
  if (state.translateTitles) {
    await translateVisibleTitles();
  }
}

// Language Switcher
const langSelect = document.getElementById("lang-select");
langSelect.value = state.lang;
langSelect.addEventListener("change", async (e) => {
  state.lang = e.target.value;
  localStorage.setItem("rattleskin_lang", state.lang);
  applyTranslations();
  renderOverview();
  renderQueue();
  if (state.translateTitles) {
    await translateVisibleTitles();
  }
});

// Translate Titles Toggle
document.getElementById("translate-btn").addEventListener("click", async () => {
  state.translateTitles = !state.translateTitles;
  const btn = document.getElementById("translate-btn");
  btn.classList.toggle("active", state.translateTitles);
  if (state.translateTitles) {
    await translateVisibleTitles();
  } else {
    btn.textContent = t("queue.translateBtn");
    renderQueue();
  }
});

// Filters
document.querySelectorAll(".seg button").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".seg button").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    state.kind = btn.dataset.kind;
    loadQueue();
  });
});

document.getElementById("repo-filter").addEventListener("change", (e) => {
  state.repo = e.target.value;
  loadQueue();
});

let searchTimer;
document.getElementById("queue-search").addEventListener("input", (e) => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    state.q = e.target.value.trim();
    loadQueue();
  }, 180);
});

// Manual Sync
document.getElementById("sync-btn").addEventListener("click", async (e) => {
  const btn = e.currentTarget;
  btn.disabled = true;
  btn.textContent = t("queue.syncing");
  try {
    await fetch("/api/sync", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    await Promise.all([loadOverview(), loadQueue()]);
  } finally {
    btn.disabled = false;
    btn.textContent = t("queue.sync");
    triggerBrandRattle();
  }
});

// Watch Repo Form
document.getElementById("watch-repo-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const msg = document.getElementById("watch-repo-msg");
  const repo = document.getElementById("watch-repo-input").value.trim();
  const submitted_by = document.getElementById("watch-repo-by").value.trim();
  msg.className = "form-msg";
  msg.textContent = "Verifying repo on GitHub & fetching open PRs/issues...";

  const res = await fetch("/api/repos", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ repo, submitted_by }),
  });
  const data = await res.json();
  if (!res.ok) {
    msg.className = "form-msg error";
    msg.textContent = data.error || "Failed to add repository.";
    return;
  }
  msg.textContent = data.alreadyWatched
    ? data.message
    : `Now watching ${data.repo.full_name} (${data.sync?.itemsSynced ?? 0} open items synced).`;
  e.target.reset();
  await Promise.all([loadOverview(), loadQueue()]);
});

// Subscribe Form
const digestFrequency = document.getElementById("sub-frequency");
document.getElementById("subscribe-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const msg = document.getElementById("subscribe-msg");
  const email = document.getElementById("sub-email");
  msg.className = "form-msg";
  msg.textContent = "Subscribing...";

  try {
    const res = await fetch("/api/subscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: email.value.trim(), frequency: digestFrequency.value }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Could not subscribe.");
    msg.textContent = data.message;
    email.value = "";
  } catch (error) {
    msg.className = "form-msg error";
    msg.textContent = error.message || "Could not subscribe.";
  }
});

// Project Modal
const projectModal = document.getElementById("project-modal");
const openProjectModal = () => {
  projectModal.classList.add("open");
  projectModal.setAttribute("aria-hidden", "false");
};
const closeProjectModal = () => {
  projectModal.classList.remove("open");
  projectModal.setAttribute("aria-hidden", "true");
};
document.getElementById("open-project-modal").addEventListener("click", openProjectModal);
document.getElementById("open-project-modal-2").addEventListener("click", openProjectModal);
document.getElementById("close-project-modal").addEventListener("click", closeProjectModal);
projectModal.addEventListener("click", (e) => {
  if (e.target === projectModal) closeProjectModal();
});

document.getElementById("project-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const msg = document.getElementById("project-form-msg");
  msg.className = "form-msg";
  msg.textContent = "Publishing project...";
  const fd = new FormData(e.target);
  const payload = Object.fromEntries(fd.entries());
  payload.also_watch = document.getElementById("p-watch").checked ? "true" : "false";

  const res = await fetch("/api/projects", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) {
    msg.className = "form-msg error";
    msg.textContent = data.error || "Failed to publish project.";
    return;
  }
  msg.textContent = `Published "${data.project.name}".`;
  e.target.reset();
  await Promise.all([loadOverview(), loadQueue()]);
  setTimeout(closeProjectModal, 700);
});

// Digest Preview Modal
const digestModal = document.getElementById("digest-modal");
document.getElementById("preview-digest-btn").addEventListener("click", async () => {
  digestModal.classList.add("open");
  digestModal.setAttribute("aria-hidden", "false");
  const pre = document.getElementById("digest-preview-body");
  pre.textContent = "Building digest...";
  try {
    const res = await fetch(`/api/digest/preview?frequency=${encodeURIComponent(digestFrequency.value)}`);
    if (!res.ok) throw new Error("Digest preview failed.");
    pre.textContent = (await res.json()).textSummary;
  } catch {
    pre.textContent = "Could not load the digest preview.";
  }
});
document.getElementById("close-digest-modal").addEventListener("click", () => {
  digestModal.classList.remove("open");
  digestModal.setAttribute("aria-hidden", "true");
});
digestModal.addEventListener("click", (e) => {
  if (e.target === digestModal) {
    digestModal.classList.remove("open");
    digestModal.setAttribute("aria-hidden", "true");
  }
});

// Initial load
applyTranslations();
Promise.all([loadOverview(), loadQueue()]);

// --- Shared OpenLuma Better Auth (Single Sign-In Page) ---
let openlumaUrl = "http://localhost:3488";
function getOpenlumaSignInUrl() {
  return `${openlumaUrl}/sign-in?callbackUrl=${encodeURIComponent(location.origin + "/")}`;
}
let currentUser = null;

function renderAuthControls() {
  const box = document.getElementById("auth-controls");
  if (!box) return;
  if (currentUser) {
    const label = currentUser.name || currentUser.email || "Signed in";
    box.innerHTML = `
      <a class="user-pill" href="${esc(openlumaUrl)}/dashboard" target="_blank" rel="noreferrer">${esc(label)}</a>
      <button class="btn btn-sm" id="signout-btn" type="button">Sign Out</button>
    `;
    document.getElementById("signout-btn").addEventListener("click", async () => {
      await fetch("/api/auth/sign-out", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      currentUser = null;
      renderAuthControls();
    });
    const subEmail = document.getElementById("sub-email");
    if (subEmail && !subEmail.value && currentUser.email) subEmail.value = currentUser.email;
    const watchBy = document.getElementById("watch-repo-by");
    if (watchBy && !watchBy.value && currentUser.name) watchBy.value = currentUser.name;
    const pAuthor = document.getElementById("p-author");
    if (pAuthor && !pAuthor.value && currentUser.name) pAuthor.value = currentUser.name;
  } else {
    box.innerHTML = `<a class="btn btn-sm" href="${esc(getOpenlumaSignInUrl())}">Login</a>`;
  }
}

async function loadSession() {
  try {
    const res = await fetch("/api/auth/get-session", { credentials: "include" });
    if (res.ok) {
      const data = await res.json();
      currentUser = data?.user || null;
    }
  } catch {
    currentUser = null;
  }
  renderAuthControls();
}

fetch("/api/config")
  .then((r) => r.json())
  .then((cfg) => {
    if (cfg?.openlumaUrl) {
      openlumaUrl = cfg.openlumaUrl.replace(/\/+$/, "");
      const rsvp = document.getElementById("openluma-rsvp-link");
      if (rsvp) rsvp.href = `${openlumaUrl}/e/rattle-rd-01`;
    }
  })
  .catch(() => {})
  .finally(() => loadSession());

// --- MCP Modal ---
const mcpModal = document.getElementById("mcp-modal");
const mcpEndpoint = `${location.origin}/mcp`;
const mcpSnippet = JSON.stringify(
  {
    mcpServers: {
      rattleskin: {
        url: mcpEndpoint,
      },
    },
  },
  null,
  2
);

const mcpUrlInput = document.getElementById("mcp-endpoint-url");
const mcpConfigPre = document.getElementById("mcp-config-snippet");
if (mcpUrlInput) mcpUrlInput.value = mcpEndpoint;
if (mcpConfigPre) mcpConfigPre.textContent = mcpSnippet;

document.getElementById("open-mcp-modal")?.addEventListener("click", () => {
  mcpModal.classList.add("open");
  mcpModal.setAttribute("aria-hidden", "false");
});
document.getElementById("close-mcp-modal")?.addEventListener("click", () => {
  mcpModal.classList.remove("open");
  mcpModal.setAttribute("aria-hidden", "true");
});
mcpModal?.addEventListener("click", (e) => {
  if (e.target === mcpModal) {
    mcpModal.classList.remove("open");
    mcpModal.setAttribute("aria-hidden", "true");
  }
});

document.getElementById("copy-mcp-url")?.addEventListener("click", async () => {
  await navigator.clipboard.writeText(mcpEndpoint);
  document.getElementById("mcp-copy-msg").textContent = "Copied MCP endpoint URL.";
});
document.getElementById("copy-mcp-config")?.addEventListener("click", async () => {
  await navigator.clipboard.writeText(mcpSnippet);
  document.getElementById("mcp-copy-msg").textContent = "Copied MCP JSON config.";
});

// --- Shed Theme Toggle (Obsidian Scale <-> Shed Parchment) ---
const shedBtn = document.getElementById("shed-theme-btn");
function applyTheme(theme) {
  if (theme === "parchment") {
    document.documentElement.setAttribute("data-theme", "parchment");
    if (shedBtn) shedBtn.textContent = "Shed";
  } else {
    document.documentElement.removeAttribute("data-theme");
    if (shedBtn) shedBtn.textContent = "Shed";
  }
}
applyTheme(localStorage.getItem("rattleskin_theme") || "obsidian");
shedBtn?.addEventListener("click", () => {
  const next = document.documentElement.getAttribute("data-theme") === "parchment" ? "obsidian" : "parchment";
  localStorage.setItem("rattleskin_theme", next);
  applyTheme(next);
});

if (state.kind !== "all") {
  document.querySelectorAll(".seg-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.kind === state.kind);
  });
}

// Mobile navigation drawer
(function initMobileMenu() {
  const btn = document.getElementById("mobile-menu-btn");
  const drawer = document.getElementById("mobile-nav-drawer");
  if (!btn || !drawer) return;
  const close = () => {
    drawer.hidden = true;
    btn.setAttribute("aria-expanded", "false");
  };
  btn.addEventListener("click", () => {
    const open = drawer.hidden;
    drawer.hidden = !open;
    btn.setAttribute("aria-expanded", String(open));
  });
  drawer.querySelectorAll("a").forEach((el) => el.addEventListener("click", close));
  const mobMcp = document.getElementById("mobile-open-mcp");
  if (mobMcp) {
    mobMcp.addEventListener("click", () => {
      close();
      const mcpBtn = document.getElementById("open-mcp-modal");
      if (mcpBtn) mcpBtn.click();
    });
  }
})();

// Auto-translate Watched Repos & Projects cards when language changes or non-English text is present
async function translateOverviewTexts() {
  const lang = window.RattleI18n?.getLang?.() || "en";
  const nodes = Array.from(
    document.querySelectorAll("#repos-grid .repo-desc, #projects-grid .project-tagline, #projects-grid .project-desc")
  );
  if (!nodes.length) return;
  const originals = nodes.map((el) => {
    if (!el.dataset.origText) el.dataset.origText = el.textContent || "";
    return el.dataset.origText;
  });
  const toTranslate = originals.filter((t) =>
    t.trim() && (lang !== "en" || /[^\x00-\x7F]/.test(t))
  );
  if (!toTranslate.length) {
    nodes.forEach((el, i) => { el.textContent = originals[i]; });
    return;
  }
  try {
    const res = await fetch("/api/translate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ texts: toTranslate, target: lang }),
    });
    if (!res.ok) return;
    const data = await res.json();
    const map = new Map();
    toTranslate.forEach((src) => map.set(src, data.translations?.[src]?.translated || src));
    nodes.forEach((el, i) => {
      el.textContent = map.get(originals[i]) || originals[i];
    });
  } catch {}
}

window.addEventListener("rattle:lang-change", () => { translateOverviewTexts(); });
const _origRenderRepos = typeof renderRepos === "function" ? renderRepos : null;
if (_origRenderRepos) {
  renderRepos = function (...args) {
    const out = _origRenderRepos.apply(this, args);
    translateOverviewTexts();
    return out;
  };
}
const _origRenderProjects = typeof renderProjects === "function" ? renderProjects : null;
if (_origRenderProjects) {
  renderProjects = function (...args) {
    const out = _origRenderProjects.apply(this, args);
    translateOverviewTexts();
    return out;
  };
}

// Live Luma attendee counts (approved & pending) on featured meeting card
(async function loadMeetupStats() {
  const elApp = document.getElementById("meetup-approved");
  const elPend = document.getElementById("meetup-pending");
  if (!elApp || !elPend) return;
  try {
    const res = await fetch("/api/meetup/stats");
    if (!res.ok) return;
    const data = await res.json();
    if (typeof data.approved === "number") elApp.textContent = data.approved.toLocaleString();
    if (typeof data.pending === "number") elPend.textContent = data.pending.toLocaleString();
    const wrap = document.getElementById("meetup-attendees");
    const stack = document.getElementById("meetup-avatar-stack");
    if (wrap && stack && Array.isArray(data.attendees) && data.attendees.length) {
      stack.innerHTML = data.attendees.map((a) => {
        const label = [a.name, a.company].filter(Boolean).join(" · ");
        const safeLabel = label.replace(/"/g, "&quot;");
        if (a.github) {
          const gh = encodeURIComponent(a.github);
          return `<a class="meetup-avatar" href="https://github.com/${gh}" target="_blank" rel="noreferrer" title="${safeLabel} (@${gh})"><img src="https://avatars.githubusercontent.com/${gh}?s=72" alt="${safeLabel}" loading="lazy" width="32" height="32"></a>`;
        }
        const initials = (a.name || "?").split(/\s+/).slice(0, 2).map((p) => p[0] || "").join("").toUpperCase();
        return `<span class="meetup-avatar meetup-avatar-fallback" title="${safeLabel}">${initials}</span>`;
      }).join("");
      wrap.hidden = false;
    }
  } catch {}
})();
