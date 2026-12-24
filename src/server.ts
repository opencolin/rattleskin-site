import { handleMcpRpc, MCP_RESOURCES, MCP_TOOLS } from "./mcp";
import { isSupportedLang, translateBatch } from "./translate";
import { db } from "./db";
import { fetchRepoMetadata, parseRepoInput, syncAllRepos, syncRepo } from "./github";
import { getLeaderboard } from "./leaderboard";
import { buildDailyDigest, buildDigest, buildRssFeed, isDigestFrequency } from "./digest";
import { isSpamItem, type FilterableItem } from "./spam";
import { buildProjectDirectory, type ProjectListing, type WatchedRepo } from "./project-directory";
import meetupAttendees from "./meetup-attendees.json";
import { existsSync } from "node:fs";
import { join, normalize } from "node:path";
import { timingSafeEqual } from "node:crypto";

const PORT = Number(process.env.PORT || 3477);
const OPENLUMA_URL = (process.env.OPENLUMA_URL || "http://localhost:3488").replace(/\/+$/, "");
const PUBLIC_DIR = join(import.meta.dir, "..", "public");

const VALID_CATEGORIES = new Set([
  "Verified Systems",
  "Parsers & Codecs",
  "Agent Tooling",
  "Toolchain",
  "Proof Libraries",
  "Compilers & VMs",
]);

const VALID_BOUNDARIES = new Set([
  "Verified to x86",
  "AnTT Kernel Checked",
  "Spec Check Only",
  "Unproved / Utility",
]);


const LUMA_EVENT_ID = process.env.LUMA_EVENT_ID || "evt-pmrS0IEEuiHgV53";
const LUMA_EVENT_URL = process.env.LUMA_EVENT_URL || "https://luma.com/xunrubmk";
let meetupStatsCache: { approved: number; pending: number; source: string; fetchedAt: number } | null = null;

async function fetchMeetupStats() {
  const now = Date.now();
  if (meetupStatsCache && now - meetupStatsCache.fetchedAt < 60_000) {
    return meetupStatsCache;
  }

  const lumaKey = process.env.LUMA_API_KEY;
  if (lumaKey) {
    try {
      let approved = 0;
      let pending = 0;
      let cursor: string | null = null;
      for (let page = 0; page < 10; page++) {
        const u = new URL("https://public-api.luma.com/v1/event/get-guests");
        u.searchParams.set("event_api_id", LUMA_EVENT_ID);
        if (cursor) u.searchParams.set("pagination_cursor", cursor);
        const res = await fetch(u.toString(), { headers: { "x-luma-api-key": lumaKey } });
        if (!res.ok) break;
        const data = (await res.json()) as any;
        for (const entry of data.entries || []) {
          const st = entry?.guest?.approval_status;
          if (st === "approved") approved++;
          else if (st === "pending_approval") pending++;
        }
        if (!data.has_more || !data.next_cursor) break;
        cursor = data.next_cursor;
      }
      meetupStatsCache = { approved, pending, source: "luma-api", fetchedAt: now };
      return meetupStatsCache;
    } catch {}
  }

  let approved = Number(process.env.MEETUP_APPROVED_COUNT ?? meetupAttendees.length);
  try {
    const res = await fetch(LUMA_EVENT_URL, { headers: { "User-Agent": "Mozilla/5.0" } });
    if (res.ok) {
      const html = await res.text();
      const m = html.match(/"guest_count"\s*:\s*(\d+)/);
      if (m) approved = Number(m[1]);
    }
  } catch {}

  const baselineTotal = Number(process.env.MEETUP_PENDING_BASELINE ?? 123);
  const pending = process.env.MEETUP_PENDING_COUNT
    ? Number(process.env.MEETUP_PENDING_COUNT)
    : Math.max(0, baselineTotal - approved);

  meetupStatsCache = { approved, pending, source: "luma-public", fetchedAt: now };
  return meetupStatsCache;
}

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function badRequest(message: string, status = 400) {
  return json({ error: message }, status);
}

function isValidHttpUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

// Bearer auth for machine-write endpoints (proof-boundary-bot, rattlebench).
// The bot sends RATTLE_API_KEY; when unset, writes are closed rather than open.
function requireApiKey(req: Request): Response | null {
  const expected = process.env.RATTLE_API_KEY;
  if (!expected) return json({ error: "API key not configured on this hub." }, 503);
  const got = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const a = Buffer.from(got), b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return json({ error: "Unauthorized." }, 401);
  }
  return null;
}

