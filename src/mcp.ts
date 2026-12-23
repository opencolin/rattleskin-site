import { db } from "./db";
import { fetchRepoMetadata, parseRepoInput, syncRepo } from "./github";
import { buildDailyDigest, buildDigest } from "./digest";
import { getLeaderboard } from "./leaderboard";
import { buildProjectDirectory } from "./project-directory";
import { isSupportedLang, translateBatch } from "./translate";

const PROTOCOL_VERSION = "2025-03-26";
const SERVER_INFO = {
  name: "rattleskin",
  version: "0.2.0",
};

const SITE_URL = (process.env.SITE_URL || "https://rattle.skin").replace(/\/+$/, "");
const OPENLUMA_URL = (process.env.OPENLUMA_URL || "https://events.rattle.skin").replace(/\/+$/, "");

const PAGES = {
  home: `${SITE_URL}/`,
  meetups: `${SITE_URL}/#meetups`,
  reviews: `${SITE_URL}/#queue`,
  projects: `${SITE_URL}/#projects`,
  contributors: `${SITE_URL}/contributors`,
  learn: `${SITE_URL}/learn`,
  slides: `${SITE_URL}/slides`,
  digests: `${SITE_URL}/#digest`,
  rss: `${SITE_URL}/feed.xml`,
  dashboard: `${OPENLUMA_URL}/dashboard`,
  meeting_1_recap: `${OPENLUMA_URL}/e/rattle-rd-01`,
  discussions: "https://github.com/opencolin/rattleskin-site/discussions",
};

const MEETUPS = [
  {
    id: "rattle-rd-01",
    title: "Rattle Research & Development Meeting",
    date: "2026-12-21T17:00:00-08:00",
    location: "San Francisco, CA + Livestream",
    capacity: 80,
    status: "completed",
    recap_url: `${OPENLUMA_URL}/e/rattle-rd-01`,
    rsvp_url: `${OPENLUMA_URL}/e/rattle-rd-01`,
    agenda: [
      "01 — Community Hub & Rattle 101 — Colin Lowenberg",
      "02 — mvm: Bit-Verified MicroVMs — Ari Lerner (TinyMachines)",
      "03 — macOS, VS Code & CI Tooling — Saad Fikri (live from Morocco)",
      "04 — Rind, rust2 & klaw — Luke Curley (Kixel)",
      "05 — GPU Timing in Lean — Harsh Gupta (TheoricLabs)",
      "06 — Readable Formal Specs — Yoshiki Takashima (Pramaana Labs)",
      "07 — Open Q&A — Sujay Jayakar (Anthropic, Rattle Co-Creator)",
      "NEXT — On Deck for Meeting #2 — Speaker Shortlist",
    ],
  },
];

const LEARN_COURSE = {
  title: "Rattle 101: Quickstart & Verification",
  url: `${SITE_URL}/learn`,
  slides_url: `${SITE_URL}/slides`,
  dashboard_url: `${OPENLUMA_URL}/dashboard/rattle-101`,
  quickstart: {
    macos_apple_silicon: "brew install saadfikri/tap/rattle-mac && rattle-mac doctor && rattle-mac run hello.rt",
    linux_bazel: "bazel build //my_crate:app",
    docker: "https://github.com/burkestar/rattle-docker",
  },
  modules: [
    { id: "00", title: "5-Minute Setup (macOS Apple Silicon & Linux/Docker)", anchor: `${SITE_URL}/learn#quickstart` },
    { id: "01", title: "Rust Ownership + AnTT Proof Obligations & Crate Layout", anchor: `${SITE_URL}/learn#m1` },
    { id: "02", title: "Two Dialects & Operator Proof Obligations", anchor: `${SITE_URL}/learn#m2` },
    { id: "03", title: "Contracts: requires, ensures, #[total], .now/.old/.new", anchor: `${SITE_URL}/learn#m3` },
    { id: "04", title: "Discharging Goals in AnTT (record, elim, grind_qf, ?, prove!)", anchor: `${SITE_URL}/learn#m4` },
    { id: "05", title: "ghost Invariants & Mathematical Models", anchor: `${SITE_URL}/learn#m5` },
    { id: "06", title: "Loops, Axioms & Agentic Verification Workflow", anchor: `${SITE_URL}/learn#m6` },
  ],
  exercises: [
    { id: "01", title: "Safe Midpoint (#[total], no u8 overflow)" },
    { id: "02", title: "Non-Empty Slice (requires + zero-runtime-check indexing)" },
    { id: "03", title: "Bounded Percent Struct (ghost invariant + impl Model)" },
    { id: "04", title: "Audit Upstream Examples (rattle/examples/rounding & rattle/examples/chunks)" },
  ],
  pop_quiz_url: `${SITE_URL}/learn#quiz`,
};

