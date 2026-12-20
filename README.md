# Rattleskin (`rattle.skin`)

An open-source community hub, repository radar, and meetup home for the [Rattle](https://github.com/anthropics/rattle) programming language and AnTT proof assistant.

> Independent community project. Not affiliated with or endorsed by Anthropic.

## Features

- **Live Review Queue**: Aggregates open GitHub issues and pull requests across `anthropics/rattle` and every community-submitted repository, filterable by type (PR / Issue), repo, author, or label.
- **Submit a Repo to Watch**: Validates any public GitHub repository live via the GitHub API, starts tracking its open issues and PRs, and includes it in the daily digest.
- **Project Directory with Proof Boundaries**: Community listings require an explicit proof-boundary classification (`Verified to x86`, `AnTT Kernel Checked`, `Spec Check Only`, `Unproved / Utility`) plus trust-boundary notes.
- **Daily Digest + RSS**: Email subscription across all watched repos, live plain-text digest preview (`/api/digest/preview`), cron-ready CLI (`bun run digest`), and an RSS 2.0 feed (`/feed.xml`).
- **Meetups & Proof Jams**: Event listing and community discussion links.

## Quick Start

Requires [Bun](https://bun.sh) (`>= 1.1`). Zero external npm dependencies — uses `Bun.serve` and built-in `bun:sqlite`.

```bash
cp .env.example .env
bun run dev
# -> http://localhost:3477
```

### Environment Variables

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3477` | HTTP server port |
| `GITHUB_TOKEN` | _(unset)_ | Optional GitHub PAT to raise API limit from 60 to 5,000 req/hr |
| `RATTLESKIN_DB` | `./data/rattleskin.sqlite` | Path to the SQLite database |
| `RESEND_API_KEY` | _(unset)_ | Optional key for wiring daily email dispatch in `src/digest-cli.ts` |

## API Endpoints

| Method & Path | Description |
|---|---|
| `GET /api/overview` | Counts, watched repos, and community projects |
| `GET /api/items?kind=all\|pr\|issue&repo=&q=` | Filtered open issues & PRs |
| `POST /api/sync` | Trigger live GitHub sync across watched repos |
| `POST /api/repos` | Validate and add a GitHub repo to watch |
| `POST /api/projects` | Submit a community project with proof-boundary metadata |
| `POST /api/subscribe` | Subscribe an email to the daily digest |
| `GET /api/digest/preview` | Generate today's plain-text digest |
| `GET /feed.xml` | RSS 2.0 feed of active PRs and issues |

## Community Docs

- [`docs/meetup-01-brief.md`](docs/meetup-01-brief.md) — Luma brief, email blast, and social copy for Rattleskin Meetup #01
- [`docs/creator-outreach.md`](docs/creator-outreach.md) — Speaker outreach templates for the Rattle team

## License

Apache License 2.0 — see [`LICENSE`](LICENSE).
