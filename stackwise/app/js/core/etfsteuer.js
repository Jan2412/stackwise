/* Steuer auf ETF und Fonds in Deutschland (Privatvermögen, Investmentsteuergesetz) – Rechenlogik ohne DOM. Beträge in EUR.

   Drei Dinge zählen, jeweils nur zum Teil (Teilfreistellung, § 20 InvStG):
   1. Ausschüttungen im Jahr der Auszahlung
   2. Vorabpauschale (§ 18 InvStG): Kurs am Jahresanfang × 70 % des Basiszinses, höchstens der Wertzuwachs samt Ausschüttungen, abzüglich
      Ausschüttungen. Im Kaufjahr ein Zwölftel weniger je vollem Monat vor dem Kauf. Sie gilt am ersten Werktag des Folgejahres als zugeflossen.
   3. Gewinn beim Verkauf (§ 19 InvStG), älteste Stücke zuerst. Bereits angesetzte Vorabpauschalen mindern ihn in voller Höhe.
   Davon geht der Sparerpauschbetrag ab (§ 20 Abs. 9 EStG). Bei Zusammenveranlagung ist er gemeinsam: Was die eine Person nicht braucht,
   nutzt die andere. Das ist anders als bei der Freigrenze für Bitcoin.

   Angaben am ETF-Posten (alle optional): fund (Fondsart), baseDate und basePrice (Kaufdatum und Kaufpreis je Stück für den Bestand ohne Buchung),
   dists [{id, date, fiat}] = von Hand eingetragene Ausschüttungen vor Steuern; sie ersetzen die automatischen des Jahres. */