const SLIDE_DECK = {
  title: "Rattle 101 — Slide Deck",
  url: `${SITE_URL}/slides`,
  total_slides: 13,
  shortcuts: { navigate: "ArrowLeft / ArrowRight / Space", reveal_quiz: "R", theme_shed: "S", fullscreen: "F" },
  slides: [
    { number: 1, title: "A single byte is deadly. Prove yours with Rattle." },
    { number: 2, title: "Why Rattle: Rust safety, C/AVX-512 speed, Lean-style proofs" },
    { number: 3, title: "Mental Model & Crate Layout (audit specs, not proofs)" },
    { number: 4, title: "Two Dialects & Operator Proof Obligations" },
    { number: 5, title: "Contracts & Effect Attributes" },
    { number: 6, title: "Discharging Goals in AnTT" },
    { number: 7, title: "ghost Invariants & Models (0 bytes at runtime)" },
    { number: 8, title: "The Agentic Proof Loop (Human spec -> Agent proof -> AnTT kernel)" },
    { number: 9, title: "Audience Pop Quiz (Q1 & Q2)" },
    { number: 10, title: "Audience Pop Quiz (Q3 & Q4)" },
    { number: 11, title: "Audience Pop Quiz Lightning Round (Q5, Q6 & Q7)" },
    { number: 12, title: "Community Ecosystem (30+ projects & 300+ contributors)" },
    { number: 13, title: "Lightning Talks & Proof Jam CTA" },
  ],
};

export const MCP_TOOLS = [
  {
    name: "get_overview",
    description: "Get live Rattleskin ecosystem telemetry, all site page URLs, counts of watched repos, open PRs, open issues, listed projects, subscribers, and meetups.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "list_review_queue",
    description: "List open GitHub issues and pull requests across all watched Rattle & AnTT repos, with optional filtering and live translation.",
    inputSchema: {
      type: "object",
      properties: {
        kind: { type: "string", enum: ["all", "pr", "issue"], description: "Filter by item type (default: all)" },
        repo: { type: "string", description: "Filter by repository full name, e.g. anthropics/rattle" },
        query: { type: "string", description: "Substring search across title, author, repo, or labels" },
        limit: { type: "integer", minimum: 1, maximum: 100, description: "Max items to return (default: 25)" },
        translate_to: { type: "string", enum: ["en", "zh", "ko", "pt", "ru"], description: "Optional target language to translate titles into" },
      },
    },
  },
  {
    name: "list_watched_repos",
    description: "List all tracked Rattle and AnTT GitHub repositories with stars, forks, open counts, and sync times.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "watch_repo",
    description: "Validate and add a public GitHub repository (owner/repo or URL) to Rattleskin's watched repos radar and immediately sync its open issues & PRs.",
    inputSchema: {
      type: "object",
      required: ["repo"],
      properties: {
        repo: { type: "string", description: "GitHub slug (owner/name) or full URL" },
        submitted_by: { type: "string", description: "Optional submitter handle" },
      },
    },
  },
  {
    name: "list_projects",
    description: "List the unified Rattleskin Projects directory with explicit proof boundaries, trust notes, and live GitHub stars/forks/open counts.",
    inputSchema: {
      type: "object",
      properties: {
        category: { type: "string", description: "Optional category filter" },
        proof_boundary: { type: "string", description: "Optional proof boundary filter (Verified to x86, AnTT Kernel Checked, Spec Check Only, Unproved / Utility, Proposed / RFC)" },
      },
    },
  },
  {
    name: "add_project",
    description: "Submit a new Rattle/AnTT project to the Rattleskin community directory with an explicit proof boundary.",
    inputSchema: {
      type: "object",
      required: ["name", "tagline", "description", "repo_url", "category", "proof_boundary"],
      properties: {
        name: { type: "string" },
        tagline: { type: "string" },
        description: { type: "string" },
        repo_url: { type: "string" },
        category: { type: "string", enum: ["Verified Systems", "Parsers & Codecs", "Agent Tooling", "Toolchain", "Proof Libraries", "Compilers & VMs"] },
        proof_boundary: { type: "string", enum: ["Verified to x86", "AnTT Kernel Checked", "Spec Check Only", "Unproved / Utility", "Proposed / RFC"] },
        proof_notes: { type: "string" },
        author_handle: { type: "string" },
      },
    },
  },
  {
    name: "list_contributors",
    description: "Get the Rattleskin Builders leaderboard (/contributors) ranked by commits, PRs, and issues across watched repositories, including each builder's listed projects.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Optional substring filter by GitHub handle, repository, or project name" },
        sort: { type: "string", enum: ["score", "commits", "pullRequests", "issues"], description: "Sort metric (default: score)" },
        limit: { type: "integer", minimum: 1, maximum: 200, description: "Max builders to return (default: 50)" },
      },
    },
  },
  {
    name: "get_learn_course",
    description: "Get the Rattle 101 quickstart, 6-module verification course, 4 hands-on exercises, and live pop quiz links (/learn).",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "get_slides",
    description: "Get the 13-slide Rattle 101 presentation deck outline, presenter keyboard shortcuts, and live URL (/slides).",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "get_daily_digest",
    description: "Get the plain-text daily or weekly digest covering active PRs, issues, and projects across all watched Rattle repos.",
    inputSchema: {
      type: "object",
      properties: {
        frequency: { type: "string", enum: ["daily", "weekly"], description: "Digest cadence (default: daily)" },
      },
    },
  },
  {
    name: "get_meetups",
    description: "Get Rattleskin meetups, Meeting #1 Recap, Proof Jams, schedules, and OpenLuma links.",
    inputSchema: { type: "object", properties: {} },
  },
];

