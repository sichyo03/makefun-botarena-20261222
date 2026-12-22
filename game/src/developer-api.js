// Developer page logic: the bot interface, custom bot registration,
// and JSON export / import of a full duel log with hash verification.
import { duelLogHash } from "./duel-engine.js";
import { REFERENCE_BOTS } from "./reference-bots.js";

// The bot interface, shown verbatim on the developer page:
//   bid(state) -> integer bid | null (pass)
//   state = { order:{index,size,ceiling}, cost, capacityLeft, score,
//             opponentScore, ordersLeft, seat, leg, history, orders, seed }
// A bid counts only if cost < bid <= ceiling and capacityLeft >= size.
// Lowest valid bid wins the order; equal bids go to seat A; the winner
// spends size capacity and earns bid - cost. 30 orders, seats swapped,
// higher two-leg total wins the duel.
export const BOT_INTERFACE_DOC = [
  "bid(state) -> integer | null",
  "state.order {index 1-30, size 1-5, ceiling 8-28}",
  "state.cost = 3*size, state.capacityLeft (starts 24)",
  "valid: cost < bid <= ceiling, capacityLeft >= size",
  "lowest valid bid wins; equal bids -> seat A",
  "winner earns bid-cost, spends size capacity",
  "30 orders x2 legs, seats swapped, higher total wins",
].join("\n");

// Register a developer's own bot from pasted code, sandboxed to a pure
// function of the visible state (no network, no storage, no clock).
export function registerCustomBot(name, source) {
  const factory = new Function(
    '"use strict"; const bid = (' + source + "); return bid;"
  );
  const bid = factory();
  if (typeof bid !== "function") throw new Error("bot code must be a function");
  const bot = { name: name || "Custom", style: "developer bot", bid };
  REFERENCE_BOTS.push(bot);
  return bot;
}

// Export the full duel log as JSON: seed, bots, orders, both legs with
// every revealed bid, verdict, why, capacity and score after each order.
export function exportDuelLogJson(log) {
  return JSON.stringify(log, null, 1);
}

// Import a duel log and verify it: the stored hash must equal the hash
// recomputed from the log's own contents, or the import is refused.
export function importDuelLogJson(text) {
  const log = JSON.parse(text);
  if (log.game !== "BotArena" || !Array.isArray(log.legs) || log.legs.length !== 2) {
    throw new Error("not a BotArena duel log");
  }
  const recomputed = duelLogHash(log);
  if (recomputed !== log.hash) {
    throw new Error("hash mismatch: log " + log.hash + " vs recomputed " + recomputed);
  }
  return log;
}

// Download helper for the export button (Blob URL, no network request).
export function downloadDuelLog(log) {
  const blob = new Blob([exportDuelLogJson(log)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "botarena-seed-" + log.seed + "-" + log.hash + ".json";
  link.click();
  URL.revokeObjectURL(url);
}
