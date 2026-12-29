/* Kredite: Tilgungsverlauf, Ende der Zinsbindung, „Sondertilgen oder anlegen“ – Rechenlogik ohne DOM. Beträge in EUR.
   Die Monatsschritte stehen in vermoegen.js, damit Nettovermögen und Verlauf dieselben Zahlen zeigen. */
(function (root) {
  var BN = root.BN = root.BN || {};
  var MAX = 600, FREE = 0.30;   // höchstens 50 Jahre; Teilfreistellung eines Aktienfonds
  function V() { return BN.vermoegen; }
  function ym(d) { return d.toISOString().slice(0, 7); }
  function plain(it) { return Object.assign({}, it, { extras: [] }); }
  function run(it, today, end) {   // Restschuld je Monat ab dem Stand, bis abbezahlt oder bis end
    var s = V().loanStart(it, today), out = [{ m: s.m, bal: s.bal }];
    while (s.bal > 0 && out.length <= MAX && (!end || s.m < end)) { V().loanStep(s, it); out.push({ m: s.m, bal: s.bal }); }
    return { rows: out, bal: s.bal, r: s.r, pay: s.pay, interest: s.interest, payoff: s.bal > 0 ? null : s.m };
  }
  /* → { rows: [{m, bal, base}], payoff, basePayoff, saved (gesparte Zinsen, null wenn einer der Verläufe nie endet), has, fix, over }; base = ohne Sondertilgung
     fix = { m, bal, base, rate, old, pays: [{rate, pay}] }, nur solange die Zinsbindung läuft
     over = { year, sum }: erstes Jahr ab heute, in dem mehr sondergetilgt wird, als der Vertrag erlaubt */
  function plan(it, today) {
    today = today || new Date();
    var a = run(it, today), from = a.rows[0].m, has = (it.extras || []).some(function (x) { return +x.amount > 0 && (x.date.slice(0, 7) > from || (x.yearly && (!x.until || x.until > from))); });
    var b = has ? run(plain(it), today) : a, rows = b.rows.map(function (x, i) { return { m: x.m, bal: a.rows[i] ? a.rows[i].bal : 0, base: x.bal }; });
    var out = { rows: rows, has: has, payoff: a.payoff, basePayoff: b.payoff, saved: a.payoff && b.payoff ? b.interest - a.interest : null, fix: null, over: null };
    if (it.fixEnd && it.fixEnd > from && it.fixEnd >= ym(today)) {
      var f = run(it, today, it.fixEnd), g = has ? run(plain(it), today, it.fixEnd) : f, set = it.nextRate != null && it.nextRate !== "", mid = set ? +it.nextRate : +it.rate || 0;
      out.fix = { m: it.fixEnd, bal: f.bal, base: g.bal, rate: mid, set: set, old: f.pay, pays: [mid - 1, mid, mid + 1].filter(function (x) { return x >= 0; }).map(function (x) { return { rate: x, pay: V().nextPay(f.bal, f.r, f.pay, x / 1200) }; }) };
    }
    out.over = over(it, today, 0);
    return out;
  }
  // add = zusätzlicher Betrag in diesem Jahr
  function over(it, today, add) {
    if (!(+it.extraMax > 0)) return null;
    var y = today.getUTCFullYear(), last = it.fixEnd ? +it.fixEnd.slice(0, 4) : y + 50;
    for (var i = y; i <= last; i++) {
      var sum = i === y ? add || 0 : 0;
      for (var k = 1; k <= 12; k++) { var m = i + "-" + (k < 10 ? "0" : "") + k; if (!it.fixEnd || m <= it.fixEnd) sum += V().extraIn(it, m); }
      if (sum > +it.extraMax + 0.005) return { year: i, sum: sum };
    }
    return null;
  }
  /* Einmaliger Betrag heute: sondertilgen, in einen Aktien-ETF oder in Bitcoin. Verglichen wird am Ende der Zinsbindung, ohne sie nach 10 Jahren,
     höchstens bis der Kredit mit der Sondertilgung abbezahlt ist. Sondertilgung = um so viel ist die Restschuld dann kleiner.
     etf = angenommene Rendite in % pro Jahr, tax = Steuersatz auf Kapitalerträge. Vereinfacht: Steuer erst beim Verkauf, ohne Pauschbetrag und Vorabpauschale.
     need… = Rendite pro Jahr, ab der Anlegen mehr bringt. Bitcoin ist nach mehr als einem Jahr steuerfrei; darunter bleibt needBtc leer. */
  function compare(it, amount, etf, tax, today) {
    today = today || new Date();
    var now = ym(today), L = V().loan(it, today), A = Math.max(0, +amount || 0), M = BN.model;
    if (!(A > 0) || !(L.now > 0)) return null;
    if (A >= L.now) return { full: true, now: L.now };
    var end = it.fixEnd && it.fixEnd > now ? it.fixEnd : V().monthAdd(now, 120);
    var x = V().loanStart(it, today), t = today.toISOString().slice(0, 10);
    while (x.m < now) V().loanStep(x, it, t);
    var y = Object.assign({}, x, { bal: x.bal - A }), n = 0, D = A;
    while (x.m < end) { V().loanStep(x, it); V().loanStep(y, it); if (!(y.bal > 0)) break; n++; D = x.bal - y.bal; }
    if (!n) return { full: true, now: L.now };
    var to = V().monthAdd(now, n), k = tax * (1 - FREE), yrs = n / 12, E = A * Math.pow(1 + (+etf || 0) / 100, yrs);
    var day = today.getTime() + yrs * 365.25 * 864e5, fair = M.fairUSD(M.daysSince(day)) * M.fx("EUR"), units = A / M.spot("EUR");
    var per = function (v) { return (Math.pow(v / A, 1 / yrs) - 1) * 100; };
    return { to: to, months: n, atFix: to === it.fixEnd, repay: D, etf: E - Math.max(0, E - A) * k, mid: units * fair, low: units * fair * M.PL.floor, needEtf: per((D - k * A) / (1 - k)), needBtc: n > 12 ? per(D) : null, over: over(it, today, A) };
  }
  /* Kredite in Haushaltsplan und FIRE-Rechner. Die Rechner merken sich eine Kopie der Angaben (I.loans, in EUR), damit gespeicherte Pläne gleich bleiben.
     I.loanMode: 'run' = Rate läuft im Ruhestand weiter, 'payoff' = Restschuld im ersten Ruhestandsjahr ablösen, 'off' = nicht mitrechnen */
  function forCalc(d, today) {
    today = today || new Date();
    return ((d && d.items) || []).filter(function (it) { return it.type === "kredit" && V().loan(it, today).now > 0; }).map(function (it) {
      return { id: it.id, name: it.name || "Kredit", balance: +it.balance || 0, date: (it.date || ym(today)).slice(0, 7), rate: +it.rate || 0, payment: +it.payment || 0,
        fixEnd: it.fixEnd || null, nextRate: it.nextRate != null && it.nextRate !== "" ? +it.nextRate : null,
        extras: (it.extras || []).map(function (x) { return { date: x.date, amount: +x.amount || 0, yearly: !!x.yearly, until: x.until || null }; }) };
    });
  }
  // Je Kredit und Jahr: pay = gezahlte Raten samt Sondertilgungen, bal = Restschuld am 1.1., bis Ende endYear. Gemerkt, weil der Stress-Test tausendfach rechnet
  var flows = new WeakMap();
  function flow(loans, endYear) {
    var c = flows.get(loans); if (c && c.end >= endYear) return c.list;
    var list = loans.map(function (it) {
      var s = V().loanStart(it, new Date()), y0 = +s.m.slice(0, 4), o = { it: it, y0: y0, start: s.bal, pay: {}, bal: {}, last: null };
      while (s.bal > 0 && s.m < endYear + "-12") {
        var b = s.bal; V().loanStep(s, it);
        var y = +s.m.slice(0, 4); o.pay[y] = (o.pay[y] || 0) + b * (1 + s.r) - s.bal;
        if (s.m.slice(5) === "12") o.bal[y + 1] = s.bal;
        if (!(s.bal > 0)) o.last = s.m;
      }
      return o;
    });
    flows.set(loans, { end: endYear, list: list });
    return list;
  }
  function balAt(o, y) { return y <= o.y0 ? o.start : o.bal[y] || 0; }
  function toCur(I) { return BN.model.fx(I.cur) / BN.model.fx("EUR"); }
  function active(I) { return !!(I.loans && I.loans.length) && I.loanMode !== "off"; }
  /* Verkauf der eigenen Immobilie (nur Haushaltsplan): I.sale = { year, loans: [ids] oder null = alle }. Diese Kredite löst der Erlös am 1.1. von year ab. */
  function sold(I, o) { return !!I.sale && (!I.sale.loans || I.sale.loans.indexOf(o.it.id) >= 0); }
  /* → { debt = Restschuld beim Verkauf in der Währung des Plans, names, fixed = Zinsbindung läuft dann noch oder ist unbekannt }. Gilt auch, wenn der Plan die Raten nicht mitrechnet */
  function settle(I, X, endYear) {
    var out = { debt: 0, names: [], fixed: false }, y = I.sale.year;
    if (!(I.loans && I.loans.length) || I.loanMode === "payoff" && y > X) return out;   // zum Ruhestand schon abgelöst
    flow(I.loans, endYear).forEach(function (o) {
      var b = sold(I, o) ? balAt(o, y) * toCur(I) : 0; if (!(b > 0.5)) return;
      out.debt += b; out.names.push(o.it.name); if (!o.it.fixEnd || o.it.fixEnd >= y + "-01") out.fixed = true;
    });
    return out;
  }
  // Was die beim Verkauf abgelösten Kredite im Jahr y sonst noch gekostet hätten
  function freed(I, y, endYear) {
    return I.loans && I.loans.length ? toCur(I) * flow(I.loans, endYear).reduce(function (a, o) { return a + (sold(I, o) ? o.pay[y] || 0 : 0); }, 0) : 0;
  }
  /* Zahlung im Jahr y, wenn der Ruhestand im Jahr X beginnt, in der Währung des Plans. Kreditraten steigen nicht mit der Inflation. */
  function due(I, y, X, endYear) {
    if (y < X || !active(I) || (I.loanMode === "payoff" && y > X)) return 0;
    return toCur(I) * flow(I.loans, endYear).reduce(function (a, o) { if (sold(I, o) && y >= I.sale.year) return a; return a + (I.loanMode === "payoff" ? balAt(o, X) : o.pay[y] || 0); }, 0);
  }
  /* Überblick ab dem Ruhestand X, unabhängig von „ablösen“ oder „weiterzahlen“; null ohne Kredite.
     bal = Restschuld am 1.1. von X, pay = alle Zahlungen ab dann, left = Restschuld am Planende, interest = Zinsen darin, list = Kredite, die dann noch laufen.
     Löst ein Verkauf der Immobilie Kredite vorher ab, fehlen sie hier (sold = true); danach endet pay mit der Ablösung beim Verkauf. */
  function retire(I, X, endYear) {
    if (!(I.loans && I.loans.length)) return null;
    var k = toCur(I), out = { from: X, bal: 0, pay: 0, left: 0, interest: 0, list: [], last: null, sold: false };
    flow(I.loans, endYear).forEach(function (o) {
      var S = sold(I, o) && balAt(o, I.sale.year) > 0 ? I.sale.year : null, last = S ? S + "-01" : o.last;
      if (S && S <= X) { out.sold = true; return; }
      if (last && (!out.last || last > out.last)) out.last = last;
      var bal = balAt(o, X) * k, pay = 0, y; if (!(bal > 0)) return;
      for (y = X; y <= (S ? S - 1 : endYear); y++) pay += (o.pay[y] || 0) * k;
      if (S) pay += balAt(o, S) * k;
      var left = S ? 0 : balAt(o, endYear + 1) * k;
      out.bal += bal; out.pay += pay; out.left += left;
      out.list.push({ it: o.it, bal: bal, pay: pay, left: left, last: last, first: (o.pay[X] || 0) * k });
    });
    out.interest = out.pay + out.left - out.bal;
    return out;
  }
  BN.kredit = { plan: plan, compare: compare, over: over, forCalc: forCalc, active: active, settle: settle, freed: freed, due: due, retire: retire };
})(typeof window !== "undefined" ? window : globalThis);
