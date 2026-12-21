import { db } from "./db";

export type DigestFrequency = "daily" | "weekly";

export function isDigestFrequency(value: unknown): value is DigestFrequency {
  return value === "daily" || value === "weekly";
}

export interface DigestData {
  frequency: DigestFrequency;
  generatedAt: string;
  dateLabel: string;
  subject: string;
  repoCount: number;
  subscriberCount: number;
  recentPrs: any[];
  recentIssues: any[];
  recentProjects: any[];
  textSummary: string;
}

export function buildDailyDigest(): DigestData {
  return buildDigest("daily");
}

export function buildDigest(frequency: DigestFrequency, now = new Date(), database = db): DigestData {
  const generatedAt = now.toISOString();
  const dateLabel = generatedAt.slice(0, 10);
  const weekly = frequency === "weekly";
  const periodStart = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1_000).toISOString();
  const period = weekly ? [periodStart, generatedAt] : [];
  const label = weekly ? "Weekly" : "Daily";
  const subject = `Rattleskin ${label} Digest — ${dateLabel}`;

  const repoCount = database.query<{ c: number }, []>("SELECT COUNT(*) as c FROM watched_repos").get()!.c;
  const subscriberCount = database.query<{ c: number }, []>("SELECT COUNT(*) as c FROM subscribers").get()!.c;

  const recentPrs = database
    .query(`
      SELECT repo_full_name, number, title, author, html_url, comments_count, updated_at, draft
      FROM github_items
      WHERE kind = 'pr' AND state = 'open'
      ${weekly ? "AND julianday(updated_at) BETWEEN julianday(?) AND julianday(?)" : ""}
      ORDER BY updated_at DESC
      LIMIT ?
    `)
    .all(...period, weekly ? 20 : 10) as any[];

  const recentIssues = database
    .query(`
      SELECT repo_full_name, number, title, author, html_url, comments_count, updated_at
      FROM github_items
      WHERE kind = 'issue' AND state = 'open'
      ${weekly ? "AND julianday(updated_at) BETWEEN julianday(?) AND julianday(?)" : ""}
      ORDER BY updated_at DESC
      LIMIT ?
    `)
    .all(...period, weekly ? 20 : 10) as any[];

  const recentProjects = database
    .query(`
      SELECT name, tagline, repo_url, category, proof_boundary, author_handle
      FROM projects
      ${weekly ? "WHERE julianday(created_at) BETWEEN julianday(?) AND julianday(?)" : ""}
      ORDER BY created_at DESC
      LIMIT ?
    `)
    .all(...period, weekly ? 10 : 5) as any[];

  const lines: string[] = [
    `RATTLESKIN ${label.toUpperCase()} DIGEST — ${dateLabel}`,
    ...(weekly ? [`Activity from ${periodStart.slice(0, 10)} through ${dateLabel} (UTC)`] : []),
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
    frequency,
    generatedAt,
    dateLabel,
    subject,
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
