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

CREATE TABLE IF NOT EXISTS contributor_snapshots (
  repo_full_name TEXT PRIMARY KEY REFERENCES watched_repos(full_name) ON DELETE CASCADE,
  contributors_json TEXT NOT NULL,
  synced_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS contributor_activity_snapshots (
  repo_full_name TEXT PRIMARY KEY REFERENCES watched_repos(full_name) ON DELETE CASCADE,
  activity_json TEXT NOT NULL,
  synced_at INTEGER NOT NULL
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

// Proof-boundary attestation columns (written by the Trigger.dev proof-boundary-bot)
try { db.exec("ALTER TABLE projects ADD COLUMN verified_boundary TEXT;"); } catch {}
try { db.exec("ALTER TABLE projects ADD COLUMN verified_at TEXT;"); } catch {}
try { db.exec("ALTER TABLE projects ADD COLUMN proof_receipt_url TEXT;"); } catch {}
try { db.exec("ALTER TABLE projects ADD COLUMN axiom_list TEXT DEFAULT '';"); } catch {}
try { db.exec("ALTER TABLE projects ADD COLUMN mismatch INTEGER;"); } catch {}
try { db.exec("ALTER TABLE projects ADD COLUMN verification_status TEXT;"); } catch {}
try { db.exec("ALTER TABLE projects ADD COLUMN verification_error TEXT;"); } catch {}
try { db.exec("ALTER TABLE projects ADD COLUMN crate_path TEXT DEFAULT '';"); } catch {}

db.exec(`
CREATE TABLE IF NOT EXISTS bench_runs (
  run_id TEXT PRIMARY KEY,
  generated_at TEXT,
  matrix_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`);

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
  db.exec(`
    UPDATE watched_repos
    SET description = (
      SELECT p.tagline FROM projects p
      WHERE LOWER(p.repo_url) = LOWER(watched_repos.html_url)
      LIMIT 1
    )
    WHERE TRIM(COALESCE(description, '')) = ''
      AND EXISTS (
        SELECT 1 FROM projects p
        WHERE LOWER(p.repo_url) = LOWER(watched_repos.html_url)
          AND TRIM(COALESCE(p.tagline, '')) != ''
      )
  `);
}


const INVITED_COMMUNITY_PROJECTS: Array<{
  repo: string;
  lang: string;
  stars: number;
  name: string;
  tagline: string;
  description: string;
  category: string;
  proof_boundary: string;
  proof_notes: string;
  author_handle: string;
  featured: number;
}> = [
  {
    repo: "gersh/hognose",
    lang: "Rattle",
    stars: 0,
    name: "hognose",
    tagline: "A formally verified web browser written in Rattle (text-mode & graphical VNC)",
    description: "Web browser in Rattle with machine-checked crash-freedom proofs across HTML, CSS, layout, URLs (IDN), HTTP, and character decoding — ruling out out-of-bounds access, overflow, and panics on every input, plus termination proofs on most crates.",
    category: "Verified Systems",
    proof_boundary: "AnTT Kernel Checked",
    proof_notes: "Each crate touching untrusted network bytes fails build unless proofs check (no OOB, overflow, or panics; loop termination proved for most crates).",
    author_handle: "gersh",
    featured: 1,
  },
  {
    repo: "punnerud/rattle",
    lang: "Rust",
    stars: 14,
    name: "rattle-arm64-macos",
    tagline: "Native ARM64 macOS (Apple Silicon) port of Anthropic's Rattle compiler",
    description: "Community fork porting the Rattle compiler and toolchain to run natively on ARM64 macOS (Apple Silicon).",
    category: "Compilers & VMs",
    proof_boundary: "Unproved / Utility",
    proof_notes: "WIP native ARM64 macOS port; targets Apple Silicon outside upstream's x86-64 Linux verified machine model.",
    author_handle: "punnerud",
    featured: 1,
  },
  {
    repo: "saadfikri/rattle-mac",
    lang: "Shell",
    stars: 3,
    name: "rattle-mac",
    tagline: "Run Rattle on macOS Apple Silicon with pre-compiled stdlib and 1-second builds",
    description: "Native ARM64 macOS distribution and Homebrew setup for Rattle featuring a pre-compiled stdlib for 1-second builds.",
    category: "Toolchain",
    proof_boundary: "Unproved / Utility",
    proof_notes: "Packaging and distribution utility for macOS Apple Silicon; does not modify the AnTT proof kernel.",
    author_handle: "saadfikri",
    featured: 1,
  },
  {
    repo: "bordumb/rattle-kit",
    lang: "Rust",
    stars: 1,
    name: "rattle-kit",
    tagline: "Assurance toolkit: automated TCB/axiom auditing and x86-run differential fuzzing",
    description: "Assurance toolkit for anthropics/rattle providing automated TCB and axiom auditing, x86-run differential fuzzing, and a verified-core + attested-boundary demo.",
    category: "Agent Tooling",
    proof_boundary: "Spec Check Only",
    proof_notes: "Audits trusted computing base boundaries, FFI axioms, and runs differential fuzzing against x86-run.",
    author_handle: "bordumb",
    featured: 1,
  },
  {
    repo: "junxzm1990/rattle-smith",
    lang: "Python",
    stars: 1,
    name: "rattle-smith",
    tagline: "Csmith-style random program generator and differential test harness for Rattle",
    description: "Fuzzer and differential test harness that generates random valid Rattle programs to catch compiler miscompilations and frontend bugs.",
    category: "Agent Tooling",
    proof_boundary: "Unproved / Utility",
    proof_notes: "Differential compiler fuzzer used to surface real miscompilation bugs (such as #281) in rattlec.",
    author_handle: "junxzm1990",
    featured: 1,
  },
  {
    repo: "hvckfy/Rattle-Fang",
    lang: "Rattle",
    stars: 1,
    name: "Rattle-Fang",
    tagline: "Gin-inspired web framework written in Rattle",
    description: "Lightweight web framework for Rattle inspired by Go's Gin, exploring ergonomic HTTP routing and handlers in Rattle.",
    category: "Verified Systems",
    proof_boundary: "Unproved / Utility",
    proof_notes: "Early-stage web framework in Rattle; HTTP socket/FFI boundary remains in the TCB.",
    author_handle: "hvckfy",
    featured: 0,
  },
  {
    repo: "ChinmayBhattt/rattle-guide",
    lang: "Markdown",
    stars: 1,
    name: "rattle-guide",
    tagline: "Step-by-step Rattle & AnTT learning guide, diagrams, exercises, and starter template",
    description: "Beginner-friendly documentation, architecture diagrams, hands-on exercises, and a starter template for learning Rattle and the AnTT proof assistant.",
    category: "Toolchain",
    proof_boundary: "Unproved / Utility",
    proof_notes: "Educational guide, architecture diagrams, and starter template.",
    author_handle: "ChinmayBhattt",
    featured: 0,
  },
  {
    repo: "punnerud/mpedb-rattle",
    lang: "Rust",
    stars: 0,
    name: "mpedb-rattle",
    tagline: "Proved Rattle kernels for mpedb on Apple Silicon",
    description: "Formally verified Rattle compute kernels written for mpedb and tested on Apple Silicon.",
    category: "Verified Systems",
    proof_boundary: "AnTT Kernel Checked",
    proof_notes: "Core kernels carry AnTT proofs; host integration and ARM64 execution remain in the TCB.",
    author_handle: "punnerud",
    featured: 0,
  },
  {
    repo: "burkestar/rattle-docker",
    lang: "Shell",
    stars: 0,
    name: "rattle-docker",
    tagline: "Build and run Rattle & AnTT projects cleanly inside Docker",
    description: "Containerized Rattle build environment for reproducible x86-64 Linux compilation and proof checking from any host OS.",
    category: "Toolchain",
    proof_boundary: "Unproved / Utility",
    proof_notes: "Docker build wrapper around the upstream Rattle toolchain.",
    author_handle: "burkestar",
    featured: 0,
  },
  {
    repo: "saadfikri/rattle-fmt",
    lang: "Python",
    stars: 0,
    name: "rattle-fmt",
    tagline: "Zero-dependency, idempotent, CI-ready code formatter for Rattle",
    description: "Standalone code formatter for .rt source files with zero external dependencies, deterministic output, and CI check mode.",
    category: "Toolchain",
    proof_boundary: "Unproved / Utility",
    proof_notes: "Source formatting utility; does not alter proof checking.",
    author_handle: "saadfikri",
    featured: 0,
  },
  {
    repo: "saadfikri/rattle-vscode",
    lang: "TypeScript",
    stars: 0,
    name: "rattle-vscode",
    tagline: "VS Code extension for Rattle — syntax highlighting, diagnostics, and snippets",
    description: "Editor support for Rattle in Visual Studio Code with syntax highlighting, live diagnostics, snippets, and build/run tasks.",
    category: "Toolchain",
    proof_boundary: "Unproved / Utility",
    proof_notes: "VS Code language extension for editing and running Rattle code.",
    author_handle: "saadfikri",
    featured: 0,
  },
  {
    repo: "saadfikri/rattle-proof-coverage",
    lang: "Shell",
    stars: 0,
    name: "rattle-proof-coverage",
    tagline: "Proof coverage scanner and shields.io badges for Rattle projects",
    description: "Scans Rattle contracts, checks proof status, and generates shields.io verification coverage badges for repositories and CI.",
    category: "Agent Tooling",
    proof_boundary: "Spec Check Only",
    proof_notes: "Static reporting tool over contract and proof artifacts; relies on rattlec/AnTT for actual soundness.",
    author_handle: "saadfikri",
    featured: 0,
  },
  {
    repo: "opencolin/rattle-trigger",
    lang: "TypeScript",
    stars: 0,
    name: "rattle-trigger",
    tagline: "Trigger.dev × Rattle: durable AI proof loop with human spec review via wait.forToken()",
    description: "End-to-end Trigger.dev durable workflow for Rattle: runs rattlec + AnTT on an x86-64 Linux worker, iteratively revises code and contracts from proof diagnostics, pauses at $0 compute with wait.forToken() for digest-bound human spec review, and publishes the verified ELF binary + proof report only on approval.",
    category: "Agent Tooling",
    proof_boundary: "AnTT Kernel Checked",
    proof_notes: "Verifies generated Rattle functions and x86-64 ELF output via rattlec/AnTT on Linux; Trigger.dev orchestration, LLM revision loop, and object-storage publisher sit in the TCB.",
    author_handle: "opencolin",
    featured: 1,
  },
  {
    repo: "saromanov/rattle-matmul",
    lang: "Assembly",
    stars: 0,
    name: "rattle-matmul",
    tagline: "Proved i32 matrix multiplication in Rattle with AnTT loop invariants and AVX2 benchmarks",
    description: "Formally verified i32 matrix multiplication kernel in Rattle featuring machine-checked AnTT loop invariants, AVX2 disassembly inspection, and benchmarks.",
    category: "Verified Systems",
    proof_boundary: "AnTT Kernel Checked",
    proof_notes: "Loop invariants and bounds proved in AnTT; benchmark harness and OS runtime remain in the TCB.",
    author_handle: "saromanov",
    featured: 1,
  },
  {
    repo: "saromanov/ratwc",
    lang: "Rattle",
    stars: 0,
    name: "ratwc",
    tagline: "High-performance SIMD wc in Rattle with a formally verified SIMD matching kernel",
    description: "Parallel file-processing wc implementation in Rattle combining SIMD acceleration with a formally verified SIMD byte-matching kernel.",
    category: "Verified Systems",
    proof_boundary: "AnTT Kernel Checked",
    proof_notes: "SIMD matching kernel is formally verified in AnTT; CLI I/O and thread orchestration remain in the TCB.",
    author_handle: "saromanov",
    featured: 0,
  },
  {
    repo: "saromanov/ratgrep",
    lang: "Rattle",
    stars: 0,
    name: "ratgrep",
    tagline: "ripgrep-compatible file search tool written in Rattle",
    description: "Fast file search CLI written in Rattle aiming for ripgrep-compatible workflows.",
    category: "Verified Systems",
    proof_boundary: "Spec Check Only",
    proof_notes: "Search utility in Rattle; filesystem traversal and OS syscalls sit in the TCB.",
    author_handle: "saromanov",
    featured: 0,
  },
  {
    repo: "saromanov/textcheck",
    lang: "Rattle",
    stars: 0,
    name: "textcheck",
    tagline: "Streaming UTF-8 diagnostics in Rattle with verified transition contracts",
    description: "Streaming UTF-8 validator and diagnostic suite comparing Rattle against Rust and Go with verified state-transition contracts and reproducible benchmarks.",
    category: "Parsers & Codecs",
    proof_boundary: "AnTT Kernel Checked",
    proof_notes: "UTF-8 state-machine transition contracts checked in AnTT; cross-language benchmark harness is unproved.",
    author_handle: "saromanov",
    featured: 0,
  },
  {
    repo: "saromanov/rattle-experiments",
    lang: "Rattle",
    stars: 0,
    name: "rattle-experiments",
    tagline: "HTTP/1.1 router and server in Rattle benchmarked against Go and Rust",
    description: "HTTP/1.1 router and server experiments written in Rattle with head-to-head throughput and latency benchmarks against Go and Rust routers.",
    category: "Verified Systems",
    proof_boundary: "Spec Check Only",
    proof_notes: "Experimental HTTP/1.1 routing and server benchmarks in Rattle.",
    author_handle: "saromanov",
    featured: 0,
  },
  {
    repo: "saromanov/rattle-coverage",
    lang: "Shell",
    stars: 0,
    name: "rattle-coverage",
    tagline: "JSON Schema and CI examples for verification coverage and mutation testing in Rattle",
    description: "Draft JSON Schema and CI workflow examples for measuring formal verification coverage and running mutation testing on Rattle repositories.",
    category: "Agent Tooling",
    proof_boundary: "Unproved / Utility",
    proof_notes: "Schema and CI reporting tooling for tracking verification coverage.",
    author_handle: "saromanov",
    featured: 0,
  },
];

const AUTHOR_WORD_PROJECTS: Array<{
  repo: string;
  tagline: string;
  description: string;
}> = [
  {
    repo: "vpetreski/proofloop",
    tagline: "Claude writes the code and the proof. A proof kernel (AnTT) decides. You only read the spec.",
    description: "Autonomous LLM-to-AnTT verification loop with receipt gating — Claude writes the code and the proof, AnTT decides, and you only read the spec.",
  },
  {
    repo: "gersh/hognose",
    tagline: "A web browser in Rattle where every part that reads untrusted bytes comes with a machine-checked proof",
    description: "Building a web browser in Rattle (text-mode & graphical VNC) where every part that reads untrusted bytes — HTML, CSS, layout, URLs, HTTP, and character decoding — comes with a machine-checked proof of crash-freedom.",
  },
  {
    repo: "punnerud/rattle",
    tagline: "Rattle ported to native arm64 macOS (Apple Silicon), work in progress",
    description: "The macOS port of Anthropic's Rattle for Apple Silicon (M1 and newer). Fork of anthropics/rattle.",
  },
  {
    repo: "saadfikri/rattle-mac",
    tagline: "Run Anthropic's Rattle on macOS Apple Silicon. Native ARM64. Pre-compiled stdlib. 1-second builds.",
    description: "Run Anthropic's Rattle on macOS Apple Silicon with native ARM64 binaries, a pre-compiled stdlib, and 1-second builds.",
  },
  {
    repo: "bordumb/rattle-kit",
    tagline: "Assurance, differential testing, and attested runtime boundary tooling for anthropics/rattle",
    description: "Assurance toolkit for anthropics/rattle: automated TCB/axiom auditing, x86-run differential fuzzing, and a verified-core + attested-boundary demo.",
  },
  {
    repo: "junxzm1990/rattle-smith",
    tagline: "A random program generator for Rattle, in the tradition of Csmith. Seed in, program out, compiler under suspicion.",
    description: "A Csmith-style random program generator and differential test harness for Rattle — seed in, program out, compiler under suspicion.",
  },
  {
    repo: "hvckfy/Rattle-Fang",
    tagline: "Rattle web framework inspired by Gin",
    description: "Gin-inspired web framework written in Rattle with routing and documentation website.",
  },
  {
    repo: "ChinmayBhattt/rattle-guide",
    tagline: "A simple, beginner-friendly step-by-step guide, documentation, diagrams, and starter template for Rattle & AnTT",
    description: "A simple, beginner-friendly step-by-step guide, documentation, diagrams, and starter template to learn Anthropic's Rattle programming language and AnTT proof assistant.",
  },
  {
    repo: "punnerud/mpedb-rattle",
    tagline: "Proved kernels for mpedb, written in Rattle and linked into mpedb's Rust build on Apple Silicon",
    description: "Proved kernels for mpedb, written in Rattle and linked into mpedb's Rust build on Apple Silicon (M1 and newer).",
  },
  {
    repo: "burkestar/rattle-docker",
    tagline: "A Docker image with a prebuilt Rattle compiler, and rattlec to compile Rattle programs through it",
    description: "A Docker image with a prebuilt Rattle compiler, and rattlec, a command that compiles Rattle programs on your machine through it.",
  },
  {
    repo: "saadfikri/rattle-fmt",
    tagline: "Code formatter for the Rattle programming language — zero dependencies, idempotent, CI-ready",
    description: "Code formatter for the Rattle programming language. Zero dependencies, Python 3 only, idempotent, and CI-ready.",
  },
  {
    repo: "saadfikri/rattle-vscode",
    tagline: "Rattle language support for VS Code — syntax highlighting, diagnostics, snippets, build & run on macOS",
    description: "Rattle language support for macOS Apple Silicon: syntax highlighting, diagnostics, snippets, and build & run integration with rattle-mac.",
  },
  {
    repo: "saadfikri/rattle-proof-coverage",
    tagline: "Proof coverage badges for Rattle projects — scan contracts, verify proofs, generate shields.io badges",
    description: "Scan your .rt files, count functions with verified contracts, verify proofs, and generate shields.io proof coverage badges.",
  },
  {
    repo: "saromanov/rattle-matmul",
    tagline: "Proved i32 matrix multiplication in Rattle with AnTT loop invariants, AVX2 disassembly and benchmarks",
    description: "Fixed 256×256 i-k-j i32 matrix multiplication in Rattle with AnTT loop invariants, AVX2 disassembly, and benchmarks.",
  },
  {
    repo: "saromanov/ratwc",
    tagline: "Count lines, words, UTF-8 characters and bytes in Rattle, with a 64-lane SIMD comparison proved in AnTT",
    description: "High-performance wc implementation in Rattle with SIMD acceleration, parallel file processing, and a 64-lane SIMD matching kernel formally verified in AnTT.",
  },
  {
    repo: "saromanov/ratgrep",
    tagline: "ripgrep-compatible file search tool written in Rattle, distributed as a single binary",
    description: "ripgrep-compatible file search tool written in Rattle (a Rust-like dialect), distributed as a single binary.",
  },
  {
    repo: "saromanov/textcheck",
    tagline: "Streaming UTF-8 diagnostics in Rattle, Rust and Go with verified transition contracts",
    description: "Check UTF-8 before importing data or in CI: reads a file or stdin, reports the first invalid byte sequence, and counts line endings, empty lines, and NUL bytes without printing line contents.",
  },
  {
    repo: "saromanov/rattle-experiments",
    tagline: "Experiment: an HTTP/1.1 router and server in Rattle, compared against popular Go and Rust routers",
    description: "Experiment implementing an HTTP/1.1 router and server in Rattle with benchmarks against popular Go and Rust routers and servers.",
  },
  {
    repo: "saromanov/rattle-coverage",
    tagline: "What did this pull request prove, and which guarantees did it lose?",
    description: "Draft JSON Schema and CI examples for verification coverage and mutation testing in Rattle — answering what a pull request proved and which guarantees it lost.",
  },
];

const PROPOSED_COMMUNITY_PROJECTS: Array<{
  name: string;
  tagline: string;
  description: string;
  repo_url: string;
  category: string;
  proof_boundary: string;
  proof_notes: string;
  author_handle: string;
  featured: number;
}> = [
  {
    name: "Rattle Syntax Conformance Suite",
    tagline: "Specification-derived syntax conformance test suite for Rattle",
    description: "Focused on specification-derived compiler development: an open-source syntax conformance test suite for Rattle that allows agents to work on performance improvements and evolve the syntax without breaking existing implementations.",
    repo_url: "https://github.com/modulovalue",
    category: "Compilers & VMs",
    proof_boundary: "Proposed / RFC",
    proof_notes: "Proposed by Modestas Valauskas (@modulovalue) — open for collaborators and compiler-port alignment.",
    author_handle: "modulovalue",
    featured: 1,
  },
];

function ensureCommunityProjectsSeeded() {
  const insertRepo = db.prepare(`
    INSERT OR IGNORE INTO watched_repos
      (full_name, owner, name, description, html_url, stars, open_issues_count, language, submitted_by, is_upstream)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertProject = db.prepare(`
    INSERT OR IGNORE INTO projects
      (name, tagline, description, repo_url, homepage_url, category, proof_boundary, proof_notes, author_handle, featured)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const item of INVITED_COMMUNITY_PROJECTS) {
    const [owner, repoName] = item.repo.split("/");
    const repoUrl = `https://github.com/${item.repo}`;
    insertRepo.run(item.repo, owner, repoName, item.tagline, repoUrl, item.stars, 0, item.lang, item.author_handle, 0);
    insertProject.run(
      item.name,
      item.tagline,
      item.description,
      repoUrl,
      "",
      item.category,
      item.proof_boundary,
      item.proof_notes,
      item.author_handle,
      item.featured
    );
  }
  const updateProjectWords = db.prepare(`
    UPDATE projects SET tagline = ?, description = ? WHERE repo_url = ?
  `);
  for (const item of AUTHOR_WORD_PROJECTS) {
    updateProjectWords.run(item.tagline, item.description, `https://github.com/${item.repo}`);
  }
  for (const item of PROPOSED_COMMUNITY_PROJECTS) {
    insertProject.run(
      item.name,
      item.tagline,
      item.description,
      item.repo_url,
      "",
      item.category,
      item.proof_boundary,
      item.proof_notes,
      item.author_handle,
      item.featured
    );
    updateProjectWords.run(item.tagline, item.description, item.repo_url);
  }
}

seedIfEmpty();
ensureCommunityProjectsSeeded();

try {
  db.exec("ALTER TABLE watched_repos ADD COLUMN forks INTEGER NOT NULL DEFAULT 0");
} catch {
  // Column already exists
}
try { db.exec("ALTER TABLE watched_repos ADD COLUMN pushed_at TEXT"); } catch {}
