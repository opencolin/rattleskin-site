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
  element.replaceChildren(visible, text("span", "leaderboard-sr-only", label));
}

function row(rank, title, url, subtitle, count, unit, boundary) {
  const item = document.createElement("li");
  item.className = "leaderboard-row";
  if (rank === 1) item.classList.add("leaderboard-first");
  const position = text("span", "leaderboard-rank", rank === null ? "—" : String(rank).padStart(2, "0"));
  labelValue(position, rank === null ? "Unranked" : `Rank ${rank}`);

  const details = document.createElement("div");
  details.className = "leaderboard-details";
  details.append(titleLink(title, url));
  if (subtitle) details.append(text("div", "leaderboard-subtitle", subtitle));
  if (boundary) {
    const variant = boundary === "Verified to x86" ? "verified"
      : boundary === "AnTT Kernel Checked" || boundary === "Spec Check Only" ? "antt" : "unproved";
    details.append(text("span", `badge ${variant}`, boundary));
  }

  const metric = text("span", "leaderboard-metric", count === null ? "—" : number.format(count));
  if (count === null) labelValue(metric, `${unit} unavailable`);
  else metric.append(text("span", "leaderboard-unit", unit));
  item.append(position, details, metric);
  return item;
}

function renderList(id, rows) {
  document.getElementById(`${id}-list`).replaceChildren(...rows);
  document.getElementById(`${id}-empty`).hidden = rows.length > 0;
  const count = document.getElementById(`${id}-count`);
  count.textContent = number.format(rows.length);
  count.hidden = false;
}

function formatCount(count, singular) {
  return `${number.format(count)} ${count === 1 ? singular : `${singular}s`}`;
}

function accountDetails(person) {
  const parts = [];
  if (person.score) {
    parts.push(formatCount(person.commits, "commit"), formatCount(person.issues, "issue"), formatCount(person.pullRequests, "PR"));
  }
  if (person.projects) parts.push(formatCount(person.projects, "listed project"));
  return parts.join(" · ");
}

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
    const { contributors, projects, coverage, refreshing } = await response.json();
    renderList("people", contributors.map((person) => row(
      person.rank,
      `@${person.name}`,
      `https://github.com/${encodeURIComponent(person.name)}`,
      accountDetails(person),
      person.score || null,
      person.score === 1 ? "point" : "points",
    )));
    renderList("projects", projects.map((project) => row(
      project.rank,
      project.name,
      project.url,
      [project.author ? `@${project.author}` : "", project.description].filter(Boolean).join(" · "),
      project.stars,
      project.stars === 1 ? "star" : "stars",
      project.proofBoundary,
    )));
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
