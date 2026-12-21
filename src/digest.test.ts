import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { buildDigest, isDigestFrequency } from "./digest";

const now = new Date("2026-06-29T14:00:00.000Z");

function exampleDb() {
  const db = new Database(":memory:");
  db.exec(`
    CREATE TABLE watched_repos (full_name TEXT);
    CREATE TABLE subscribers (email TEXT);
    CREATE TABLE github_items (repo_full_name TEXT, number INTEGER, title TEXT, author TEXT,
      html_url TEXT, comments_count INTEGER, updated_at TEXT, draft INTEGER, kind TEXT, state TEXT);
    CREATE TABLE projects (name TEXT, tagline TEXT, repo_url TEXT, category TEXT, proof_boundary TEXT,
      author_handle TEXT, created_at TEXT);
    INSERT INTO github_items VALUES
      ('example/rattle', 1, 'New PR', 'author', '', 0, '2026-06-28T10:00:00Z', 0, 'pr', 'open'),
      ('example/rattle', 2, 'At the cutoff', 'author', '', 0, '2026-06-22T14:00:00Z', 0, 'pr', 'open'),
      ('example/rattle', 3, 'Before the cutoff', 'author', '', 0, '2026-06-22T13:59:59Z', 0, 'pr', 'open'),
      ('example/rattle', 4, 'Closed this week', 'author', '', 0, '2026-06-28T13:59:59Z', 0, 'pr', 'closed'),
      ('example/rattle', 5, 'Recent issue', 'author', '', 0, '2026-06-24T14:00:00Z', 0, 'issue', 'open'),
      ('example/rattle', 6, 'Old issue', 'author', '', 0, '2026-06-20T14:00:00Z', 0, 'issue', 'open'),
      ('example/rattle', 7, 'After preview time', 'author', '', 0, '2026-06-29T14:00:01Z', 0, 'issue', 'open');
    INSERT INTO projects VALUES
      ('New project', '', 'https://example.invalid/new', '', '', '', '2026-06-22 14:00:00'),
      ('Old project', '', 'https://example.invalid/old', '', '', '', '2026-06-22 13:59:59');
  `);
  return db;
}

test("weekly digest covers the preceding seven days and only open items", () => {
  const db = exampleDb();
  try {
    const digest = buildDigest("weekly", now, db);
    expect(digest.subject).toBe("Rattleskin Weekly Digest — 2026-06-29");
    expect(digest.textSummary).toContain("RATTLESKIN WEEKLY DIGEST");
    expect(digest.recentPrs.map(({ number }) => number)).toEqual([1, 2]);
    expect(digest.recentIssues.map(({ number }) => number)).toEqual([5]);
    expect(digest.recentProjects.map(({ name }) => name)).toEqual(["New project"]);
  } finally {
    db.close();
  }
});

test("daily digest still includes the latest open items without a weekly cutoff", () => {
  const db = exampleDb();
  try {
    const digest = buildDigest("daily", now, db);
    expect(digest.subject).toBe("Rattleskin Daily Digest — 2026-06-29");
    expect(digest.recentPrs.map(({ number }) => number)).toEqual([1, 2, 3]);
    expect(digest.recentProjects.map(({ name }) => name)).toEqual(["New project", "Old project"]);
  } finally {
    db.close();
  }
});

test("only daily and weekly are valid digest frequencies", () => {
  expect(["daily", "weekly", "monthly", "", null, 7].filter(isDigestFrequency)).toEqual(["daily", "weekly"]);
});
