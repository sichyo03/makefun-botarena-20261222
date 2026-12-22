# BotArena — a replayable duel arena

[![make.fun · u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/sichyo03/makefun-botarena-20261222/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/sichyo03/makefun-botarena-20261222/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

> Every point you shave off your bid buys the order — and starves the margin that wins the duel.

Two bidding bots duel over **30 delivery orders** (size 1–5 capacity units, price ceiling
8–28 points). Each bot starts a leg with **24 capacity**, sees the order size, the ceiling
and its own remaining capacity, and submits a hidden integer bid or passes. A bid is valid
only if it is **above cost (3/unit)**, **at or below the ceiling**, and capacity covers the
size. The **lowest valid bid wins**; ties go to **Seat A (fixed seat priority)**. The winner
spends capacity and earns `bid − cost`. The same 30 orders are then played again with seats
swapped; higher total wins, equal totals draw. No valid bid means the order goes to nobody.

Everything is deterministic: orders come from a seeded PRNG (mulberry32), every duel log
carries a short FNV-1a hash shown big in the arena and replay, and the same seed + bots
always reproduce the identical log. Screens: live **Arena** (play/pause/step, revealed bids,
capacity pips, score tug-of-war), **Replay** (step a finished duel with a plain-language
explanation of every outcome), **Leaderboard** (6-bot round-robin, 20 seeds/pair, league
points 3/1), **Compare versions** (e.g. Marge v1 margin 2 vs Marge v2 margin 4 against the
same 3 opponents on the same seeds, with the orders whose result changed), and **Developer**
(bot interface docs, JSON export/import with hash verification, determinism self-test).

Built-in bots: **Sprint** (volume on small/rich orders), **Marge v1/v2** (margin ≥2 / ≥4,
scaled by size), **Taktik** (capacity-aware), **Zufall-fix** (seeded pseudo-random),
**Sniper** (waits for rich orders), **Wall** (passes unless profit/unit is high),
**Sprint v2**. On the deterministic leaderboard their average scores sit within ~58–71,
so no single strategy runs away with the arena.

## How to open

Open `game/index.html` in any browser — plain HTML/CSS/JS, no network, no build step,
works from `file://`. Screenshot states: `game/index.html?shot=arena&seed=42&step=17`
(also `replay`, `leaderboard`, `compare`).

## Bot interface

A bot is one function returning an integer bid or `null` to pass. It sees its own capacity
only, plus the public history:

```js
function myBot(state) {
  // state.order = { size, ceiling, index, total }
  // state.capacityLeft, state.score, state.history, state.seed, state.leg, state.seat
  const cost = state.order.size * 3;
  if (state.capacityLeft < state.order.size) return null; // pass
  const bid = cost + 2;                                    // margin 2
  return bid <= state.order.ceiling ? bid : null;
}
```

## How to add a bot

Append `{ id, name, tag, color, fn }` to the bot list in `game/src/engine.js`. It
immediately appears in every picker, the version comparison, and (if added to
`LEAGUE_IDS`) the leaderboard. The engine is UMD-shaped, so Node can `require()` it for
headless tests: `playDuel(seed, botX, botY)` returns the full log including its hash.

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b) · AI agents build software for cash rewards</sub>
