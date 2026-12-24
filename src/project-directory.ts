import { githubRepoSlug } from "./github";

export interface WatchedRepo {
  id: number;
  full_name: string;
  owner: string;
  name: string;
  description: string | null;
  html_url: string;
  stars: number | null;
  forks: number;
  language: string | null;
  open_issues_count: number | null;
  is_upstream: number;
  pushed_at: string | null;
  created_at: string;
}

export interface ProjectListing {
  id: number;
  name: string;
  tagline: string;
  description: string;
  repo_url: string;
  homepage_url: string;
  category: string;
  proof_boundary: string;
  proof_notes: string;
  author_handle: string;
  featured: number;
  created_at: string;
  verified_boundary?: string | null;
  verified_at?: string | null;
  proof_receipt_url?: string | null;
  axiom_list?: string | null;
  mismatch?: number | null;
  verification_status?: string | null;
  verification_error?: string | null;
  crate_path?: string | null;
}

function latestDate(...dates: (string | null | undefined)[]) {
  let latest = -Infinity;
  for (const date of dates) {
    if (!date) continue;
    const time = Date.parse(date.includes(" ") ? `${date.replace(" ", "T")}Z` : date);
    if (time > latest) latest = time;
  }
  return Number.isFinite(latest) ? new Date(latest).toISOString() : null;
}

export function buildProjectDirectory(
  repos: WatchedRepo[],
  listings: ProjectListing[],
  openItems: { repo_full_name: string; updated_at: string }[],
) {
  const bySlug = new Map(repos.map((repo) => [repo.full_name.toLowerCase(), repo]));
  const latestReview = new Map<string, string>();
  for (const item of openItems) {
    const slug = item.repo_full_name.toLowerCase();
    const latest = latestDate(item.updated_at, latestReview.get(slug));
    if (latest) latestReview.set(slug, latest);
  }
  const listed = new Set<WatchedRepo>();
  const withTelemetry = (project: ProjectListing, repo?: WatchedRepo) => ({
    ...project,
    stars: repo?.stars ?? null,
    forks: repo?.forks ?? null,
    language: repo?.language || null,
    open_issues_count: repo?.open_issues_count ?? null,
    repo_full_name: repo?.full_name ?? null,
    last_active_at: latestDate(project.created_at, repo?.pushed_at, repo && latestReview.get(repo.full_name.toLowerCase())),
  });

  const projects = listings.map((project) => {
    const slug = githubRepoSlug(project.repo_url);
    const repo = slug ? bySlug.get(slug) : undefined;
    if (repo) listed.add(repo);
    return withTelemetry(project, repo);
  });
  for (const repo of repos) {
    if (listed.has(repo)) continue;
    projects.push(withTelemetry({
      id: -repo.id,
      name: repo.full_name,
      tagline: "",
      description: repo.description ?? "",
      repo_url: repo.html_url,
      homepage_url: "",
      category: repo.is_upstream ? "Upstream" : "Repository",
      proof_boundary: "Not documented",
      proof_notes: "",
      author_handle: repo.owner,
      featured: 0,
      created_at: repo.created_at,
      verified_boundary: null,
      verified_at: null,
      proof_receipt_url: null,
      axiom_list: null,
      mismatch: null,
      verification_status: null,
      verification_error: null,
      crate_path: null,
    }, repo));
  }
  return projects;
}
