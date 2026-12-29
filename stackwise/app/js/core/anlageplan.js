/* „Mein Plan“: Töpfe mit Raten über die Zeit, Aufgaben und Notizen – Rechenlogik ohne DOM, Beträge in EUR.
   Gespeichert unter "anlageplan": { budget, pots, tasks, notes }
   budget = [{id, from, to, amount}] wie die Raten: was im Monat zur Verfügung steht, freiwillig
   pot  = { id, name, isin, item (Posten im Gesamtvermögen), use, loan (Kredit bei use 'kredit'), goal, note, rates: [{id, from: 'YYYY-MM', to: 'YYYY-MM'|null, amount}],
            hand: {'YYYY-MM': eingezahlt laut eigener Angabe}, seen: {'YYYY-MM': mit der Bank verglichener Betrag der Sparplan-Käufe} }
   use  = 'anlegen' langfristig, 'ruecklage' Notgroschen, 'ausgabe' wird später ausgegeben, 'kredit' bezahlt die Sondertilgungen eines Kredits
   task = { id, text, due: 'YYYY-MM'|null, yearly, until, done (zuletzt erledigte Fälligkeit, ohne Termin 'x'), note }
   Bestand, Sparplan und Sondertilgung stehen nur im Gesamtvermögen. Der Plan liest sie dort, damit nichts doppelt eingetragen ist oder doppelt zählt. */
