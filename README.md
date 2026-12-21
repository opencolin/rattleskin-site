# Rattleskin (`rattle.skin`)

An open-source community hub, repository radar, and meetup home for the [Rattle](https://github.com/anthropics/rattle) programming language and AnTT proof assistant.

> Independent community project. Not affiliated with or endorsed by Anthropic.

## Features

- **Live Review Queue**: Aggregates open GitHub issues and pull requests across `anthropics/rattle` and every community-submitted repository, filterable by type (PR / Issue), repo, author, or label.
- **Submit a Repo to Watch**: Validates any public GitHub repository live via the GitHub API, starts tracking its open issues and PRs, and includes it in the digest.
- **Project Directory with Proof Boundaries**: Community listings require an explicit proof-boundary classification (`Verified to x86`, `AnTT Kernel Checked`, `Spec Check Only`, `Unproved / Utility`) plus trust-boundary notes.
- **Contributors** (`/contributors`): Gives GitHub accounts one point per commit, authored issue, or authored pull request across watched public repositories, including closed items. Projects are still ranked by synced repository stars. Directory-only credits and projects without independent star counts are shown unranked.
- **Daily or Weekly Digest + RSS**: Pick a subscription frequency, preview either plain-text digest, or follow the RSS 2.0 feed (`/feed.xml`).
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
| `RESEND_API_KEY` | _(unset)_ | Reserved for wiring email dispatch in `src/digest-cli.ts` |

### Digest CLI

`bun run digest` prepares the daily digest. `bun run digest weekly` prepares the weekly roundup of open PRs and issues updated in the past seven days and projects listed in that window. Each command counts only subscribers to that frequency. The CLI does not send email yet.

To prepare digests on a schedule, run the commands from the repository directory with the same `RATTLESKIN_DB` as the web app. On a cron host set to UTC, `0 14 * * *` is daily at 14:00 UTC and `0 14 * * 1` is Mondays at 14:00 UTC.

## API Endpoints

| Method & Path | Description |
|---|---|
| `GET /api/overview` | Counts, watched repos, and community projects |
| `GET /api/contributors` | Contributor and project standings, with GitHub contributor coverage |
| `GET /api/items?kind=all\|pr\|issue&repo=&q=` | Filtered open issues & PRs |
| `POST /api/sync` | Trigger live GitHub sync across watched repos |
| `POST /api/repos` | Validate and add a GitHub repo to watch |
| `POST /api/projects` | Submit a community project with proof-boundary metadata |
| `POST /api/subscribe` | Subscribe an email with `frequency: "daily"` (default) or `"weekly"`; repeat requests do not change an existing subscription |
| `GET /api/digest/preview?frequency=daily\|weekly` | Generate a plain-text preview (defaults to daily) |
| `GET /feed.xml` | RSS 2.0 feed of active PRs and issues |

## Community Docs

- [`docs/meetup-01-brief.md`](docs/meetup-01-brief.md) — Luma brief, email blast, and social copy for Rattleskin Meetup #01
- [`docs/creator-outreach.md`](docs/creator-outreach.md) — Speaker outreach templates for the Rattle team

## License

Apache License 2.0 — see [`LICENSE`](LICENSE).
