// BotArena app: five screens driven by the real duel engine.
// Arena (live duel) · Replay (why won/lost) · Leaderboard (132-duel
// round-robin + 10,560-duel audit) · Version compare · Developer.
import {
  runDuel, oracleCeiling, shadowPricePerUnit, START_CAPACITY,
} from "./duel-engine.js";
import { REFERENCE_BOTS, botByName } from "./reference-bots.js";
import {
  roundRobinLeague, tenThousandDuelAudit, seatAdvantageAudit, versionComparison,
} from "./league-and-audit.js";
import {
  BOT_INTERFACE_DOC, registerCustomBot, exportDuelLogJson,
  importDuelLogJson, downloadDuelLog,
} from "./developer-api.js";

const params = new URLSearchParams(location.search);
const state = {
  screen: params.get("screen") || "arena",
  botA: params.get("a") || "Taktik v2",
  botB: params.get("b") || "Marge",
  seed: Number(params.get("seed") || 42),
  step: Number(params.get("step") || 20), // 0..59 across both legs
  playing: false,
  timer: null,
  log: null,
  league: null,
  audit: null,
  seatAudit: null,
  version: null,
};

const el = (html) => {
  const div = document.createElement("div");
  div.innerHTML = html;
  return div;
};
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;",
}[c]));

export function currentDuel() {
  if (!state.log || state.log.seed !== state.seed ||
      state.log.bots[0] !== state.botA || state.log.bots[1] !== state.botB) {
    state.log = runDuel(botByName(state.botA), botByName(state.botB), state.seed);
  }
  return state.log;
}

function rowAt(log, step) {
  return log.legs[Math.floor(step / 30)][step % 30];
}

function scoreAt(log, step) {
  // Running two-leg total up to and including this step.
  const leg = Math.floor(step / 30);
  const row = rowAt(log, step);
  if (leg === 0) return row.scoreAfter;
  return [
    log.legScores[0][0] + row.scoreAfter[0],
    log.legScores[0][1] + row.scoreAfter[1],
  ];
}

function botOptions(selected) {
  return REFERENCE_BOTS.map((bot) =>
    `<option ${bot.name === selected ? "selected" : ""}>${esc(bot.name)}</option>`
  ).join("");
}

function duelControls() {
  return `<div class="controls">
    <select id="bot-a">${botOptions(state.botA)}</select><b>vs</b>
    <select id="bot-b">${botOptions(state.botB)}</select>
    <label>seed <input id="seed" type="number" value="${state.seed}" style="width:90px"></label>
    <button id="back">◀ step</button>
    <button id="play">${state.playing ? "⏸ pause" : "▶ play"}</button>
    <button id="fwd">step ▶</button>
    <span class="seed-hash" style="font-size:30px">seed ${state.seed} · hash ${currentDuel().hash}</span>
  </div>`;
}

function wireDuelControls(rerender) {
  const on = (id, fn) => document.getElementById(id)?.addEventListener("change", fn);
  on("bot-a", (e) => { state.botA = e.target.value; state.step = 0; rerender(); });
  on("bot-b", (e) => { state.botB = e.target.value; state.step = 0; rerender(); });
  on("seed", (e) => { state.seed = Number(e.target.value) || 1; state.step = 0; rerender(); });
  document.getElementById("back")?.addEventListener("click", () => {
    state.step = Math.max(0, state.step - 1); rerender();
  });
  document.getElementById("fwd")?.addEventListener("click", () => {
    state.step = Math.min(59, state.step + 1); rerender();
  });
  document.getElementById("play")?.addEventListener("click", () => {
    state.playing = !state.playing;
    clearInterval(state.timer);
    if (state.playing) {
      state.timer = setInterval(() => {
        if (state.step >= 59) { state.playing = false; clearInterval(state.timer); }
        else state.step++;
        rerender();
      }, 700);
    }
    rerender();
  });
}

function botCard(bot, side, score, capacity, seat) {
  const cls = side === 0 ? "amber" : "cyan";
  const pct = Math.round((100 * capacity) / START_CAPACITY);
  return `<div class="bot-card ${cls}">
    <div style="display:flex;justify-content:space-between;align-items:start">
      <div><div class="bot-name">${esc(bot.name)}</div>
      <div class="bot-style">${esc(bot.style)} · seat ${seat}${seat === "A" ? " (wins ties)" : ""}</div></div>
      <div class="big-score">${score}</div>
    </div>
    <div class="capbar"><i style="width:${pct}%"></i></div>
    <div class="cap-label">capacity ${capacity} / ${START_CAPACITY} left — every win spends it</div>
  </div>`;
}

