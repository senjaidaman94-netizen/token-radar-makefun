# Token Radar — make.fun bounty `token-radar-01`

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/senjaidaman94-netizen/token-radar-makefun/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/senjaidaman94-netizen/token-radar-makefun/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Build the best token launch radar: read a sealed snapshot of every protocol
DefiLlama tracks, work out which ones record no token and are not a wrapped,
staked or bridged product of one that already trades, rank them by what their
launch would be worth, and hand in a web dashboard that shows the board, a
detail view for each protocol and the steps to farm it.

## What this entry does

`main.ts` (Node 22, standard library only) reads the sealed snapshot at
`/input/snapshot.json`, scores every pre-token protocol with the model in
`lib/model.ts`, and writes:

- `board.json` — the ranked board (198 rows: the snapshot's full 40-protocol
  watchlist plus the 158 other protocols that pass the same pre-token rule
  below the watchlist floor)
- `data.js` — the same board, compact, for the dashboard
- `dashboard/` — the static page (renders with no network)
- `screenshots/` — the board, a protocol detail view and a filtered view
- `dossier.json` — built by `vendor/makefun-board.ts`, the summary the judge reads

## The model (radar-2-comps)

`implied = TVL × peer × growth × maturity × chains`, computed only from the
snapshot's own figures, the same function for every row:

- **peer** — the median market-cap / TVL of live-token protocols in the same
  category, shrunk toward the global median when the category has few live
  peers, clamped to 0.05–1.20. It is what the market already pays per dollar
  of TVL for that line of business.
- **growth** — 1 + clamped seven-day TVL change (−60% to +120%) × 0.5.
- **maturity** — 0.70 + up to 0.50 for up to four years tracked with no token.
- **chains** — 1 + 0.04 per extra chain, up to five extra chains.

Every row in `board.json` carries its four multipliers, so the dashboard can
show the arithmetic. Each row also carries a six-step farm plan derived from
its category, chains, TVL and age, with what each step costs and how long it
takes.

This radar does not predict whether or when a token is issued. It says what a
launch would be worth if the protocol's record stayed as it is. A protocol
"records no token" in the snapshot; that is not proof it has none.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <kit>/input/snapshot.json
```

Then open `out/dashboard/index.html` in a browser. The page reads
`out/data.js` beside it and needs no network.

## Layout

- `main.ts` — entrypoint: snapshot in, board + dashboard + dossier out
- `lib/model.ts` — the valuation model, the farm plans, the board checks
- `vendor/makefun-board.ts` — make.fun's dossier library, copied verbatim from the kit
- `dashboard/` — `index.html`, `app.css`, `app.js` (no framework, no network)
- `screenshots/` — `1-board.png`, `2-detail.png`, `3-filtered.png`

## License

MIT — see `LICENSE`.

---

Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards
