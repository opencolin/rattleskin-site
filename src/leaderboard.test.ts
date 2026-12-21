import { expect, spyOn, test } from "bun:test";
import { fetchRepoContributors, GitHubRateLimitError } from "./github";
import { buildLeaderboard } from "./leaderboard";

const repo = (full_name: string, stars: number, is_upstream = 0, last_synced_at: string | null = "2026-01-01") => ({
  full_name, name: full_name.split("/")[1], description: "", html_url: `https://github.com/${full_name}`,
  stars, is_upstream, last_synced_at,
});
const project = (name: string, url: string, author_handle: string) => ({
  name, tagline: "", repo_url: url, author_handle, proof_boundary: "Spec Check Only",
});
const snapshot = (repo_full_name: string, contributors: [string, number][]) => ({
  repo_full_name, synced_at: 1,
  contributors_json: JSON.stringify(contributors.map(([login, contributions]) => ({ login, contributions }))),
});

test("aggregates commits across repos, shares tied ranks, and keeps project-only credits", () => {
  const result = buildLeaderboard(
    [repo("anthropics/rattle", 40, 1), repo("example/tool", 5), repo("example/new", 0)],
    [
      project("Tool", "https://github.com/example/tool", "ALICE"),
      project("Experiment", "https://github.com/anthropics/rattle/issues/123", "Writer"),
      project("Demo", "https://github.com/anthropics/rattle/tree/main/demo", "anthropics"),
    ],
    [
      snapshot("anthropics/rattle", [["Alice", 3], ["Bob", 4], ["Dave", 2]]),
      snapshot("example/tool", [["alice", 1]]),
    ],
  );
  expect(result.contributors).toEqual([
    { name: "Alice", commits: 4, projects: 1, rank: 1 },
    { name: "Bob", commits: 4, projects: 0, rank: 1 },
    { name: "Dave", commits: 2, projects: 0, rank: 3 },
    { name: "Writer", commits: 0, projects: 1, rank: null },
  ]);
  expect(result.coverage).toEqual({ synced: 2, watched: 3 });
});

test("only exact synced repositories provide stars; zero and unavailable are distinct", () => {
  const { projects } = buildLeaderboard(
    [
      repo("anthropics/rattle", 40, 1), repo("Example/Tool", 5),
      repo("example/zero", 0), repo("example/stale", 90, 0, null),
    ],
    [
      project("Tool", "https://github.com/example/TOOL.git/", "Alice"),
      project("Snippet", "https://github.com/anthropics/rattle#snippet", "Bob"),
      project("External", "https://example.com/github.com/anthropics/rattle", ""),
    ],
    [],
  );
  expect(projects.map(({ name, stars, rank }) => [name, stars, rank])).toEqual([
    ["rattle", 40, 1], ["Tool", 5, 2], ["zero", 0, 3],
    ["External", null, null], ["Snippet", null, null], ["stale", null, null],
  ]);
  expect(projects[1].proofBoundary).toBe("Spec Check Only");
});

test("fetches all public contributor pages and excludes GitHub bot accounts", async () => {
  const calls: string[] = [];
  const mock = spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = new URL(String(input));
    calls.push(url.pathname + url.search);
    if (!url.pathname.endsWith("/contributors")) return Response.json({ private: false });
    if (url.searchParams.get("page") === "1") {
      return Response.json([
        { login: "Alice", type: "User", contributions: 4 },
        { login: "automation[bot]", type: "Bot", contributions: 9 },
      ], { headers: { Link: '<https://api.github.com/example?page=2>; rel="next"' } });
    }
    return Response.json([{ login: "Bob", type: "User", contributions: 1 }]);
  });

  try {
    expect(await fetchRepoContributors("example/tool", AbortSignal.timeout(1_000))).toEqual([
      { login: "Alice", contributions: 4 },
      { login: "Bob", contributions: 1 },
    ]);
    expect(calls).toEqual([
      "/repos/example/tool",
      "/repos/example/tool/contributors?anon=false&per_page=100&page=1",
      "/repos/example/tool/contributors?anon=false&per_page=100&page=2",
    ]);
  } finally {
    mock.mockRestore();
  }
});

test("does not request private contributors and surfaces GitHub throttling", async () => {
  const mock = spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(Response.json({ private: true }))
    .mockResolvedValueOnce(new Response(null, { status: 403, headers: { "x-ratelimit-remaining": "0" } }));
  try {
    const signal = AbortSignal.timeout(1_000);
    expect(await fetchRepoContributors("example/private", signal)).toBeNull();
    expect(mock).toHaveBeenCalledTimes(1);
    await expect(fetchRepoContributors("example/tool", signal)).rejects.toBeInstanceOf(GitHubRateLimitError);
  } finally {
    mock.mockRestore();
  }
});
