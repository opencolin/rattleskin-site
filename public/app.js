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
  projectFilter: "",
  projectSort: "stars",
};
const projectProofLevels = new Map([
  ["Verified to x86", 4],
  ["AnTT Kernel Checked", 3],
  ["Spec Check Only", 2],
  ["Unproved / Utility", 1],
  ["Not documented", 0],
  ["Proposed / RFC", -1],
]);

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

function attestedBadge(p) {
  if (p.verification_status === "failed") {
    return `<span class="badge attest-fail" title="${esc(p.verification_error || "Attestation failed")}">⚠ attestation failed</span>`;
  }
  if (!p.verified_boundary) return "";
  const when = p.verified_at ? ` · ${new Date(p.verified_at).toISOString().slice(0, 10)}` : "";
  const cls = p.mismatch ? "attest-mismatch" : "attest-ok";
  const label = p.mismatch
    ? `✓ ${p.verified_boundary} — claimed ${p.proof_boundary}`
    : `✓ ${p.verified_boundary}`;
  return `<span class="badge ${cls}" title="Attested by rattle-trigger on x86-64${esc(when)}">✓ ${esc(label)}${esc(when)}</span>`;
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
  renderProjects();
}

const projectsGrid = document.getElementById("projects-grid");
const projectsStatus = document.getElementById("projects-status");

function projectMetric(project) {
  if (state.projectSort === "proof") return projectProofLevels.get(project.proof_boundary) ?? 0;
  if (state.projectSort === "active") return Date.parse(project.last_active_at) || 0;
  return project.stars ?? -1;
}

function projectGitHubStats(project) {
  if (!project.repo_full_name) return `<span>${esc(t("projects.noStats"))}</span>`;
  const n = (value) => value.toLocaleString(state.lang);
  return [
    project.stars == null ? "" : `<span aria-label="${esc(t("projects.stars"))}: ${n(project.stars)}">★ ${n(project.stars)}</span>`,
    project.forks == null ? "" : `<span>${esc(t("projects.forks"))}: ${n(project.forks)}</span>`,
    project.language ? `<span>${esc(project.language)}</span>` : "",
    project.open_issues_count == null ? "" : `<a href="#queue" data-queue-repo="${esc(project.repo_full_name)}">${esc(t("projects.open"))}: ${n(project.open_issues_count)} ↗</a>`,
  ].join("");
}

function projectLink(project) {
  const name = esc(project.name);
  try {
    const url = new URL(project.repo_url);
    if (url.protocol === "http:" || url.protocol === "https:") {
      return `<a class="repo-name" href="${esc(url.href)}" target="_blank" rel="noreferrer">${name} ↗</a>`;
    }
  } catch {}
  return `<span class="repo-name">${name}</span>`;
}