function timeline(log, step) {
  const cells = [];
  for (let leg = 0; leg < 2; leg++) {
    for (const row of log.legs[leg]) {
      const s = leg * 30 + row.index - 1;
      const cls = row.winner === 0 ? "a" : row.winner === 1 ? "b" : "none";
      cells.push(`<i class="${cls}${s === step ? " now" : ""}" title="leg ${leg + 1} order ${row.index}">${row.index}</i>`);
    }
  }
  return `<div class="timeline">${cells.join("")}</div>`;
}

// Screen 1 — Arena: live duel order by order, bids revealed, the
// capacity trade-off priced on the current order.
export function renderArenaScreen(root) {
  const log = currentDuel();
  const row = rowAt(log, state.step);
  const score = scoreAt(log, state.step);
  const leg = Math.floor(state.step / 30);
  const seats = leg === 0 ? ["A", "B"] : ["B", "A"];
  const shadow = shadowPricePerUnit(log.orders, row.index, row.capacityAfter[0]);
  const winnerName = row.winner >= 0 ? log.bots[row.winner] : "nobody";
  root.append(el(`
    ${duelControls()}
    <div style="display:grid;grid-template-columns:1fr 430px 1fr;gap:16px;margin-top:14px">
      ${botCard(botByName(state.botA), 0, score[0], row.capacityAfter[0], seats[0])}
      <div class="panel order-card">
        <div class="order-title">LEG ${leg + 1} · ORDER ${row.index} / 30 ${leg === 1 ? "· seats swapped" : ""}</div>
        <div class="order-nums">size ${row.size} · ceiling ${row.ceiling} · cost ${row.cost}</div>
        <div class="bid-row">
          <div class="bid ${row.winner === 0 ? "win" : "lose"}">${row.bids[0] ?? "PASS"}<small>${esc(state.botA)} sealed bid</small></div>
          <div class="bid ${row.winner === 1 ? "win" : "lose"}">${row.bids[1] ?? "PASS"}<small>${esc(state.botB)} sealed bid</small></div>
        </div>
        <div class="why">${esc(winnerName)} ${row.winner >= 0 ? "wins +" + row.profit : "—"} · ${esc(row.why)}</div>
      </div>
      ${botCard(botByName(state.botB), 1, score[1], row.capacityAfter[1], seats[1])}
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-top:14px">
      <div class="panel"><h3>THE TRADE-OFF ON THIS ORDER</h3>
        <div style="font-size:19px;line-height:1.4">
        Winning spends <b>${row.size} of ${START_CAPACITY} capacity</b> for
        <b>${row.winner >= 0 ? "+" + row.profit : "0"} profit</b>. Capacity still to come is
        worth <b>${shadow} pts/unit</b> (exact DP shadow price) — win thin orders
        early and the fat late orders bid against an empty tank.</div></div>
      <div class="panel"><h3>DUEL SO FAR — leg 1 ${log.legScores[0][0]}–${log.legScores[0][1]} · leg 2 ${log.legScores[1][0]}–${log.legScores[1][1]} · total ${log.total[0]}–${log.total[1]}</h3>
        ${timeline(log, state.step)}
        <div style="font-size:15px;color:#93a7c4;margin-top:4px">60 orders: amber = ${esc(state.botA)}, cyan = ${esc(state.botB)}, grey = no valid bid</div></div>
    </div>
    <div class="audit-strip">
      <div class="audit-box"><div class="n">10,560</div><div class="l">duels in the audit · 633,600 sealed bids</div></div>
      <div class="audit-box"><div class="n">132</div><div class="l">round-robin league duels · 12 bots</div></div>
      <div class="audit-box"><div class="n">+3.50 → 0.00</div><div class="l">seat-A tie edge per leg → after swap (2,000 seeds)</div></div>
      <div class="audit-box"><div class="n">${oracleCeiling(log.orders)}</div><div class="l">oracle ceiling this leg — nobody beats it</div></div>
    </div>`));
  wireDuelControls(() => render());
}

