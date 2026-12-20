# Rattleskin #01 — Event Brief Package

**Assumptions (edit to match your final date/venue):**
- **Event Name:** Rattleskin #01: Proving Real Systems Down to x86
- **Event Type:** Meetup + 60-minute Proof Jam
- **Audience:** Systems engineers (Rust/C++/Zig), formal-methods practitioners (Lean/Verus/F*/Agda), and AI-agent builders
- **Date & Location:** Late January 2027 · San Francisco (in-person, 80 seats) + Livestream
- **Key Hook:** Hands-on dissection of `anthropics/rattle` (MIR → AnTT → verified O3 x86-64 binaries) + pre-bootstrapped cloud sandboxes so you skip the 5-hour local build and prove your first Rattle program live.

---

## 📋 LUMA EVENT DESCRIPTION

What happens when LLMs write the implementation and proofs, and humans only audit the spec?

Three weeks ago, Anthropic open-sourced **Rattle** — a Rust-like, dependently-typed language with a self-hosted verified O3 compiler, a cubical proof assistant (**AnTT**), and a formal x86-64 Linux model that already runs a verified AVX-512 zlib ~1.5x faster than `libdeflate`.

**Rattleskin #01** is the first community meetup for builders digging into Rattle, AnTT, and agent-driven formal verification. No high-level AI hype — we are reading real `.rt` contracts, debugging real AnTT proof goals, and looking honestly at the threat model and known holes.

**Who this is for:** Rust/C++/Zig systems engineers, Lean/Verus/F* practitioners, and builders experimenting with LLM proof loops (`proofloop`, `antt-mcp`, and friends).

**What to expect:**
- **Skip the 5-hour bootstrap:** Pre-built x86-64 cloud sandboxes with `rattle` and `antt` ready at check-in.
- **Architecture breakdown:** How Rattle carries MIR contracts down to x86-64 ELF bytes (and where the frontend trust boundary sits).
- **Community lightning talks:** Live demos of `proofloop`, parser spec bugs, and early OSS ports.
- **60-minute Proof Jam:** Pair with an agent (or go solo) to verify a tiny parser or SIMD kernel against an AnTT spec.
- **Food, drinks, and zero sales pitches.**

Spots are limited — grab yours now.

---

## 📧 EMAIL BLAST

**Subject Line Options:**
- **A:** Rattleskin #01: Skip the 5-hour Rattle build, prove something live
- **B:** First SF meetup for Anthropic's Rattle + AnTT (with cloud sandboxes)
- **C:** Can an LLM prove your code down to x86 bytes? Let's test it live.

**Preview Text:** Architecture teardown, lightning talks, and a 60-min Rattle Proof Jam in SF.

**Body:**

Hey [First Name],

Anthropic just dropped Rattle — a Rust-like language with a verified O3 compiler down to x86-64 bytes and a custom cubical proof assistant (AnTT). Bootstrapping it from source takes 4–6 hours on 12 cores, so most people haven't actually touched it yet.

We're hosting **Rattleskin #01** in San Francisco (plus livestream) to fix that.

We'll have pre-bootstrapped Rattle sandboxes ready when you walk in, a technical teardown of how MIR → AnTT → `x86-model` actually works (including the threat model and parser spec bugs), 3 lightning talks from early builders, and a 60-minute live Proof Jam.

80 seats in SF, no fluff, good food. If you write systems code, formal proofs, or coding agents, come hang out.

See you there,
[Your Name] · rattle.skin

**CTA Button:** Claim a Seat on Luma

---

## 📱 SOCIAL COPY

### LinkedIn Post

Bootstrapping Anthropic's new Rattle compiler takes 4–6 hours on 12 cores and 32 GB of RAM.

That's why most of the takes on Rattle right now are from people who only read the README.

We're hosting **Rattleskin #01** in San Francisco (+ livestream) to actually run it, break it, and prove real code with it. We're spinning up pre-bootstrapped x86-64 sandboxes so attendees can jump straight into writing `.rt` contracts and closing AnTT goals.

On the agenda:
- Full stack walkthrough: Rattle MIR → AnTT cubical tactics → verified O3 x86-64 ELF binaries
- Honest threat-model review (trusted frontend, known holes, spec-vs-intent bugs)
- Community lightning talks (`proofloop`, tooling, early OSS ports)
- A 60-minute live Proof Jam

If you're a Rust/systems engineer, formal-methods nerd, or building verification loops for coding agents, grab one of the 80 seats at rattle.skin (link in comments).

#FormalVerification #RustLang #SystemsEngineering #AIBuilders #RattleLang

---

### X / Twitter Thread

**Tweet 1:**
Bootstrapping Anthropic's Rattle compiler takes 5 hours on 12 cores.

So we're spinning up pre-built cloud sandboxes and hosting the first Rattle + AnTT community meetup & Proof Jam in SF (+ livestream): Rattleskin #01.

**Tweet 2:**
What we're doing:
- Deep dive on Rattle MIR -> AnTT -> verified O3 x86-64 bytes
- Honest look at the threat model & parser spec bugs
- Lightning talks on agent proof loops (`proofloop`, `antt-mcp`)
- 60-min Proof Jam: verify a real parser or kernel live

80 seats in SF. Late Jan 2027.

**Tweet 3:**
Also launched rattle.skin (open source) — watch Rattle repos, review open PRs/issues, list projects with explicit proof boundaries, and get a daily digest.

RSVP for Rattleskin #01 here: [LINK]