(function (root) {
  var BN = root.BN = root.BN || {};
  // Basiszins je Jahr in Prozent (BMF-Schreiben zu § 18 Abs. 4 InvStG, jeweils Anfang Januar). Negativ = keine Vorabpauschale.
  var BASE = { 2018: 0.87, 2019: 0.52, 2020: 0.07, 2021: -0.45, 2022: -0.05, 2023: 2.55, 2024: 2.29, 2025: 2.53, 2026: 3.20 };
  var FUNDS = {
    aktien: { label: "Aktienfonds", free: 0.30 }, misch: { label: "Mischfonds", free: 0.15 }, immo: { label: "Immobilienfonds", free: 0.60 },
    immoaus: { label: "Immobilienfonds, Schwerpunkt Ausland", free: 0.80 }, sonst: { label: "Sonstiger Fonds (Anleihen, Geldmarkt)", free: 0 }
  };
  var CHURCH = { 0: "keine", 8: "8 % (Bayern, Baden-Württemberg)", 9: "9 % (übrige Länder)" };
  function V() { return BN.vermoegen; }
  function iso(d) { return d.toISOString().slice(0, 10); }

  function fundOf(it) {
    if (FUNDS[it.fund]) return it.fund;
    return /bond|anleihe|treasur|government|\bgovt?\b|geldmarkt|money market|overnight/i.test(it.name || "") ? "sonst" : "aktien";
  }
  // Abgeltungsteuer 25 % mit Soli 5,5 %; die Kirchensteuer mindert dabei die Abgeltungsteuer (§ 32d Abs. 1 EStG)
  function rate(R) { var k = (+(R && R.church) || 0) / 100, a = 1 / (4 + k); return a * (1 + 0.055 + k); }
  function allowance(year, joint) { var a = +year >= 2023 ? 1000 : 801; return joint ? 2 * a : a; }
  // Zufluss der Vorabpauschale eines Jahres: erster Werktag des Folgejahres (Neujahr ist Feiertag)
  function dueDate(year) { var d = new Date(Date.UTC(+year + 1, 0, 2)); while (d.getUTCDay() % 6 === 0) d.setUTCDate(d.getUTCDate() + 1); return iso(d); }

  // Erster und letzter Kurs eines Jahres in EUR, oder null
  function yearPrices(it, year, today, fx) {
    var hist = it.hist || {}, y = (hist.y || {})[year], p = hist.p || {}, now = +iso(today).slice(0, 4), a = 0, est = !!hist.ref || (!!hist.early && !!y && y.d < hist.early.to);
    if (y && y.d <= year + "-01-10") a = y.a; else if (p[(year - 1) + "-12"] > 0) { a = p[(year - 1) + "-12"]; est = true; }
    var z = year === now ? +it.lastPrice || (y && y.z) || 0 : (y && y.z) || p[year + "-12"] || 0;
    return a > 0 && z > 0 ? { a: a * fx, z: z * fx, est: est } : null;
  }

  /* Vorabpauschale je Stück für ein volles Jahr. D = Ausschüttungen je Stück im Jahr */
  function perShare(a, z, D, year) {
    var b = BASE[year]; if (!(b > 0)) return 0;
    return Math.max(0, Math.min(a * b / 100 * 0.7, Math.max(0, z - a + D)) - D);
  }

  /* Ein Posten über die Jahre. extra = zusätzliche gedachte Buchungen (Verkauf durchspielen).
     → { ok, reason, free, lots, years: {jahr: {dist, vp, gain, est, noPrice, noCost}} }; vp = Vorabpauschale FÜR dieses Jahr, alles vor Teilfreistellung */
  function position(it, today, fxToEur, extra) {
    today = today || new Date();
    var t = iso(today), cy = +t.slice(0, 4), fx = fxToEur ? fxToEur((+it.lastPrice > 0 && it.lastCur) || "EUR") : 1, now = V().etfAt(it, t, today, fxToEur);
    var out = { it: it, fund: fundOf(it), free: FUNDS[fundOf(it)].free, lots: [], years: {}, units: now.units, value: now.value, base: now.base, ok: true, reason: null, before2018: false };
    var txs = (it.txs || []).filter(function (x) { return x && x.date && x.date <= t && +x.units > 0; }).concat(extra || []);
    if (!(fx > 0)) { out.ok = false; out.reason = "currency"; return out; }
    if (!(now.own > 0) && !txs.length) { out.ok = false; out.reason = "units"; return out; }
    txs.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : (a.type === "sell") - (b.type === "sell"); });
    var first = txs.length && txs[0].date < now.stand ? txs[0].date : now.stand;
    if (now.base > 0) {   // Bestand ohne Buchung: ohne Kaufdatum gilt er als ganzjährig gehalten
      var bd = it.baseDate && it.baseDate <= t ? it.baseDate : null;
      out.lots.push({ n: now.base, c: +it.basePrice > 0 ? now.base * it.basePrice : null, d: bd || first.slice(0, 4) + "-01-01", vp: 0, est: !bd, base: true });
    }
    var year = function (y) { return out.years[y] || (out.years[y] = { dist: 0, vp: 0, gain: 0, est: false, noPrice: false, noCost: 0, auto: false }); };
    var manual = (it.dists || []).filter(function (x) { return x && x.date && x.date <= t && +x.fiat > 0; }), auto = (it.hist && it.hist.d) || {};
    var y0 = Math.min.apply(null, [+first.slice(0, 4)].concat(out.lots.map(function (l) { return +l.d.slice(0, 4); }))), i = 0;
    var held = function (day) { return out.lots.reduce(function (a, l) { return l.d < day ? a + l.n : a; }, 0); };
    var sell = function (x) {
      var n = +x.units, per = (+x.fiat || 0) / n, Y = year(x.date.slice(0, 4));
      if (x.est) Y.est = true;
      out.lots.filter(function (l) { return l.n > 1e-9 && l.d <= x.date; }).sort(function (a, b) { return a.d < b.d ? -1 : a.d > b.d ? 1 : 0; }).forEach(function (l) {
        if (n < 1e-9) return;
        var k = Math.min(l.n, n), q = k / l.n, c = l.c == null ? null : l.c * q, vp = l.vp * q;
        if (c == null) Y.noCost += k; else Y.gain += k * per - c - vp;
        if (l.est) Y.est = true;
        if (l.c != null) l.c -= c; l.vp -= vp; l.n -= k; n -= k;
      });
      out.lots = out.lots.filter(function (l) { return l.n > 1e-9; });
    };
    for (var y = y0; y <= cy; y++) {
      var Y = year(y), own = manual.filter(function (x) { return +x.date.slice(0, 4) === y; }), D = 0;
      var ev = own.length ? own.map(function (x) { return { date: x.date, fiat: +x.fiat }; }) : Object.keys(auto).filter(function (d) { return +d.slice(0, 4) === y && d <= t; }).map(function (d) { return { date: d, per: auto[d] * fx }; });
      Y.auto = !own.length && ev.length > 0;
      ev.sort(function (a, b) { return a.date < b.date ? -1 : 1; });
      var pay = function (e) {   // wer am Tag der Ausschüttung schon hält, bekommt sie
        var u = held(e.date); D += e.per != null ? e.per : u > 0 ? e.fiat / u : 0;
        var v = e.per != null ? e.per * u : e.fiat; Y.dist += v;
        if (v > 0 && e.per != null && out.lots.some(function (l) { return l.est && l.d < e.date; })) Y.est = true;
      };
      for (; i < txs.length && +txs[i].date.slice(0, 4) === y; i++) {
        while (ev.length && ev[0].date <= txs[i].date) pay(ev.shift());
        if (txs[i].type === "sell") sell(txs[i]);
        else out.lots.push({ n: +txs[i].units, c: +txs[i].fiat || 0, d: txs[i].date, vp: 0, est: !!txs[i].est });
      }
      ev.forEach(pay);
      if (y >= 2018 && BASE[y] == null) Y.noBase = true;   // Basiszins des neuen Jahres erscheint erst im Januar und kommt mit einem Update
      if (y < 2018 || !out.lots.length || !(BASE[y] > 0)) continue;
      var pr = yearPrices(it, y, today, fx); if (!pr) { Y.noPrice = true; continue; }
      var ps = perShare(pr.a, pr.z, D, y); Y.start = pr.a; Y.end = pr.z; Y.perShare = ps; Y.distShare = D;
      out.lots.forEach(function (l) {
        if (+l.d.slice(0, 4) > y) return;
        var v = ps * l.n * (+l.d.slice(0, 4) === y ? (13 - +l.d.slice(5, 7)) / 12 : 1);
        Y.vp += v; if (y < cy) l.vp += v; else l.vpNext = v;   // die des laufenden Jahres ist noch nicht angesetzt
        if (v > 0 && (l.est || pr.est)) Y.est = true;
      });
    }
    out.before2018 = y0 < 2018;
    out.cost = out.lots.reduce(function (a, l) { return a + (l.c || 0); }, 0);
    out.vpHeld = out.lots.reduce(function (a, l) { return a + l.vp; }, 0);
    out.noCost = out.lots.reduce(function (a, l) { return l.c == null ? a + l.n : a; }, 0);
    return out;
  }

  /* Steuer je Kalenderjahr über alle ETF, bis zum Folgejahr (dort nur die Vorabpauschale des laufenden Jahres).
     R = Steuerregeln: joint, church (0, 8, 9), capitalOther (andere Kapitalerträge im Jahr). extra = {postenId: [Buchungen]} */
  function compute(items, R, today, fxToEur, extra) {
    today = today || new Date(); R = R || {};
    var cy = today.getUTCFullYear(), rt = rate(R), joint = !!R.joint, other = Math.max(0, +R.capitalOther || 0);
    var pos = (items || []).filter(function (x) { return x && x.type === "etf"; }).map(function (x) { return position(x, today, fxToEur, extra && extra[x.id]); });
    var good = pos.filter(function (p) { return p.ok; }), ys = good.reduce(function (a, p) { return a.concat(Object.keys(p.years).map(Number)); }, [cy]);
    var rows = [], carry = 0;
    for (var y = Math.max(2018, Math.min.apply(null, ys)); y <= cy + 1; y++) {
      var r = { year: y, dist: 0, vp: 0, gain: 0, taxable: 0, est: false, noPrice: false, noCost: 0, planned: y > cy }, v = { year: y - 1, vp: 0, taxable: 0, est: false, due: dueDate(y - 1) };
      good.forEach(function (p) {
        var a = p.years[y], b = p.years[y - 1], k = 1 - p.free;
        if (a) { r.dist += a.dist; r.gain += a.gain; r.taxable += (a.dist + a.gain) * k; r.noCost += a.noCost; if (a.est && (a.dist || a.gain)) r.est = true; }
        if (b) { r.vp += b.vp; r.taxable += b.vp * k; v.taxable += b.vp * k; if (b.est && b.vp) r.est = v.est = true; if (b.noPrice) r.noPrice = true; if (b.noBase) r.noBase = true; }
      });
      r.allowance = Math.max(0, allowance(y, joint) - other); r.carryIn = carry;
      // Vorabpauschale des Vorjahres für sich: Sie zählt am ersten Werktag, also vor allen anderen Erträgen des Jahres
      v.vp = r.vp; v.noPrice = r.noPrice; v.noBase = !!r.noBase; v.lossUsed = Math.min(carry, v.taxable); v.used = Math.min(r.allowance, v.taxable - v.lossUsed); v.tax = (v.taxable - v.lossUsed - v.used) * rt; r.advance = v;
      if (r.taxable < 0) { carry -= r.taxable; r.lossUsed = 0; r.used = 0; r.base = 0; }
      else { r.lossUsed = Math.min(carry, r.taxable); carry -= r.lossUsed; r.used = Math.min(r.allowance, r.taxable - r.lossUsed); r.base = r.taxable - r.lossUsed - r.used; }
      r.carryOut = carry; r.left = r.allowance - r.used; r.tax = r.base * rt; rows.push(r);
    }
    return { rows: rows, positions: pos, rate: rt, now: rows[rows.length - 2], next: rows[rows.length - 1], due: dueDate(cy) };
  }

  /* Verkauf heute: sells = {postenId: {units, price (EUR)}}. tax = zusätzliche Steuer in diesem und im nächsten Jahr zusammen,
     denn für verkaufte Stücke fällt die Vorabpauschale des laufenden Jahres weg. */
  function sale(items, R, today, fxToEur, sells) {
    today = today || new Date();
    var ex = {}, t = iso(today), proceeds = 0, before = compute(items, R, today, fxToEur);
    before.positions.forEach(function (p) {
      var s = sells[p.it.id]; if (!s || !p.ok) return;
      var u = Math.min(+s.units || 0, p.units), pr = +s.price > 0 ? +s.price : p.units > 0 ? p.value / p.units : 0; if (!(u > 0) || !(pr > 0)) return;
      ex[p.it.id] = [{ id: "_x", date: t, type: "sell", units: u, fiat: u * pr }]; proceeds += u * pr;
    });
    var after = compute(items, R, today, fxToEur, ex), T = function (c) { return c.now.tax + c.next.tax; };
    return { proceeds: proceeds, gain: after.now.gain - before.now.gain, taxable: after.now.taxable - before.now.taxable, noCost: after.now.noCost - before.now.noCost, est: after.now.est, tax: T(after) - T(before), taxNow: after.now.tax - before.now.tax, taxNext: after.next.tax - before.next.tax, before: before, after: after };
  }

  /* Pauschbetrag ausnutzen: Wie viele Stück eines ETF kannst du verkaufen und gleich wieder kaufen, ohne Steuer zu zahlen? Der neue Kaufpreis ist höher,
     der realisierte Gewinn kostet später also nichts mehr. C = Ergebnis von compute. next = im Januar statt heute: Dann zählen der Pauschbetrag
     des Folgejahres nach der Vorabpauschale und Käufe samt deren Anrechnung, der Kurs bleibt der heutige.
     Ein früherer Verlust wird vor dem Pauschbetrag verrechnet, der Gewinn darf deshalb um ihn größer sein.
     → { left, carry, room, list: [{ p, units, price, proceeds, gain, taxable, all (ganzer Bestand), saves (Steuer, die später wegfällt), est }], unknown: [Posten ohne Kaufpreis] } */
  function refill(C, next) {
    var r = next ? C.next : C.now, out = { year: r.year, left: r.left, carry: r.carryOut, room: r.left + r.carryOut, list: [], unknown: [] };
    C.positions.forEach(function (p) {
      if (!p.ok || !(p.units > 0) || !(p.value > 0)) return;
      var pr = p.value / p.units, k = 1 - p.free, n = 0, gain = 0, est = !!r.est, stop = false;
      var lots = p.lots.slice().sort(function (a, b) { return a.d < b.d ? -1 : a.d > b.d ? 1 : 0; }).map(function (l) { return { n: l.n, g: l.c == null ? null : pr - (l.c + l.vp + (next ? l.vpNext || 0 : 0)) / l.n, est: l.est }; });
      var gainOf = function (u) { return lots.reduce(function (a, l) { var q = Math.min(l.n, u); u -= q; return a + q * l.g; }, 0); };
      lots.forEach(function (l) {   // älteste zuerst, wie bei der Bank
        if (stop) return; if (l.g == null) { stop = true; if (!(n > 0)) out.unknown.push(p); return; }
        var free = out.room - gain * k, q = l.g > 0 ? Math.min(l.n, free / (l.g * k)) : l.n;
        n += q; gain += q * l.g; if (l.est && q > 0) est = true; if (q < l.n - 1e-9) stop = true;
      });
      var all = n > p.units - 1e-6; if (!all) { n = n >= 1 ? Math.floor(n + 1e-9) : 0; gain = gainOf(n); }   // an der Börse gibt es nur ganze Stücke
      if (!(gain * k > 1)) return;
      out.list.push({ p: p, units: n, price: pr, proceeds: n * pr, gain: gain, taxable: gain * k, all: all, saves: Math.max(0, gain * k - out.carry) * C.rate, est: est });
    });
    out.list.sort(function (a, b) { return a.all - b.all || a.proceeds - b.proceeds; });   // oben: nutzt den Betrag ganz aus und bewegt am wenigsten Geld
    return out;
  }

  BN.etfTax = { refill: refill, BASE: BASE, FUNDS: FUNDS, CHURCH: CHURCH, fundOf: fundOf, rate: rate, allowance: allowance, dueDate: dueDate, perShare: perShare, yearPrices: yearPrices, position: position, compute: compute, sale: sale };
})(typeof window !== "undefined" ? window : globalThis);
