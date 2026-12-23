import { db } from "./db";
import { isSpamItem } from "./spam";

const GITHUB_API = "https://api.github.com";
const SYNC_TTL_MS = 10 * 60 * 1000; // 10 minutes per repo

function githubHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "rattleskin-hub/0.1 (+https://rattle.skin)",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }
  return headers;
}

export interface GitHubContributor {
  login: string;
  contributions: number;
}

export interface GitHubContributorActivity {
  login: string;
  issues: number;
  pullRequests: number;
}

export class GitHubRateLimitError extends Error {}

async function publicRepoRequest(fullName: string, signal: AbortSignal) {
  const base = `${GITHUB_API}/repos/${fullName.split("/").map(encodeURIComponent).join("/")}`;
  const options = { headers: githubHeaders(), signal };
  const request = async (path = "") => {
    const res = await fetch(`${base}${path}`, options);
    if (res.status === 429 || (res.status === 403 &&
      (res.headers.get("x-ratelimit-remaining") === "0" || res.headers.has("retry-after")))) {
      throw new GitHubRateLimitError();
    }
    if (!res.ok) throw new Error(`GitHub returned ${res.status} for ${fullName}.`);
    return res;
  };

  const metadata = await request();
  const repo = await metadata.json() as { private?: boolean; has_issues?: boolean };
  if (repo.private !== false) return null;
  return { request, hasIssues: repo.has_issues !== false };
}

export async function fetchRepoContributors(fullName: string, signal: AbortSignal): Promise<GitHubContributor[] | null> {
  const repo = await publicRepoRequest(fullName, signal);
  if (!repo) return null;

  const contributors: GitHubContributor[] = [];
  for (let page = 1; ; page++) {
    const res = await repo.request(`/contributors?anon=false&per_page=100&page=${page}`);
    if (res.status === 204) break;
    const entries = await res.json() as (GitHubContributor & { type?: string })[];
    for (const entry of entries) {
      if (entry.type === "User" && entry.login && Number.isSafeInteger(entry.contributions) && entry.contributions > 0) {
        contributors.push({ login: entry.login, contributions: entry.contributions });
      }
    }
    if (!/\brel="next"/.test(res.headers.get("link") || "")) break;
  }
  return contributors;
}

interface RepoIssue {
  number: number;
  title: string;
  body?: string | null;
  user?: { login: string; type: string } | null;
  pull_request?: object;
}

export async function fetchRepoContributorActivity(fullName: string, signal: AbortSignal): Promise<GitHubContributorActivity[] | null> {
  const repo = await publicRepoRequest(fullName, signal);
  if (!repo) return null;

  const activity = new Map<string, GitHubContributorActivity>();
  const seen = new Set<number>();
  const endpoint = repo.hasIssues ? "issues" : "pulls";
  for (let page = 1; ; page++) {
    const res = await repo.request(`/${endpoint}?state=all&sort=created&direction=asc&per_page=100&page=${page}`);
    const items = await res.json() as RepoIssue[];
    for (const item of items) {
      const user = item.user;
      if (user?.type !== "User" || !user.login || seen.has(item.number) || isSpamItem(item)) continue;
      seen.add(item.number);

      const key = user.login.toLowerCase();
      let author = activity.get(key);
      if (!author) {
        author = { login: user.login, issues: 0, pullRequests: 0 };
        activity.set(key, author);
      }
      if (endpoint === "pulls" || item.pull_request) author.pullRequests++;
      else author.issues++;
    }
    if (!/\brel="next"/.test(res.headers.get("link") || "")) break;
  }
  return [...activity.values()];
}

function digestBody(raw: string | null | undefined): string {
  if (!raw) return "";
  const cleaned = raw
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/```[\s\S]*?```/g, " [code] ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/[*_~`>]/g, "")
    .replace(/\r?\n+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
  if (cleaned.length <= 220) return cleaned;
  return cleaned.slice(0, 217).replace(/\s+\S*$/, "") + "…";
}

export function parseRepoInput(input: string): { owner: string; name: string; fullName: string } | null {
  const trimmed = input.trim().replace(/\/+$/, "").replace(/\.git$/, "");
  const urlMatch = trimmed.match(/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)/i);
  if (urlMatch) {
    const owner = urlMatch[1];
    const name = urlMatch[2];
    return { owner, name, fullName: `${owner}/${name}` };
  }
  const slugMatch = trimmed.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/);
  if (slugMatch) {
    const owner = slugMatch[1];
    const name = slugMatch[2];
    return { owner, name, fullName: `${owner}/${name}` };
  }
  return null;
}

export function githubRepoSlug(url: string) {
  try {
    const { protocol, hostname, pathname, search, hash } = new URL(url);
    if (!["http:", "https:"].includes(protocol) || hostname !== "github.com" || search || hash) return null;
    return pathname.match(/^\/([a-z0-9_.-]+\/[a-z0-9_.-]+)\/?$/i)?.[1].replace(/\.git$/i, "").toLowerCase() ?? null;
  } catch {
    return null;
  }
}

export interface SyncResult {
  repo: string;
  ok: boolean;
  itemsSynced: number;
  rateLimited?: boolean;
  error?: string;
}

