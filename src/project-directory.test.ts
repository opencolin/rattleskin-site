import { expect, test } from "bun:test";
import { buildProjectDirectory, type ProjectListing, type WatchedRepo } from "./project-directory";

const repo = (id: number, full_name: string, stars: number): WatchedRepo => ({
  id, full_name, owner: full_name.split("/")[0], name: full_name.split("/")[1],
  description: "GitHub description", html_url: `https://github.com/${full_name}`, stars, forks: 0,
  language: "Rust", open_issues_count: 3, is_upstream: Number(id === 1), pushed_at: "2026-06-27T12:00:00Z",
  created_at: "2026-06-20 12:00:00",
});
const listing = (id: number, repo_url: string): ProjectListing => ({
  id, repo_url, name: "Listed project", tagline: "Listing tagline", description: "Listing description",
  homepage_url: "", category: "Toolchain", proof_boundary: "Spec Check Only", proof_notes: "Listing notes",
  author_handle: "builder", featured: 1, created_at: "2026-06-21 12:00:00",
});

test("joins canonical repo telemetry onto listings and carries over unmatched watched repos", () => {
  const repos = [repo(1, "anthropics/rattle", 200), repo(2, "Example/Tool", 0)];
  const listings = [listing(1, "https://github.com/example/TOOL.git/")];
  const [matched, upstream] = buildProjectDirectory(repos, listings, [{
    repo_full_name: "example/tool", updated_at: "2026-06-29T12:00:00Z",
  }]);
  expect(matched).toEqual({
    ...listings[0], stars: 0, forks: 0, language: "Rust", open_issues_count: 3,
    repo_full_name: "Example/Tool", last_active_at: "2026-06-29T12:00:00.000Z",
  });
  expect(upstream).toMatchObject({
    id: -1, name: "anthropics/rattle", repo_url: repos[0].html_url, category: "Upstream",
    author_handle: "anthropics", proof_boundary: "Not documented", stars: 200,
    last_active_at: "2026-06-27T12:00:00.000Z",
  });
});

test("keeps demos, proposals, and off-GitHub listings without borrowing repository stats", () => {
  const projects = buildProjectDirectory([repo(1, "anthropics/rattle", 200)], [
    listing(1, "https://github.com/anthropics/rattle/tree/main/examples/example"),
    listing(2, "https://github.com/anthropics/rattle/issues/321#proposal"),
    listing(3, "https://example.com/github.com/anthropics/rattle"),
  ], []);
  expect(projects.map(({ repo_full_name, stars }) => [repo_full_name, stars])).toEqual([
    [null, null], [null, null], [null, null], ["anthropics/rattle", 200],
  ]);
});
