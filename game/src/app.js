/* BotArena UI — arena, replay, leaderboard, version comparison, developer tools. */
(function () {
  'use strict';
  const E = window.BotArena;
  const $ = (id) => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function fillBots(sel, value) {
    sel.innerHTML = E.BOTS.map((b) => '<option value="' + b.id + '">' + esc(b.name) + '</option>').join('');
    sel.value = value;
  }
  fillBots($('botA'), params.get('a') || 'sprint');
  fillBots($('botB'), params.get('b') || 'marge');
  fillBots($('rBotA'), params.get('a') || 'sprint');
  fillBots($('rBotB'), params.get('b') || 'marge');
  fillBots($('cBotX'), 'marge');
  fillBots($('cBotY'), 'marge2');
  if (params.get('seed')) { $('seed').value = params.get('seed'); $('rSeed').value = params.get('seed'); }

  // Tabs
  function showTab(name) {
    document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === name));
    document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('on', t.id === 'tab-' + name));
  }
  $('tabs').addEventListener('click', (ev) => { if (ev.target.dataset.tab) showTab(ev.target.dataset.tab); });

  // ---- Duel state: one precomputed deterministic log, stepped through ----
  let duel = null, step = 0, timer = null;
  const flat = () => duel.legs[0].events.concat(duel.legs[1].events);

  function totalsAt(n) {
    // Running totals per bot identity after n revealed events.
    const evs = flat(); let x = 0, y = 0;
    for (let i = 0; i < n; i++) {
      const ev = evs[i];
      if (ev.winner === duel.bots[0]) x += ev.profit;
      else if (ev.winner === duel.bots[1]) y += ev.profit;
    }
    return { x, y };
  }
  function pips(left, color) {
    let h = '<div class="pips" style="color:' + color + '">';
    for (let i = 0; i < E.CAPACITY; i++) h += '<span class="pip' + (i < left ? ' full' : '') + '"></span>';
    return h + '</div>';
  }
  function botCard(el, botId, seat, score, capLeft, bid, valid, reason, isWinner) {
    const bot = E.botById(botId);
    el.className = 'botcard card' + (isWinner ? ' win' : '');
    el.innerHTML =
      '<div class="seat">Seat ' + seat + (seat === 'A' ? ' · wins ties' : '') + '</div>' +
      '<div class="bname" style="color:' + bot.color + '">' + esc(bot.name) + '</div>' +
      '<div class="tag">' + esc(bot.tag) + '</div>' +
      '<div class="bigscore">' + score + '</div><div class="caplabel">points this leg</div>' +
      '<div class="bidbox"><div class="blabel">hidden bid revealed</div>' +
      '<div class="bval" style="color:' + bot.color + '">' + (bid === null ? 'PASS' : bid) + '</div>' +
      '<div class="bnote">' + (isWinner ? '★ wins this order' : valid ? 'valid bid' : esc(reason)) + '</div></div>' +
      pips(capLeft, bot.color) +
      '<div class="caplabel">capacity left: ' + capLeft + ' / ' + E.CAPACITY + ' units</div>';
  }

  function renderArena() {
    const evs = flat();
    const cur = step > 0 ? evs[step - 1] : null;
    const next = step < evs.length ? evs[step] : null;
    const focus = cur || next;
    const leg = focus ? focus.leg : 2;
    $('legBadge').textContent = step >= evs.length
      ? 'Duel finished — ' + (duel.winner ? E.botById(duel.winner).name + ' wins ' : 'draw ') +
        duel.totals[duel.bots[0]] + ' : ' + duel.totals[duel.bots[1]]
      : 'Leg ' + leg + ' of 2' + (leg === 2 ? ' (seats swapped)' : '') + ' · order ' + ((focus ? focus.index : 0) + 1) + ' / 30 · step ' + step + ' / 60';

    if (focus) {
      const seatABot = focus.seatA, seatBBot = focus.seatB;
      // Left card = bot X identity, right = bot Y; seat label follows the leg.
      const xIsA = seatABot === duel.bots[0];
      const ev = cur && cur.leg === leg ? cur : null;
      const capX = ev ? (xIsA ? ev.capA : ev.capB) : E.CAPACITY;
      const capY = ev ? (xIsA ? ev.capB : ev.capA) : E.CAPACITY;
      const scX = ev ? (xIsA ? ev.scoreA : ev.scoreB) : 0;
      const scY = ev ? (xIsA ? ev.scoreB : ev.scoreA) : 0;
      botCard($('cardX'), duel.bots[0], xIsA ? 'A' : 'B', scX, capX,
        ev ? (xIsA ? ev.bidA : ev.bidB) : null, ev ? (xIsA ? ev.validA : ev.validB) : false,
        ev ? (xIsA ? ev.reasonA : ev.reasonB) : 'waiting…', !!ev && ev.winner === duel.bots[0]);
      botCard($('cardY'), duel.bots[1], xIsA ? 'B' : 'A', scY, capY,
        ev ? (xIsA ? ev.bidB : ev.bidA) : null, ev ? (xIsA ? ev.validB : ev.validA) : false,
        ev ? (xIsA ? ev.reasonB : ev.reasonA) : 'waiting…', !!ev && ev.winner === duel.bots[1]);

      $('orderCard').innerHTML =
        '<h2>Order ' + (focus.index + 1) + ' / 30 · Leg ' + leg + '</h2>' +
        '<div class="ordernums">' +
        '<div><div class="n">' + focus.size + '</div><div class="l">size (units)</div></div>' +
        '<div><div class="n" style="color:#fde68a">' + focus.ceiling + '</div><div class="l">ceiling (max bid)</div></div>' +
        '<div><div class="n" style="color:#fb7185">' + focus.cost + '</div><div class="l">cost floor ' + focus.size + '×3</div></div></div>' +
        '<div class="versus">' + (ev
          ? (ev.winner ? '★ ' + esc(E.botById(ev.winner).name) + ' takes it · profit +' + ev.profit + (ev.tie ? ' · TIE → Seat A' : '')
                       : 'No valid bid — nobody takes it')
          : 'Bids hidden… press Step') + '</div>' +
        '<p class="explain">' + (ev ? esc(ev.explain)
          : 'Valid bid: above cost ' + focus.cost + ', at or below ceiling ' + focus.ceiling + ', capacity ≥ ' + focus.size + '. Lowest valid bid wins; tie goes to Seat A.') + '</p>';
    }

    const t = totalsAt(step);
    const sum = Math.max(1, t.x + t.y);
    $('tugX').textContent = E.botById(duel.bots[0]).name + '  ' + t.x;
    $('tugY').textContent = t.y + '  ' + E.botById(duel.bots[1]).name;
    $('tugMid').textContent = 'TOTAL (both legs)';
    $('tugBarX').style.width = (100 * t.x / sum) + '%';
    $('tugBarY').style.width = (100 * t.y / sum) + '%';

    // Order queue strip: current leg's 30 orders.
    const legEvs = duel.legs[leg - 1].events;
    $('queue').innerHTML = legEvs.map((ev, i) => {
      const revealed = (leg - 1) * 30 + i < step;
      const cls = !revealed ? '' : ev.winner === duel.bots[0] ? ' doneX' : ev.winner === duel.bots[1] ? ' doneY' : ' doneN';
      const curCls = focus && i === focus.index && leg === focus.leg ? ' cur' : '';
      return '<span class="q' + cls + curCls + '" title="Order ' + (i + 1) + ': size ' + ev.size + ', ceiling ' + ev.ceiling + '">' + ev.size + '</span>';
    }).join('');

    $('hashCard').innerHTML =
      '<span><span class="hl">Seed</span><br><span class="hv">' + esc(duel.seed) + '</span></span>' +
      '<span><span class="hl">Duel log hash (FNV-1a)</span><br><span class="hv">#' + duel.hash + '</span></span>' +
      '<span class="muted">Same seed + same bots ⇒ same orders, same bids, same hash.<br>Replay it any time in the Replay tab.</span>';
    renderReplay();
  }

  function newDuel() {
    stopPlay();
    duel = E.playDuel($('seed').value.trim() || '42', $('botA').value, $('botB').value);
    step = 0; renderArena();
  }
  function stopPlay() { if (timer) { clearInterval(timer); timer = null; $('play').textContent = '▶ Play'; } }
  $('newDuel').onclick = newDuel;
  $('fwd').onclick = () => { step = Math.min(60, step + 1); renderArena(); };
  $('back').onclick = () => { step = Math.max(0, step - 1); renderArena(); };
  $('end').onclick = () => { step = 60; renderArena(); };
  $('play').onclick = () => {
    if (timer) { stopPlay(); return; }
    if (step >= 60) step = 0;
    $('play').textContent = '⏸ Pause';
    timer = setInterval(() => { step++; renderArena(); if (step >= 60) stopPlay(); }, 650);
  };

  // ---- Replay (shares the same deterministic log) ----
  let rStep = 0;
  function renderReplay() {
    if (!duel) return;
    const evs = flat();
    rStep = Math.max(0, Math.min(60, rStep));
    const cur = rStep > 0 ? evs[rStep - 1] : null;
    $('rPos').textContent = 'Step ' + rStep + ' / 60' + (cur ? ' · Leg ' + cur.leg + ' order ' + (cur.index + 1) : '');
    $('rHash').innerHTML =
      '<span class="hl">Seed</span> <span class="hv">' + esc(duel.seed) + '</span> &nbsp; ' +
      '<span class="hl">Log hash</span> <span class="hv">#' + duel.hash + '</span>' +
      '<div class="muted">' + esc(E.botById(duel.bots[0]).name) + ' vs ' + esc(E.botById(duel.bots[1]).name) +
      ' · final ' + duel.totals[duel.bots[0]] + ' : ' + duel.totals[duel.bots[1]] +
      ' · ' + (duel.winner ? esc(E.botById(duel.winner).name) + ' wins' : 'draw') + '</div>';
    $('rExplain').innerHTML = cur
      ? '<b>Why:</b> ' + esc(cur.explain) + '<br><span class="muted">Bids — Seat A (' +
        esc(E.botById(cur.seatA).name) + '): ' + (cur.bidA === null ? 'pass' : cur.bidA) + ' (' + esc(cur.reasonA) + ') · Seat B (' +
        esc(E.botById(cur.seatB).name) + '): ' + (cur.bidB === null ? 'pass' : cur.bidB) + ' (' + esc(cur.reasonB) + ')' +
        ' · ceiling ' + cur.ceiling + ' · cost ' + cur.cost + ' · capacity after: A ' + cur.capA + ', B ' + cur.capB +
        ' · leg score A ' + cur.scoreA + ' : B ' + cur.scoreB + '</span>'
      : 'Press Step to walk the finished duel order by order. Every outcome is explained: invalid bids, passes, capacity, and tie priority.';
    $('rLog').innerHTML = evs.map((ev, i) =>
      '<button data-i="' + (i + 1) + '" class="' + (i + 1 === rStep ? 'cur' : '') + '">L' + ev.leg + ' #' + (ev.index + 1) +
      ' · ' + (ev.winner ? esc(E.botById(ev.winner).name) + ' +' + ev.profit : 'nobody') + '</button>').join('');
  }
  $('rLog').addEventListener('click', (ev) => { if (ev.target.dataset.i) { rStep = +ev.target.dataset.i; renderReplay(); } });
  $('rFwd').onclick = () => { rStep = Math.min(60, rStep + 1); renderReplay(); };
  $('rBack').onclick = () => { rStep = Math.max(0, rStep - 1); renderReplay(); };
  $('rEnd').onclick = () => { rStep = 60; renderReplay(); };
  $('rLoad').onclick = () => {
    $('botA').value = $('rBotA').value; $('botB').value = $('rBotB').value; $('seed').value = $('rSeed').value;
    newDuel(); rStep = 0; renderReplay();
  };

  // ---- Leaderboard ----
  function renderLeaderboard() {
    const rows = E.leaderboard(20);
    const maxPts = Math.max(1, rows[0].pts);
    $('lbMeta').textContent = '6 bots · 15 pairs · 20 seeds/pair · ' + rows[0].duels + ' duels per bot · deterministic seeds';
    $('lbTable').innerHTML = '<table><tr><th># Bot</th><th>W</th><th>D</th><th>L</th><th>League pts</th><th></th><th>Avg score</th></tr>' +
      rows.map((r, i) => '<tr class="' + (i === 0 ? 'top' : '') + '"><td>' + (i + 1) + '. <span style="color:' +
        E.botById(r.id).color + '">●</span> ' + esc(r.name) + '</td><td>' + r.w + '</td><td>' + r.d + '</td><td>' + r.l +
        '</td><td><b>' + r.pts + '</b></td><td style="width:34%"><div class="bar" style="width:' + Math.round(100 * r.pts / maxPts) +
        '%"></div></td><td>' + r.avg.toFixed(1) + '</td></tr>').join('') + '</table>';
  }

  // ---- Version comparison ----
  function renderCompare() {
    const idX = $('cBotX').value, idY = $('cBotY').value;
    const opponents = ['sprint', 'taktik', 'sniper'].filter((o) => o !== idX && o !== idY);
    while (opponents.length < 3) opponents.push(['wall', 'zufall', 'marge'].find((o) => o !== idX && o !== idY && !opponents.includes(o)));
    const seeds = [3, 7, 11, 19, 23, 31, 42, 57, 71, 88, 101, 2026];
    const per = E.compareVersions(idX, idY, opponents, seeds);
    $('cMeta').textContent = seeds.length + ' seeds × 3 opponents, identical for both versions';
    const fmt = (a) => a.w + 'W ' + a.d + 'D ' + a.l + 'L · ' + a.score + ' pts';
    let tx = 0, ty = 0;
    let html = '<h2>' + esc(E.botById(idX).name) + ' <span class="muted">vs</span> ' + esc(E.botById(idY).name) + '</h2>' +
      '<table><tr><th>Opponent</th><th>' + esc(E.botById(idX).name) + '</th><th>' + esc(E.botById(idY).name) + '</th><th>Score diff (Y−X)</th><th>Orders changed</th></tr>';
    for (const row of per) {
      tx += row.x.score; ty += row.y.score;
      const diff = row.y.score - row.x.score;
      html += '<tr><td>' + esc(E.botById(row.opp).name) + '</td><td>' + fmt(row.x) + '</td><td>' + fmt(row.y) +
        '</td><td class="' + (diff >= 0 ? 'diffpos' : 'diffneg') + '">' + (diff >= 0 ? '+' : '') + diff +
        '</td><td>' + row.changed.length + '</td></tr>';
    }
    const tot = ty - tx;
    html += '<tr class="top"><td>Total</td><td>' + tx + ' pts</td><td>' + ty + ' pts</td><td class="' +
      (tot >= 0 ? 'diffpos' : 'diffneg') + '">' + (tot >= 0 ? '+' : '') + tot + '</td><td>' +
      per.reduce((n, r) => n + r.changed.length, 0) + '</td></tr></table>' +
      '<p class="muted">Verdict: ' + (tot === 0 ? 'identical total — the parameter change is neutral on these seeds.'
        : esc(E.botById(tot > 0 ? idY : idX).name) + ' scores ' + Math.abs(tot) + ' more points on identical seeds and opponents.') + '</p>';
    $('cTable').innerHTML = html;
    const changed = per.flatMap((r) => r.changed).slice(0, 10);
    $('cChanged').innerHTML = changed.length
      ? '<ul class="changed">' + changed.map((c) => '<li>seed ' + c.seed + ' vs ' + esc(E.botById(c.opp).name) +
          ' · leg ' + c.leg + ' order ' + (c.index + 1) + ' (size ' + c.size + ', ceiling ' + c.ceiling + '): ' +
          esc(E.botById(idX).name) + ' <b>' + c.outX + '</b> → ' + esc(E.botById(idY).name) + ' <b>' + c.outY + '</b></li>').join('') + '</ul>'
      : '<p class="muted">No order outcome changed between these versions on these seeds.</p>';
  }
  $('cRun').onclick = renderCompare;

  // ---- Developer: export / import / self-test ----
  $('exportBtn').onclick = () => { $('logJson').value = JSON.stringify(duel, null, 1); $('importMsg').textContent = 'Exported duel seed ' + duel.seed + ' · hash #' + duel.hash; };
  $('downloadBtn').onclick = () => {
    if (!$('logJson').value) $('exportBtn').onclick();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([$('logJson').value], { type: 'application/json' }));
    a.download = 'botarena-seed-' + duel.seed + '.json'; a.click(); URL.revokeObjectURL(a.href);
  };
  $('importBtn').onclick = () => {
    try {
      const log = JSON.parse($('logJson').value);
      const replayed = E.playDuel(log.seed, log.bots[0], log.bots[1]);
      const ok = replayed.hash === log.hash;
      $('importMsg').textContent = ok
        ? '✓ Import verified: replaying seed ' + log.seed + ' reproduces hash #' + log.hash + ' exactly.'
        : '✗ Hash mismatch: log says #' + log.hash + ', replay gives #' + replayed.hash + ' — log was altered or bots changed.';
      if (ok) { $('seed').value = log.seed; $('botA').value = log.bots[0]; $('botB').value = log.bots[1]; newDuel(); step = 60; renderArena(); }
    } catch (err) { $('importMsg').textContent = '✗ Not a valid duel log JSON: ' + err.message; }
  };
  (function selfTest() {
    const a = E.playDuel('42', 'sprint', 'marge');
    const b = E.playDuel('42', 'sprint', 'marge');
    $('selfTest').textContent = 'Determinism self-test: seed 42 run twice → #' + a.hash + ' vs #' + b.hash +
      (a.hash === b.hash ? ' ✓ MATCH' : ' ✗ MISMATCH');
  })();

  // ---- Boot + screenshot states (?shot=arena|replay|leaderboard|compare&seed=42&step=N) ----
  newDuel();
  renderLeaderboard();
  renderCompare();
  const shot = params.get('shot');
  const wantStep = Math.max(0, Math.min(60, parseInt(params.get('step') || '0', 10) || 0));
  if (shot === 'replay') { showTab('replay'); rStep = wantStep || 23; renderReplay(); }
  else if (shot === 'leaderboard') showTab('leaderboard');
  else if (shot === 'compare') showTab('compare');
  else { showTab('arena'); step = wantStep; renderArena(); }
})();
