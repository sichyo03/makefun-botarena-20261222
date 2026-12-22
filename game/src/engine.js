/* BotArena engine — deterministic duel rules, shared by browser and Node tests. */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.BotArena = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const ORDERS = 30, CAPACITY = 24, COST_PER_UNIT = 3;

  function hashSeed(value) {
    const text = String(value);
    let h = 2166136261 >>> 0;
    for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function mulberry32(seed) {
    let a = hashSeed(seed);
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function generateOrders(seed) {
    const rnd = mulberry32('orders:' + seed);
    const orders = [];
    for (let i = 0; i < ORDERS; i++) {
      orders.push({ index: i, size: 1 + Math.floor(rnd() * 5), ceiling: 8 + Math.floor(rnd() * 21) });
    }
    return orders;
  }
  function fnv(text) {
    let h1 = 2166136261 >>> 0, h2 = 42424242 >>> 0;
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      h1 ^= c; h1 = Math.imul(h1, 16777619);
      h2 ^= c + i; h2 = Math.imul(h2, 16777651);
    }
    return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
  }
  const costOf = (order) => order.size * COST_PER_UNIT;
  const clampBid = (bid, order) => Math.max(costOf(order) + 1, Math.min(order.ceiling, Math.round(bid)));

  // Bot interface: function(state) -> integer bid | null (pass)
  // state = { order:{size,ceiling,index,total}, capacityLeft, score, history, seed, leg, seat }
  // A bot sees only its own remaining capacity (plus public history of past orders).
  function makeBots() {
    const bots = [
      { id: 'sprint', name: 'Sprint', tag: 'Volume: low bids on small/rich orders, preserves capacity', color: '#22d3ee',
        fn: (s) => {
          if (s.capacityLeft < s.order.size || s.order.ceiling <= costOf(s.order)) return null;
          const rich = s.order.ceiling / s.order.size >= 5;
          const endgame = s.order.index >= 24 && s.capacityLeft >= s.order.size * 2;
          return (s.order.size <= 3 || rich || endgame) ? Math.min(s.order.ceiling, costOf(s.order) + s.order.size + 1) : null;
        } },
      { id: 'marge', name: 'Marge v1', tag: 'Margin ≥2: bid cost+max(2,size), skips big poor orders', color: '#f59e0b',
        fn: (s) => {
          const bid = costOf(s.order) + Math.max(2, Math.ceil(1.25 * s.order.size));
          if (s.capacityLeft < s.order.size || s.order.ceiling < bid) return null;
          if (s.order.size >= 4 && s.order.ceiling / s.order.size < 4.5 && s.order.index < 24) return null;
          return bid;
        } },
      { id: 'marge2', name: 'Marge v2', tag: 'Margin ≥4: bid cost+max(4,2×size), skips big poor orders', color: '#fb7185',
        fn: (s) => {
          const bid = costOf(s.order) + Math.max(4, 2 * s.order.size);
          if (s.capacityLeft < s.order.size || s.order.ceiling < bid) return null;
          if (s.order.size >= 4 && s.order.ceiling / s.order.size < 4.5 && s.order.index < 24) return null;
          return bid;
        } },
      { id: 'taktik', name: 'Taktik', tag: 'Capacity-aware: margin grows as capacity gets scarce', color: '#a78bfa',
        fn: (s) => {
          if (s.capacityLeft < s.order.size || s.order.ceiling <= costOf(s.order)) return null;
          const left = s.order.total - s.order.index;
          const scarcity = s.capacityLeft / Math.max(1, left); // units per remaining order
          const rich = s.order.ceiling / s.order.size;          // points per unit on offer
          let perUnit = 1;
          if (scarcity < 0.55) perUnit = 3; else if (scarcity < 0.9) perUnit = 2;
          if (rich >= 6) perUnit = Math.max(1, perUnit - 1);    // rich order: fight harder
          if (s.order.size >= 4 && rich < 4.5 && s.order.index < 24) return null; // big + poor: save capacity
          const bid = costOf(s.order) + Math.max(1, perUnit * s.order.size);
          return bid <= s.order.ceiling ? bid : null;
        } },
      { id: 'zufall', name: 'Zufall-fix', tag: 'Seeded pseudo-random bid from seed + order index', color: '#34d399',
        fn: (s) => {
          if (s.capacityLeft < s.order.size || s.order.ceiling <= costOf(s.order)) return null;
          const rnd = mulberry32(s.seed + ':zufall:' + s.order.index + ':' + s.leg);
          if (rnd() < 0.1) return null;
          if (s.order.size >= 5 && s.order.ceiling / s.order.size < 4.5 && s.order.index < 24) return null;
          const bid = costOf(s.order) + s.order.size + Math.floor(rnd() * (s.order.size + 2));
          return bid <= s.order.ceiling ? bid : null;
        } },
      { id: 'sniper', name: 'Sniper', tag: 'Waits for rich orders (ceiling/unit ≥ 6), bids cost+2/unit', color: '#f472b6',
        fn: (s) => {
          if (s.capacityLeft < s.order.size) return null;
          if (s.order.ceiling / s.order.size < 6) return null;
          const bid = costOf(s.order) + 2 * s.order.size;
          return bid <= s.order.ceiling ? bid : null;
        } },
      { id: 'wall', name: 'Wall', tag: 'Passes unless profit/unit ≥ 2 and size ≤ 4; bids cost+2/unit', color: '#94a3b8',
        fn: (s) => {
          if (s.capacityLeft < s.order.size) return null;
          const endgame = s.order.index >= 26 && s.capacityLeft >= s.order.size * 2;
          if (s.order.size >= 5 && !endgame) return null;
          const bid = costOf(s.order) + (endgame ? 1 : 2 * s.order.size);
          return bid <= s.order.ceiling ? bid : null;
        } },
      { id: 'sprint2', name: 'Sprint v2', tag: 'Volume with margin 2 on big orders', color: '#38bdf8',
        fn: (s) => {
          if (s.capacityLeft < s.order.size || s.order.ceiling <= costOf(s.order)) return null;
          return clampBid(costOf(s.order) + (s.order.size >= 3 ? 2 : 1), s.order);
        } },
    ];
    return bots;
  }
  const BOTS = makeBots();
  const LEAGUE_IDS = ['sprint', 'marge', 'taktik', 'zufall', 'sniper', 'wall'];
  const botById = (id) => BOTS.find((b) => b.id === id) || BOTS[0];

  function judgeBid(bid, order, capacityLeft) {
    if (bid === null || bid === undefined) return { valid: false, reason: 'pass' };
    if (!Number.isInteger(bid)) return { valid: false, reason: 'not an integer bid' };
    if (order.size > capacityLeft) return { valid: false, reason: 'not enough capacity (' + capacityLeft + ' left, needs ' + order.size + ')' };
    if (bid <= costOf(order)) return { valid: false, reason: 'bid ' + bid + ' is not above cost ' + costOf(order) };
    if (bid > order.ceiling) return { valid: false, reason: 'bid ' + bid + ' exceeds ceiling ' + order.ceiling };
    return { valid: true, reason: 'valid' };
  }

  function playLeg(seed, orders, seatA, seatB, leg) {
    const cap = { A: CAPACITY, B: CAPACITY };
    const score = { A: 0, B: 0 };
    const history = [];
    const events = [];
    for (const order of orders) {
      const mkState = (seat) => ({
        order: { size: order.size, ceiling: order.ceiling, index: order.index, total: ORDERS },
        capacityLeft: cap[seat], score: score[seat], history: history.slice(),
        seed: String(seed), leg, seat,
      });
      const bidA = seatA.fn(mkState('A'));
      const bidB = seatB.fn(mkState('B'));
      const jA = judgeBid(bidA, order, cap.A);
      const jB = judgeBid(bidB, order, cap.B);
      let winnerSeat = null, tie = false;
      if (jA.valid && jB.valid) {
        if (bidA < bidB) winnerSeat = 'A';
        else if (bidB < bidA) winnerSeat = 'B';
        else { winnerSeat = 'A'; tie = true; } // fixed seat priority: Seat A wins ties
      } else if (jA.valid) winnerSeat = 'A';
      else if (jB.valid) winnerSeat = 'B';
      let profit = 0;
      if (winnerSeat) {
        const winBid = winnerSeat === 'A' ? bidA : bidB;
        profit = winBid - costOf(order);
        cap[winnerSeat] -= order.size;
        score[winnerSeat] += profit;
      }
      const ev = {
        leg, index: order.index, size: order.size, ceiling: order.ceiling, cost: costOf(order),
        seatA: seatA.id, seatB: seatB.id, bidA: bidA === undefined ? null : bidA, bidB: bidB === undefined ? null : bidB,
        validA: jA.valid, validB: jB.valid, reasonA: jA.reason, reasonB: jB.reason,
        winnerSeat, winner: winnerSeat === 'A' ? seatA.id : winnerSeat === 'B' ? seatB.id : null,
        tie, profit, capA: cap.A, capB: cap.B, scoreA: score.A, scoreB: score.B,
      };
      ev.explain = explain(ev, seatA, seatB);
      events.push(ev); history.push(ev);
    }
    return { leg, seatA: seatA.id, seatB: seatB.id, events, scoreA: score.A, scoreB: score.B, capA: cap.A, capB: cap.B };
  }

  function explain(ev, seatA, seatB) {
    const name = (seat) => (seat === 'A' ? seatA.name : seatB.name);
    if (!ev.winnerSeat) return 'No valid bid — order ' + (ev.index + 1) + ' goes to nobody. A: ' + ev.reasonA + '; B: ' + ev.reasonB + '.';
    const w = ev.winnerSeat, l = w === 'A' ? 'B' : 'A';
    const winBid = w === 'A' ? ev.bidA : ev.bidB;
    const loseBid = l === 'A' ? ev.bidA : ev.bidB;
    const loseValid = l === 'A' ? ev.validA : ev.validB;
    const loseReason = l === 'A' ? ev.reasonA : ev.reasonB;
    let why;
    if (ev.tie) why = 'both bid ' + winBid + ' — tie, fixed seat priority gives it to Seat A (' + name('A') + ')';
    else if (!loseValid) why = name(l) + ' had no valid bid (' + loseReason + ')';
    else why = name(w) + ' bid ' + winBid + ' under ' + name(l) + '’s ' + loseBid + ' — lowest valid bid wins';
    return name(w) + ' (Seat ' + w + ') wins order ' + (ev.index + 1) + ': ' + why +
      '. Pays ' + winBid + ', cost ' + ev.cost + ' (' + ev.size + '×3), profit +' + ev.profit +
      ', capacity −' + ev.size + '.';
  }

  function playDuel(seed, idX, idY) {
    const botX = botById(idX), botY = botById(idY);
    const orders = generateOrders(seed);
    const leg1 = playLeg(seed, orders, botX, botY, 1); // X in Seat A
    const leg2 = playLeg(seed, orders, botY, botX, 2); // seats swapped, same order sequence
    const totalX = leg1.scoreA + leg2.scoreB;
    const totalY = leg1.scoreB + leg2.scoreA;
    const log = {
      game: 'BotArena', version: 1, seed: String(seed), bots: [idX, idY],
      rules: { orders: ORDERS, capacity: CAPACITY, costPerUnit: COST_PER_UNIT, tie: 'Seat A' },
      orders, legs: [leg1, leg2], totals: { [idX]: totalX, [idY]: totalY },
      winner: totalX > totalY ? idX : totalY > totalX ? idY : null,
    };
    log.hash = fnv(JSON.stringify({ seed: log.seed, bots: log.bots, orders, legs: log.legs, totals: log.totals }));
    return log;
  }

  function leaderboard(seedsPerPair) {
    const rows = {};
    for (const id of LEAGUE_IDS) rows[id] = { id, name: botById(id).name, w: 0, d: 0, l: 0, pts: 0, score: 0, duels: 0 };
    for (let i = 0; i < LEAGUE_IDS.length; i++) for (let j = i + 1; j < LEAGUE_IDS.length; j++) {
      for (let s = 1; s <= seedsPerPair; s++) {
        const log = playDuel(s * 7919 + i * 131 + j, LEAGUE_IDS[i], LEAGUE_IDS[j]);
        const a = rows[LEAGUE_IDS[i]], b = rows[LEAGUE_IDS[j]];
        a.duels++; b.duels++;
        a.score += log.totals[LEAGUE_IDS[i]]; b.score += log.totals[LEAGUE_IDS[j]];
        if (log.winner === LEAGUE_IDS[i]) { a.w++; b.l++; a.pts += 3; }
        else if (log.winner === LEAGUE_IDS[j]) { b.w++; a.l++; b.pts += 3; }
        else { a.d++; b.d++; a.pts += 1; b.pts += 1; }
      }
    }
    return Object.values(rows)
      .map((r) => ({ ...r, avg: r.duels ? r.score / r.duels : 0 }))
      .sort((x, y) => y.pts - x.pts || y.avg - x.avg);
  }

  function compareVersions(idX, idY, opponentIds, seeds) {
    const per = opponentIds.map((opp) => {
      const row = { opp, x: { w: 0, d: 0, l: 0, score: 0 }, y: { w: 0, d: 0, l: 0, score: 0 }, changed: [] };
      for (const seed of seeds) {
        const lx = playDuel(seed, idX, opp);
        const ly = playDuel(seed, idY, opp);
        for (const [log, agg, me] of [[lx, row.x, idX], [ly, row.y, idY]]) {
          agg.score += log.totals[me];
          if (log.winner === me) agg.w++; else if (log.winner === null) agg.d++; else agg.l++;
        }
        // Orders whose outcome changed between the two versions (same seed, same opponent).
        for (let leg = 0; leg < 2; leg++) for (let k = 0; k < ORDERS; k++) {
          const ex = lx.legs[leg].events[k], ey = ly.legs[leg].events[k];
          const outX = ex.winner === idX ? 'won +' + ex.profit : ex.winner === opp ? 'lost' : 'nobody';
          const outY = ey.winner === idY ? 'won +' + ey.profit : ey.winner === opp ? 'lost' : 'nobody';
          if (outX !== outY) row.changed.push({ seed, opp, leg: leg + 1, index: k, size: ex.size, ceiling: ex.ceiling, outX, outY });
        }
      }
      return row;
    });
    return per;
  }

  return { ORDERS, CAPACITY, COST_PER_UNIT, BOTS, LEAGUE_IDS, botById, generateOrders, judgeBid,
           playDuel, leaderboard, compareVersions, fnv, costOf, mulberry32 };
});