export async function fetchRepoMetadata(fullName: string) {
  const res = await fetch(`${GITHUB_API}/repos/${fullName}`, { headers: githubHeaders() });
  if (res.status === 404) {
    throw new Error(`Repository "${fullName}" was not found on GitHub.`);
  }
  if (res.status === 403) {
    throw new Error("GitHub API rate limit reached. Set GITHUB_TOKEN or try again shortly.");
  }
  if (!res.ok) {
    throw new Error(`GitHub returned ${res.status} for ${fullName}.`);
  }
  return (await res.json()) as {
    full_name: string;
    owner: { login: string };
    name: string;
    description: string | null;
    html_url: string;
    stargazers_count: number;
    forks_count: number;
    open_issues_count: number;
    default_branch: string;
    language: string | null;
  };
}

export async function syncRepo(fullName: string, force = false): Promise<SyncResult> {
  const row = db
    .query("SELECT full_name, last_synced_at FROM watched_repos WHERE full_name = ?")
    .get(fullName) as { full_name: string; last_synced_at: string | null } | null;

  if (!row) {
    return { repo: fullName, ok: false, itemsSynced: 0, error: "Not in watched_repos" };
  }

  if (!force && row.last_synced_at) {
    const elapsed = Date.now() - Date.parse(row.last_synced_at);
    if (!Number.isNaN(elapsed) && elapsed < SYNC_TTL_MS) {
      return { repo: fullName, ok: true, itemsSynced: 0 };
    }
  }

  try {
    const metaRes = await fetch(`${GITHUB_API}/repos/${fullName}`, { headers: githubHeaders() });
    if (metaRes.status === 403) {
      return { repo: fullName, ok: false, itemsSynced: 0, rateLimited: true, error: "GitHub API rate limit reached" };
    }
    if (metaRes.ok) {
      const meta = (await metaRes.json()) as any;
      db.prepare(`
        UPDATE watched_repos
        SET description = COALESCE(NULLIF(?, ''), description), stars = ?,
          forks = ?, open_issues_count = ?, default_branch = ?, language = ?, html_url = ?, pushed_at = ?
        WHERE full_name = ?
      `).run(
        meta.description || "",
        meta.stargazers_count ?? 0,
        meta.forks_count ?? 0,
        meta.open_issues_count ?? 0,
        meta.default_branch || "main",
        meta.language || "",
        meta.html_url || `https://github.com/${fullName}`,
        meta.pushed_at ?? null,
        fullName
      );
    }

    // Fetch open issues & PRs (GitHub's /issues endpoint returns both; PRs include pull_request field)
    const itemsRes = await fetch(
      `${GITHUB_API}/repos/${fullName}/issues?state=open&sort=updated&direction=desc&per_page=30`,
      { headers: githubHeaders() }
    );
    if (itemsRes.status === 403) {
      return { repo: fullName, ok: false, itemsSynced: 0, rateLimited: true, error: "GitHub API rate limit reached" };
    }
    if (!itemsRes.ok) {
      return { repo: fullName, ok: false, itemsSynced: 0, error: `GitHub issues HTTP ${itemsRes.status}` };
    }

    const items = (await itemsRes.json()) as any[];
    const upsert = db.prepare(`
      INSERT INTO github_items
        (repo_full_name, github_id, number, kind, title, state, author, author_avatar, html_url, comments_count, labels_json, draft, body, summary, created_at, updated_at, synced_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
      ON CONFLICT(repo_full_name, number) DO UPDATE SET
        title = excluded.title,
        state = excluded.state,
        comments_count = excluded.comments_count,
        labels_json = excluded.labels_json,
        draft = excluded.draft,
        body = excluded.body,
        summary = excluded.summary,
        updated_at = excluded.updated_at,
        synced_at = datetime('now')
    `);

    const tx = db.transaction((list: any[]) => {
      for (const item of list) {
        const kind = item.pull_request ? "pr" : "issue";
        const labels = Array.isArray(item.labels)
          ? item.labels.map((l: any) => (typeof l === "string" ? l : l.name)).filter(Boolean)
          : [];
        upsert.run(
          fullName,
          item.id,
          item.number,
          kind,
          item.title || "(untitled)",
          item.state || "open",
          item.user?.login || "unknown",
          item.user?.avatar_url || "",
          item.html_url,
          item.comments ?? 0,
          JSON.stringify(labels),
          item.draft ? 1 : 0,
          (item.body || "").slice(0, 12000),
          digestBody(item.body),
          item.created_at || new Date().toISOString(),
          item.updated_at || new Date().toISOString()
        );
      }
      db.prepare("UPDATE watched_repos SET last_synced_at = ? WHERE full_name = ?").run(
        new Date().toISOString(),
        fullName
      );
    });

    tx(items);
    return { repo: fullName, ok: true, itemsSynced: items.length };
  } catch (err: any) {
    return { repo: fullName, ok: false, itemsSynced: 0, error: err?.message || "Sync failed" };
  }
}

export async function syncAllRepos(force = false): Promise<SyncResult[]> {
  const repos = db.query("SELECT full_name FROM watched_repos ORDER BY is_upstream DESC, stars DESC").all() as {
    full_name: string;
  }[];
  const results: SyncResult[] = [];
  for (const r of repos) {
    const res = await syncRepo(r.full_name, force);
    results.push(res);
    if (res.rateLimited) break;
  }
  return results;
}
