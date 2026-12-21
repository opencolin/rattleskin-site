import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

const DB_PATH = process.env.RATTLESKIN_DB || "./data/rattleskin.sqlite";
mkdirSync(dirname(DB_PATH), { recursive: true });

export const db = new Database(DB_PATH, { create: true });
db.exec("PRAGMA journal_mode = WAL;");
db.exec("PRAGMA foreign_keys = ON;");

db.exec(`
CREATE TABLE IF NOT EXISTS watched_repos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  full_name TEXT NOT NULL UNIQUE,
  owner TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT DEFAULT '',
  html_url TEXT NOT NULL,
  stars INTEGER DEFAULT 0,
  open_issues_count INTEGER DEFAULT 0,
  default_branch TEXT DEFAULT 'main',
  language TEXT DEFAULT '',
  submitted_by TEXT DEFAULT 'community',
  is_upstream INTEGER DEFAULT 0,
  last_synced_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS github_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  repo_full_name TEXT NOT NULL,
  github_id INTEGER NOT NULL,
  number INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('issue', 'pr')),
  title TEXT NOT NULL,
  state TEXT NOT NULL,
  author TEXT NOT NULL,
  author_avatar TEXT DEFAULT '',
  html_url TEXT NOT NULL,
  comments_count INTEGER DEFAULT 0,
  labels_json TEXT DEFAULT '[]',
  draft INTEGER DEFAULT 0,
  body TEXT DEFAULT '',
  summary TEXT DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  synced_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(repo_full_name, number)
);

CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  tagline TEXT NOT NULL,
  description TEXT NOT NULL,
  repo_url TEXT NOT NULL UNIQUE,
  homepage_url TEXT DEFAULT '',
  category TEXT NOT NULL,
  proof_boundary TEXT NOT NULL,
  proof_notes TEXT DEFAULT '',
  author_handle TEXT DEFAULT '',
  featured INTEGER DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS subscribers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  scope TEXT NOT NULL DEFAULT 'all',
  frequency TEXT NOT NULL DEFAULT 'daily',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);


  CREATE TABLE IF NOT EXISTS digest_history (
    digest_date TEXT PRIMARY KEY,
    subject TEXT NOT NULL,
    summary_text TEXT NOT NULL,
    open_prs INTEGER NOT NULL DEFAULT 0,
    open_issues INTEGER NOT NULL DEFAULT 0,
    repos_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS translations (
  text_hash TEXT NOT NULL,
  source_lang TEXT NOT NULL,
  target_lang TEXT NOT NULL,
  source_text TEXT NOT NULL,
  translated_text TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (text_hash, target_lang)
);

CREATE INDEX IF NOT EXISTS idx_items_updated ON github_items(updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_items_kind ON github_items(kind);
CREATE INDEX IF NOT EXISTS idx_items_repo ON github_items(repo_full_name);
`);


try { db.exec("ALTER TABLE github_items ADD COLUMN body TEXT DEFAULT '';"); } catch {}
try { db.exec("ALTER TABLE github_items ADD COLUMN summary TEXT DEFAULT '';"); } catch {}

