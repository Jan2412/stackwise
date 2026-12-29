/* Soll-Ist-Vergleich: Soll-Bestand je Monat aus einem gespeicherten Plan, Ist-Reihe aus Buchungen oder Monatseinträgen, Vergleich.
   Reine Logik ohne DOM, in Node testbar. Dazu Beispieldaten (Buchungs-IDs mit Präfix "demo-") für leere Listen.

   Monatsschlüssel 'YYYY-MM'. Soll(m) = Bestand am Ende des Monats m, nachdem der Kauf dieses Monats erledigt ist.
   Kurse je Monat wie im DCA-Rechner: vergangene Monate echter Kurs am Monatsanfang, künftige Monate Modellkurs des Jahres (1.1.). */
(function (root) {
  var BN = root.BN = root.BN || {};
  var TYPES = { dca: "Sparplan-Rechner", fire: "FIRE-Rechner", haushalt: "Haushaltsplan", entnahme: "Entnahmeplan", bbd: "Buy. Borrow. Die." };
  var WITHDRAW = { entnahme: 1, bbd: 1 };   // Pläne ohne Ansparphase: Soll = Bestand aus dem Plan, Ist = Planbestand + eigene Bewegungen seit Start
  var MAXM = 720;

  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function ym(y, mo0) { y += Math.floor(mo0 / 12); mo0 = ((mo0 % 12) + 12) % 12; return y + "-" + pad(mo0 + 1); }
  function parse(k) { return { y: +k.slice(0, 4), mo: +k.slice(5, 7) - 1 }; }
  function addMonths(k, n) { var p = parse(k); return ym(p.y, p.mo + n); }
  function diffMonths(a, b) { var p = parse(a), q = parse(b); return (q.y - p.y) * 12 + (q.mo - p.mo); } // b − a
  function todayKey() { return (BN.ledger ? BN.ledger.today() : new Date().toISOString()).slice(0, 7); }

  // Standard-Start: DCA = Planstart (liegt er in der Zukunft: Monat der Speicherung, höchstens heute); FIRE/Haushalt = Monat der Speicherung
  function defaultStart(plan) {
    var now = todayKey(), created = plan.created ? String(plan.created).slice(0, 7) : now;
    if (created > now) created = now;
    if (plan.type === "dca") {
      var I = plan.inputs || {}, s = ym(+(I.startYear || BN.model.currentYear() + 1), Math.min(12, Math.max(1, +I.startMonth || 1)) - 1);
      return s <= now ? s : created;
    }
    return created;
  }

  function pricer(I, y0, y1) {
    return BN.calc.dca.monthPricer({ model: I.model || "cycle", own: I.ownReturn, fromToday: I.fromToday, custom: I.custom || null }, y0, y1, BN.model.fx(I.cur || "EUR"));
  }

  /* Soll-Reihe. opts.start = 'YYYY-MM' überschreibt den Start.
     Rückgabe { type, start, end, cur, startBtc, months:[{month, btc, deposit, bought, price}], note, rate } */
  function target(plan, opts) {
    opts = opts || {};
    var type = plan.type, K = BN.calc && BN.calc[type] || {}, I = BN.model.ages(Object.assign({}, K.DEFAULTS, K.upgrade ? K.upgrade(plan.inputs) : plan.inputs)), cur = I.cur || "EUR";
    var start = opts.start || defaultStart(plan), out = { type: type, start: start, cur: cur, months: [], note: null };
    if (type === "dca") {
      var C = BN.calc.dca, p = parse(start);
      var J = Object.assign({}, C.DEFAULTS, I, { startYear: p.y, startMonth: p.mo + 1, spOn: false, goalBtc: 0 });
      var N = Math.min(MAXM, Math.max(1, Math.round(+J.years * 12)));
      var prevBtc = +J.startBtc || 0, prevInv = 0;
      out.startBtc = prevBtc; out.rate = +J.rate || 0;
      // Exakt wie der DCA-Rechner: Lauf mit k Monaten Dauer liefert den Bestand nach k Käufen
      for (var k = 1; k <= N; k++) {
        var r = C.run(Object.assign({}, J, { years: k / 12 }));
        var dep = r.invested - prevInv, b = r.btc - prevBtc;
        out.months.push({ month: addMonths(start, k - 1), btc: r.btc, deposit: dep, bought: b, price: b > 0 ? dep / b : null });
        prevInv = r.invested; prevBtc = r.btc;
      }
    } else if (type === "fire" || type === "haushalt") {
      var calc = BN.calc[type], res = calc.run(I), cy = BN.model.currentYear();
      var endYear = type === "fire" ? res.exitYear : (I.retireAge <= I.age ? cy : res.retireYear); // erstes Jahr ohne Sparrate
      var ps = parse(start), P = pricer(I, ps.y, Math.max(ps.y, endYear)), btc = +I.btc || 0, ev = I.events || [];
      out.startBtc = btc; out.retireYear = endYear;
      var base = type === "fire" ? +res.saveRate || 0 : +I.btcSave || 0;
      var inc = 1 + (+I.saveIncrease || 0) / 100;
      out.rate = base;
      for (var t = 0; t < MAXM; t++) {
        var key = addMonths(start, t), q = parse(key);
        if (q.y >= endYear) break;
        var amt;
        if (type === "fire") {
          amt = base * Math.pow(inc, Math.max(0, q.y - (cy + 1)));
          for (var j = 0; j < ev.length; j++) if (ev[j].type === "parttime" && q.y >= +ev[j].year && q.y <= +(ev[j].to || ev[j].year)) amt = +ev[j].amount || 0;
        } else {
          amt = base * Math.pow(inc, Math.max(0, q.y - cy));
          for (var j2 = 0; j2 < ev.length; j2++) if (ev[j2].type === "pause" && q.y >= +ev[j2].year && q.y <= +(ev[j2].to || ev[j2].year)) amt = 0;
        }
        var pr = P(q.y, q.mo), bb = amt > 0 && pr > 0 ? amt / pr : 0;
        btc += bb;
        if (res.sale && I.sellTo === "btc" && res.sale.net > 0 && q.y === res.sale.year && (q.mo === 0 || !t) && pr > 0) btc += res.sale.net / pr;   // Erlös der Immobilie
        out.months.push({ month: key, btc: btc, deposit: amt, bought: bb, price: pr });
      }
      if (out.months.length && !(base > 0)) out.warn = "Laut diesem Plan brauchst du keine Sparrate mehr – der Soll-Bestand bleibt beim Startbestand aus dem Plan.";
      if (!out.months.length) out.note = "Dieser Plan hat ab dem gewählten Start keine Ansparphase mehr.";
    } else if (WITHDRAW[type]) {
      // Entnahme- und BBD-Plan: Bestand laut Plan Jahr für Jahr, innerhalb eines Jahres gleichmäßig verteilt.
      // Verglichen wird ab Start mit dem Bestand aus dem Plan; deine Käufe und Verkäufe seit Start verschieben das Ist.
      var cr = BN.calc[type].run(I), cyw = BN.model.currentYear(), y0w = cr.startYear || (cyw + 1);
      var btcIn = type === "entnahme" ? cr.btcStart : (+I.btc || 0), byYear = {};
      cr.rows.forEach(function (r, i) {
        var s0 = type === "entnahme" ? r.btcStart : (i ? cr.rows[i - 1].btc : btcIn);
        byYear[r.year] = { s0: s0, s1: r.btc, wd: type === "entnahme" ? r.net : r.withdrawal, price: r.price };
      });
      out.startBtc = btcIn; out.anchor = true; out.withdraw = true; out.rate = 0; out.planStartYear = y0w; out.endYear = cr.endYear;
      out.reachYear = cr.reachYear != null ? cr.reachYear : null; out.planOk = cr.ok;
      if (type === "bbd") { out.maxLtv = cr.maxLtv; out.marginCallYear = cr.marginCallYear; }
      var prevW = btcIn;
      for (var t2 = 0; t2 < MAXM; t2++) {
        var key2 = addMonths(start, t2), q2 = parse(key2);
        if (q2.y > cr.endYear) break;
        var Y = byYear[q2.y], b2 = Y ? Y.s0 + (Y.s1 - Y.s0) * (q2.mo + 1) / 12 : btcIn;
        var wdm = Y ? (Y.wd || 0) / 12 : 0;
        out.months.push({ month: key2, btc: b2, deposit: 0, bought: 0, withdraw: wdm, sold: Math.max(0, prevW - b2), price: Y ? Y.price : null });
        prevW = b2;
      }
      if (!out.months.length) out.note = "Dieser Plan ist ab dem gewählten Start schon zu Ende.";
    } else {
      out.note = "Dieser Plantyp hat keine Bitcoin-Ansparphase.";
      out.startBtc = 0;
    }
    out.end = out.months.length ? out.months[out.months.length - 1].month : start;
    return out;
  }

  /* Ist-Reihe aus Buchungen: Bestand aus BN.ledger.monthly, dazu je Monat Kaufbetrag (in cur umgerechnet), gekaufte/abgegebene BTC und Verkäufe */
  function actualFromTxs(txs, from, to, cur) {
    cur = cur || "EUR";
    var base = BN.ledger.monthly(txs || [], from, to || todayKey(), cur), per = {};
    (txs || []).forEach(function (t) {
      var k = t.date.slice(0, 7); if (k < from) return;
      var o = per[k] || (per[k] = { invested: 0, bought: 0, sold: 0, soldFiat: 0, sales: [] }), b = Math.abs(+t.btc || 0);
      var fx = t.cur && t.cur !== cur ? BN.model.fx(cur) / BN.model.fx(t.cur) : 1;
      if (t.type === "buy") { o.bought += b; if (t.fiat != null && t.fiat !== "") o.invested += +t.fiat * fx; }
      else if (t.type === "receive" || t.type === "income" || t.type === "start") o.bought += b;
      else if (t.type === "sell" || t.type === "spend") { o.sold += b; if (t.fiat != null && t.fiat !== "") o.soldFiat += +t.fiat * fx; o.sales.push({ id: t.id, date: t.date, btc: b, type: t.type, fiat: t.fiat != null ? +t.fiat * fx : null }); }
      else if (t.type === "fee") o.sold += b;
    });
    return base.map(function (r, i) {
      var o = per[r.month] || { invested: 0, bought: 0, sold: 0, soldFiat: 0, sales: [] };
      // erster Monat: monthly() sammelt dort die ganze Vorgeschichte – Monatswerte nur aus eigener Zählung
      return { month: r.month, btc: r.btc, invested: o.invested, bought: o.bought, sold: o.sold, soldFiat: o.soldFiat, sales: o.sales, dense: true };
    });
  }
  // Manuelle Einträge [{month, btc}] → sortiert, ein Eintrag je Monat (letzter gewinnt)
  function actualFromEntries(entries) {
    var m = {};
    (entries || []).forEach(function (e) { if (e && /^\d{4}-\d{2}$/.test(e.month) && isFinite(+e.btc)) m[e.month] = +e.btc; });
    return Object.keys(m).sort().map(function (k) { return { month: k, btc: m[k] }; });
  }

  /* Vergleich. actual darf früher beginnen (dient als Ausgangspunkt) und Lücken haben (manuell).
     opts: { upTo:'YYYY-MM' (Standard heute), keepFiat: 0.95, keepBtc: 0.9 } */
  function compare(T, actual, opts) {
    opts = opts || {};
    var upTo = opts.upTo || todayKey(), kf = opts.keepFiat || 0.95, kb = opts.keepBtc || 0.9;
    var tm = {}; T.months.forEach(function (x, i) { tm[x.month] = i; });
    var sollAt = function (k) { if (k < T.start) return T.startBtc; var i = tm[k]; return i == null ? null : T.months[i].btc; };
    var depBetween = function (a, b) { var s = 0, sb = 0; T.months.forEach(function (x) { if (x.month > a && x.month <= b) { s += x.deposit; sb += x.bought; } }); return { dep: s, btc: sb }; };
    var act = (actual || []).filter(function (a) { return a.month <= upTo; });
    if (T.anchor && !(act.length && act[0].realBtc != null)) act = anchorActual(T, act);
    var wdBetween = function (a, b) { var s = 0, sb = 0; T.months.forEach(function (x) { if (x.month > a && x.month <= b) { s += x.withdraw || 0; sb += x.sold || 0; } }); return { wd: s, btc: sb }; };
    var pts = [], prev = null, kept = 0, total = 0, skipped = [], spans = [], sales = [];
    act.forEach(function (a) {
      if (a.month < T.start) { prev = a; return; }
      var s = sollAt(a.month); if (s == null) return;           // nach Ende der Ansparphase
      var pt = { month: a.month, soll: s, ist: a.btc, diff: a.btc - s, pct: s > 0 ? (a.btc - s) / s : 0 };
      pts.push(pt);
      if (a.sales) a.sales.forEach(function (x) { sales.push(x); });
      // Sparrate eingehalten? Spanne seit dem letzten Ist-Punkt (dicht: 1 Monat)
      if (!prev) prev = { month: addMonths(T.start, -1), btc: T.startBtc };   // Ausgangspunkt: Startbestand des Plans
      var from = prev.month, n = diffMonths(from, a.month);
      if (n > 0 && T.withdraw) {
        // Entnahme im Rahmen: nicht mehr verkauft als geplant (Betrag mit 5 % Spielraum, sonst Menge mit 10 %)
        var pw = wdBetween(from, a.month), okW, howW;
        if (a.dense && a.soldFiat > 0) { okW = a.soldFiat <= pw.wd * 1.05 + 1; howW = "fiat"; }
        else if (a.dense) { okW = a.sold <= pw.btc * 1.1 + 1e-8; howW = "btc"; }
        else { okW = prev.btc - a.btc <= pw.btc * 1.1 + 1e-8; howW = "delta"; }
        total += n; if (okW) kept += n;
        spans.push({ from: from, to: a.month, months: n, planWd: pw.wd, planBtc: pw.btc, ok: okW, how: howW, withdrawn: a.dense ? a.soldFiat : null, sold: a.dense ? a.sold : prev.btc - a.btc });
      } else if (n > 0) {
        var plan = depBetween(from, a.month);
        if (plan.dep > 0) {
          var ok, how;
          if (a.dense) {
            if (a.invested > 0) { ok = a.invested >= kf * plan.dep; how = "fiat"; }
            else { ok = a.bought >= kb * plan.btc && a.bought > 0; how = "btc"; }
          } else { ok = (a.btc - prev.btc) >= kb * plan.btc; how = "delta"; }
          total += n; if (ok) kept += n;
          spans.push({ from: from, to: a.month, months: n, planDep: plan.dep, planBtc: plan.btc, ok: ok, how: how, invested: a.invested, bought: a.dense ? a.bought : a.btc - prev.btc });
          if (a.dense && !(a.bought > 0)) skipped.push(a.month);
        }
      }
      prev = a;
    });
    var last = pts.length ? pts[pts.length - 1] : null;
    var big = sales.slice().sort(function (x, y) { return y.btc - x.btc; })[0] || null;
    var soldTotal = sales.reduce(function (s, x) { return s + x.btc; }, 0);
    var pct = last ? last.pct : 0;
    return {
      points: pts, last: last, diffBtc: last ? last.diff : 0, diffPct: pct, soll: last ? last.soll : T.startBtc, ist: last ? last.ist : null,
      kept: kept, total: total, spans: spans, skipped: skipped, biggestSale: big, sales: sales, soldTotal: soldTotal,
      status: status(pct, !!last), months: pts.length
    };
  }
  // Entnahme/BBD: Ist = Bestand aus dem Plan + eigene Bewegungen seit Start (der Plan rechnet mit seinem eigenen Bestand)
  function anchorActual(T, act) {
    if (!act.length) return act;
    var base = null;
    act.forEach(function (a) { if (a.month < T.start) base = a; });
    var shift = T.startBtc - (base ? base.btc : act[0].btc - (act[0].bought || 0) + (act[0].sold || 0));
    return act.map(function (a) { return Object.assign({}, a, { btc: a.btc + shift, realBtc: a.btc }); });
  }

  /* Was heißt die Abweichung für das Ziel? Weiterrechnen ab dem letzten Ist-Stand mit den Plan-Käufen bzw. -Entnahmen.
     Ansparpläne: wann wird der Endbestand des Plans erreicht (bei Rückstand mit der Plan-Rate über das Planende hinaus)?
     Entnahmeplan: wie lange reicht der Bestand? BBD: höchster LTV und Margin-Call-Jahr mit dem Ist-Bestand. */
  function goal(plan, T, C) {
    if (!C || !C.last || !T.months.length) return null;
    var K = BN.calc && BN.calc[plan.type] || {}, I = BN.model.ages(Object.assign({}, K.DEFAULTS, K.upgrade ? K.upgrade(plan.inputs || {}) : plan.inputs || {}));
    var diff = C.ist - C.soll;
    if (plan.type === "entnahme") {
      var r = BN.calc.entnahme.run(Object.assign({}, I, { btc: Math.max(0, (+I.btc || 0) + diff), tranchesOn: false }));
      return { kind: "reach", planReach: T.reachYear, planOk: T.planOk, reach: r.reachYear, ok: r.ok, endYear: r.endYear, delayYears: (r.ok && T.planOk) ? 0 : (r.reachYear || r.startYear - 1) - (T.reachYear || r.startYear - 1) };
    }
    if (plan.type === "bbd") {
      var b = BN.calc.bbd.run(Object.assign({}, I, { btc: Math.max(0, (+I.btc || 0) + diff) }));
      return { kind: "ltv", planMaxLtv: T.maxLtv, planMc: T.marginCallYear, maxLtv: b.maxLtv, mc: b.marginCallYear, ok: b.ok };
    }
    var target = T.months[T.months.length - 1].btc, planMonth = T.end, idx = -1;
    T.months.forEach(function (x, i) { if (x.month <= C.last.month) idx = i; });
    var btc = C.ist, month = C.last.month, reach = btc >= target ? month : null;
    for (var i = idx + 1; i < T.months.length && !reach; i++) { btc += T.months[i].bought; month = T.months[i].month; if (btc >= target - 1e-9) reach = month; }
    if (!reach) {
      // über das Planende hinaus mit der letzten Plan-Rate und dem Kursmodell des Plans weiter kaufen
      var lastM = T.months[T.months.length - 1], rate = lastM.deposit > 0 ? lastM.deposit : (T.rate || 0), p0 = parse(T.end);
      if (rate > 0) {
        var Pf = pricer(I, p0.y, p0.y + 51);
        for (var k = 1; k <= 600 && !reach; k++) { month = addMonths(T.end, k); var q = parse(month), pr = Pf(q.y, q.mo); if (pr > 0) btc += rate / pr; if (btc >= target - 1e-9) reach = month; }
      }
    }
    return { kind: "accumulate", target: target, planMonth: planMonth, reach: reach, delay: reach ? diffMonths(planMonth, reach) : null };
  }

  function status(pct, has) {
    if (!has) return "none";
    if (pct >= 0.03) return "ahead";
    if (pct >= -0.03) return "ontrack";
    if (pct >= -0.10) return "behind";
    return "far";
  }
  // Zeigerwinkel im Tacho: −20 % … +20 % → −90° … +90° (begrenzt)
  function gaugeAngle(pct) { var p = Math.max(-0.2, Math.min(0.2, pct || 0)); return p / 0.2 * 90; }

  /* ---------- Beispieldaten ---------- */
  var DEMO_WALLETS = [
    { id: "demo-ex", name: "Beispiel-Börse", kind: "exchange", checks: [] },
    { id: "demo-hw", name: "Beispiel-Hardware-Wallet", kind: "hardware", checks: [] },
    { id: "demo-app", name: "Beispiel-Sparplan-App", kind: "app", checks: [] }
  ];
  var DEMO_SKIP = { "2024-07": 1, "2025-02": 1, "2026-09": 1 };
  function demoTxs(today) {
    today = today || (BN.ledger ? BN.ledger.today() : new Date().toISOString().slice(0, 10));
    var L = BN.ledger, out = [], r8 = function (v) { return Math.round(v * 1e8) / 1e8; };
    var buy = function (id, date, wallet, eur, note) { var b = r8(eur / L.priceAt(date, "EUR")); out.push({ id: "demo-" + id, type: "buy", date: date, wallet: wallet, btc: b, fiat: eur, cur: "EUR", note: note || "Beispieldaten", source: "demo" }); };
    var sell = function (id, date, wallet, btc) { out.push({ id: "demo-" + id, type: "sell", date: date, wallet: wallet, btc: btc, fiat: Math.round(btc * L.priceAt(date, "EUR") * 100) / 100, cur: "EUR", note: "Beispieldaten", source: "demo" }); };
    if ("2021-05-03" <= today) buy("start", "2021-05-03", "demo-hw", 2700, "Beispieldaten: erster Kauf");
    for (var k = ym(2023, 0); ; k = addMonths(k, 1)) {
      var d = k + "-03"; if (d > today) break;
      if (DEMO_SKIP[k]) continue;
      buy("m" + k, d, k >= "2025-06" ? "demo-app" : "demo-ex", 150, "Beispieldaten: Sparplan");
    }
    if ("2024-06-15" <= today) out.push({ id: "demo-tr1", type: "transfer", date: "2024-06-15", wallet: "demo-ex", toWallet: "demo-hw", btc: 0.04, feeBtc: 0.00005, cur: "EUR", note: "Beispieldaten: auf Hardware-Wallet", source: "demo" });
    if ("2025-08-20" <= today) sell("s1", "2025-08-20", "demo-app", 0.002);
    if ("2026-03-12" <= today) { sell("s2", "2026-03-12", "demo-ex", 0.005); sell("s3", "2026-03-12", "demo-app", 0.003); }
    return out;
  }
  // Beispielplan (für Soll-Ist-Vergleich ohne gespeicherten Plan) – passt zu den Beispieldaten
  function demoPlan() {
    return { id: "demo-plan", type: "dca", name: "Beispielplan (erfunden)", demo: true, created: "2023-01-01T00:00:00Z",
      inputs: { rate: 150, startMonth: 1, startYear: 2023, years: 10, startBtc: 0.05, startAmount: 0, increase: 0, model: "cycle", cur: "EUR", events: [] } };
  }
  /* Beispieldaten in der Buchungsliste: einzige Quelle ist BN.kaeufe (Bitcoin-Käufe). Fallback (z. B. Node, oder Bitcoin-Käufe nicht geladen)
     mit denselben Regeln: Buchungen und Wallets mit ID-Präfix "demo-" (bzw. source 'demo' / Wallet demo:true). */
  function isDemoTx(t) { return !!t && (String(t.id).indexOf("demo-") === 0 || t.source === "demo"); }
  function isDemoWallet(w) { return !!w && (String(w.id).indexOf("demo-") === 0 || w.demo === true); }
  function K(fn) { return BN.kaeufe && typeof BN.kaeufe[fn] === "function" ? BN.kaeufe[fn] : null; }
  var demo = {
    txs: demoTxs, wallets: DEMO_WALLETS, plan: demoPlan, isDemo: isDemoTx, isDemoWallet: isDemoWallet,
    has: function () { var f = K("hasDemo"); return f ? !!f() : BN.ledger.store.txs().some(isDemoTx); },
    load: function () {
      var f = K("loadDemo"); if (f) return f();
      var S = BN.ledger.store, txs = S.txs().filter(function (t) { return !isDemoTx(t); }).concat(demoTxs());
      var ws = (BN.store.get("wallets", null) || []).filter(function (w) { return !isDemoWallet(w); });
      S.saveWallets(ws.concat(DEMO_WALLETS.map(function (w) { return Object.assign({ demo: true }, w); }))); S.saveTxs(txs); return txs.length;
    },
    remove: function () {
      var f = K("removeDemo"); if (f) return f();
      var S = BN.ledger.store, txs = S.txs().filter(function (t) { return !isDemoTx(t); });
      // Beispiel-Wallets nur löschen, wenn keine verbleibende Buchung sie nutzt
      var ws = (BN.store.get("wallets", null) || []).filter(function (w) { return !isDemoWallet(w) || txs.some(function (t) { return t.wallet === w.id || t.toWallet === w.id; }); });
      S.saveTxs(txs); S.saveWallets(ws);
    }
  };

  BN.plantarget = { TYPES: TYPES, ym: ym, addMonths: addMonths, diffMonths: diffMonths, todayKey: todayKey, defaultStart: defaultStart,
    target: target, goal: goal, anchorActual: anchorActual, WITHDRAW: WITHDRAW, actualFromTxs: actualFromTxs, actualFromEntries: actualFromEntries, compare: compare, status: status, gaugeAngle: gaugeAngle, demo: demo };
})(typeof window !== "undefined" ? window : globalThis);