export const MCP_RESOURCES = [
  { uri: "rattleskin://overview", name: "Ecosystem Overview & Page Directory", mimeType: "application/json" },
  { uri: "rattleskin://review-queue", name: "Open PRs & Issues Review Queue", mimeType: "application/json" },
  { uri: "rattleskin://repos", name: "Watched Repositories", mimeType: "application/json" },
  { uri: "rattleskin://projects", name: "Unified Community Projects Directory", mimeType: "application/json" },
  { uri: "rattleskin://contributors", name: "Builders Leaderboard (/contributors)", mimeType: "application/json" },
  { uri: "rattleskin://learn", name: "Rattle 101 Course & Quickstart (/learn)", mimeType: "application/json" },
  { uri: "rattleskin://slides", name: "Rattle 101 Slide Deck (/slides)", mimeType: "application/json" },
  { uri: "rattleskin://digest/today", name: "Today's Plain-Text Daily Digest", mimeType: "text/plain" },
  { uri: "rattleskin://digest/weekly", name: "This Week's Plain-Text Weekly Digest", mimeType: "text/plain" },
  { uri: "rattleskin://meetups", name: "Meetups & Meeting #1 Recap", mimeType: "application/json" },
];

function getOverviewData() {
  return {
    pages: PAGES,
    counts: {
      repos: (db.query("SELECT COUNT(*) as c FROM watched_repos").get() as any).c,
      projects: (db.query("SELECT COUNT(*) as c FROM projects").get() as any).c,
      openPrs: (db.query("SELECT COUNT(*) as c FROM github_items WHERE kind = 'pr' AND state = 'open'").get() as any).c,
      openIssues: (db.query("SELECT COUNT(*) as c FROM github_items WHERE kind = 'issue' AND state = 'open'").get() as any).c,
      subscribers: (db.query("SELECT COUNT(*) as c FROM subscribers").get() as any).c,
    },
    meetups: MEETUPS,
  };
}

