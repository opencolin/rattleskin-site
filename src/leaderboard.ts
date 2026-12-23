import { db } from "./db";
import {
  fetchRepoContributorActivity, fetchRepoContributors, githubRepoSlug, GitHubRateLimitError,
  type GitHubContributor, type GitHubContributorActivity,
} from "./github";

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

interface SnapshotTime {
  repo_full_name: string;
  synced_at: number;
}

interface Snapshot extends SnapshotTime {
  contributors_json: string;
}

interface ActivitySnapshot extends SnapshotTime {
  activity_json: string;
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

export function buildLeaderboard(repos: Repo[], listings: Project[], snapshots: Snapshot[], activitySnapshots: ActivitySnapshot[]) {
  const people = new Map<string, { name: string; commits: number; issues: number; pullRequests: number; projects: number; listedProjects: Array<{ name: string; url: string }> }>();
  const reposByContributor = new Map<string, Set<string>>();
  const reposBySlug = new Map(repos.map((repo) => [repo.full_name.toLowerCase(), repo]));
  const upstreamOwners = new Set(repos.filter((repo) => repo.is_upstream).map((repo) => repo.full_name.split("/")[0].toLowerCase()));
  const getPerson = (name: string) => {
    const key = name.toLowerCase();
    let person = people.get(key);
    if (!person) {
      person = { name, commits: 0, issues: 0, pullRequests: 0, projects: 0, listedProjects: [] };
      people.set(key, person);
    }
    return person;
  };
  const recordRepo = (name: string, slug: string) => {
    const key = name.toLowerCase();
    const names = reposByContributor.get(key) ?? new Set<string>();
    names.add(reposBySlug.get(slug.toLowerCase())?.full_name ?? slug);
    reposByContributor.set(key, names);
  };

  for (const snapshot of snapshots) {
    for (const { login, contributions } of JSON.parse(snapshot.contributors_json) as GitHubContributor[]) {
      getPerson(login).commits += contributions;
      recordRepo(login, snapshot.repo_full_name);
    }
  }
  for (const snapshot of activitySnapshots) {
    for (const { login, issues, pullRequests } of JSON.parse(snapshot.activity_json) as GitHubContributorActivity[]) {
      const person = getPerson(login);
      person.issues += issues;
      person.pullRequests += pullRequests;
      recordRepo(login, snapshot.repo_full_name);
    }
  }

  const listedRepos = new Set<string>();
  const projects = listings.map((project) => {
    const slug = githubRepoSlug(project.repo_url);
    const repo = slug ? reposBySlug.get(slug) : null;
    if (slug) listedRepos.add(slug);

    const author = project.author_handle;
    if (/^[a-z0-9](?:[a-z0-9-]{0,38})$/i.test(author) &&
      (!upstreamOwners.has(author.toLowerCase()) || people.has(author.toLowerCase()))) {
      const authorPerson = getPerson(author);
      authorPerson.projects++;
      if (!authorPerson.listedProjects.some((item) => item.name === project.name)) {
        authorPerson.listedProjects.push({ name: project.name, url: project.repo_url });
      }
      if (slug) recordRepo(author, slug);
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

  const contributors = [...people.values()].map((person) => ({
    ...person, score: person.commits + person.issues + person.pullRequests,
  }));
  return {
    contributors: rank(contributors, (person) => person.score || null),
    contributorRepos: Object.fromEntries([...reposByContributor].map(([name, names]) => [name, [...names].sort()])),
    projects: rank(projects, (project) => project.stars),
    coverage: { synced: snapshots.length, activitySynced: activitySnapshots.length, watched: repos.length },
  };
}

let refreshing: Promise<void> | null = null;
let lastAttempt = 0;

const snapshotSources = {
  commits: { table: "contributor_snapshots", column: "contributors_json", fetch: fetchRepoContributors, timeout: 5_000 },
  activity: { table: "contributor_activity_snapshots", column: "activity_json", fetch: fetchRepoContributorActivity, timeout: 25_000 },
};

async function refreshSnapshots(repos: Repo[], source: keyof typeof snapshotSources) {
  const { table, column, fetch, timeout } = snapshotSources[source];
  const save = db.prepare(`
    INSERT INTO ${table} (repo_full_name, ${column}, synced_at) VALUES (?, ?, ?)
    ON CONFLICT(repo_full_name) DO UPDATE SET ${column} = excluded.${column}, synced_at = excluded.synced_at
  `);
  for (const repo of repos) {
    try {
      const data = await fetch(repo.full_name, AbortSignal.timeout(timeout));
      if (data === null) {
        db.query(`DELETE FROM ${table} WHERE repo_full_name = ?`).run(repo.full_name);
        continue;
      }
      save.run(repo.full_name, JSON.stringify(data), Date.now());
    } catch (error) {
      if (error instanceof GitHubRateLimitError) throw error;
    }
  }
}

function staleRepos(repos: Repo[], snapshots: SnapshotTime[], now: number) {
  const syncedAt = new Map(snapshots.map((snapshot) => [snapshot.repo_full_name, snapshot.synced_at]));
  return repos.filter((repo) => now - (syncedAt.get(repo.full_name) ?? 0) >= SNAPSHOT_TTL_MS);
}

export async function getLeaderboard() {
  const readRepos = () => db.query<Repo, []>("SELECT * FROM watched_repos ORDER BY is_upstream DESC, full_name").all();
  let repos = readRepos();
  const listings = db.query<Project, []>("SELECT * FROM projects ORDER BY id").all();
  const readSnapshots = () => db.query<Snapshot, []>("SELECT * FROM contributor_snapshots").all();
  const readActivitySnapshots = () => db.query<ActivitySnapshot, []>("SELECT * FROM contributor_activity_snapshots").all();
  let snapshots = readSnapshots();
  let activitySnapshots = readActivitySnapshots();
  const now = Date.now();
  const stale = staleRepos(repos, snapshots, now);
  const staleActivity = staleRepos(repos, activitySnapshots, now);
  if ((stale.length || staleActivity.length) && !refreshing && now - lastAttempt >= RETRY_MS) {
    lastAttempt = now;
    refreshing = refreshSnapshots(stale, "commits")
      .then(() => refreshSnapshots(staleActivity, "activity"))
      .catch((error) => {
        if (!(error instanceof GitHubRateLimitError)) console.error("[contributors] refresh failed:", error);
      })
      .finally(() => { refreshing = null; });
  }
  if ((!snapshots.length || !activitySnapshots.length) && refreshing) {
    await Promise.race([refreshing, Bun.sleep(5_000)]);
    snapshots = readSnapshots();
    activitySnapshots = readActivitySnapshots();
    repos = readRepos();
  }
  return { ...buildLeaderboard(repos, listings, snapshots, activitySnapshots), refreshing: refreshing !== null };
}
