import { db } from "./db";
import { fetchRepoMetadata, parseRepoInput, syncRepo } from "./github";
import { buildDailyDigest } from "./digest";
import { isSupportedLang, translateBatch } from "./translate";

const PROTOCOL_VERSION = "2025-03-26";
const SERVER_INFO = {
  name: "rattleskin",
  version: "0.1.0",
};

const MEETUPS = [
  {
    id: "rattle-rd-01",
    title: "Rattle Research & Development Meeting",
    date: "2026-12-21T17:00:00-08:00",
    location: "San Francisco, CA + Livestream",
    capacity: 80,
    status: "completed",
    recap_url: `${(process.env.OPENLUMA_URL || "https://events.rattle.skin").replace(/\/+$/, "")}/e/rattle-rd-01`,
    rsvp_url: `${(process.env.OPENLUMA_URL || "https://events.rattle.skin").replace(/\/+$/, "")}/e/rattle-rd-01`,
    agenda: [
      "17:00 — Doors, pizza & sandboxes",
      "17:30 — Welcome & Rattle 101 Kickoff with Colin Lowenberg",
      "17:40 — Ari Lerner (tinymachines / mvm): Live microVM demo + Q&A — boot from a signed kernel bundle, verify the audit log, flip one byte, and inspect the signed refusal receipt",
      "17:50 — Saad Fikri (live from Morocco): Remote demo of rattle-mac, rattle-fmt, rattle-vscode & rattle-proof-coverage",
      "18:00 — Sean Smith: Formal verification for the AI code review bottleneck",
      "18:10 — Sujay Jayakar: Live Q&A on Rattle & community feedback",
      "18:25 — Luke Curley: Rind, klaw & rust2",
      "18:35 — Harsh Gupta (TheoricLabs): 10-minute talk + demo — using formal methods to build hardware simulators",
      "18:45 — Yoshiki Takashima (Pramaana Labs): 10-minute talk on Pramaana's verifiable AI system",
      "18:55 — Live Proof Jam",
      "19:45 — Proof Jam Show & Tell + Wrap-Up",
    ],
  },
];

export const MCP_TOOLS = [
  {
    name: "get_overview",
    description: "Get live Rattleskin ecosystem telemetry: counts of watched repos, open PRs, open issues, listed projects, subscribers, and upcoming meetups.",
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
    description: "List all tracked Rattle and AnTT GitHub repositories with stars, open counts, and sync times.",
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
    description: "List community Rattle & AnTT projects with explicit proof boundaries and trust notes.",
    inputSchema: {
      type: "object",
      properties: {
        category: { type: "string", description: "Optional category filter" },
        proof_boundary: { type: "string", description: "Optional proof boundary filter (Verified to x86, AnTT Kernel Checked, Spec Check Only, Unproved / Utility)" },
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
        proof_boundary: { type: "string", enum: ["Verified to x86", "AnTT Kernel Checked", "Spec Check Only", "Unproved / Utility"] },
        proof_notes: { type: "string" },
        author_handle: { type: "string" },
      },
    },
  },
  {
    name: "get_daily_digest",
    description: "Get today's plain-text daily digest covering newly active PRs, issues, and projects across all watched Rattle repos.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "get_meetups",
    description: "Get upcoming Rattleskin meetups, Proof Jams, schedules, and OpenLuma RSVP links.",
    inputSchema: { type: "object", properties: {} },
  },
];

export const MCP_RESOURCES = [
  { uri: "rattleskin://overview", name: "Ecosystem Overview", mimeType: "application/json" },
  { uri: "rattleskin://review-queue", name: "Open PRs & Issues Review Queue", mimeType: "application/json" },
  { uri: "rattleskin://repos", name: "Watched Repositories", mimeType: "application/json" },
  { uri: "rattleskin://projects", name: "Community Projects Directory", mimeType: "application/json" },
  { uri: "rattleskin://digest/today", name: "Today's Plain-Text Daily Digest", mimeType: "text/plain" },
  { uri: "rattleskin://meetups", name: "Upcoming Meetups", mimeType: "application/json" },
];

function getOverviewData() {
  return {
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
      const clauses: string[] = [];
      const params: any[] = [];
      if (args.category) {
        clauses.push("category = ?");
        params.push(String(args.category));
      }
      if (args.proof_boundary) {
        clauses.push("proof_boundary = ?");
        params.push(String(args.proof_boundary));
      }
      const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
      return db.query(`SELECT * FROM projects ${where} ORDER BY featured DESC, created_at DESC`).all(...params);
    }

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
      return buildDailyDigest();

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
    case "rattleskin://review-queue":
      return { uri, mimeType: "application/json", text: JSON.stringify(await callTool("list_review_queue", { limit: 50 }), null, 2) };
    case "rattleskin://digest/today":
      return { uri, mimeType: "text/plain", text: buildDailyDigest().textSummary };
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