function renderProjects() {
  if (!state.overview) return;
  const projects = state.overview.projects.filter((p) => !state.projectFilter ||
    p.proof_boundary === state.projectFilter || p.category === state.projectFilter);
  projects.sort((a, b) => projectMetric(b) - projectMetric(a) ||
    (b.stars ?? -1) - (a.stars ?? -1) || a.name.localeCompare(b.name));
  projectsStatus.removeAttribute("data-i18n");
  projectsStatus.hidden = projects.length > 0;
  projectsStatus.textContent = projects.length ? "" : t("projects.empty");

  projectsGrid.innerHTML = projects.map((p) => `
    <article class="card ${p.proof_boundary === "Verified to x86" ? "scale-corner" : ""}">
      <div class="card-top">
        ${projectLink(p)}
        <span class="badge ${boundaryClass(p.proof_boundary)}"><span class="badge-glyph" aria-hidden="true">${
          "◈".repeat(Math.max(0, (projectProofLevels.get(p.proof_boundary) ?? 0) - 1)) || "◇"
        }</span>${esc(p.proof_boundary === "Not documented" ? t("projects.notDocumented") : p.proof_boundary)}</span>
      </div>
      ${attestedBadge(p) ? `<div class="project-attest">${attestedBadge(p)}</div>` : ""}
      <div class="project-meta">
        <span>${esc(p.category)}</span>
        <span>${p.author_handle ? `@${esc(p.author_handle)}` : esc(t("projects.community"))}</span>
      </div>
      <p class="card-desc">${p.tagline ? `<strong class="project-tagline">${esc(p.tagline)}</strong>` : ""}${
        p.tagline && p.description && p.tagline !== p.description ? " — " : ""
      }${p.description && p.tagline !== p.description ? `<span class="project-desc">${esc(p.description)}</span>` : ""}</p>
      ${p.proof_notes ? `<div class="proof-note project-notes">${esc(p.proof_notes)}</div>` : `<p class="project-no-notes">${esc(t("projects.noNotes"))}</p>`}
      <div class="project-stats">${projectGitHubStats(p)}</div>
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
    const titleKey = (it.title || "").trim();
    const trTitle = state.translateTitles ? langCache[titleKey] : null;
    const displayTitle = trTitle && trTitle.changed ? trTitle.translated : it.title;
    const origLine = trTitle && trTitle.changed
      ? `<span class="item-orig">${esc(t("queue.originalPrefix"))} ${esc(it.title)}</span>`
      : "";

    const rawSummary = (it.summary || "").trim();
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
  const targetLang = state.lang;
  const langCache = (state.translations[targetLang] ||= {});
  const texts = [];
  for (const it of state.items) {
    const tk = (it.title || "").trim();
    const sk = (it.summary || "").trim();
    if (tk && !langCache[tk]) texts.push(tk);
    if (sk && !langCache[sk]) texts.push(sk);
  }
  const nonAscii = (str) => /[^\x00-\x7F]/.test(str);
  const uniqueMissing = Array.from(new Set(texts)).filter((str) =>
    targetLang === "en" ? nonAscii(str) : true
  );

  if (uniqueMissing.length === 0) {
    renderQueue();
    return;
  }

  btn.disabled = true;
  btn.textContent = t("queue.translating");
  try {
    for (let i = 0; i < uniqueMissing.length; i += 16) {
      if (state.lang !== targetLang) break;
      const chunk = uniqueMissing.slice(i, i + 16);
      const res = await fetch("/api/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ texts: chunk, target: targetLang }),
      });
      if (res.ok) {
        const data = await res.json();
        Object.assign(langCache, data.translations || {});
        if (state.lang === targetLang) renderQueue();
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
  translateOverviewTexts();
}

let queueRequest = 0;
async function loadQueue() {
  const request = ++queueRequest;
  const params = new URLSearchParams({ kind: state.kind, limit: "60" });
  if (state.repo) params.set("repo", state.repo);
  if (state.q) params.set("q", state.q);

  const res = await fetch(`/api/items?${params.toString()}`);
  const { items } = await res.json();
  if (request !== queueRequest) return;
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
  translateOverviewTexts();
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

const projectFilters = document.getElementById("project-filters");
projectFilters.addEventListener("click", (e) => {
  const button = e.target.closest("[data-project-filter]");
  if (!button) return;
  state.projectFilter = button.dataset.projectFilter;
  projectFilters.querySelectorAll("[data-project-filter]").forEach((el) => {
    el.setAttribute("aria-pressed", String(el === button));
  });
  renderProjects();
  translateOverviewTexts();
});
document.getElementById("project-sort").addEventListener("change", (e) => {
  state.projectSort = e.target.value;
  renderProjects();
  translateOverviewTexts();
});
projectsGrid.addEventListener("click", (e) => {
  const link = e.target.closest("[data-queue-repo]");
  if (!link) return;
  clearTimeout(searchTimer);
  state.repo = link.dataset.queueRepo;
  state.kind = "all";
  state.q = "";
  document.getElementById("repo-filter").value = state.repo;
  document.getElementById("queue-search").value = "";
  document.querySelectorAll(".seg button").forEach((button) => {
    button.classList.toggle("active", button.dataset.kind === "all");
  });
  loadQueue();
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
  if (box) {
    box.innerHTML = `<a class="btn btn-sm" href="${esc(openlumaUrl)}/dashboard" target="_blank" rel="noreferrer">Dashboard</a>`;
  }
  if (currentUser) {
    const subEmail = document.getElementById("sub-email");
    if (subEmail && !subEmail.value && currentUser.email) subEmail.value = currentUser.email;
    const pAuthor = document.getElementById("p-author");
    if (pAuthor && !pAuthor.value && currentUser.name) pAuthor.value = currentUser.name;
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

// Auto-translate project cards for all languages (and non-English -> EN)
async function translateOverviewTexts() {
  const lang = state.lang || "en";
  const nodes = Array.from(
    projectsGrid.querySelectorAll(".project-tagline, .project-desc, .project-notes")
  );
  if (!nodes.length) return;
  const originals = nodes.map((el) => {
    if (!el.dataset.origText) el.dataset.origText = (el.textContent || "").trim();
    return el.dataset.origText;
  });
  const langCache = (state.translations[lang] ||= {});
  const toTranslate = Array.from(new Set(
    originals.filter((txt) => txt && !langCache[txt] && (lang !== "en" || /[^\x00-\x7F]/.test(txt)))
  ));

  const applyCached = () => {
    if (state.lang !== lang) return;
    nodes.forEach((el, i) => {
      const orig = originals[i];
      const hit = langCache[orig];
      el.textContent = hit && hit.changed ? hit.translated : orig;
    });
  };

  if (!toTranslate.length) {
    applyCached();
    return;
  }

  try {
    for (let i = 0; i < toTranslate.length; i += 20) {
      if (state.lang !== lang) break;
      const chunk = toTranslate.slice(i, i + 20);
      const res = await fetch("/api/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ texts: chunk, target: lang }),
      });
      if (res.ok) {
        const data = await res.json();
        Object.assign(langCache, data.translations || {});
        applyCached();
      }
    }
  } catch {}
}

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
        const avatarUrl = a.avatar || (a.github ? `https://avatars.githubusercontent.com/${encodeURIComponent(a.github)}?s=72` : null);
        if (avatarUrl) {
          return `<span class="meetup-avatar" title="${safeLabel}"><img src="${avatarUrl}" alt="${safeLabel}" loading="lazy" width="32" height="32"></span>`;
        }
        const initials = (a.name || "?").split(/\s+/).slice(0, 2).map((p) => p[0] || "").join("").toUpperCase();
        return `<span class="meetup-avatar meetup-avatar-fallback" title="${safeLabel}">${initials}</span>`;
      }).join("");
      wrap.hidden = false;
    }
  } catch {}
})();
