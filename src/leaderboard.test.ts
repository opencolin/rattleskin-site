import { expect, spyOn, test } from "bun:test";
import { fetchRepoContributorActivity, fetchRepoContributors, GitHubRateLimitError } from "./github";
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
const activity = (repo_full_name: string, contributors: [string, number, number][]) => ({
  repo_full_name, synced_at: 1,
  activity_json: JSON.stringify(contributors.map(([login, issues, pullRequests]) => ({ login, issues, pullRequests }))),
});

test("ranks the sum of commits, issues, and PRs across repos and shares tied ranks", () => {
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
    [
      activity("anthropics/rattle", [["ALICE", 0, 1], ["Carol", 4, 1], ["Eden", 0, 3]]),
      activity("example/tool", [["alice", 1, 0], ["carol", 1, 0]]),
    ],
  );
  expect(result.contributors).toEqual([
    { name: "Alice", commits: 4, issues: 1, pullRequests: 1, projects: 1, listedProjects: [{ name: "Tool", url: "https://github.com/example/tool" }], score: 6, rank: 1 },
    { name: "Carol", commits: 0, issues: 5, pullRequests: 1, projects: 0, listedProjects: [], score: 6, rank: 1 },
    { name: "Bob", commits: 4, issues: 0, pullRequests: 0, projects: 0, listedProjects: [], score: 4, rank: 3 },
    { name: "Eden", commits: 0, issues: 0, pullRequests: 3, projects: 0, listedProjects: [], score: 3, rank: 4 },
    { name: "Dave", commits: 2, issues: 0, pullRequests: 0, projects: 0, listedProjects: [], score: 2, rank: 5 },
    { name: "Writer", commits: 0, issues: 0, pullRequests: 0, projects: 1, listedProjects: [{ name: "Experiment", url: "https://github.com/anthropics/rattle/issues/123" }], score: 0, rank: null },
  ]);
  expect(result.coverage).toEqual({ synced: 2, activitySynced: 2, watched: 3 });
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
    [],
  );
  expect(projects.map(({ name, stars, rank }) => [name, stars, rank])).toEqual([
    ["rattle", 40, 1], ["Tool", 5, 2], ["zero", 0, 3],
    ["External", null, null], ["Snippet", null, null], ["stale", null, null],
  ]);
  expect(projects[1].proofBoundary).toBe("Spec Check Only");
});

test("indexes repositories by contributor for case-insensitive search", () => {
  const { contributorRepos } = buildLeaderboard(
    [repo("Example/Tool", 5), repo("example/compiler", 20)],
    [project("Tool", "https://github.com/example/tool", "Alice"), project("Notes", "https://github.com/Example/Notes", "Writer")],
    [snapshot("Example/Tool", [["ALICE", 2]])],
    [activity("Example/Tool", [["alice", 1, 0]]), activity("example/compiler", [["Alice", 0, 1]])],
  );
  expect(contributorRepos).toEqual({
    alice: ["Example/Tool", "example/compiler"],
    writer: ["example/notes"],
  });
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

test("fetches issue and PR authors across all states and pages without counting spam, bots, or duplicates", async () => {
  const calls: string[] = [];
  const issue = {
    number: 1, state: "open", title: "Rattle compiler issue", user: { login: "Alice", type: "User" },
  };
  const mock = spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = new URL(String(input));
    calls.push(url.pathname + url.search);
    if (!url.pathname.endsWith("/issues")) return Response.json({ private: false });
    if (url.searchParams.get("page") === "1") {
      return Response.json([
        issue,
        { ...issue, number: 2, title: "Fix the build", pull_request: {}, state: "closed" },
        { ...issue, number: 3, user: { login: "automation[bot]", type: "Bot" } },
        { ...issue, number: 4, title: "free crypto airdrop" },
        { ...issue, number: 5, user: null },
      ], { headers: { Link: '<https://api.github.com/example?page=2>; rel="next"' } });
    }
    return Response.json([
      issue,
      { ...issue, number: 6, state: "closed", user: { login: "ALICE", type: "User" } },
      { ...issue, number: 7, pull_request: {}, user: { login: "Bob", type: "User" } },
    ]);
  });

  try {
    expect(await fetchRepoContributorActivity("example/tool", AbortSignal.timeout(1_000))).toEqual([
      { login: "Alice", issues: 2, pullRequests: 1 },
      { login: "Bob", issues: 0, pullRequests: 1 },
    ]);
    expect(calls).toEqual([
      "/repos/example/tool",
      "/repos/example/tool/issues?state=all&sort=created&direction=asc&per_page=100&page=1",
      "/repos/example/tool/issues?state=all&sort=created&direction=asc&per_page=100&page=2",
    ]);
  } finally {
    mock.mockRestore();
  }
});

test("does not request private contributors and surfaces GitHub throttling", async () => {
  const mock = spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(Response.json({ private: true }))
    .mockResolvedValueOnce(Response.json({ private: true }))
    .mockResolvedValueOnce(new Response(null, { status: 403, headers: { "x-ratelimit-remaining": "0" } }));
  try {
    const signal = AbortSignal.timeout(1_000);
    expect(await fetchRepoContributors("example/private", signal)).toBeNull();
    expect(await fetchRepoContributorActivity("example/private", signal)).toBeNull();
    expect(mock).toHaveBeenCalledTimes(2);
    await expect(fetchRepoContributors("example/tool", signal)).rejects.toBeInstanceOf(GitHubRateLimitError);
  } finally {
    mock.mockRestore();
  }
});

test("still counts PRs in public repos with issues disabled", async () => {
  const mock = spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(Response.json({ private: false, has_issues: false }))
    .mockResolvedValueOnce(Response.json([
      { number: 1, title: "Fix a compiler test", user: { login: "Alice", type: "User" } },
    ]));
  try {
    expect(await fetchRepoContributorActivity("example/no-issues", AbortSignal.timeout(1_000))).toEqual([
      { login: "Alice", issues: 0, pullRequests: 1 },
    ]);
    expect(mock).toHaveBeenNthCalledWith(2, expect.stringContaining("/pulls?state=all"), expect.anything());
  } finally {
    mock.mockRestore();
  }
});