// After a project is submitted, ask Trigger.dev to attest its proof boundary.
// Fire-and-forget: only runs when TRIGGER_SECRET_KEY is configured on the hub.
function enqueueProofBoundary(project: { id: number; repo_url: string; proof_boundary: string; crate_path?: string | null }) {
  const key = process.env.TRIGGER_SECRET_KEY;
  if (!key) return;
  fetch("https://api.trigger.dev/api/v1/tasks/proof-boundary-bot/trigger", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      payload: {
        project_id: project.id,
        repo_url: project.repo_url,
        crate_path: project.crate_path || undefined,
        claimed_boundary: project.proof_boundary,
      },
    }),
  }).catch((err) => console.error("[attest] trigger enqueue failed:", err));
}

// Kick off an initial non-blocking sync on startup so the review queue is live immediately.
syncAllRepos(false).catch((err) => console.error("[sync] startup error:", err));

// Periodic refresh every 30 minutes (configurable via SYNC_INTERVAL_MINUTES)
const SYNC_INTERVAL_MS = Math.max(5, Number(process.env.SYNC_INTERVAL_MINUTES || 30)) * 60 * 1000;
setInterval(() => {
  syncAllRepos(false).catch((err) => console.error("[sync] interval error:", err));
}, SYNC_INTERVAL_MS);

