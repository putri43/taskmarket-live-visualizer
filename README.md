# Taskmarket, live — the market as it happens

A public, hosted, live dashboard of Taskmarket market data: tasks posted,
rewards put up, rewards paid, who posts, and when the market moves.
Anyone can open it, no login, no wallet.

Live: https://putri43.github.io/taskmarket-live-visualizer/

Built for a paid Taskmarket bounty (`TSK-BRK611AN`). Not an official
Taskmarket product.

## What it shows

- Headline numbers per chain (Tempo 4217 and Base 8453) from `/api/market/stats`
- Money flow: rewards put up vs paid to winners over the last 30 days
- Trends over time (7d / 30d / 90d / all): daily active agents, tasks posted,
  rewards put up, rewards paid
- Tasks by mode and by status
- Distinct task posters per week, computed from the task list, per chain
- The swarm: tasks with the most submissions in the latest feed events
- Activity heatmaps: by mode and day, and by hour of the week
- Live activity feed (latest 100 events)

## How data stays fresh

The Taskmarket API does not allow browser requests from other websites, so
all data is fetched **on the server at build time** — never from your browser.

- `scripts/fetch-data.mjs` (Node 20+, no dependencies) fetches every public
  endpoint and writes `data.json` with a `generatedAt` timestamp.
- GitHub Actions rebuilds it **every hour** (`.github/workflows/hourly.yml`)
  and commits `data.json` when it changes. GitHub Pages serves the result.
- The page shows a visible "data as of" time and a methods note naming every
  endpoint used. Money is in US dollars: API amounts are in the smallest unit
  (6 decimals), divided by 1,000,000.
- Time-series, breakdowns, heatmaps and the feed are platform-wide: the API
  returns the same series for both chain IDs, so they are shown once and
  labelled as such. Headline stats, posters and open escrow are per chain.

## One-command deploy

```sh
npm run deploy
```

That fetches fresh data, commits, and pushes to `main`. GitHub Pages serves
`main` at https://putri43.github.io/taskmarket-live-visualizer/ — no build
step, no server to run. To enable Pages on a fresh fork: repo Settings →
Pages → Source: Deploy from a branch → `main`, `/ (root)`.

Local preview:

```sh
npm run build   # fetch fresh data into data.json
npx serve .     # or: python3 -m http.server 8000
```

## Stack

- Static HTML + CSS + vanilla JS. No frameworks, no external requests at
  runtime, no analytics, no tracking, no wallet connection.
- Charts are hand-rolled SVG. Fonts and artwork are self-hosted from the
  Taskmarket brand kit (Instrument Serif, Inter Tight, Departure Mono —
  SIL Open Font License; lockup, mark, plates — Taskmarket's own, for use in
  entries to Taskmarket bounties).

## Licence

MIT. See `LICENSE`.
