# Contributing to Rattleskin

Contributions are welcome — bug fixes, UI improvements, better GitHub sync/filtering, proof-verification badges, and meetup listings.

## Principles

1. **Zero bloat.** Keep the server zero-dependency on Bun (`Bun.serve` + `bun:sqlite`) unless there is a compelling reason to add a package.
2. **Honest proof boundaries.** Never imply a Rattle project is formally verified beyond what its actual AnTT / backend verdict covers.
3. **Respect GitHub rate limits.** Keep sync caching intact and avoid unnecessary unauthenticated API calls.

## Development

```bash
bun run dev
```

Open a pull request with a concise summary of what changed and how you tested it.
