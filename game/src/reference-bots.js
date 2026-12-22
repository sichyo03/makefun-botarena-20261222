// The 12 deterministic reference bots shipped with BotArena.
// A bot is one function: bid(visibleState) -> integer bid, or null to pass.
// Same state in, same bid out: no clock, no Math.random, no network.
import { COST_PER_UNIT, shadowPricePerUnit, seededRandom } from "./duel-engine.js";

// Clamp a wanted bid into the valid window, or pass when none exists.
export function legalBid(state, wanted) {
  if (state.capacityLeft < state.order.size) return null;
  const bid = Math.min(state.order.ceiling, Math.round(wanted));
  return bid > state.cost ? bid : null;
}

function marginPerUnit(state) {
  return (state.order.ceiling - state.cost) / state.order.size;
}

// Sprint bids cost+1 and wins volume, until its capacity runs dry.
export function sprintBid(state) {
  return legalBid(state, state.cost + 1);
}

// Marge bids one under the ceiling: few orders, fat margin each.
export function margeBid(state) {
  if (marginPerUnit(state) < 1.2) return null;
  return legalBid(state, state.order.ceiling - 1);
}

// Taktik v1 scales its margin with how scarce capacity has become.
export function taktikV1Bid(state) {
  const scarcity = state.capacityLeft / Math.max(1, state.ordersLeft + 1);
  const margin = scarcity > 1.4 ? 1 : scarcity > 0.8 ? 2 : 4;
  return legalBid(state, state.cost + margin * state.order.size);
}

// Taktik v2 passes thin orders outright, dumps capacity at the end, and
// bids seat-aware: seat A wins ties, so it can ask 1 point more; seat B
// must undercut. The version screen measures exactly this change.
export function taktikV2Bid(state) {
  const endgame = state.ordersLeft <= 4;
  if (!endgame && marginPerUnit(state) < 1.6 && state.order.size >= 3) return null;
  const scarcity = state.capacityLeft / Math.max(1, state.ordersLeft + 1);
  const margin = endgame ? 1 : scarcity > 1.4 ? 1 : scarcity > 0.8 ? 2 : 3;
  const seatShield = state.seat === "A" ? 1 : 0;
  return legalBid(state, state.cost + margin * state.order.size + seatShield);
}

// Zufall-fix is seeded pseudo-random: wild, but replayable to the bid.
export function zufallFixBid(state) {
  const rand = seededRandom(state.seed * 1000 + state.leg * 100 + state.order.index);
  if (rand() < 0.18) return null;
  const span = state.order.ceiling - state.cost;
  return legalBid(state, state.cost + 1 + Math.floor(rand() * Math.max(1, span)));
}

// Sniper only fires when the ceiling pays at least 6 points per unit.
export function sniperBid(state) {
  if (state.order.ceiling / state.order.size < 6) return null;
  return legalBid(state, state.cost + 2);
}

// Hoarder starves early to feast late: quiet for 20 orders, then all-in.
export function hoarderBid(state) {
  if (state.order.index <= 20 && marginPerUnit(state) < 3) return null;
  return legalBid(state, state.cost + 1);
}

// Mirror undercuts the opponent's last winning bid by one point.
export function mirrorBid(state) {
  const past = [...state.history].reverse().find((row) => row.winner >= 0);
  if (!past) return legalBid(state, state.cost + 3);
  return legalBid(state, Math.min(past.bids[past.winner] - 1, state.order.ceiling));
}

// Undercutter takes only small orders, cheaply, and never runs dry.
export function undercutterBid(state) {
  if (state.order.size > 2) return null;
  return legalBid(state, state.cost + 1);
}

// Whale hunts size 4-5 orders with a high ceiling and bids for margin.
export function whaleBid(state) {
  if (state.order.size < 4 || marginPerUnit(state) < 2) return null;
  return legalBid(state, state.cost + 2 * state.order.size);
}

// Metronome always asks the same 4 points of margin per unit.
export function metronomeBid(state) {
  return legalBid(state, state.cost + 4 * state.order.size);
}

// Shadow prices its own capacity by exact DP over the orders still to
// come, and only wins an order when the profit beats that shadow price.
export function shadowBid(state) {
  const price = shadowPricePerUnit(state.orders, state.order.index, state.capacityLeft);
  const wanted = state.cost + Math.max(1, Math.round(price * state.order.size)) + 1;
  if (wanted > state.order.ceiling && state.ordersLeft > 3) return null;
  return legalBid(state, wanted);
}

export const REFERENCE_BOTS = [
  { name: "Sprint", style: "cost+1 volume", bid: sprintBid },
  { name: "Marge", style: "ceiling-1 margin", bid: margeBid },
  { name: "Taktik v1", style: "capacity-scaled margin", bid: taktikV1Bid },
  { name: "Taktik v2", style: "passes thin, dumps late", bid: taktikV2Bid },
  { name: "Zufall-fix", style: "seeded pseudo-random", bid: zufallFixBid },
  { name: "Sniper", style: "only >=6 pts/unit ceilings", bid: sniperBid },
  { name: "Hoarder", style: "quiet 20, then all-in", bid: hoarderBid },
  { name: "Mirror", style: "undercuts last winner -1", bid: mirrorBid },
  { name: "Undercutter", style: "small orders only", bid: undercutterBid },
  { name: "Whale", style: "size 4-5, margin 2/unit", bid: whaleBid },
  { name: "Metronome", style: "fixed +4/unit", bid: metronomeBid },
  { name: "Shadow", style: "DP shadow price of capacity", bid: shadowBid },
];

export function botByName(name) {
  return REFERENCE_BOTS.find((bot) => bot.name === name) || REFERENCE_BOTS[0];
}

export { COST_PER_UNIT };