(function (root) {
  var BN = root.BN = root.BN || {};
  var USES = { anlegen: "Langfristig anlegen", ruecklage: "Notgroschen", ausgabe: "Für später ausgeben", kredit: "Sondertilgung" };
  var YM = /^\d{4}-\d{2}$/, NEVER = "9999-12";
  function V() { return BN.vermoegen; }
  function ym(d) { return d.toISOString().slice(0, 7); }
  function list(x) { return (Array.isArray(x) ? x : []).filter(function (y) { return y && typeof y === "object" && y.id; }); }
  function clean(d) {
    d = d && typeof d === "object" ? JSON.parse(JSON.stringify(d)) : {};
    d.budget = list(d.budget); d.pots = list(d.pots); d.tasks = list(d.tasks); d.notes = list(d.notes);
    d.pots.forEach(function (p) { p.rates = list(p.rates); ["hand", "seen"].forEach(function (k) { if (!p[k] || typeof p[k] !== "object" || Array.isArray(p[k])) p[k] = {}; }); if (!USES[p.use]) p.use = "anlegen"; });
    return d;
  }
  function data() { return clean(BN.store ? BN.store.get("anlageplan", null) : null); }
  function empty(D) { return !D.budget.length && !D.pots.length && !D.tasks.length && !D.notes.length; }

  // Gültige Zeiträume der Reihe nach; überschneiden sich zwei, gilt der später begonnene
  function rates(p) { return p.rates.filter(function (r) { return YM.test(r.from || "") && (!r.to || r.to >= r.from); }).sort(function (a, b) { return a.from < b.from ? -1 : a.from > b.from ? 1 : 0; }); }
  function rate(p, m) { return rates(p).reduce(function (a, r) { return r.from <= m && (!r.to || m <= r.to) ? Math.max(0, +r.amount || 0) : a; }, 0); }
  function first(p) { var r = rates(p)[0]; return r ? r.from : null; }
  function budget(D, m) { return rate({ rates: D.budget }, m); }   // 0 = keins eingetragen
  function total(D, m) { return D.pots.reduce(function (a, p) { return a + rate(p, m); }, 0); }
  // Monate, ab denen eine andere Rate gilt
  function cuts(pots) {
    var s = {};
    pots.forEach(function (p) { rates(p).forEach(function (r) { s[r.from] = 1; if (r.to) s[V().monthAdd(r.to, 1)] = 1; }); });
    return Object.keys(s).sort();
  }
  /* Abschnitte mit gleichbleibender Aufteilung, von heute an: [{from, to|null, rows: [{pot, amount}], total, budget}]. Beginnt der Plan erst später, fehlt die Zeit davor. */
  function periods(D, today) {
    var now = ym(today || new Date()), cs = cuts(D.pots.concat([{ rates: D.budget }])), out = [];
    [now].concat(cs.filter(function (m) { return m > now; })).forEach(function (m, i, all) {
      var rows = D.pots.map(function (p) { return { pot: p, amount: rate(p, m) }; }), b = budget(D, m), key = JSON.stringify([b].concat(rows.map(function (r) { return r.amount; })));
      var to = all[i + 1] ? V().monthAdd(all[i + 1], -1) : null, last = out[out.length - 1];
      if (last && last.key === key) { last.to = to; return; }
      out.push({ from: m, to: to, rows: rows, total: rows.reduce(function (a, r) { return a + r.amount; }, 0), budget: b, key: key });
    });
    while (out.length && !(out[0].total > 0)) out.shift();
    return out;
  }

  // Posten im Gesamtvermögen: gewählt oder über die ISIN gefunden
  function item(p, items) {
    var it = p.item ? items.find(function (x) { return x.id === p.item; }) : null, isin = String(p.isin || "").trim().toUpperCase();
    return it || (isin && !p.item ? items.find(function (x) { return x.type === "etf" && x.isin === isin; }) : null) || null;
  }
  // Kredit eines Topfes „Sondertilgung“; gibt es nur einen, gilt der
  function loan(p, items) {
    if (p.use !== "kredit") return null;
    var ks = items.filter(function (x) { return x.type === "kredit"; });
    return ks.find(function (x) { return x.id === p.loan; }) || (!p.loan && ks.length === 1 ? ks[0] : null);
  }
  function potOf(D, items, it) { return D.pots.find(function (p) { return item(p, items) === it; }) || null; }

  /* Töpfe „Für später ausgeben“ als Rücklage fürs Haus, wenn der Haushaltsplan einen Verkauf rechnet: { have, rate (in zwölf Monaten), names }, null ohne solche Töpfe.
     Töpfe für Sondertilgungen fehlen: Die Sondertilgung steht beim Kredit und fällt mit ihm weg. */
  function spendPots(D, items, today, fx) {
    var ps = D.pots.filter(function (p) { return p.use === "ausgabe"; }); if (!ps.length) return null;
    var m = V().monthAdd(ym(today), 12);
    return { names: ps.map(function (p) { return p.name || "Topf"; }), have: ps.reduce(function (a, p) { return a + (status(p, items, today, fx).have || 0); }, 0), rate: ps.reduce(function (a, p) { return a + rate(p, m); }, 0) };
  }

  function planRuns(it, m) { var q = it && it.type === "etf" ? it.plan : null; return !!q && !!q.start && m >= q.start && (!q.end || m <= q.end); }
  // Die Rate dieses Monats fehlt noch im Bestand, wenn der Sparplan sie erst in den nächsten Tagen kauft. Sonst gilt sie als enthalten
  function openNow(it, today) {
    var now = ym(today), q = it && it.plan;
    return planRuns(it, now) && (q.last || "") < now && Math.max(1, Math.min(28, +q.day || 1)) > today.getUTCDate();
  }
  // Rate eines Postens im Monat m: ab Beginn des Topfes dessen Rate, davor der Sparplan
  function itemRate(p, it, m) { var f = p && first(p); return f && m >= f ? rate(p, m) : planRuns(it, m) ? V().planRate(it.plan, m) : 0; }

  // Nächste noch nicht bezahlte Sondertilgung → {date, amount} oder null
  function nextExtra(l, today) {
    var t = today.toISOString().slice(0, 10), best = null;
    (l.extras || []).forEach(function (x) {
      if (!(+x.amount > 0) || (x.date || "").length !== 10) return;
      var d = x.date; if (x.yearly) while (d < t) d = (+d.slice(0, 4) + 1) + d.slice(4);
      if (d < t || (d !== x.date && x.until && d.slice(0, 7) > x.until)) return;
      if (!best || d < best.date) best = { date: d, amount: +x.amount }; else if (d === best.date) best.amount += +x.amount;
    });
    return best;
  }
  /* Stand eines Topfes: {it, have, loan, due, coming, missing, goal, reach}
     due = nächste Sondertilgung; coming = Raten bis zu ihrem Monat einschließlich; missing = was dann ohne Erträge fehlt
     reach = Monat, in dem das Ziel nur mit den Raten erreicht ist, null = gar nicht */
  function status(p, items, today, fx) {
    var it = item(p, items), v = it ? V().value(it, today, fx) : null, have = v == null ? null : isFinite(v) ? v : +it.value || 0, now = ym(today);
    var out = { it: it, have: have, loan: loan(p, items), due: null, coming: 0, missing: 0, goal: +p.goal || 0, reach: null }, m, sum;
    var start = openNow(it, today) ? now : V().monthAdd(now, 1);
    if (out.loan && (out.due = nextExtra(out.loan, today))) {
      for (m = start; m <= out.due.date.slice(0, 7); m = V().monthAdd(m, 1)) out.coming += itemRate(p, it, m);
      out.missing = Math.max(0, out.due.amount - (have || 0) - out.coming);
    }
    if (out.goal > 0) {
      sum = have || 0; if (sum >= out.goal) out.reach = now;
      for (m = start; !out.reach && m <= V().monthAdd(now, 600); m = V().monthAdd(m, 1)) { sum += itemRate(p, it, m); if (sum >= out.goal - 0.005) out.reach = m; }
    }
    return out;
  }

  /* Sparplan für den verknüpften ETF, mit den Raten des Topfes als steps. Ein laufender Sparplan behält Kennung, Kauftag und alles vor dem Beginn des Topfes.
     Ohne bisherigen Sparplan beginnt er frühestens in diesem Monat, damit nichts rückwirkend gebucht wird. null = keine Rate */
  function savingsPlan(p, old, today, id) {
    var f = first(p); if (!f) return null;
    var now = ym(today), begin = old ? old.start : f > now ? f : now, seq = [], open = rates(p).some(function (r) { return !r.to; });
    var end = open ? null : rates(p).reduce(function (a, r) { return r.to > a ? r.to : a; }, ""); if (end && end < begin) return null;
    var at = function (m) { return m >= f ? rate(p, m) : old && planRuns({ type: "etf", plan: old }, m) ? V().planRate(old, m) : 0; };
    var ms = [begin].concat(cuts([p]), old ? (old.steps || []).map(function (s) { return s.from; }) : [], old && old.end ? [V().monthAdd(old.end, 1)] : []);
    ms.filter(function (m, i) { return m >= begin && (!end || m <= end) && ms.indexOf(m) === i; }).sort().forEach(function (m) { var a = at(m); if (!seq.length || seq[seq.length - 1].amount !== a) seq.push({ from: m, amount: a }); });
    if (!old) while (seq.length && !(seq[0].amount > 0)) seq.shift();
    if (!seq.length) return null;
    return Object.assign({ id: id, day: 1, last: null }, old, { amount: seq[0].amount, start: old ? old.start : seq[0].from, end: end, steps: seq.slice(1) });
  }
  // Bucht der Sparplan im Gesamtvermögen ab heute dasselbe wie der Topf?
  function inSync(p, it, today) {
    var want = savingsPlan(p, it.plan, today, ""), q = it.plan; if (!want) return true; if (!q) return false;
    var now = ym(today), ms = [now].concat(cuts([p]), (q.steps || []).map(function (s) { return s.from; }), q.start, q.end ? V().monthAdd(q.end, 1) : now);
    return ms.every(function (m) { return m < now || Math.abs((planRuns(it, m) ? V().planRate(q, m) : 0) - (planRuns({ type: "etf", plan: want }, m) ? V().planRate(want, m) : 0)) < 0.005; });
  }

  /* Abgleich: was in einem Monat wirklich in die Töpfe ging. Gezählt werden nur Einzahlungen, also Käufe und Überweisungen, keine Kursgewinne,
     Zinsen oder Verkäufe. Reicht die Datenlage nicht, bleibt have leer (null), statt 0 anzunehmen. */
  function reviewMonths(D, today) {   // vom ersten Monat mit einem Betrag bis heute
    var now = ym(today), from = NEVER, out = [];
    D.pots.forEach(function (p) { rates(p).forEach(function (r) { if (+r.amount > 0 && r.from < from) from = r.from; }); });
    for (var m = from; m <= now; m = V().monthAdd(m, 1)) out.push(m);
    return out;
  }
  function planned(D) { var a = D.pots.map(function (p) { var r = rates(p).find(function (x) { return +x.amount > 0; }); return r ? r.from : NEVER; }).sort()[0]; return a && a !== NEVER ? a : null; }
  // Monat einer Buchung. Sparplan-Käufe zählen für den Monat, für den sie fällig waren, auch wenn der Handelstag schon im nächsten liegt
  function txMonth(t) { var m = t.plan ? String(t.id).slice(-7) : ""; return YM.test(m) ? m : String(t.date || "").slice(0, 7); }
  /* Einzahlungen auf ein Konto aus zwei Ständen, die den Monat einschließen: {from, to, amount, months}. Zinsen sind abgezogen.
     Wann genau dazwischen überwiesen wurde, ist unbekannt. sure = die Summe passt zu den Raten der vollen Monate dazwischen, sonst muss der Mensch entscheiden */
  function moved(p, it, m, today) {
    var s = V().stands(it, today), end = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).toISOString().slice(0, 10);
    var a = s.filter(function (x) { return x.date < m + "-01"; }).pop(), b = s.find(function (x) { return x.date >= end; });
    if (!a || !b) return null;
    var amount = b.value - V().savings(Object.assign({ type: "konto" }, a), new Date(b.date + "T00:00:00Z")).now, sum = 0, n = 0;
    var last = V().monthAdd(b.date.slice(0, 7), new Date(Date.parse(b.date) + 864e5).toISOString().slice(8, 10) === "01" ? 0 : -1);
    for (var k = V().monthAdd(a.date.slice(0, 7), 1); k <= last; k = V().monthAdd(k, 1)) { sum += rate(p, k); n++; }
    return { from: a.date, to: b.date, amount: Math.round(amount * 100) / 100, months: n, sure: Math.abs(amount - sum) <= Math.max(1, sum * 0.005, a.value * (+a.rate || 0) / 1200) };
  }
  /* → { m, running (läuft noch), rows: [{pot, it, plan, have|null, src, why, auto, seen, sold, move}], plan, have, known (Plan der Töpfe mit Angabe), missing (Töpfe ohne Angabe), check (Sparplan-Käufe ungeprüft), extras }
     src: 'hand' | 'buchung' | 'konto'; auto = Anteil, den der Sparplan selbst eingetragen hat; why: 'link' | 'geteilt' | 'offen' (Kauf noch nicht eingetragen) | 'buchung' | 'stand' */
  function review(D, items, m, today) {
    var out = { m: m, running: m >= ym(today), rows: [], plan: 0, have: 0, known: 0, missing: 0, check: 0, extras: [] }, loans = [];
    D.pots.forEach(function (p) {
      var f = first(p); if (!f || m < f) return;
      var it = item(p, items), r = { pot: p, it: it, plan: rate(p, m), have: null, src: null, why: null, auto: 0, seen: false, sold: 0, move: null };
      var shared = it && D.pots.some(function (q) { return q !== p && item(q, items) === it; });
      if (!it) r.why = "link";
      else if (shared) r.why = "geteilt";
      else if (it.type === "etf") {
        var tx = (it.txs || []).filter(function (t) { return txMonth(t) === m; }), buys = tx.filter(function (t) { return t.type !== "sell"; }), due = planRuns(it, m) && V().planRate(it.plan, m) > 0;
        var sum = function (a) { return a.reduce(function (s, t) { return s + (+t.fiat || 0); }, 0); };
        r.sold = sum(tx.filter(function (t) { return t.type === "sell"; })); r.auto = sum(buys.filter(function (t) { return t.plan; }));
        if (due && (it.plan.last || "") < m) r.why = "offen";
        else if (buys.length || due) { r.have = sum(buys); r.src = "buchung"; }   // ein gelöschter Sparplan-Kauf zählt als nicht gekauft
        else r.why = "buchung";
      } else if (it.type === "konto") {
        r.move = moved(p, it, m, today);
        if (r.move && r.move.sure) { r.have = r.plan; r.src = "konto"; } else r.why = "stand";
      } else r.why = "link";
      if (isFinite(p.hand[m]) && p.hand[m] !== null) { r.have = +p.hand[m]; r.src = "hand"; r.why = null; r.auto = 0; }
      r.seen = r.auto > 0 && Math.abs((+p.seen[m] || 0) - r.auto) < 0.005;
      var l = loan(p, items), x = l && loans.indexOf(l) < 0 ? V().extraIn(l, m) : 0; if (x > 0) { loans.push(l); out.extras.push({ loan: l, amount: x }); }
      if (!(r.plan > 0) && !(r.have > 0) && !(r.sold > 0)) return;
      if (!(r.plan > 0) && r.have == null) r.have = 0;   // nichts geplant: keine Angabe nötig
      out.rows.push(r); out.plan += r.plan;
      if (r.have == null) out.missing++; else { out.have += r.have; out.known += r.plan; }
      if (r.auto > 0 && !r.seen) out.check++;
    });
    return out;
  }

  // Aufgabe: nächste offene Fälligkeit. {due: 'YYYY-MM'|null, over, now, done: ganz erledigt}
  function task(t, today) {
    var now = ym(today), due = YM.test(t.due || "") ? t.due : null, fin = false;
    if (!due) fin = !!t.done;
    else if (!t.yearly) fin = !!t.done;
    else { while (t.done && due <= t.done) due = V().monthAdd(due, 12); fin = !!t.until && due > t.until; }
    return { due: due, done: fin, over: !fin && !!due && due < now, now: !fin && due === now };
  }
  function tasks(D, today) {
    return D.tasks.map(function (t) { return { t: t, s: task(t, today) }; }).sort(function (a, b) { var x = a.s.due || NEVER, y = b.s.due || NEVER; return x < y ? -1 : x > y ? 1 : 0; });
  }
  function check(t, today) { var s = task(t, today); t.done = s.due || "x"; }
  // Letztes Abhaken zurücknehmen
  function uncheck(t) { var p = t.yearly && YM.test(t.due || "") && t.done ? V().monthAdd(t.done, -12) : null; t.done = p && p >= t.due ? p : null; }

  // Sicherung ergänzen: Vorhandenes bleibt, Neues kommt dazu
  function merge(cur, add) {
    cur = clean(cur); add = clean(add);
    ["pots", "tasks", "notes"].forEach(function (k) { var ids = {}; cur[k].forEach(function (x) { ids[x.id] = 1; }); cur[k] = cur[k].concat(add[k].filter(function (x) { return !ids[x.id]; })); });
    if (!cur.budget.length) cur.budget = add.budget; return cur;
  }
  BN.anlageplan = { spendPots: spendPots, USES: USES, clean: clean, data: data, empty: empty, rates: rates, rate: rate, budget: budget, first: first, total: total, periods: periods, item: item, loan: loan, potOf: potOf, openNow: openNow, itemRate: itemRate, nextExtra: nextExtra, status: status,
    reviewMonths: reviewMonths, planned: planned, review: review, savingsPlan: savingsPlan, inSync: inSync, task: task, tasks: tasks, check: check, uncheck: uncheck, merge: merge };
})(typeof window !== "undefined" ? window : globalThis);