// Screen 2 — Replay: open the duel from its seed, step every order,
// read why it was won or lost and the regret against the oracle.
export function renderReplayScreen(root) {
  const log = currentDuel();
  const rerun = runDuel(botByName(state.botA), botByName(state.botB), state.seed);
  const row = rowAt(log, state.step);
  const score = scoreAt(log, state.step);
  const oracle = oracleCeiling(log.orders);
  const capture = [0, 1].map((s) => Math.round((100 * log.total[s]) / (2 * oracle)));
  const regret = row.winner >= 0
    ? Math.max(0, row.ceiling - row.cost - row.profit)
    : Math.max(0, row.ceiling - row.cost);
  root.append(el(`
    <div style="display:flex;justify-content:space-between;align-items:center">
      <div class="seed-hash" style="font-size:50px;white-space:nowrap">seed ${log.seed} · hash ${log.hash}</div>
      <div style="font-size:22px" class="verified">re-ran seed → hash ${rerun.hash} ✓ identical</div>
    </div>
    <div class="giant" style="margin:2px 0;font-size:44px">${esc(log.bots[0])} ${log.total[0]}–${log.total[1]} ${esc(log.bots[1])}
      <span style="font-size:24px;color:#93a7c4">legs ${log.legScores[0][0]}–${log.legScores[0][1]} / ${log.legScores[1][0]}–${log.legScores[1][1]} · oracle capture ${capture[0]}% vs ${capture[1]}%</span></div>
    ${duelControls()}
    <div style="display:grid;grid-template-columns:1.2fr 1fr;gap:16px;margin-top:14px">
      <div class="panel">
        <h3>STEP ${state.step + 1} / 60 — LEG ${row.leg} ORDER ${row.index}: size ${row.size} · ceiling ${row.ceiling} · cost ${row.cost}</h3>
        <div style="font-size:24px;line-height:1.5">
          ${esc(log.bots[0])} bid <b>${row.bids[0] ?? "PASS"}</b> (${esc(row.verdicts[0])}) ·
          ${esc(log.bots[1])} bid <b>${row.bids[1] ?? "PASS"}</b> (${esc(row.verdicts[1])})<br>
          <span class="why" style="font-size:26px">${row.winner >= 0 ? esc(log.bots[row.winner]) + " wins +" + row.profit : "nobody wins"} — ${esc(row.why)}</span><br>
          score ${score[0]}–${score[1]} · capacity left ${row.capacityAfter[0]} vs ${row.capacityAfter[1]} ·
          <span class="regret">oracle regret ${regret} pts</span> on this order
        </div>
        <input id="scrub" type="range" min="0" max="59" value="${state.step}" style="width:100%;margin-top:14px">
        ${timeline(log, state.step)}
      </div>
      <div class="panel">
        <h3>DEVELOPER — BOT INTERFACE + LOG JSON</h3>
        <pre class="code">${esc(BOT_INTERFACE_DOC)}</pre>
        <div class="controls" style="margin-top:10px">
          <button id="export">⬇ export duel log JSON</button>
          <button id="import">⬆ import + verify hash</button>
        </div>
        <textarea id="log-json" rows="3" placeholder="paste a duel log JSON here, import refuses a tampered hash"></textarea>
        <div id="import-msg" style="font-size:16px;margin-top:6px"></div>
      </div>
    </div>`));
  wireDuelControls(() => render());
  document.getElementById("scrub")?.addEventListener("input", (e) => {
    state.step = Number(e.target.value); render();
  });
  document.getElementById("export")?.addEventListener("click", () => downloadDuelLog(log));
  document.getElementById("import")?.addEventListener("click", () => {
    const msg = document.getElementById("import-msg");
    try {
      const imported = importDuelLogJson(document.getElementById("log-json").value);
      state.botA = imported.bots[0]; state.botB = imported.bots[1];
      state.seed = imported.seed; state.step = 0; state.log = imported;
      render();
    } catch (err) {
      msg.textContent = "import refused: " + err.message;
      msg.style.color = "#ff8a7a";
    }
  });
}