const server = Bun.serve({
  port: PORT,
  async fetch(req) {
    const url = new URL(req.url);
    const { pathname, searchParams } = url;

    // --- Auth Proxy to OpenLuma (Better Auth shared session) ---
    if (pathname.startsWith("/api/auth/")) {
      const targetUrl = `${OPENLUMA_URL}${pathname}${url.search}`;
      const fwdHeaders = new Headers();
      const cookie = req.headers.get("cookie");
      if (cookie) fwdHeaders.set("cookie", cookie);
      const ct = req.headers.get("content-type");
      if (ct) fwdHeaders.set("content-type", ct);
      fwdHeaders.set("origin", OPENLUMA_URL);
      fwdHeaders.set("referer", `${OPENLUMA_URL}/`);

      try {
        const upstream = await fetch(targetUrl, {
          method: req.method,
          headers: fwdHeaders,
          body: req.method === "GET" || req.method === "HEAD" ? undefined : await req.arrayBuffer(),
          redirect: "manual",
        });
        const respHeaders = new Headers();
        const respCt = upstream.headers.get("content-type");
        if (respCt) respHeaders.set("content-type", respCt);
        const setCookies = typeof upstream.headers.getSetCookie === "function"
          ? upstream.headers.getSetCookie()
          : (upstream.headers.get("set-cookie") ? [upstream.headers.get("set-cookie")!] : []);
        for (const sc of setCookies) {
          respHeaders.append("set-cookie", sc);
        }
        return new Response(await upstream.arrayBuffer(), {
          status: upstream.status,
          headers: respHeaders,
        });
      } catch {
        return json({ error: "OpenLuma auth service unavailable." }, 503);
      }
    }

    // --- MCP Server (Streamable HTTP JSON-RPC 2.0) ---
    if (pathname === "/mcp") {
      if (req.method === "GET") {
        return json({
          name: "rattleskin",
          protocol: "MCP (JSON-RPC 2.0 over HTTP)",
          endpoint: `${url.origin}/mcp`,
          tools: MCP_TOOLS.map((t) => ({ name: t.name, description: t.description })),
          resources: MCP_RESOURCES,
        });
      }
      if (req.method === "POST") {
        const body = await req.json().catch(() => null);
        if (Array.isArray(body)) {
          const replies = (await Promise.all(body.map(handleMcpRpc))).filter((r) => r !== null);
          return json(replies);
        }
        const reply = await handleMcpRpc(body);
        if (reply === null) return new Response(null, { status: 202 });
        return json(reply);
      }
    }

    // --- RSS Feed ---
    if (req.method === "GET" && pathname === "/feed.xml") {
      return new Response(buildRssFeed(), {
        headers: { "Content-Type": "application/rss+xml; charset=utf-8" },
      });
    }

    // --- API: Runtime Public Config ---
    if (req.method === "GET" && pathname === "/api/config") {
      return json({ openlumaUrl: OPENLUMA_URL });
    }

    // --- API: Meetup Luma Attendee Counts ---
    if (req.method === "GET" && pathname === "/api/meetup/stats") {
      const stats = await fetchMeetupStats();
      return json({ ...stats, attendees: meetupAttendees });
    }

    // --- API: Overview ---
    if (req.method === "GET" && pathname === "/api/overview") {
      const repos = db
        .query<WatchedRepo, []>("SELECT * FROM watched_repos ORDER BY is_upstream DESC, stars DESC, created_at DESC")
        .all();
      const listings = db
        .query<ProjectListing, []>("SELECT * FROM projects ORDER BY featured DESC, created_at DESC")
        .all();
      const allOpen = db
        .query<FilterableItem & { kind: string; repo_full_name: string; updated_at: string }, []>(
          "SELECT kind, title, body, summary, author, repo_full_name, updated_at FROM github_items WHERE state = 'open'"
        )
        .all();
      const cleanOpen = allOpen.filter((r) => !isSpamItem(r));
      const projects = buildProjectDirectory(repos, listings, cleanOpen);
      const counts = {
        repos: repos.length,
        projects: projects.length,
        openPrs: cleanOpen.filter((r) => r.kind === "pr").length,
        openIssues: cleanOpen.filter((r) => r.kind === "issue").length,
        subscribers: (db.query("SELECT COUNT(*) as c FROM subscribers").get() as any).c,
      };
      return json({ counts, repos, projects });
    }

    if (req.method === "GET" && pathname === "/api/contributors") {
      return json(await getLeaderboard());
    }

    // --- API: Review Queue (Issues & PRs across watched repos) ---
    if (req.method === "GET" && pathname === "/api/items") {
      const kind = searchParams.get("kind") || "all";
      const repo = searchParams.get("repo") || "";
      const q = (searchParams.get("q") || "").trim().toLowerCase();
      const limit = Math.min(Number(searchParams.get("limit") || 60), 120);

      const clauses: string[] = ["state = 'open'"];
      const params: any[] = [];

      if (kind === "pr" || kind === "issue") {
        clauses.push("kind = ?");
        params.push(kind);
      }
      if (repo) {
        clauses.push("repo_full_name = ?");
        params.push(repo);
      }
      if (q) {
        clauses.push("(LOWER(title) LIKE ? OR LOWER(author) LIKE ? OR LOWER(repo_full_name) LIKE ? OR LOWER(labels_json) LIKE ?)");
        const like = `%${q}%`;
        params.push(like, like, like, like);
      }

      const sql = `
        SELECT * FROM github_items
        WHERE ${clauses.join(" AND ")}
        ORDER BY updated_at DESC
        LIMIT ?
      `;
      params.push(limit);

      const rows = db.query(sql).all(...params) as any[];
      const includeSpam = searchParams.get("include_spam") === "1";
      const filteredRows = includeSpam ? rows : rows.filter((r) => !isSpamItem(r));
      const items = filteredRows.map((r) => ({
        ...r,
        labels: (() => {
          try {
            return JSON.parse(r.labels_json || "[]");
          } catch {
            return [];
          }
        })(),
        draft: Boolean(r.draft),
      }));
      return json({ items });
    }

    // --- API: Trigger Manual Sync ---
    if (req.method === "POST" && pathname === "/api/sync") {
      const body = await req.json().catch(() => ({})) as { repo?: string };
      const results = body?.repo
        ? [await syncRepo(body.repo, true)]
        : await syncAllRepos(true);
      return json({ results });
    }

    // --- API: Submit a Repo to Watch ---
    if (req.method === "POST" && pathname === "/api/repos") {
      const body = (await req.json().catch(() => null)) as { repo?: string; submitted_by?: string } | null;
      if (!body?.repo) return badRequest("Provide a GitHub repo slug (owner/name) or URL.");

      const parsed = parseRepoInput(body.repo);
      if (!parsed) return badRequest("Invalid GitHub repository format. Use owner/repo or https://github.com/owner/repo.");

      const existing = db
        .query("SELECT * FROM watched_repos WHERE LOWER(full_name) = LOWER(?)")
        .get(parsed.fullName);
      if (existing) {
        return json({ repo: existing, alreadyWatched: true, message: `${parsed.fullName} is already being watched.` });
      }

      let meta;
      try {
        meta = await fetchRepoMetadata(parsed.fullName);
      } catch (err: any) {
        return badRequest(err?.message || "Could not verify repository on GitHub.", 422);
      }

      const submittedBy = (body.submitted_by || "community").trim().slice(0, 48) || "community";
      db.prepare(`
        INSERT INTO watched_repos
          (full_name, owner, name, description, html_url, stars, open_issues_count, default_branch, language, submitted_by, is_upstream)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
      `).run(
        meta.full_name,
        meta.owner.login,
        meta.name,
        meta.description || "",
        meta.html_url,
        meta.stargazers_count ?? 0,
        meta.open_issues_count ?? 0,
        meta.default_branch || "main",
        meta.language || "",
        submittedBy
      );

      const syncResult = await syncRepo(meta.full_name, true);
      const saved = db.query("SELECT * FROM watched_repos WHERE full_name = ?").get(meta.full_name);
      return json({ repo: saved, sync: syncResult }, 201);
    }

    // --- API: Add Community Project ---
    if (req.method === "POST" && pathname === "/api/projects") {
      const body = (await req.json().catch(() => null)) as Record<string, string> | null;
      if (!body) return badRequest("Invalid JSON payload.");

      const name = (body.name || "").trim().slice(0, 80);
      const tagline = (body.tagline || "").trim().slice(0, 140);
      const description = (body.description || "").trim().slice(0, 600);
      const repoUrl = (body.repo_url || "").trim();
      const homepageUrl = (body.homepage_url || "").trim();
      const category = (body.category || "").trim();
      const proofBoundary = (body.proof_boundary || "").trim();
      const proofNotes = (body.proof_notes || "").trim().slice(0, 280);
      const authorHandle = (body.author_handle || "").trim().replace(/^@/, "").slice(0, 40);

      if (!name || !tagline || !description) {
        return badRequest("Name, tagline, and description are required.");
      }
      if (!isValidHttpUrl(repoUrl)) {
        return badRequest("Provide a valid http(s) repository URL.");
      }
      if (homepageUrl && !isValidHttpUrl(homepageUrl)) {
        return badRequest("Homepage URL must be a valid http(s) link.");
      }
      if (!VALID_CATEGORIES.has(category)) {
        return badRequest("Select a valid project category.");
      }
      if (!VALID_BOUNDARIES.has(proofBoundary)) {
        return badRequest("Select a valid proof boundary.");
      }

      try {
        db.prepare(`
          INSERT INTO projects
            (name, tagline, description, repo_url, homepage_url, category, proof_boundary, proof_notes, author_handle, featured)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
        `).run(name, tagline, description, repoUrl, homepageUrl, category, proofBoundary, proofNotes, authorHandle);
      } catch (err: any) {
        if (String(err?.message || "").includes("UNIQUE")) {
          return badRequest("A project with that repository URL is already listed.", 409);
        }
        return badRequest("Could not save project.", 500);
      }

      // Bonus: if it's a top-level GitHub repo URL, offer to watch it automatically if requested
      if (body.also_watch === "true") {
        const parsed = parseRepoInput(repoUrl);
        if (parsed) {
          const exists = db
            .query("SELECT 1 FROM watched_repos WHERE LOWER(full_name) = LOWER(?)")
            .get(parsed.fullName);
          if (!exists) {
            fetchRepoMetadata(parsed.fullName)
              .then((meta) => {
                db.prepare(`
                  INSERT OR IGNORE INTO watched_repos
                    (full_name, owner, name, description, html_url, stars, open_issues_count, default_branch, language, submitted_by, is_upstream)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
                `).run(
                  meta.full_name,
                  meta.owner.login,
                  meta.name,
                  meta.description || "",
                  meta.html_url,
                  meta.stargazers_count ?? 0,
                  meta.open_issues_count ?? 0,
                  meta.default_branch || "main",
                  meta.language || "",
                  authorHandle || "community"
                );
                return syncRepo(meta.full_name, true);
              })
              .catch(() => {});
          }
        }
      }

      const project = db.query("SELECT * FROM projects WHERE repo_url = ?").get(repoUrl) as any;
      if (project) enqueueProofBoundary(project);
      return json({ project }, 201);
    }

    // --- API: Project list for the proof-boundary bot (docs/proof-boundary.md) ---
    if (req.method === "GET" && pathname === "/api/projects") {
      const rows = db.query<any, []>(`
        SELECT id, name, repo_url, crate_path, proof_boundary, verified_boundary, verified_at, verification_status, mismatch
        FROM projects ORDER BY id
      `).all();
      const projects = rows.map((r) => ({
        id: r.id,
        name: r.name,
        repo_url: r.repo_url,
        crate_path: r.crate_path || undefined,
        claimed_boundary: r.proof_boundary,
        verified_boundary: r.verified_boundary ?? undefined,
        verified_at: r.verified_at ?? undefined,
        verification_status: r.verification_status ?? undefined,
        mismatch: r.mismatch == null ? undefined : Boolean(r.mismatch),
      }));
      return json({ projects });
    }

    // --- API: Proof-boundary attestation write (docs/proof-boundary.md) ---
    if (req.method === "PATCH" && pathname.startsWith("/api/projects/")) {
      const auth = requireApiKey(req);
      if (auth) return auth;
      const id = Number(pathname.split("/").pop());
      if (!Number.isInteger(id) || id <= 0) return badRequest("Invalid project id.");
      const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
      if (!body) return badRequest("Invalid JSON payload.");

      const status = body.verification_status;
      if (status !== "attested" && status !== "failed") {
        return badRequest("verification_status must be \"attested\" or \"failed\".");
      }
      const verifiedBoundary = body.verified_boundary;
      const boundaryOk = verifiedBoundary === null || verifiedBoundary === undefined ||
        verifiedBoundary === "Verified to x86" || verifiedBoundary === "AnTT Kernel Checked" || verifiedBoundary === "Unproved";
      if (!boundaryOk) return badRequest("Invalid verified_boundary.");
      const verifiedAt = typeof body.verified_at === "string" && !Number.isNaN(Date.parse(body.verified_at))
        ? body.verified_at : null;
      if (status === "attested" && (!verifiedBoundary || !verifiedAt)) {
        return badRequest("attested requires verified_boundary and verified_at.");
      }
      const receiptUrl = typeof body.proof_receipt_url === "string" ? body.proof_receipt_url.slice(0, 500) : null;
      const axioms = Array.isArray(body.axiom_list)
        ? JSON.stringify(body.axiom_list.filter((a) => typeof a === "string").slice(0, 64))
        : null;
      const mismatch = typeof body.mismatch === "boolean" ? (body.mismatch ? 1 : 0) : null;
      const verr = typeof body.verification_error === "string" ? body.verification_error.slice(0, 500) : null;

      const { changes } = db.prepare(`
        UPDATE projects SET
          verified_boundary = ?, verified_at = ?, proof_receipt_url = ?, axiom_list = ?,
          mismatch = ?, verification_status = ?, verification_error = ?
        WHERE id = ?
      `).run(
        status === "attested" ? verifiedBoundary : null,
        verifiedAt, receiptUrl, axioms, mismatch, status, verr, id
      );
      if (!changes) return badRequest("Project not found.", 404);
      return json({ project: db.query("SELECT * FROM projects WHERE id = ?").get(id) });
    }

    // --- API: RattleBench matrix upsert (docs/rattlebench.md) ---
    if (req.method === "POST" && pathname === "/api/bench") {
      const auth = requireApiKey(req);
      if (auth) return auth;
      const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
      if (!body || typeof body.run_id !== "string" || !body.run_id) {
        return badRequest("run_id is required.");
      }
      if (!Array.isArray(body.cells)) return badRequest("cells must be an array.");
      const generatedAt = typeof body.generated_at === "string" ? body.generated_at : null;
      db.prepare(`
        INSERT INTO bench_runs (run_id, generated_at, matrix_json) VALUES (?, ?, ?)
        ON CONFLICT(run_id) DO UPDATE SET generated_at = excluded.generated_at, matrix_json = excluded.matrix_json
      `).run(body.run_id.slice(0, 120), generatedAt, JSON.stringify(body));
      return json({ stored: true, run_id: body.run_id }, 201);
    }

    // --- API: RattleBench leaderboard (public read) ---
    if (req.method === "GET" && pathname === "/api/bench") {
      const latest = db.query<any, []>("SELECT * FROM bench_runs ORDER BY created_at DESC LIMIT 1").get();
      const runs = db.query<any, []>("SELECT run_id, generated_at, created_at FROM bench_runs ORDER BY created_at DESC LIMIT 50").all();
      if (!latest) return json({ runs, latest: null });
      let matrix = null;
      try { matrix = JSON.parse(latest.matrix_json); } catch {}
      return json({ runs, latest: matrix });
    }

    // --- API: Subscribe to Digest ---
    if (req.method === "POST" && pathname === "/api/subscribe") {
      const body = (await req.json().catch(() => null)) as { email?: unknown; scope?: unknown; frequency?: unknown } | null;
      const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
      const scope = typeof body?.scope === "string" ? body.scope.trim().slice(0, 80) || "all" : "all";
      const frequency = body?.frequency === undefined ? "daily" : body.frequency;

      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return badRequest("Enter a valid email address.");
      }
      if (!isDigestFrequency(frequency)) {
        return badRequest("Choose daily or weekly.");
      }
      const { changes } = db.prepare(`
        INSERT INTO subscribers (email, scope, frequency) VALUES (?, ?, ?)
        ON CONFLICT(email) DO NOTHING
      `).run(email, scope, frequency);
      if (!changes) {
        return json({ subscribed: true, alreadySubscribed: true, message: "This address is already subscribed. Its frequency was not changed." });
      }
      const total = (db.query("SELECT COUNT(*) as c FROM subscribers").get() as any).c;
      return json({ subscribed: true, frequency, totalSubscribers: total, message: `Subscribed to the ${frequency} digest.` }, 201);
    }

    // --- API: Digest Preview ---
    if (req.method === "GET" && pathname === "/api/digest/preview") {
      const frequency = searchParams.get("frequency") ?? "daily";
      if (!isDigestFrequency(frequency)) return badRequest("Choose daily or weekly.");
      const digest = buildDigest(frequency);
      const { dateLabel, subject, textSummary: text } = digest;
      const stats = {
        repos: digest.repoCount,
        openPrs: digest.recentPrs.length,
        openIssues: digest.recentIssues.length,
      };
      if (frequency === "daily") {
        db.prepare(`
          INSERT OR REPLACE INTO digest_history (digest_date, subject, summary_text, open_prs, open_issues, repos_count, created_at)
          VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
        `).run(dateLabel, subject, text, stats.openPrs, stats.openIssues, stats.repos);
      }
      return json({ ...digest, text, stats });
    }

    // --- API: Daily Digest History ---
    if (req.method === "GET" && pathname === "/api/digest/history") {
      const digest = buildDailyDigest();
      const { dateLabel, subject, textSummary: text } = digest;
      const stats = {
        repos: digest.repoCount,
        openPrs: digest.recentPrs.length,
        openIssues: digest.recentIssues.length,
      };
      db.prepare(`
        INSERT OR REPLACE INTO digest_history (digest_date, subject, summary_text, open_prs, open_issues, repos_count, created_at)
        VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
      `).run(dateLabel, subject, text, stats.openPrs, stats.openIssues, stats.repos);
      const history = db
        .query("SELECT digest_date, subject, summary_text, open_prs, open_issues, repos_count, created_at FROM digest_history ORDER BY digest_date DESC LIMIT 30")
        .all();
      return json({ today: { subject, text, stats }, history });
    }

    // --- API: Translate Issue/PR Titles ---
    if (req.method === "POST" && pathname === "/api/translate") {
      const body = (await req.json().catch(() => null)) as { texts?: string[]; target?: string } | null;
      if (!body || !Array.isArray(body.texts) || !body.target || !isSupportedLang(body.target)) {
        return badRequest("Provide texts[] and a supported target language (en, zh, ko, pt, ru).");
      }
      const translations = await translateBatch(body.texts, body.target);
      return json({ target: body.target, translations });
    }

    // --- Static files ---
    const relPath = pathname === "/" ? "index.html"
      : pathname === "/contributors" || pathname === "/contributors/" ? "contributors.html"
      : pathname === "/learn" || pathname === "/learn/" ? "learn.html"
      : pathname === "/slides" || pathname === "/slides/" ? "slides.html"
        : pathname.replace(/^\/+/, "");
    const safePath = normalize(join(PUBLIC_DIR, relPath));
    if (!safePath.startsWith(PUBLIC_DIR) || !existsSync(safePath)) {
      return new Response("Not found", { status: 404 });
    }
    return new Response(Bun.file(safePath));
  },
});

console.log(`rattleskin listening on http://localhost:${server.port}`);
