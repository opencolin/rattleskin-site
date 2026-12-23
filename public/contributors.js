const number = new Intl.NumberFormat();
const themeButton = document.getElementById("shed-theme-btn");

function setTheme(isParchment) {
  if (isParchment) document.documentElement.dataset.theme = "parchment";
  else delete document.documentElement.dataset.theme;
  themeButton.setAttribute("aria-pressed", String(isParchment));
}

setTheme(localStorage.getItem("rattleskin_theme") === "parchment");
themeButton.addEventListener("click", () => {
  const isParchment = document.documentElement.dataset.theme !== "parchment";
  localStorage.setItem("rattleskin_theme", isParchment ? "parchment" : "obsidian");
  setTheme(isParchment);
});

function text(tag, className, value) {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = value;
  return element;
}

function titleLink(title, url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      const link = text("a", "leaderboard-name", title);
      link.href = parsed.href;
      return link;
    }
  } catch {}
  return text("span", "leaderboard-name", title);
}

function labelValue(element, label) {
  const visible = text("span", "", element.textContent);
  visible.setAttribute("aria-hidden", "true");
  element.replaceChildren(visible, text("span", "sr-only", label));
}

function row(rank, title, url, subtitle, count, unit, projects = [], avatarHandle = "") {
  const item = document.createElement("li");
  item.className = "leaderboard-row";
  if (rank === 1) item.classList.add("leaderboard-first");
  const position = text("span", "leaderboard-rank", rank === null ? "—" : String(rank).padStart(2, "0"));
  labelValue(position, rank === null ? "Unranked" : `Rank ${rank}`);

  const details = document.createElement("div");
  details.className = "leaderboard-details";
  details.append(titleLink(title, url));
  if (subtitle) details.append(text("div", "leaderboard-subtitle", subtitle));
  if (projects.length) {
    const chips = document.createElement("div");
    chips.className = "leaderboard-project-chips";
    for (const proj of projects) {
      let chip;
      try {
        const parsed = new URL(proj.url);
        if (parsed.protocol === "https:" || parsed.protocol === "http:") {
          chip = text("a", "leaderboard-project-chip", `${proj.name} ↗`);
          chip.href = parsed.href;
          chip.target = "_blank";
          chip.rel = "noreferrer";
        }
      } catch {}
      if (!chip) chip = text("span", "leaderboard-project-chip", proj.name);
      chips.append(chip);
    }
    details.append(chips);
  }
  const metric = text("span", "leaderboard-metric", count === null ? "—" : number.format(count));
  if (count === null) labelValue(metric, `${unit} unavailable`);
  else metric.append(text("span", "leaderboard-unit", unit));
  const avatarWrap = document.createElement("span");
  avatarWrap.className = "leaderboard-avatar";
  avatarWrap.setAttribute("aria-hidden", "true");
  if (avatarHandle) {
    const img = document.createElement("img");
    img.src = `https://github.com/${encodeURIComponent(avatarHandle)}.png?size=80`;
    img.alt = "";
    img.width = 34;
    img.height = 34;
    img.loading = "lazy";
    img.decoding = "async";
    img.addEventListener("error", () => {
      avatarWrap.replaceChildren(text("span", "leaderboard-avatar-fallback", avatarHandle.slice(0, 2).toUpperCase()));
    }, { once: true });
    avatarWrap.append(img);
  }
  item.append(position, avatarWrap, details, metric);
  return item;
}

function formatCount(count, singular) {
  return `${number.format(count)} ${count === 1 ? singular : `${singular}s`}`;
}

function accountDetails(person) {
  const parts = [];
  if (person.score) {
    parts.push(formatCount(person.commits, "commit"), formatCount(person.issues, "issue"), formatCount(person.pullRequests, "PR"));
  }
  return parts.join(" · ");
}

const peopleSearch = document.getElementById("people-search");
const peopleSort = document.getElementById("people-sort");
const peopleList = document.getElementById("people-list");
const peopleEmpty = document.getElementById("people-empty");
const peopleCount = document.getElementById("people-count");
const metricLabels = { score: "point", commits: "commit", pullRequests: "PR", issues: "issue" };
let leaderboard;