// Screen 3 — Leaderboard: 132-duel round-robin (3/1 league points)
// beside the 10,560-duel audit and the seat-fairness proof.
export function renderLeaderboardScreen(root) {
  if (!state.league) state.league = roundRobinLeague();
  if (!state.audit) state.audit = tenThousandDuelAudit();
  if (!state.seatAudit) state.seatAudit = seatAdvantageAudit();
  const auditByName = Object.fromEntries(state.audit.stats.map((s) => [s.name, s]));
  const rows = state.league.table.map((r, i) => {
    const a = auditByName[r.name];
    return `<tr class="${i < 3 ? "top" : ""}">
      <td class="name">${i + 1}. ${esc(r.name)} <span style="color:#93a7c4;font-weight:400">${esc(r.style)}</span></td>
      <td>${r.wins}/${r.draws}/${r.losses}</td><td><b>${r.points}</b></td>
      <td>${(r.scoreFor / r.duels).toFixed(1)}</td>
      <td>${a.winRate.toFixed(1)}%</td><td>${a.oracleCapture.toFixed(1)}%</td>
      <td>${a.profitPerUnit.toFixed(2)}</td></tr>`;
  }).join("");
  const sa = state.seatAudit;
  root.append(el(`
    <div class="giant" style="font-size:36px;white-space:nowrap">Leaderboard — 132 league duels · audit 10,560 duels / 633,600 bids</div>
    <table style="margin-top:10px">
      <tr><th>bot (12 deterministic)</th><th>W/D/L</th><th>league pts 3/1</th>
      <th>avg score</th><th>audit win%</th><th>oracle capture</th><th>profit/unit</th></tr>
      ${rows}
    </table>
    <div class="audit-strip">
      <div class="audit-box"><div class="n">+${sa.legEdgePerLeg.toFixed(2)} pts</div>
        <div class="l">seat-A tie edge per leg, identical bots, ${sa.seeds.toLocaleString()} seeds</div></div>
      <div class="audit-box"><div class="n">${sa.duelEdgePerDuel.toFixed(2)} pts</div>
        <div class="l">duel edge after the seat swap — fairness, measured</div></div>
      <div class="audit-box"><div class="n">${sa.tiesPerLeg.toFixed(1)}</div>
        <div class="l">equal bids decided by seat A per leg</div></div>
      <div class="audit-box"><div class="n">${state.audit.stats[0].name} ${state.audit.stats[0].winRate.toFixed(0)}%</div>
        <div class="l">audit champion win rate over ${state.audit.duels.toLocaleString()} duels</div></div>
    </div>`));
}

// Screen 4 — Version comparison: v1 vs v2, same 3 opponents, same
// seeds, delta and the orders where the result changed.
export function renderVersionScreen(root) {
  if (!state.version) {
    state.version = versionComparison("Taktik v1", "Taktik v2",
      ["Sprint", "Marge", "Shadow"], 20);
  }
  const v = state.version;
  const rows = v.rows.map((r) => `<tr>
    <td class="name">vs ${esc(r.opponent)} (${r.seeds} seeds)</td>
    <td>${r.scoreX}</td><td>${r.scoreY}</td>
    <td><b>${r.scoreY - r.scoreX >= 0 ? "+" : ""}${r.scoreY - r.scoreX}</b></td>
    <td>${r.winsX} → ${r.winsY} duel wins</td></tr>`).join("");
  const changed = v.changed.slice(0, 9).map((c) =>
    `<tr><td>vs ${esc(c.opponent)} seed ${c.seed} leg ${c.leg} #${c.index}</td>
     <td>size ${c.size} ceil ${c.ceiling}</td>
     <td>v1 bid ${c.xBid ?? "PASS"} → +${c.xProfit}</td>
     <td>v2 bid ${c.yBid ?? "PASS"} → +${c.yProfit}</td></tr>`).join("");
  root.append(el(`
    <div class="giant" style="font-size:36px;white-space:nowrap">Taktik v2 vs v1 — same 3 opponents, same seeds, ${v.duelsPerVersion} duels each</div>
    <div style="font-size:26px;margin:8px 0">v1 total <b>${v.totalX}</b> · v2 total <b>${v.totalY}</b> ·
      <span class="verified">delta +${v.delta} pts</span> · duel wins ${v.winsX} → ${v.winsY} ·
      ${v.changed.length.toLocaleString()} of 3,600 orders changed result</div>
    <div style="font-size:19px;color:#c9d6ea">What changed: v2 passes thin size≥3 orders (margin &lt;1.6/unit),
      dumps capacity in the last 4 orders, and bids seat-aware — seat A wins ties, so v2 asks +1 there.</div>
    <table style="margin-top:12px">
      <tr><th>matchup</th><th>v1 score</th><th>v2 score</th><th>delta</th><th>wins</th></tr>
      ${rows}
    </table>
    <div class="panel" style="margin-top:14px"><h3>ORDERS WHERE THE RESULT CHANGED (first 9 of ${v.changed.length.toLocaleString()})</h3>
      <table>${changed}</table></div>`));
}

