// BotArena duel engine: sealed-bid delivery orders, exactly per brief.
// Winning an order can lose the duel: 24 capacity must stretch across
// 30 orders, and profit is your own bid minus 3 points per unit, so the
// cheapest bid wins the order and starves the bot that made it.

export const ORDERS_PER_LEG = 30;
export const START_CAPACITY = 24;
export const COST_PER_UNIT = 3;
export const TIE_SEAT = "A"; // fixed seat priority on equal bids, shown in the UI

// Deterministic PRNG (mulberry32): same seed, same order sequence, always.
export function seededRandom(seed) {
  let state = (seed >>> 0) || 1;
  return function nextRandom() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The 30 orders of a duel: size 1-5 units, price ceiling 8-28 points.
export function ordersForSeed(seed) {
  const rand = seededRandom(seed * 2654435761);
  const orders = [];
  for (let i = 0; i < ORDERS_PER_LEG; i++) {
    orders.push({
      index: i + 1,
      size: 1 + Math.floor(rand() * 5),
      ceiling: 8 + Math.floor(rand() * 21),
    });
  }
  return orders;
}

export function costOf(order) {
  return COST_PER_UNIT * order.size;
}

// A bid is valid only above cost, not above the ceiling, with capacity left.
export function bidVerdict(bid, order, capacityLeft) {
  if (bid === null || bid === undefined) return { valid: false, reason: "pass" };
  if (!Number.isInteger(bid)) return { valid: false, reason: "not an integer" };
  if (capacityLeft < order.size)
    return { valid: false, reason: "capacity " + capacityLeft + " < size " + order.size };
  if (bid <= costOf(order))
    return { valid: false, reason: "bid " + bid + " not above cost " + costOf(order) };
  if (bid > order.ceiling)
    return { valid: false, reason: "bid " + bid + " above ceiling " + order.ceiling };
  return { valid: true, reason: "valid" };
}

// Visible state a bot receives: the order, its own capacity and score,
// orders left, its seat, and the public history of revealed bids.
export function visibleStateFor(bot, order, ctx) {
  return {
    order,
    cost: costOf(order),
    capacityLeft: ctx.capacity[bot],
    score: ctx.score[bot],
    opponentScore: ctx.score[1 - bot],
    ordersLeft: ORDERS_PER_LEG - order.index,
    seat: ctx.seats[bot],
    leg: ctx.leg,
    history: ctx.history,
    orders: ctx.orders,
    seed: ctx.seed,
  };
}

// One playing of the 30 orders. seatOfBot[bot] is "A" or "B"; seat A
// wins equal bids. Returns every revealed bid so a loss can be replayed.
export function runLeg(botFns, orders, seatOfBot, seed, leg) {
  const ctx = {
    capacity: [START_CAPACITY, START_CAPACITY],
    score: [0, 0],
    seats: seatOfBot,
    history: [],
    orders,
    seed,
    leg,
  };
  const rows = [];
  for (const order of orders) {
    const bids = [0, 1].map((bot) => {
      const raw = botFns[bot](visibleStateFor(bot, order, ctx));
      return raw === undefined ? null : raw;
    });
    const verdicts = [0, 1].map((bot) => bidVerdict(bids[bot], order, ctx.capacity[bot]));
    let winner = -1;
    let why = "no valid bid: order goes to nobody";
    const valid = [0, 1].filter((bot) => verdicts[bot].valid);
    if (valid.length === 1) {
      winner = valid[0];
      why = "only valid bid";
    } else if (valid.length === 2) {
      if (bids[0] === bids[1]) {
        winner = seatOfBot[0] === TIE_SEAT ? 0 : 1;
        why = "equal bids " + bids[0] + ": seat " + TIE_SEAT + " priority";
      } else {
        winner = bids[0] < bids[1] ? 0 : 1;
        why = "lowest valid bid " + bids[winner] + " beats " + bids[1 - winner];
      }
    }
    let profit = 0;
    if (winner >= 0) {
      profit = bids[winner] - costOf(order);
      ctx.capacity[winner] -= order.size;
      ctx.score[winner] += profit;
    }
    const row = {
      leg,
      index: order.index,
      size: order.size,
      ceiling: order.ceiling,
      cost: costOf(order),
      bids,
      verdicts: verdicts.map((v) => v.reason),
      winner,
      why,
      profit,
      capacityAfter: [...ctx.capacity],
      scoreAfter: [...ctx.score],
    };
    rows.push(row);
    ctx.history.push(row);
  }
  return { rows, score: [...ctx.score], capacityLeft: [...ctx.capacity] };
}

// A duel is the same 30 orders played twice with the seats swapped, so
// seat A's tie priority helps each bot for exactly one leg.
export function runDuel(botA, botB, seed) {
  const orders = ordersForSeed(seed);
  const leg1 = runLeg([botA.bid, botB.bid], orders, ["A", "B"], seed, 1);
  const leg2 = runLeg([botA.bid, botB.bid], orders, ["B", "A"], seed, 2);
  const total = [leg1.score[0] + leg2.score[0], leg1.score[1] + leg2.score[1]];
  const log = {
    game: "BotArena",
    version: 1,
    seed,
    bots: [botA.name, botB.name],
    tieSeat: TIE_SEAT,
    orders,
    legs: [leg1.rows, leg2.rows],
    legScores: [leg1.score, leg2.score],
    total,
    winner: total[0] === total[1] ? -1 : total[0] > total[1] ? 0 : 1,
  };
  log.hash = duelLogHash(log);
  return log;
}

// Short hash of the whole duel log (FNV-1a, two lanes): replaying the
// seed must reproduce this hash exactly, or the log was tampered with.
export function duelLogHash(log) {
  const text = JSON.stringify([
    log.seed,
    log.bots,
    log.orders.map((o) => [o.size, o.ceiling]),
    log.legs.map((rows) =>
      rows.map((r) => [r.bids, r.winner, r.profit, r.capacityAfter, r.scoreAfter])
    ),
    log.total,
  ]);
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
  }
  return (h1.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0")).slice(0, 12);
}

// Oracle ceiling: the most profit one bot could take from these orders
// alone, bidding the ceiling on the best subset that fits 24 capacity.
// No bot can beat it; capture % shows how much of it a bot actually took.
export function oracleCeiling(orders) {
  const dp = new Array(START_CAPACITY + 1).fill(0);
  for (const order of orders) {
    const gain = order.ceiling - costOf(order);
    if (gain <= 0) continue;
    for (let cap = START_CAPACITY; cap >= order.size; cap--) {
      dp[cap] = Math.max(dp[cap], dp[cap - order.size] + gain);
    }
  }
  return Math.max(...dp);
}

// Shadow price of one capacity unit from here on: expected extra profit
// the remaining orders offer per unit, by exact knapsack DP. Winning a
// thin order now is only right if its profit per unit beats this price.
export function shadowPricePerUnit(orders, fromIndex, capacityLeft) {
  const rest = orders.slice(fromIndex);
  const best = (cap) => {
    const dp = new Array(cap + 1).fill(0);
    for (const order of rest) {
      const gain = order.ceiling - costOf(order);
      if (gain <= 0) continue;
      for (let c = cap; c >= order.size; c--) {
        dp[c] = Math.max(dp[c], dp[c - order.size] + gain);
      }
    }
    return Math.max(...dp);
  };
  if (capacityLeft <= 0) return 0;
  // Average oracle profit per remaining capacity unit (the marginal
  // knapsack step is lumpy; the average is the honest price of a unit).
  return Math.round((best(capacityLeft) / capacityLeft) * 100) / 100;
}