function renderPeople() {
  if (!leaderboard) return;
  const { contributors, contributorRepos } = leaderboard;
  const query = peopleSearch.value.trim().toLowerCase().replace(/^@/, "");
  const sort = peopleSort.value;
  const unit = metricLabels[sort];
  const label = sort === "score" ? "activity points" : peopleSort.selectedOptions[0].textContent.toLowerCase();
  peopleList.setAttribute("aria-label", `GitHub accounts ranked by ${label}`);
  const sorted = sort === "score" ? contributors : [...contributors].sort((a, b) =>
    b[sort] - a[sort] || a.name.localeCompare(b.name, "en", { sensitivity: "base" }));
  let previous;
  let position;
  const rows = [];
  sorted.forEach((person, index) => {
    const value = person[sort];
    if (value !== previous) position = index + 1;
    previous = value;
    const name = person.name.toLowerCase();
    const repos = Object.hasOwn(contributorRepos ?? {}, name) ? contributorRepos[name] : [];
    const listedProjects = Array.isArray(person.listedProjects) ? person.listedProjects : [];
    const matchedRepo = query && repos.find((repo) => repo.toLowerCase().includes(query));
    const matchedProj = query && listedProjects.find((p) => p.name.toLowerCase().includes(query));
    if (query && !name.includes(query) && !matchedRepo && !matchedProj) return;
    rows.push(row(
      sort === "score" ? person.rank : value ? position : null,
      `@${person.name}`,
      `https://github.com/${encodeURIComponent(person.name)}`,
      [accountDetails(person), matchedRepo].filter(Boolean).join(" · "),
      sort === "score" ? value || null : value,
      value === 1 ? unit : `${unit}s`,
      listedProjects,
      person.name,
    ));
  });
  peopleList.replaceChildren(...rows);
  peopleEmpty.hidden = rows.length > 0;
  peopleEmpty.textContent = query ? "No builders match your search." : "No contributors have been recorded yet.";
  peopleCount.textContent = number.format(rows.length);
  peopleCount.hidden = false;
}

peopleSearch.addEventListener("input", renderPeople);
peopleSort.addEventListener("change", renderPeople);

function showLeaderboardStatus(status, message, retryLabel) {
  status.textContent = message ? `${message} ` : "";
  status.hidden = !message;
  if (!retryLabel) return;

  const retry = text("button", "btn btn-sm", retryLabel);
  retry.type = "button";
  retry.addEventListener("click", () => {
    showLeaderboardStatus(status, "Loading the leaderboard…");
    loadLeaderboard();
  });
  status.append(retry);
}

async function loadLeaderboard() {
  const status = document.getElementById("leaderboard-status");
  try {
    const response = await fetch("/api/contributors");
    if (!response.ok) throw new Error("Could not load the leaderboard");
    leaderboard = await response.json();
    const { coverage, refreshing } = leaderboard;
    renderPeople();
    if (coverage.synced < coverage.watched || coverage.activitySynced < coverage.watched) {
      const watched = number.format(coverage.watched);
      const message = `Coverage: commits from ${number.format(coverage.synced)} of ${watched} repositories; issues and PRs from ${number.format(coverage.activitySynced)} of ${watched}.`;
      showLeaderboardStatus(status, `${message} ${refreshing ? "Sync in progress." : "Rankings may be incomplete."}`, "Refresh");
    } else {
      showLeaderboardStatus(status, "");
    }
  } catch {
    showLeaderboardStatus(status, "Couldn’t load the leaderboard.", "Try again");
  }
}

loadLeaderboard();

(function initMobileNav() {
  const btn = document.getElementById("mobile-menu-btn");
  const drawer = document.getElementById("mobile-nav-drawer");
  if (!btn || !drawer) return;
  const close = () => {
    drawer.hidden = true;
    btn.setAttribute("aria-expanded", "false");
  };
  btn.addEventListener("click", () => {
    const next = drawer.hidden;
    drawer.hidden = !next;
    btn.setAttribute("aria-expanded", String(next));
  });
  drawer.querySelectorAll("a").forEach((a) => a.addEventListener("click", close));
  window.addEventListener("resize", () => { if (window.innerWidth > 900) close(); });
})();
