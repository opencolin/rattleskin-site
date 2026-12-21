import { db } from "./db";
import { fetchRepoContributors, GitHubRateLimitError, type GitHubContributor } from "./github";

const SNAPSHOT_TTL_MS = 6 * 60 * 60 * 1000;
const RETRY_MS = 5 * 60 * 1000;

interface Repo {
  full_name: string;
  name: string;
  description: string;
  html_url: string;
  stars: number;
  is_upstream: number;
  last_synced_at: string | null;
}

interface Project {
  name: string;
  tagline: string;
  repo_url: string;
  author_handle: string;
  proof_boundary: string;
}

interface Snapshot {
  repo_full_name: string;
  contributors_json: string;
  synced_at: number;
}

function repoSlug(url: string) {
  try {
    const { protocol, hostname, pathname, search, hash } = new URL(url);
    if (!["http:", "https:"].includes(protocol) || hostname !== "github.com" || search || hash) return null;
    return pathname.match(/^\/([a-z0-9_.-]+\/[a-z0-9_.-]+)\/?$/i)?.[1].replace(/\.git$/i, "").toLowerCase() ?? null;
  } catch {
    return null;
  }
}

function rank<T extends { name: string }>(entries: T[], score: (entry: T) => number | null) {
  entries.sort((a, b) =>
    (score(b) ?? -1) - (score(a) ?? -1) || a.name.localeCompare(b.name, "en", { sensitivity: "base" }));
  let previousScore: number | null = null;
  let rank: number | null = null;
  return entries.map((entry, index) => {
    const value = score(entry);
    if (value !== previousScore) rank = value === null ? null : index + 1;
    previousScore = value;
    return { ...entry, rank };
  });
}

export function buildLeaderboard(repos: Repo[], listings: Project[], snapshots: Snapshot[]) {
  const people = new Map<string, { name: string; commits: number; projects: number }>();
  const reposBySlug = new Map(repos.map((repo) => [repo.full_name.toLowerCase(), repo]));
  const upstreamOwners = new Set(repos.filter((repo) => repo.is_upstream).map((repo) => repo.full_name.split("/")[0].toLowerCase()));
  const getPerson = (name: string) => {
    const key = name.toLowerCase();
    let person = people.get(key);
    if (!person) {
      person = { name, commits: 0, projects: 0 };
      people.set(key, person);
    }
    return person;
  };

  for (const snapshot of snapshots) {
    for (const { login, contributions } of JSON.parse(snapshot.contributors_json) as GitHubContributor[]) {
      getPerson(login).commits += contributions;
    }
  }

  const listedRepos = new Set<string>();
  const projects = listings.map((project) => {
    const slug = repoSlug(project.repo_url);
    const repo = slug ? reposBySlug.get(slug) : null;
    if (slug) listedRepos.add(slug);

    const author = project.author_handle;
    if (/^[a-z0-9](?:[a-z0-9-]{0,38})$/i.test(author) &&
      (!upstreamOwners.has(author.toLowerCase()) || people.has(author.toLowerCase()))) {
      getPerson(author).projects++;
    }

    return {
      name: project.name,
      description: project.tagline,
      url: project.repo_url,
      author,
      proofBoundary: project.proof_boundary,
      stars: repo?.last_synced_at ? repo.stars : null,
    };
  });

  for (const repo of repos) {
    if (listedRepos.has(repo.full_name.toLowerCase())) continue;
    projects.push({
      name: repo.name,
      description: repo.description,
      url: repo.html_url,
      author: repo.full_name.split("/")[0],
      proofBoundary: "",
      stars: repo.last_synced_at ? repo.stars : null,
    });
  }

  return {
    contributors: rank([...people.values()], (person) => person.commits || null),
    projects: rank(projects, (project) => project.stars),
    coverage: { synced: snapshots.length, watched: repos.length },
  };
}

let refreshing: Promise<void> | null = null;
let lastAttempt = 0;

async function refreshSnapshots(repos: Repo[]) {
  const save = db.prepare(`
    INSERT INTO contributor_snapshots (repo_full_name, contributors_json, synced_at) VALUES (?, ?, ?)
    ON CONFLICT(repo_full_name) DO UPDATE SET contributors_json = excluded.contributors_json, synced_at = excluded.synced_at
  `);
  for (const repo of repos) {
    try {
      const contributors = await fetchRepoContributors(repo.full_name, AbortSignal.timeout(5_000));
      if (contributors === null) {
        db.query("DELETE FROM contributor_snapshots WHERE repo_full_name = ?").run(repo.full_name);
        continue;
      }
      save.run(repo.full_name, JSON.stringify(contributors), Date.now());
    } catch (error) {
      if (error instanceof GitHubRateLimitError) break;
    }
  }
}

export async function getLeaderboard() {
  const readRepos = () => db.query<Repo, []>("SELECT * FROM watched_repos ORDER BY is_upstream DESC, full_name").all();
  let repos = readRepos();
  const listings = db.query<Project, []>("SELECT * FROM projects ORDER BY id").all();
  const readSnapshots = () => db.query<Snapshot, []>("SELECT * FROM contributor_snapshots").all();
  let snapshots = readSnapshots();
  const now = Date.now();
  const syncedAt = new Map(snapshots.map((snapshot) => [snapshot.repo_full_name, snapshot.synced_at]));
  const stale = repos.filter((repo) => now - (syncedAt.get(repo.full_name) ?? 0) >= SNAPSHOT_TTL_MS);
  if (stale.length && !refreshing && now - lastAttempt >= RETRY_MS) {
    lastAttempt = now;
    refreshing = refreshSnapshots(stale)
      .catch((error) => console.error("[contributors] refresh failed:", error))
      .finally(() => { refreshing = null; });
  }
  if (!snapshots.length && refreshing) {
    await Promise.race([refreshing, Bun.sleep(5_000)]);
    snapshots = readSnapshots();
    repos = readRepos();
  }
  return buildLeaderboard(repos, listings, snapshots);
}
