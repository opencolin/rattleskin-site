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

async function loadLeaderboard() {
  const status = document.getElementById("leaderboard-status");
  try {
    const response = await fetch("/api/contributors");
    if (!response.ok) throw new Error("Could not load the leaderboard");
    const { contributors, projects, coverage } = await response.json();
    renderList("people", contributors.map((person) => row(
      person.rank,
      `@${person.name}`,
      `https://github.com/${encodeURIComponent(person.name)}`,
      person.projects ? `${number.format(person.projects)} listed ${person.projects === 1 ? "project" : "projects"}` : "",
      person.commits || null,
      person.commits === 1 ? "commit" : "commits",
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
    status.textContent = coverage.synced < coverage.watched
      ? `Commit data is available for ${number.format(coverage.synced)} of ${number.format(coverage.watched)} watched repositories. Rankings may be incomplete.`
      : "";
    status.hidden = !status.textContent;
  } catch {
    status.textContent = "Couldn’t load the leaderboard. ";
    const retry = text("button", "btn btn-sm", "Try again");
    retry.type = "button";
    retry.addEventListener("click", () => {
      status.textContent = "Loading the leaderboard…";
      loadLeaderboard();
    });
    status.append(retry);
  }
}

loadLeaderboard();
