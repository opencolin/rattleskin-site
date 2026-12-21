import { isSpamItem } from "./spam";
import { db } from "./db";

export interface DigestData {
  generatedAt: string;
  dateLabel: string;
  repoCount: number;
  subscriberCount: number;
  recentPrs: any[];
  recentIssues: any[];
  recentProjects: any[];
  textSummary: string;
}

export function buildDailyDigest(): DigestData {
  const now = new Date();
  const dateLabel = now.toISOString().slice(0, 10);

  const repoCount = (db.query("SELECT COUNT(*) as c FROM watched_repos").get() as { c: number }).c;
  const subscriberCount = (db.query("SELECT COUNT(*) as c FROM subscribers").get() as { c: number }).c;

  const recentPrs = db
    .query(`
      SELECT repo_full_name, number, title, author, html_url, comments_count, updated_at, draft
      FROM github_items
      WHERE kind = 'pr' AND state = 'open'
      ORDER BY updated_at DESC
      LIMIT 10
    `)
    .all() as any[];

  const recentIssues = db
    .query(`
      SELECT repo_full_name, number, title, author, html_url, comments_count, updated_at
      FROM github_items
      WHERE kind = 'issue' AND state = 'open'
      ORDER BY updated_at DESC
      LIMIT 10
    `)
    .all() as any[];

  const recentProjects = db
    .query(`
      SELECT name, tagline, repo_url, category, proof_boundary, author_handle
      FROM projects
      ORDER BY created_at DESC
      LIMIT 5
    `)
    .all() as any[];

  const lines: string[] = [
    `RATTLESKIN DAILY DIGEST — ${dateLabel}`,
    `Tracking ${repoCount} watched Rattle ecosystem repos`,
    "",
    `PULL REQUESTS UP FOR REVIEW (${recentPrs.length})`,
    ...recentPrs.map(
      (p) => `  • [${p.repo_full_name}#${p.number}] ${p.title} (@${p.author}, ${p.comments_count} comments)\n    ${p.html_url}`
    ),
    "",
    `ACTIVE ISSUES & DISCUSSIONS (${recentIssues.length})`,
    ...recentIssues.map(
      (i) => `  • [${i.repo_full_name}#${i.number}] ${i.title} (@${i.author}, ${i.comments_count} comments)\n    ${i.html_url}`
    ),
    "",
    `RECENTLY ADDED PROJECTS (${recentProjects.length})`,
    ...recentProjects.map(
      (pr) => `  • ${pr.name} [${pr.proof_boundary}] — ${pr.tagline}\n    ${pr.repo_url}`
    ),
    "",
    "Read online & submit repos at https://rattle.skin",
  ];

  return {
    generatedAt: now.toISOString(),
    dateLabel,
    repoCount,
    subscriberCount,
    recentPrs,
    recentIssues,
    recentProjects,
    textSummary: lines.join("\n"),
  };
}

export function buildRssFeed(): string {
  const items = db
    .query(`
      SELECT repo_full_name, number, kind, title, author, html_url, comments_count, updated_at
      FROM github_items
      WHERE state = 'open'
      ORDER BY updated_at DESC
      LIMIT 40
    `)
    .all() as any[];

  const esc = (s: string) =>
    String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const entries = items
    .map(
      (it) => `  <item>
    <title>${esc(`[${it.kind.toUpperCase()}] ${it.repo_full_name}#${it.number}: ${it.title}`)}</title>
    <link>${esc(it.html_url)}</link>
    <guid isPermaLink="true">${esc(it.html_url)}</guid>
    <pubDate>${new Date(it.updated_at).toUTCString()}</pubDate>
    <description>${esc(`Opened by @${it.author} · ${it.comments_count} comments on ${it.repo_full_name}`)}</description>
  </item>`
    )
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
<channel>
  <title>Rattleskin — Rattle Ecosystem Radar</title>
  <link>https://rattle.skin</link>
  <description>Daily issues, pull requests, and verified projects across watched Rattle repositories.</description>
  <lastBuildDate>${new Date().toUTCString()}</lastBuildDate>
${entries}
</channel>
</rss>`;
}