async function callTool(name: string, args: Record<string, any> = {}) {
  switch (name) {
    case "get_overview":
      return getOverviewData();

    case "list_watched_repos":
      return db.query("SELECT * FROM watched_repos ORDER BY is_upstream DESC, stars DESC").all();

    case "list_projects": {
      const repos = db.query("SELECT * FROM watched_repos ORDER BY is_upstream DESC, stars DESC").all() as any[];
      const projects = db.query("SELECT * FROM projects ORDER BY featured DESC, created_at DESC").all() as any[];
      const openItems = db.query("SELECT repo_full_name, updated_at FROM github_items WHERE state = 'open'").all() as any[];
      let unified = buildProjectDirectory(repos, projects, openItems);
      if (args.category) {
        unified = unified.filter((p) => p.category === String(args.category));
      }
      if (args.proof_boundary) {
        unified = unified.filter((p) => p.proof_boundary === String(args.proof_boundary));
      }
      return unified;
    }

    case "list_contributors": {
      const board = await getLeaderboard();
      const sort = (["score", "commits", "pullRequests", "issues"].includes(String(args.sort))
        ? String(args.sort)
        : "score") as "score" | "commits" | "pullRequests" | "issues";
      const query = String(args.query || "").trim().toLowerCase().replace(/^@/, "");
      const limit = Math.min(Math.max(Number(args.limit || 50), 1), 200);
      let list = [...board.contributors];
      if (sort !== "score") {
        list.sort((a, b) => b[sort] - a[sort] || a.name.localeCompare(b.name, "en", { sensitivity: "base" }));
      }
      if (query) {
        list = list.filter((person) => {
          const key = person.name.toLowerCase();
          const repos = board.contributorRepos[key] ?? [];
          const listed = (person as any).listedProjects ?? [];
          return key.includes(query)
            || repos.some((r) => r.toLowerCase().includes(query))
            || listed.some((p: { name: string }) => p.name.toLowerCase().includes(query));
        });
      }
      return {
        url: `${SITE_URL}/contributors`,
        total: list.length,
        coverage: board.coverage,
        contributors: list.slice(0, limit),
      };
    }

    case "get_learn_course":
      return LEARN_COURSE;

    case "get_slides":
      return SLIDE_DECK;

    case "list_review_queue": {
      const clauses = ["state = 'open'"];
      const params: any[] = [];
      if (args.kind === "pr" || args.kind === "issue") {
        clauses.push("kind = ?");
        params.push(args.kind);
      }
      if (args.repo) {
        clauses.push("repo_full_name = ?");
        params.push(String(args.repo));
      }
      if (args.query) {
        const like = `%${String(args.query).toLowerCase()}%`;
        clauses.push("(LOWER(title) LIKE ? OR LOWER(author) LIKE ? OR LOWER(repo_full_name) LIKE ? OR LOWER(labels_json) LIKE ?)");
        params.push(like, like, like, like);
      }
      const limit = Math.min(Math.max(Number(args.limit || 25), 1), 100);
      params.push(limit);

      const rows = db.query(`SELECT * FROM github_items WHERE ${clauses.join(" AND ")} ORDER BY updated_at DESC LIMIT ?`).all(...params) as any[];
      let trMap: Record<string, { translated: string; source: string; changed: boolean }> = {};
      if (args.translate_to && isSupportedLang(String(args.translate_to))) {
        trMap = await translateBatch(rows.map((r) => r.title), String(args.translate_to) as any);
      }
      return rows.map((r) => ({
        repo: r.repo_full_name,
        number: r.number,
        kind: r.kind,
        title: trMap[r.title]?.changed ? trMap[r.title].translated : r.title,
        original_title: trMap[r.title]?.changed ? r.title : undefined,
        author: r.author,
        comments_count: r.comments_count,
        url: r.html_url,
        updated_at: r.updated_at,
        labels: (() => { try { return JSON.parse(r.labels_json || "[]"); } catch { return []; } })(),
      }));
    }

    case "watch_repo": {
      const parsed = parseRepoInput(String(args.repo || ""));
      if (!parsed) throw new Error("Invalid repo format. Use owner/repo or https://github.com/owner/repo.");
      const existing = db.query("SELECT * FROM watched_repos WHERE LOWER(full_name) = LOWER(?)").get(parsed.fullName);
      if (existing) return { alreadyWatched: true, repo: existing };
      const meta = await fetchRepoMetadata(parsed.fullName);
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
        String(args.submitted_by || "mcp").slice(0, 48)
      );
      const sync = await syncRepo(meta.full_name, true);
      return { repo: db.query("SELECT * FROM watched_repos WHERE full_name = ?").get(meta.full_name), sync };
    }

    case "add_project": {
      const name = String(args.name || "").trim().slice(0, 80);
      const tagline = String(args.tagline || "").trim().slice(0, 140);
      const description = String(args.description || "").trim().slice(0, 600);
      const repo_url = String(args.repo_url || "").trim();
      const category = String(args.category || "").trim();
      const proof_boundary = String(args.proof_boundary || "").trim();
      const proof_notes = String(args.proof_notes || "").trim().slice(0, 280);
      const author_handle = String(args.author_handle || "mcp").trim().replace(/^@/, "").slice(0, 40);
      if (!name || !tagline || !description || !repo_url) {
        throw new Error("name, tagline, description, and repo_url are required.");
      }
      db.prepare(`
        INSERT INTO projects (name, tagline, description, repo_url, category, proof_boundary, proof_notes, author_handle, featured)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)
      `).run(name, tagline, description, repo_url, category, proof_boundary, proof_notes, author_handle);
      return db.query("SELECT * FROM projects WHERE repo_url = ?").get(repo_url);
    }

    case "get_daily_digest":
      return args.frequency === "weekly" ? buildDigest("weekly") : buildDailyDigest();

    case "get_meetups":
      return MEETUPS;

    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

async function readResource(uri: string) {
  switch (uri) {
    case "rattleskin://overview":
      return { uri, mimeType: "application/json", text: JSON.stringify(getOverviewData(), null, 2) };
    case "rattleskin://repos":
      return { uri, mimeType: "application/json", text: JSON.stringify(await callTool("list_watched_repos"), null, 2) };
    case "rattleskin://projects":
      return { uri, mimeType: "application/json", text: JSON.stringify(await callTool("list_projects"), null, 2) };
    case "rattleskin://contributors":
      return { uri, mimeType: "application/json", text: JSON.stringify(await callTool("list_contributors"), null, 2) };
    case "rattleskin://learn":
      return { uri, mimeType: "application/json", text: JSON.stringify(LEARN_COURSE, null, 2) };
    case "rattleskin://slides":
      return { uri, mimeType: "application/json", text: JSON.stringify(SLIDE_DECK, null, 2) };
    case "rattleskin://review-queue":
      return { uri, mimeType: "application/json", text: JSON.stringify(await callTool("list_review_queue", { limit: 50 }), null, 2) };
    case "rattleskin://digest/today":
      return { uri, mimeType: "text/plain", text: buildDailyDigest().textSummary };
    case "rattleskin://digest/weekly":
      return { uri, mimeType: "text/plain", text: buildDigest("weekly").textSummary };
    case "rattleskin://meetups":
      return { uri, mimeType: "application/json", text: JSON.stringify(MEETUPS, null, 2) };
    default:
      throw new Error(`Unknown resource URI: ${uri}`);
  }
}

export async function handleMcpRpc(msg: any): Promise<any | null> {
  if (!msg || typeof msg !== "object" || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
    return { jsonrpc: "2.0", id: msg?.id ?? null, error: { code: -32600, message: "Invalid JSON-RPC request" } };
  }

  // Notifications have no id and require no response
  if (msg.id === undefined) {
    return null;
  }

  try {
    switch (msg.method) {
      case "initialize":
        return {
          jsonrpc: "2.0",
          id: msg.id,
          result: {
            protocolVersion: PROTOCOL_VERSION,
            capabilities: { tools: {}, resources: {} },
            serverInfo: SERVER_INFO,
          },
        };

      case "ping":
        return { jsonrpc: "2.0", id: msg.id, result: {} };

      case "tools/list":
        return { jsonrpc: "2.0", id: msg.id, result: { tools: MCP_TOOLS } };

      case "tools/call": {
        const toolName = msg.params?.name;
        const toolArgs = msg.params?.arguments || {};
        const data = await callTool(toolName, toolArgs);
        return {
          jsonrpc: "2.0",
          id: msg.id,
          result: {
            content: [{ type: "text", text: typeof data === "string" ? data : JSON.stringify(data, null, 2) }],
          },
        };
      }

      case "resources/list":
        return { jsonrpc: "2.0", id: msg.id, result: { resources: MCP_RESOURCES } };

      case "resources/read": {
        const uri = String(msg.params?.uri || "");
        const resource = await readResource(uri);
        return { jsonrpc: "2.0", id: msg.id, result: { contents: [resource] } };
      }

      default:
        return {
          jsonrpc: "2.0",
          id: msg.id,
          error: { code: -32601, message: `Method not found: ${msg.method}` },
        };
    }
  } catch (err: any) {
    return {
      jsonrpc: "2.0",
      id: msg.id,
      error: { code: -32000, message: err?.message || "Internal MCP error" },
    };
  }
}
