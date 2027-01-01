/* Gesamtvermögen – Rechenlogik ohne DOM. Alle Beträge in EUR gespeichert.
   Posten: konto, etf, immobilie, kredit, sonstiges. Bitcoin kommt aus „Bitcoin-Käufe“ (oder von Hand). */
(function (root) {
  var BN = root.BN = root.BN || {};
  var TYPES = {
    konto: { label: "Konto / Bargeld", plural: "Konten", debt: false },
    etf: { label: "ETF / Depot", plural: "Depots", debt: false },
    immobilie: { label: "Immobilie", plural: "Immobilien", debt: false },
    sonstiges: { label: "Sonstiges", plural: "Sonstiges", debt: false },
    kredit: { label: "Kredit", plural: "Kredite", debt: true }
  };
  function ym(d) { return d.toISOString().slice(0, 7); }
  function monthsBetween(a, b) { return (+b.slice(0, 4) - +a.slice(0, 4)) * 12 + (+b.slice(5, 7) - +a.slice(5, 7)); }

  /* Kredit: Restschuld am Stichtag, dann monatlich Zins drauf, Rate runter (Annuität). Optional am Posten:
     fixEnd 'YYYY-MM' = letzter Monat der Zinsbindung, nextRate = Zins danach in %. Die Rate ändert sich dann so, dass die Restlaufzeit gleich bleibt.
     Liegt der Stand im letzten Monat der Zinsbindung oder später, gelten Zins und Rate schon als die neuen.
     extras [{id, date: 'YYYY-MM-DD', amount, yearly, until: 'YYYY-MM'}] = Sondertilgungen. Bis zum Monat des Stands sind sie darin enthalten.
     Der Dienst rechnet genauso (server/vermoegen.py). */
  function extraIn(it, m, upto) {
    return (it.extras || []).reduce(function (a, x) {
      var d = x.date || "", hit = d.length === 10 && (d.slice(0, 7) === m || (x.yearly && d.slice(5, 7) === m.slice(5, 7) && m > d.slice(0, 7) && (!x.until || m <= x.until)));
      return hit && (!upto || m + d.slice(7) <= upto) ? a + (+x.amount || 0) : a;
    }, 0);
  }
  function nextPay(bal, r, pay, r2) {
    if (!(bal > 0)) return pay;
    if (!(pay > bal * r)) return pay + bal * (r2 - r);
    var n = r > 0 ? -Math.log(1 - bal * r / pay) / Math.log(1 + r) : bal / pay;
    return r2 > 0 ? bal * r2 / (1 - Math.pow(1 + r2, -n)) : bal / n;
  }
  function loanStart(it, today) {
    var from = (it.date || ym(today)).slice(0, 7);
    return { m: from, from: from, bal: +it.balance || 0, r: (+it.rate || 0) / 100 / 12, pay: +it.payment || 0, interest: 0, sw: !!it.fixEnd && it.nextRate != null && it.nextRate !== "" && it.fixEnd > from };
  }
  function loanStep(s, it, upto) {   // einen Monat weiter
    s.m = monthAdd(s.m, 1);
    if (s.sw && s.m > it.fixEnd) { var r2 = (+it.nextRate || 0) / 100 / 12; s.sw = false; s.pay = nextPay(s.bal, s.r, s.pay, r2); s.r = r2; }
    s.interest += s.bal * s.r;
    s.bal = Math.max(0, Math.max(0, s.bal * (1 + s.r) - s.pay) - extraIn(it, s.m, upto));
    return s;
  }
  function loan(it, today) {
    var s = loanStart(it, today), now = ym(today), t = isoDay(today);
    while (s.m < now && s.bal > 0) loanStep(s, it, t);
    var bal = s.bal, r = s.r, pay = s.pay, end = null, k = 0;
    if (s.m === now && s.m > s.from) s.bal = Math.max(0, s.bal - extraIn(it, now) + extraIn(it, now, t));   // in diesem Monat noch geplant
    if (bal > 0) { if (!(s.bal > 0)) end = now; while (s.bal > 0 && k < 1200) { loanStep(s, it); k++; } if (!end && (!(s.bal > 0) || pay > bal * r)) end = s.m; }
    return { now: bal, payoff: end, never: bal > 0 && !end, rate: r * 1200, pay: pay };
  }
  // Immobilie: zuletzt eingetragener Marktwert, optional mit fester jährlicher Wertänderung fortgeschrieben
  function property(it, today) {
    // Basis: der zuletzt geschätzte Marktwert mit seinem Datum, sonst der Kaufpreis ab dem Kaufdatum
    var own = +it.value > 0, v = own ? +it.value : +it.buyPrice || 0, g = (+it.growth || 0) / 100, d = own ? it.date || it.buyDate : it.buyDate;
    if (!g || !d) return v;
    var yrs = (today - Date.parse(d.length === 7 ? d + "-01" : d)) / (365.25 * 864e5);
    return yrs > 0 ? v * Math.pow(1 + g, yrs) : v;
  }
  // Monat aus einer Eingabe: Manche Browser zeigen dafür ein Textfeld. „6.2015“ wird zu „2015-06“, „2015“ zu „2015-01“, null = nicht lesbar
  function parseMonth(s) {
    s = String(s || "").trim();
    var a = s.match(/^(\d{4})(?:-(\d{1,2}))?$/), b = s.match(/^(\d{1,2})[.\/](\d{4})$/), y = a ? a[1] : b && b[2], m = a ? +(a[2] || 1) : b ? +b[1] : 0;
    return y && m >= 1 && m <= 12 ? y + "-" + (m < 10 ? "0" : "") + m : null;
  }
  /* ETF mit Buchungen, wie „Bitcoin-Käufe“ bei Bitcoin. it.txs: [{id, date, type: 'buy'|'sell', units, fiat (EUR, Kauf inkl. / Verkauf nach Gebühren), est, plan}].
     Bestand = Buchungen + Anfangsbestand. Der Anfangsbestand ist, was von den eingetragenen Stück am Stand-Tag nach Abzug der Buchungen
     bis dahin übrig bleibt. So zählt nichts doppelt, auch wenn ältere Käufe erst nach und nach nachgetragen werden.
     hist.p = Monatsschlusskurse {"2025-01": 100}; fehlt ein Monat, zählt der nächstliegende, ohne Kurse der heutige. */
  function isoDay(d) { return d.toISOString().slice(0, 10); }
  function hasTx(it) { return it.type === "etf" && !!it.txs && it.txs.length > 0; }
  function standDay(it, today) { var t = isoDay(today), d = it.date || t; if (d.length === 7) d = isoDay(monthEnd(d)); return d < t ? d : t; }
  function sorted(it) { return it.txs.slice().sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : (a.type === "sell") - (b.type === "sell"); }); }
  function booked(it, day) { return (it.txs || []).reduce(function (a, t) { return t.date <= day ? a + (t.type === "sell" ? -1 : 1) * (+t.units || 0) : a; }, 0); }
  function etfPrice(it, m, today, fx) {   // in der Währung des Kurses
    if (m >= ym(today) && +it.lastPrice > 0) return +it.lastPrice;
    var p = (it.hist && it.hist.p) || {}; if (p[m] > 0) return p[m];
    var ks = Object.keys(p).sort(), before = ks.filter(function (k) { return k < m; }).pop();
    if (ks.length) return p[before] || p[ks[0]];
    if (+it.lastPrice > 0) return +it.lastPrice;
    var t = hasTx(it) ? sorted(it).filter(function (x) { return +x.units > 0 && +x.fiat > 0; }).pop() : null;   // ohne jeden Kurs: Preis der letzten Buchung
    return t ? t.fiat / t.units / fx : 0;
  }
  function etfAt(it, day, today, fxToEur) {
    var fx = fxToEur ? fxToEur((+it.lastPrice > 0 && it.lastCur) || "EUR") : 1, s = standDay(it, today), ps = etfPrice(it, s.slice(0, 7), today, fx) * fx;
    var own = +it.units > 0 ? +it.units : +it.value > 0 && ps > 0 ? +it.value / ps : 0;
    var base = Math.max(0, own - Math.max(0, booked(it, s))), u = Math.max(0, base + booked(it, day));
    return { units: u, base: base, own: own, stand: s, value: u * etfPrice(it, day.slice(0, 7), today, fx) * fx };
  }
  /* Kurse eines ETF über die Zeit in EUR, für Verlauf und Rendite: Monatsschlusskurse, davor die Preise deiner Buchungen, dazwischen gleichmäßig.
     So zählen auch Fonds ohne frühere Kurse mit dem, was du damals bezahlt hast. → { at(tag), est } oder null ohne jeden Kurs */
  function etfCurve(it, today, fx) {
    var t = isoDay(today), h = it.hist || {}, pts = {}, now = ym(today), by = {};
    Object.keys(h.p || {}).forEach(function (m) { if (h.p[m] > 0 && m <= now) pts[m === now ? t : isoDay(monthEnd(m))] = h.p[m] * fx; });
    Object.keys(h.y || {}).slice(0, 1).forEach(function (y) { var f = h.y[y]; if (f.a > 0 && f.d <= t) pts[f.d] = f.a * fx; });   // allererster Kurs
    if (+it.lastPrice > 0) pts[t] = +it.lastPrice * fx;
    var from = Object.keys(pts).sort()[0] || "9999", tx = (it.txs || []).filter(function (x) { return x.date <= t && +x.units > 0 && +x.fiat > 0; }), real = tx.filter(function (x) { return !x.est; });
    (real.length || from < "9999" ? real : tx).forEach(function (x) { if (x.date >= from) return; var b = by[x.date] || (by[x.date] = [0, 0]); b[0] += +x.fiat; b[1] += +x.units; });
    Object.keys(by).forEach(function (d) { pts[d] = by[d][0] / by[d][1]; });
    if (+it.basePrice > 0 && it.baseDate && it.baseDate < from && !pts[it.baseDate]) pts[it.baseDate] = +it.basePrice;
    var ks = Object.keys(pts).sort(), ms = ks.map(function (d) { return Date.parse(d); }); if (!ks.length) return null;
    var first = tx.reduce(function (a, x) { return x.date < a ? x.date : a; }, t);
    return {
      est: !!h.ref || (!!h.early && first < h.early.to) || first.slice(0, 7) < from.slice(0, 7), at: function (day) {
        if (day <= ks[0]) return pts[ks[0]];
        var hi = ks.findIndex(function (d) { return d >= day; }); if (hi < 0) return pts[ks[ks.length - 1]];
        var a = pts[ks[hi - 1]], b = pts[ks[hi]]; return a + (b - a) * (Date.parse(day) - ms[hi - 1]) / (ms[hi] - ms[hi - 1]);
      }
    };
  }
  // Einstand und Gewinn der gebuchten Stücke (älteste zuerst verkauft; der Anfangsbestand gilt als älter, sein Einstand ist unbekannt)
  function etfGain(it, today, fxToEur) {
    var now = etfAt(it, isoDay(today), today, fxToEur), base = now.base, lots = [], realized = 0;
    sorted(it).forEach(function (t) {
      var n = +t.units || 0; if (!(n > 0)) return;
      if (t.type !== "sell") { lots.push({ n: n, c: +t.fiat || 0 }); return; }
      var per = (+t.fiat || 0) / n, x = Math.min(base, n); base -= x; n -= x;
      while (n > 1e-9 && lots.length) { var l = lots[0], k = Math.min(l.n, n), c = l.c * k / l.n; realized += k * per - c; l.n -= k; l.c -= c; n -= k; if (l.n < 1e-9) lots.shift(); }
    });
    var units = lots.reduce(function (a, l) { return a + l.n; }, 0), cost = lots.reduce(function (a, l) { return a + l.c; }, 0), val = now.units > 0 ? now.value * Math.min(1, units / now.units) : 0;
    return { units: now.units, base: base, value: now.value, booked: units, cost: cost, gain: val - cost, realized: realized };
  }
  // Komplett verkaufter ETF: Tag des letzten Verkaufs, sonst null. Reste unter 0,001 Stück sind Rundung. Betrifft nur die Darstellung, gerechnet wird mit allen Buchungen.
  function soldOn(it, today, fxToEur) {
    var t = isoDay(today), last = hasTx(it) ? sorted(it).filter(function (x) { return x.date <= t; }).pop() : null;
    return last && last.type === "sell" && etfAt(it, t, today, fxToEur).units < 0.001 ? last.date : null;
  }
  // ETF in gehaltene und verkaufte trennen, zuletzt verkaufte zuerst. get(x) liefert den Posten zu einem Listeneintrag
  function splitSold(list, today, fxToEur, get) {
    var held = [], sold = [];
    list.forEach(function (x) { var d = soldOn(get ? get(x) : x, today, fxToEur); if (d) sold.push({ x: x, d: d }); else held.push(x); });
    sold.sort(function (a, b) { return a.d < b.d ? 1 : a.d > b.d ? -1 : 0; });
    return { held: held, sold: sold.map(function (s) { return s.x; }) };
  }
  /* Rate eines Sparplans im Monat m. steps [{from: 'YYYY-MM', amount}] = spätere Raten, der Reihe nach; 0 = Pause */
  function planRate(p, m) { return (p.steps || []).reduce(function (a, s) { return s.from <= m ? Math.max(0, +s.amount || 0) : a; }, Math.max(0, +p.amount || 0)); }
  // Bundesweiter Feiertag? day = Date in UTC
  function holiday(day) {
    if (/-(01-01|05-01|10-03|12-25|12-26)$/.test(isoDay(day))) return true;
    var y = day.getUTCFullYear(), a = y % 19, b = Math.floor(y / 100), c = y % 100;   // Ostersonntag nach Gauß/Butcher
    var h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
    var l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - c % 4) % 7, k = h + l - 7 * Math.floor((a + 11 * h + 22 * l) / 451) + 114;
    var n = Math.round((day.getTime() - Date.UTC(y, Math.floor(k / 31) - 1, k % 31 + 1)) / 864e5);
    return n === -2 || n === 1 || n === 39 || n === 50;   // Karfreitag, Ostermontag, Himmelfahrt, Pfingstmontag
  }
  /* Kauftag eines Sparplans im Monat m: der eingestellte Tag, am Wochenende oder an einem bundesweiten Feiertag der nächste Werktag (Montag bis Freitag).
     Tag 1 ist damit der erste Werktag des Monats. Der 28. kann in den Folgemonat rutschen. Der Dienst rechnet genauso (server/vermoegen.py). */
  function planDay(p, m) {
    var d = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1, Math.max(1, Math.min(28, +p.day || 1))));
    while (d.getUTCDay() % 6 === 0 || holiday(d)) d.setUTCDate(d.getUTCDate() + 1);
    return isoDay(d);
  }
  function planDayTxt(p) { var d = (p && +p.day) || 1; return d === 1 ? "am ersten Werktag des Monats" : "am " + d + ". des Monats oder am nächsten Werktag"; }
  /* Fällige Käufe eines Sparplans. it.plan = {id, amount, day, start: 'YYYY-MM', end, last, steps}; last = letzter eingetragener Monat, damit
     gelöschte Käufe nicht wiederkommen. priceOn(datum) → {price (EUR), date, est} oder null */
  function planDue(it, today, priceOn) {
    var p = it.plan, out = [], t = isoDay(today); if (!p || !(+p.amount > 0 || (p.steps || []).length) || !p.start) return { txs: out, last: null };
    var m = p.last && p.last >= p.start ? monthAdd(p.last, 1) : p.start, last = p.last || null;
    for (; m <= t.slice(0, 7) && (!p.end || m <= p.end); m = monthAdd(m, 1)) {
      var d = planDay(p, m), a = planRate(p, m); if (d > t) break;
      if (!(a > 0)) { last = m; continue; }
      var q = priceOn(d); if (!q || !(q.price > 0)) break;
      out.push({ id: "sp" + p.id + "-" + m, date: q.date || d, type: "buy", units: Math.round(a / q.price * 1e4) / 1e4, fiat: a, est: !!q.est, plan: p.id }); last = m;
    }
    return { txs: out, last: last };
  }
  // Kurs an einem Tag aus [[datum, kurs], …]: nächster Handelstag, sonst der letzte davor
  function dayPrice(days, date) {
    if (!days || !days.length) return null;
    if (date < days[0][0]) return { price: days[0][1], date: date, est: true };
    var x = days.find(function (r) { return r[0] >= date; }) || days[days.length - 1];
    return { price: x[1], date: x[0] > date ? x[0] : date, est: false };
  }
  /* Antwort von api/quote-history an den Posten hängen: p = Monatsschlusskurse, y = {jahr: {d: erster Handelstag, a: Kurs dort, z: letzter Kurs}},
     d = Ausschüttungen je Stück, early = {ref, to}: vor dem Tag to sind es Ersatzkurse des Fonds ref. Geschätzte Sparplan-Käufe rechnet es nach, sobald echte Kurse da sind. Rückgabe: {days, changed} */
  function applyHist(it, q, today, fxToEur) {
    var ks = Object.keys(q.prices || {}).sort(), p = {}, y = {};
    ks.forEach(function (d) { var v = q.prices[d], k = d.slice(0, 4); p[d.slice(0, 7)] = v; if (!y[k]) y[k] = { d: d, a: v }; y[k].z = v; });
    if (ks.length || !Object.keys((it.hist || {}).y || {}).length)   // eine leere Antwort ersetzt keine vorhandenen Kurse
      it.hist = Object.assign({}, it.hist, { month: ym(today), ref: q.ref || null, early: q.early || null, p: p, y: y, d: q.dividends || {} });
    var own = (q.early && q.early.to) || "", days = { cur: q.cur, ref: q.ref || null, own: own, list: ks.map(function (d) { return [d, q.prices[d]]; }) }, n = 0;
    if (ks.length && !q.ref) (it.txs || []).forEach(function (t) {
      if (!t.est || !t.plan || t.type === "sell" || !(+t.fiat > 0) || t.date < own) return;
      var r = dayPrice(days.list, t.date), fx = fxToEur ? fxToEur(q.cur || "EUR") : 1; if (!r || r.est || !(fx > 0)) return;
      t.units = Math.round(t.fiat / (r.price * fx) * 1e4) / 1e4; t.est = false; n++;
    });
    return { days: days, changed: n };
  }
  /* Konto mit Zinsen: rate in % im Jahr, credit = Gutschrift 'month' (Standard) | 'quarter' | 'year', tax = Steuer auf die Zinsen in %.
     Gerechnet wird taggenau ab dem Stand. Zum Vermögen zählen nur gutgeschriebene Zinsen, wie auf dem Kontoauszug.
     → {now, credited, next: {date, amount}, year}; der Dienst rechnet genauso (server/vermoegen.py). */
  var CREDIT = { month: 1, quarter: 3, year: 12 };
  function savings(it, today) {
    var t = isoDay(today), v = +it.value || 0, r = (+it.rate || 0) / 100 * (1 - (+it.tax || 0) / 100), bal = v, s = standDay(it, today), step = CREDIT[it.credit] || 1;
    if (!(v > 0) || !(r > 0)) return { now: v, credited: 0, next: null, year: 0 };
    var y = +s.slice(0, 4), m = Math.ceil(+s.slice(5, 7) / step) * step;
    for (; ; m += step) {
      if (m > 12) { m -= 12; y++; }
      var e = isoDay(new Date(Date.UTC(y, m, 0))), days = (Date.parse(e) - Date.parse(s)) / 864e5, len = (Date.UTC(y + 1, 0, 1) - Date.UTC(y, 0, 1)) / 864e5, z = bal * r * days / len;
      if (e > t) return { now: bal, credited: bal - v, next: { date: e, amount: z }, year: bal * r };
      bal += z; s = e;
    }
  }
  /* Frühere Kontostände für den Abgleich in „Mein Plan“: it.stands = [{date, value, rate, credit, tax}]. standLog hebt den bisherigen Stand auf,
     bevor ein neuer gilt; eine Korrektur am selben Tag ersetzt ihn. */
  function standLog(it, today) {
    var d = standDay(it, today); if (!(+it.value > 0) || !it.date || d === isoDay(today)) return;
    it.stands = (it.stands || []).filter(function (s) { return s.date !== d; }).concat([{ date: d, value: +it.value, rate: +it.rate || 0, credit: it.credit || "month", tax: it.tax || "" }]).slice(-120);
  }
  function stands(it, today) {   // alle bekannten Stände der Reihe nach, samt dem heutigen
    var cur = it.date ? [{ date: standDay(it, today), value: +it.value || 0, rate: +it.rate || 0, credit: it.credit, tax: it.tax }] : [];
    return (it.stands || []).filter(function (s) { return !cur.length || s.date !== cur[0].date; }).concat(cur).sort(function (a, b) { return a.date < b.date ? -1 : 1; });
  }
  function histFresh(it, today) { return !!it.hist && it.hist.month === ym(today) && Object.keys(it.hist.y || {}).length > 0; }
  function value(it, today, fxToEur) {
    if (hasTx(it)) return etfAt(it, isoDay(today), today, fxToEur).value;
    if (it.type === "kredit") return loan(it, today).now;
    if (it.type === "konto") return savings(it, today).now;
    if (it.type === "immobilie") return property(it, today);
    if (it.type === "etf" && +it.units > 0 && +it.lastPrice > 0) return +it.units * +it.lastPrice * (fxToEur ? fxToEur(it.lastCur || "EUR") : 1);
    return +it.value || 0;
  }
  /* Übersicht: btcEur = Bitcoin-Wert in EUR */
  function summary(data, btcEur, today, fxToEur) {
    today = today || new Date();
    var by = {}, assets = 0, debt = 0;
    (data.items || []).forEach(function (it) {
      var v = value(it, today, fxToEur); if (!TYPES[it.type]) return;
      by[it.type] = (by[it.type] || 0) + v;
      if (TYPES[it.type].debt) debt += v; else assets += v;
    });
    var gross = assets + (btcEur || 0), share = gross > 0 ? (btcEur || 0) / gross : 0, t = data.target != null && data.target !== "" ? +data.target / 100 : null;
    return { by: by, assets: assets, btc: btcEur || 0, gross: gross, debt: debt, net: gross - debt, share: share, target: t,
      // Betrag, um den der Bitcoin-Anteil vom Ziel abweicht (positiv = mehr Bitcoin als Ziel), bei gleichem Gesamtvermögen
      offTarget: t != null ? (btcEur || 0) - t * gross : null };
  }
  // Monatsstand für den Verlauf merken (pro Monat der letzte Stand)
  function remember(data, s, today) {
    var k = ym(today || new Date()), h = data.history || (data.history = {}), o = h[k];
    var n = { net: Math.round(s.net), btc: Math.round(s.btc), assets: Math.round(s.assets), debt: Math.round(s.debt), etf: Math.round(s.by.etf || 0),
      ids: (data.items || []).map(function (it) { return it.id; }) };   // welche Posten es damals schon gab
    if (o && JSON.stringify(o) === JSON.stringify(n)) return false;
    h[k] = n; return true;
  }
  /* Verlauf je Monat, auch rückwirkend. Berechnen lassen sich Bitcoin (Bestand × damaliger Kurs), Immobilien mit ihren Krediten und ETF mit Buchungen.
     Alles Übrige (Konten, Depots, …) steckt im Rest zwischen gespeichertem Monatsstand und Rechnung: zwischen zwei Ständen
     gleichmäßig verteilt, vor dem ersten Stand unverändert. Ein gespeicherter Monat ergibt so genau seinen Stand. */
  function monthAdd(m, n) { var t = +m.slice(0, 4) * 12 + +m.slice(5, 7) - 1 + n, y = Math.floor(t / 12), k = t % 12 + 1; return y + "-" + (k < 10 ? "0" : "") + k; }
  function monthEnd(m) { return new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)); }
  // Restschuld auch vor dem eingetragenen Stand (Tilgung zurückgerechnet)
  function loanAt(it, day, today) {
    var from = (it.date || ym(today)).slice(0, 7), n = monthsBetween(ym(day), from), bal = +it.balance || 0, r = (+it.rate || 0) / 100 / 12, pay = +it.payment || 0;
    if (n <= 0 || !(bal > 0)) return loan(Object.assign({}, it, { date: from }), day).now;
    for (var i = 0; i < n; i++) bal = (bal + pay + extraIn(it, monthAdd(from, -i))) / (1 + r);
    return bal;
  }
  // Immobilienwert auch vor dem eingetragenen Marktwert: vom Kaufpreis gleichmäßig dorthin, ohne Kaufpreis mit der Wertänderung zurück
  function propertyAt(it, day) {
    var own = +it.value > 0, buy = +it.buyPrice || 0, ms = function (m) { return Date.parse(m.slice(0, 7) + "-01"); };
    if (!own || !it.date || +day >= ms(it.date)) return property(it, day);
    if (buy > 0 && it.buyDate && ms(it.buyDate) < ms(it.date)) return buy * Math.pow(+it.value / buy, Math.max(0, day - ms(it.buyDate)) / (ms(it.date) - ms(it.buyDate)));
    return +it.value * Math.pow(1 + (+it.growth || 0) / 100, (day - ms(it.date)) / (365.25 * 864e5));
  }
  // Immobilie minus zugehörige Kredite. Vor dem Kauf zählt das eingesetzte Eigenkapital, sonst entstünde beim Kauf ein Sprung.
  function equityAt(p, items, day, today) {
    var since = p.buyDate || p.date, d0 = since ? new Date(since.slice(0, 7) + "-01") : today, d = day < d0 ? d0 : day;
    var ls = items.filter(function (x) { return x.type === "kredit" && x.linkTo === p.id; });
    var sum = function (f) { return ls.reduce(function (a, x) { return a + f(x); }, 0); };
    var debt = sum(function (x) { return loanAt(x, d, today); }), cap = Math.max(+p.buyPrice || Infinity, sum(function (x) { return +x.balance || 0; }));   // mehr als den Kaufpreis nicht zurückrechnen
    return propertyAt(p, d) - Math.min(debt, cap);
  }
  /* opts: btcNow (Wert heute in EUR), price(datum) in EUR, txs (Buchungen) oder btcManual, fx(währung) → EUR.
     Rückgabe: [{month, net, btc, etf, saved}] vom ersten Kauf bzw. Stand bis heute; saved = gespeicherter Monatsstand */
  function series(data, opts, today) {
    today = today || new Date();
    var now = ym(today), items = data.items || [], hist = data.history || {}, txs = (opts.txs || []).filter(function (t) { return t && t.date; });
    var known = items.filter(function (x) { return x.type === "immobilie" || hasTx(x); });
    var keys = Object.keys(hist).filter(function (k) { return k <= now && isFinite(hist[k].net); }).sort();
    if (!keys.length) return [];
    var starts = [keys[0]].concat(txs.map(function (t) { return t.date.slice(0, 7); }), known.map(function (p) { return ((p.type === "etf" ? sorted(p)[0].date : p.buyDate) || now).slice(0, 7); })).filter(function (m) { return m <= now; }).sort();
    var own = {}; if (txs.length) BN.ledger.monthly(txs, starts[0], now).forEach(function (r) { own[r.month] = Math.max(0, r.btc); });
    var day = function (m) { return m === now ? today : monthEnd(m); };
    var curves = {};
    var etfVal = function (p, m) {   // heute wie in der Liste, früher mit dem damaligen Kurs
      var e = etfAt(p, isoDay(day(m)), today, opts.fx); if (m === now) return e.value;
      var c = p.id in curves ? curves[p.id] : (curves[p.id] = etfCurve(p, today, opts.fx ? opts.fx((+p.lastPrice > 0 && p.lastCur) || "EUR") : 1));
      return c ? e.units * c.at(isoDay(day(m))) : e.value;
    };
    var calc = function (m, only) { return known.reduce(function (a, p) { return only && !only(p) ? a : a + (p.type === "etf" ? etfVal(p, m) : equityAt(p, items, day(m), today)); }, 0); };
    /* ETF-Linie: Depots mit Buchungen gerechnet, die übrigen mit dem gespeicherten Stand des Monats, sonst mit dem nächstliegenden davor bzw. dem ältesten.
       Den ETF-Wert merkt sich der Monatsstand erst seit 1.26; ohne ihn zählt der heutige Wert. */
    var isEtf = function (p) { return p.type === "etf"; }, ekeys = keys.filter(function (k) { return isFinite(hist[k].etf); }), other = {};
    var loose = items.filter(function (x) { return isEtf(x) && !hasTx(x); }).reduce(function (a, x) { return a + value(x, today, opts.fx); }, 0);
    ekeys.forEach(function (k) { var ids = hist[k].ids; other[k] = Math.max(0, hist[k].etf - calc(k, function (p) { return isEtf(p) && (!ids || ids.indexOf(p.id) >= 0); })); });
    var etfRest = function (m) { return m === now || !ekeys.length ? loose : other[ekeys.filter(function (k) { return k <= m; }).pop() || ekeys[0]]; };
    var rest = {};
    keys.forEach(function (k) {
      var o = hist[k], late = o.ids ? function (p) { return o.ids.indexOf(p.id) < 0; } : function () { return false; };   // später eingetragene Immobilien und ETF-Buchungen zählen auch damals schon
      rest[k] = o.net - (o.btc || 0) + calc(k, late) - calc(k);
    });
    var out = [], i = 0;
    for (var m = starts[0]; m <= now; m = monthAdd(m, 1)) {
      while (i < keys.length - 1 && keys[i + 1] <= m) i++;
      var a = keys[i], b = keys[i + 1], t = b && m > a ? monthsBetween(a, m) / monthsBetween(a, b) : 0;
      var btc = m === now ? opts.btcNow || 0 : txs.length ? own[m] * opts.price(day(m).toISOString().slice(0, 10)) : hist[m] ? hist[m].btc || 0 : (+opts.btcManual || 0) * opts.price(day(m).toISOString().slice(0, 10));
      out.push({ month: m, btc: btc, etf: calc(m, isEtf) + etfRest(m), net: btc + calc(m) + rest[a] + (b ? (rest[b] - rest[a]) * t : 0), saved: !!hist[m] });
    }
    return out;
  }
  // Gespeicherte Posten und Bitcoin-Bestand (aus „Bitcoin-Käufe“ oder von Hand)
  function toEur(cur) { var M = BN.model; return ({ EUR: 1, USD: 1, CHF: 1 })[cur] ? M.fx("EUR") / M.fx(cur) : NaN; }
  function data() { var d = BN.store.get("vermoegen", null); return d && d.items ? d : { items: [], target: null, btcManual: 0, history: {} }; }
  function btcInfo(d) {
    var L = BN.ledger, txs = L ? L.store.ownTxs() : [];
    if (txs.length) { var r = L.compute(txs); return { btc: r.total, src: "ledger" }; }
    return { btc: +d.btcManual || 0, src: "manual" };
  }
  /* Angaben für die Rechner, in EUR. null = dazu ist nichts eingetragen, dann behält der Rechner seinen Startwert.
     etf = Wert aller Depots, etfSave = Raten der laufenden ETF-Sparpläne, rent = Mieteinnahmen aller Immobilien (0, wenn keine vermietet ist, etwa beim selbst bewohnten Haus), konto = Konten und Bargeld samt gutgeschriebener Zinsen
     Gehört ein Posten zu einem Topf in „Mein Plan“, zählt dessen Zweck: Geld für Sondertilgungen oder spätere Ausgaben ist für den Ruhestand nicht da und fehlt hier ganz,
     ein Notgroschen im ETF zählt bei den Konten. Als Sparrate gilt die Rate des Topfes in zwölf Monaten, so ist eine baldige Änderung schon drin. */
  function forCalc(d, today, fxToEur, plan) {
    today = today || new Date();
    var A = BN.anlageplan, P = A ? plan || A.data() : null;
    var now = ym(today), out = { etf: null, etfSave: null, rent: null, konto: null };
    var add = function (k, v) { if (v > 0) out[k] = (out[k] || 0) + v; };
    (d.items || []).forEach(function (it) {
      var pot = P && (it.type === "konto" || it.type === "etf") ? A.potOf(P, d.items, it) : null, use = pot && pot.use;
      if (use === "kredit" || use === "ausgabe") return;
      if (it.type === "konto") add("konto", value(it, today, fxToEur));
      if (it.type === "immobilie") { out.rent = out.rent || 0; add("rent", +it.rent); }
      if (it.type !== "etf") return;
      var v = value(it, today, fxToEur), p = it.plan;
      add(use === "ruecklage" ? "konto" : "etf", isFinite(v) ? v : +it.value);   // Währung nicht umrechenbar: die Summe von Hand
      if (use === "ruecklage") return;
      if (pot && A.first(pot)) { add("etfSave", A.itemRate(pot, it, monthAdd(now, 12))); return; }
      if (p && p.start && p.start <= now && (!p.end || p.end >= now)) add("etfSave", planRate(p, now));
    });
    return out;
  }
  /* Selbst bewohnte Immobilie für den Verkauf im Haushaltsplan, in EUR: die wertvollste ohne Mieteinnahmen. null = keine eingetragen.
     loans = ids der zugeordneten laufenden Kredite, null = keiner ist zugeordnet; growth null = keine Wertänderung eingetragen */
  function homeForCalc(d, today) {
    today = today || new Date();
    var it = (d.items || []).filter(function (x) { return x.type === "immobilie" && !(+x.rent > 0) && property(x, today) > 0; }).sort(function (a, b) { return property(b, today) - property(a, today); })[0]; if (!it) return null;
    var ls = d.items.filter(function (x) { return x.type === "kredit" && x.linkTo === it.id && loan(x, today).now > 0; }).map(function (x) { return x.id; });
    return { name: it.name || "Immobilie", value: property(it, today), growth: +it.growth || null, loans: ls.length ? ls : null };
  }
  BN.vermoegen = { homeForCalc: homeForCalc, forCalc: forCalc, parseMonth: parseMonth, toEur: toEur, data: data, btcInfo: btcInfo, TYPES: TYPES, loan: loan, loanStart: loanStart, loanStep: loanStep, nextPay: nextPay, extraIn: extraIn, monthAdd: monthAdd, planDay: planDay, planDayTxt: planDayTxt, monthsBetween: monthsBetween, property: property, savings: savings, standLog: standLog, stands: stands, value: value, summary: summary, remember: remember, series: series, hasTx: hasTx, etfAt: etfAt, etfCurve: etfCurve, propertyAt: propertyAt, etfGain: etfGain, soldOn: soldOn, splitSold: splitSold, planDue: planDue, planRate: planRate, applyHist: applyHist, histFresh: histFresh, dayPrice: dayPrice, standDay: standDay };
})(typeof window !== "undefined" ? window : globalThis);
