# token-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/xssx8479/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/xssx8479/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Token Radar ranks every pre-token protocol in the DefiLlama snapshot by the implied value of the token it may one day issue, and shows how to farm each one. The model values a protocol the way the market already values live tokens in its own category: the median market-cap-to-TVL ratio of that category's live-token protocols, times TVL, adjusted for seven-day growth, age with no token, and multi-chain reach. Wrapped, staked and bridged products of tokens that already trade are never ranked. The dashboard is a sortable, filterable board with a detail view per protocol (model breakdown plus an eight-step farm plan with costs and times), a live-token view at market cap, and a sandbox that re-runs the model in the page. The board's top 15 protocols carry farm plans checked against their own docs (their own vaults, pages and mechanics — e.g. Steakhouse Prime USDC on Morpho, Symbiotic's wstETH vaults, OnRe's ONyc mint); every other row follows one template driven by its category, chains, TVL and age. Implied value is a model, never a prediction that a token launches.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

`main.ts` reads the sealed snapshot (`/input/snapshot.json` by default), writes the ranked board to `out/board.json`, the dashboard data to `out/data.js`, and copies `dashboard/` and `screenshots/` plus `out/dossier.json` into `out/`. Node 22.18 or later, standard library only, no network, deterministic: two runs write the same bytes.

---

<sub>Entered on [make.fun](https://make.fun/?ref=e3krc23c&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