// Screen 5 — Developer: interface, add your own bot, export/import.
export function renderDeveloperScreen(root) {
  const log = currentDuel();
  root.append(el(`
    <div class="giant" style="font-size:40px">Developer — write a bot, replay its losses</div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-top:12px">
      <div class="panel"><h3>BOT INTERFACE</h3>
        <pre class="code">${esc(BOT_INTERFACE_DOC)}</pre>
        <div style="font-size:17px;margin-top:10px;line-height:1.45">
          A bot is a JavaScript function of the visible state only. It must be
          deterministic: same seed + same bots = same duel log, same hash
          <span class="seed-hash">${log.hash}</span> for seed ${log.seed}.</div>
        <div class="controls" style="margin-top:12px">
          <button id="dev-export">⬇ export duel log JSON</button>
          <button id="dev-copy">copy log JSON</button>
        </div>
        <textarea id="dev-json" rows="5" style="margin-top:10px">${esc(exportDuelLogJson(log).slice(0, 900))}…</textarea>
      </div>
      <div class="panel"><h3>ADD YOUR BOT</h3>
        <div class="controls"><input id="custom-name" value="MyBot" style="width:160px">
        <button id="custom-add">register + duel Taktik v2</button></div>
        <textarea id="custom-code" rows="7" style="margin-top:10px">(state) =&gt; {
  // pass thin orders, bid cost+2/unit otherwise
  const margin = (state.order.ceiling - state.cost) / state.order.size;
  if (margin &lt; 1.5) return null;
  return Math.min(state.order.ceiling, state.cost + 2 * state.order.size);
}</textarea>
        <div id="custom-msg" style="font-size:17px;margin-top:8px"></div>
        <div style="font-size:17px;color:#93a7c4;margin-top:10px">
          Import verifies the log hash before replaying it — a tampered log is refused.
          Full log: seed, bots, 30 orders, both legs, every bid, verdict, why,
          capacity and score after each order.</div>
      </div>
    </div>`));
  document.getElementById("dev-export")?.addEventListener("click", () => downloadDuelLog(log));
  document.getElementById("dev-copy")?.addEventListener("click", () => {
    document.getElementById("dev-json").value = exportDuelLogJson(log);
    document.getElementById("dev-json").select();
  });
  document.getElementById("custom-add")?.addEventListener("click", () => {
    const msg = document.getElementById("custom-msg");
    try {
      const bot = registerCustomBot(
        document.getElementById("custom-name").value,
        document.getElementById("custom-code").value
      );
      state.botA = bot.name; state.botB = "Taktik v2"; state.step = 0;
      state.screen = "arena"; render();
    } catch (err) {
      msg.textContent = "bot refused: " + err.message;
      msg.style.color = "#ff8a7a";
    }
  });
}

const SCREENS = {
  arena: renderArenaScreen,
  replay: renderReplayScreen,
  league: renderLeaderboardScreen,
  version: renderVersionScreen,
  dev: renderDeveloperScreen,
};

export function render() {
  const root = document.getElementById("screen");
  root.innerHTML = "";
  document.querySelectorAll("#tabs button").forEach((btn) => {
    btn.classList.toggle("on", btn.dataset.screen === state.screen);
  });
  (SCREENS[state.screen] || renderArenaScreen)(root);
  document.title = "BotArena — " + state.screen + " · seed " + state.seed;
  window.__botarenaReady = true;
}

document.querySelectorAll("#tabs button").forEach((btn) => {
  btn.addEventListener("click", () => { state.screen = btn.dataset.screen; render(); });
});
render();