export function seedIfEmpty() {
  const repoCount = db.query("SELECT COUNT(*) as c FROM watched_repos").get() as { c: number };
  if (repoCount.c === 0) {
    const insertRepo = db.prepare(`
      INSERT OR IGNORE INTO watched_repos
        (full_name, owner, name, description, html_url, stars, open_issues_count, language, submitted_by, is_upstream)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertRepo.run(
      "anthropics/rattle",
      "anthropics",
      "rattle",
      "A Rust-like, dependently-typed language with end-to-end verification down to x86-64 Linux bytes, AnTT proof assistant, and formal x86 processor model.",
      "https://github.com/anthropics/rattle",
      25500,
      448,
      "Rust",
      "upstream",
      1
    );
    insertRepo.run(
      "vpetreski/proofloop",
      "vpetreski",
      "proofloop",
      "Agentic proof loop over AnTT: Claude writes code and proof, the kernel judges every round, and a gate refuses cheap shortcuts.",
      "https://github.com/vpetreski/proofloop",
      0,
      0,
      "Python",
      "community",
      0
    );
    insertRepo.run(
      "gersh/hognose",
      "gersh",
      "hognose",
      "A formally verified web browser written in Rattle (text-mode & graphical VNC).",
      "https://github.com/gersh/hognose",
      0,
      0,
      "Rattle",
      "community",
      0
    );
  }

  const projectCount = db.query("SELECT COUNT(*) as c FROM projects").get() as { c: number };
  if (projectCount.c === 0) {
    const insertProject = db.prepare(`
      INSERT OR IGNORE INTO projects
        (name, tagline, description, repo_url, homepage_url, category, proof_boundary, proof_notes, author_handle, featured)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertProject.run(
      "proofloop",
      "Autonomous LLM-to-AnTT verification loop with receipt gating",
      "Runs Claude models in a tight loop against AnTT specs: writes implementation + proof, rejects holes/axioms/shortcuts, and emits a verifiable receipt of what the kernel accepted.",
      "https://github.com/vpetreski/proofloop",
      "https://vanja.io/anthropic-rattle/",
      "Agent Tooling",
      "AnTT Kernel Checked",
      "Checks AnTT proofs directly; does not yet invoke the full Rattle x86 backend.",
      "vpetreski",
      1
    );
    insertProject.run(
      "hognose",
      "A formally verified web browser written in Rattle (text-mode & graphical VNC)",
      "Web browser in Rattle with machine-checked crash-freedom proofs across HTML, CSS, layout, URLs (IDN), HTTP, and character decoding — ruling out out-of-bounds access, overflow, and panics on every input, plus termination proofs on most crates.",
      "https://github.com/gersh/hognose",
      "",
      "Verified Systems",
      "AnTT Kernel Checked",
      "Each crate touching untrusted network bytes fails build unless proofs check (no OOB, overflow, or panics; loop termination proved for most crates).",
      "gersh",
      1
    );
    insertProject.run(
      "rattle-doctor",
      "Host & checkout readiness checker for Rattle builds",
      "Shell-based preflight tool that validates x86-64 AVX2, memory, Bazelisk, musl target, and AnTT session exit codes before a multi-hour bootstrap.",
      "https://github.com/anthropics/rattle/issues/214#rattle-doctor",
      "",
      "Toolchain",
      "Unproved / Utility",
      "Diagnostic shell utility; does not verify AnTT or Rattle binaries.",
      "Zdgsd",
      1
    );
    insertProject.run(
      "rattle-pm",
      "v0 Git-pinned package manager prototype for Rattle crates",
      "Pins tagged Git repositories with canonical SHA-256 package-tree hashes and runs local AnTT checks over spec files.",
      "https://github.com/anthropics/rattle/issues/214#rattle-pm",
      "",
      "Toolchain",
      "Spec Check Only",
      "Records local AnTT spec checker runs; does not independently verify transitive dependencies.",
      "Zdgsd",
      0
    );
    insertProject.run(
      "antt-mcp",
      "Stdio MCP server wrapping the AnTT proof assistant CLI",
      "Exposes check, report, type, normal-form, info, and token queries to coding agents over Model Context Protocol.",
      "https://github.com/anthropics/rattle/issues/214#antt-mcp",
      "",
      "Agent Tooling",
      "Unproved / Utility",
      "Thin CLI adapter around local AnTT binary; inherits AnTT's trusted base.",
      "Zdgsd",
      1
    );
    insertProject.run(
      "Verified zlib (Upstream Demo)",
      "Deflate/inflate with verified AVX-512 asm — ~1.5x libdeflate",
      "Three swappable implementations (lean-zip port, faster LZ77, inline AVX-512 asm fn) all proved against one 500-line AnTT reference decoder.",
      "https://github.com/anthropics/rattle/tree/main/rattle/examples/zlib",
      "",
      "Verified Systems",
      "Verified to x86",
      "Proved from MIR to x86-64 Linux ELF under x86-model; excludes streaming & preset dicts.",
      "anthropics",
      1
    );
    insertProject.run(
      "Verified Ray Tracer (Upstream Demo)",
      "From Kajiya's rendering equation over ℝ down to AVX-512 & BVH",
      "Proved in three layers from real-number physics to multi-threaded floating-point SIMD, competitive with Intel Embree.",
      "https://github.com/anthropics/rattle/tree/main/rattle/examples/ray_tracer",
      "",
      "Verified Systems",
      "Verified to x86",
      "Refines exact real-number rendering spec within geometric tolerance ε.",
      "anthropics",
      0
    );
  }
}

seedIfEmpty();

try {
  db.exec("ALTER TABLE watched_repos ADD COLUMN forks INTEGER NOT NULL DEFAULT 0");
} catch {
  // Column already exists
}
