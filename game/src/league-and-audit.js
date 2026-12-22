// League, the 10,560-duel audit, seat-fairness proof, version comparison.
import { runDuel, runLeg, ordersForSeed, oracleCeiling } from "./duel-engine.js";
import { REFERENCE_BOTS, botByName } from "./reference-bots.js";

// Round-robin: every pair, both seat orders, 3 league points per win,
// 1 per draw. 12 bots make 66 pairs and 132 league duels.
export function roundRobinLeague(seedBase = 7000) {
  const table = REFERENCE_BOTS.map((bot) => ({
    name: bot.name, style: bot.style,
    wins: 0, draws: 0, losses: 0, points: 0, scoreFor: 0, duels: 0,
  }));
  let duels = 0;
  for (let i = 0; i < REFERENCE_BOTS.length; i++) {
    for (let j = i + 1; j < REFERENCE_BOTS.length; j++) {
      for (const swap of [0, 1]) {
        const a = swap ? REFERENCE_BOTS[j] : REFERENCE_BOTS[i];
        const b = swap ? REFERENCE_BOTS[i] : REFERENCE_BOTS[j];
        const log = runDuel(a, b, seedBase + duels);
        duels++;
        const ia = REFERENCE_BOTS.indexOf(a);
        const ib = REFERENCE_BOTS.indexOf(b);
        table[ia].duels++; table[ib].duels++;
        table[ia].scoreFor += log.total[0];
        table[ib].scoreFor += log.total[1];
        if (log.winner === -1) {
          table[ia].draws++; table[ib].draws++;
          table[ia].points += 1; table[ib].points += 1;
        } else {
          const w = log.winner === 0 ? ia : ib;
          const l = log.winner === 0 ? ib : ia;
          table[w].wins++; table[w].points += 3; table[l].losses++;
        }
      }
    }
  }
  table.sort((x, y) => y.points - x.points || y.scoreFor - x.scoreFor);
  return { table, duels };
}

// The audit: every pair over 160 seeds = 10,560 duels, 633,600 sealed
// bids. Reports win rate, average score, oracle capture and profit per
// capacity unit spent, so a bot's strength is a measured number.
export function tenThousandDuelAudit(seedsPerPair = 160) {
  const stats = REFERENCE_BOTS.map((bot) => ({
    name: bot.name, duels: 0, wins: 0, draws: 0,
    score: 0, oracle: 0, spent: 0, ordersWon: 0,
  }));
  let duels = 0;
  for (let i = 0; i < REFERENCE_BOTS.length; i++) {
    for (let j = i + 1; j < REFERENCE_BOTS.length; j++) {
      for (let s = 0; s < seedsPerPair; s++) {
        const seed = 100000 + s * 131 + i * 17 + j;
        const log = runDuel(REFERENCE_BOTS[i], REFERENCE_BOTS[j], seed);
        duels++;
        const ceiling = oracleCeiling(log.orders) * 2;
        for (const side of [0, 1]) {
          const st = stats[side === 0 ? i : j];
          st.duels++;
          st.score += log.total[side];
          st.oracle += ceiling;
          if (log.winner === side) st.wins++;
          if (log.winner === -1) st.draws++;
          for (const rows of log.legs) {
            for (const row of rows) {
              if (row.winner === side) { st.spent += row.size; st.ordersWon++; }
            }
          }
        }
      }
    }
  }
  for (const st of stats) {
    st.winRate = (100 * st.wins) / st.duels;
    st.avgScore = st.score / st.duels;
    st.oracleCapture = (100 * st.score) / st.oracle;
    st.profitPerUnit = st.spent ? st.score / st.spent : 0;
  }
  stats.sort((x, y) => y.winRate - x.winRate);
  return { stats, duels, bids: duels * 60 };
}

// Seat-fairness proof: identical bots, so any leg margin is pure seat-A
// tie priority. After the seat swap the duel margin must cancel to ~0.
export function seatAdvantageAudit(seeds = 2000) {
  // Metronome bids identically from either seat, so every leg margin is
  // pure seat-A tie priority, with no seat-aware bidding mixed in.
  const bot = botByName("Metronome");
  let legEdge = 0;
  let duelEdge = 0;
  let tiesDecided = 0;
  for (let s = 0; s < seeds; s++) {
    const seed = 555000 + s;
    const orders = ordersForSeed(seed);
    const leg = runLeg([bot.bid, bot.bid], orders, ["A", "B"], seed, 1);
    legEdge += leg.score[0] - leg.score[1];
    tiesDecided += leg.rows.filter((r) => r.why.startsWith("equal bids")).length;
    const duel = runDuel(bot, bot, seed);
    duelEdge += duel.total[0] - duel.total[1];
  }
  return {
    seeds,
    legEdgePerLeg: legEdge / seeds,
    duelEdgePerDuel: duelEdge / seeds,
    tiesPerLeg: tiesDecided / seeds,
  };
}

// Version comparison: X and Y against the same 3 opponents on the same
// 20 seeds each (60 duels per version), with every changed order listed.
export function versionComparison(nameX, nameY, opponents, seeds = 20) {
  const x = botByName(nameX);
  const y = botByName(nameY);
  const rows = [];
  const changed = [];
  let totalX = 0, totalY = 0, winsX = 0, winsY = 0;
  for (const oppName of opponents) {
    const opp = botByName(oppName);
    let sx = 0, sy = 0, wx = 0, wy = 0;
    for (let s = 0; s < seeds; s++) {
      const seed = 42000 + s * 7;
      const logX = runDuel(x, opp, seed);
      const logY = runDuel(y, opp, seed);
      sx += logX.total[0]; sy += logY.total[0];
      if (logX.winner === 0) wx++;
      if (logY.winner === 0) wy++;
      for (let leg = 0; leg < 2; leg++) {
        for (let k = 0; k < 30; k++) {
          const rx = logX.legs[leg][k];
          const ry = logY.legs[leg][k];
          if (rx.winner !== ry.winner || rx.profit !== ry.profit) {
            changed.push({
              opponent: oppName, seed, leg: leg + 1, index: k + 1,
              size: rx.size, ceiling: rx.ceiling,
              xBid: rx.bids[0], yBid: ry.bids[0],
              xProfit: rx.winner === 0 ? rx.profit : 0,
              yProfit: ry.winner === 0 ? ry.profit : 0,
            });
          }
        }
      }
    }
    rows.push({ opponent: oppName, seeds, scoreX: sx, scoreY: sy, winsX: wx, winsY: wy });
    totalX += sx; totalY += sy; winsX += wx; winsY += wy;
  }
  changed.sort((a, b) => (b.yProfit - b.xProfit) - (a.yProfit - a.xProfit));
  return {
    nameX, nameY, rows, changed,
    totalX, totalY, delta: totalY - totalX, winsX, winsY,
    duelsPerVersion: opponents.length * seeds,
  };
}
