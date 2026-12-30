/* FIRE-Rechner – benötigte Sparrate (Standard) oder frühestes Ausstiegsjahr. Reine Rechenlogik (ohne DOM).
   Laufende Kredite kommen ab dem Ausstieg zum Bedarf dazu (core/kredit.js).
   Ab dem Ausstieg deckt jedes Jahr: Renten + Miete (core/rente.js) → ETF → Bitcoin (Reihenfolge wie im Haushaltsplan). */
(function (root) {
  var BN = root.BN = root.BN || {}; BN.calc = BN.calc || {};

  // rate = Bitcoin-Gewinne, etf = ETF-Gewinne (Deutschland: Abgeltungsteuer nach 30 % Teilfreistellung); ohne etf gilt der eingetragene Steuersatz
  var TAX = {
    DE: { label: "Deutschland", rate: 26, etf: 18.4625 },
    AT: { label: "Österreich", rate: 27.5, etf: 27.5 },
    CH: { label: "Schweiz", rate: 0, etf: 0 },
    US: { label: "USA", rate: 15, etf: 15 },
    other: { label: "anderes Land", rate: 25 }
  };
  var DE_FREIGRENZE = 1000;

  var DEFAULTS = {
    calcMode: "rate",                // 'rate' = benötigte Sparrate bei festem Rentenalter | 'exit' = frühester Ausstieg bei fester Sparrate
    age: 40, birthYear: null, btc: 0,   // ist ein Geburtsjahr da, ergibt sich das Alter daraus
    retireAge: 60, needMonthly: 3000, endAge: 80,
    saveRate: 500, saveIncrease: 0, inflation: 3, needBase: "today",   // Bedarf in Kaufkraft von heute oder ('retire') des ersten Rentenjahrs
    tax: "DE", taxRate: 26, taxEtf: null, hold: true, costBasis: 0, startTaxFree: true, atAlt: false,   // taxEtf null = üblicher Satz des Landes; costBasis 0 = unbekannt: der ganze Erlös zählt als Gewinn; atAlt = AT: Bestand vor 1.3.2021 gekauft
    etf: 0, etfSave: 0, etfReturn: 5, rent: 0, rentIndex: true,
    pension1: 0, pensionAge1: 67, pensionIndex: true, pensionRise: 0, pensionStart1: null, pensionStart2: null, birthMonth: "", birthFirst: false, partnerBirthMonth: "", partnerBirthFirst: false, taxIncome: 0, kv1: 0,   // gesetzliche Rente und Krankenversicherung bis dahin, wie im Haushaltsplan
    partner: false, partnerAge: null, partnerBirthYear: null, pension2: 0, pensionAge2: 67, kv2: 0,
    pensionHave1: 0, pensionHave2: 0, pensionCut: false,
    bufferYears: 0, safety: 1, floorCheck: false,
    exitMode: "auto", exitYear: null,
    model: "cycle", ownReturn: 8, fromToday: false, cur: "EUR",
    loans: [], loanMode: "run",   // Kredite aus dem Gesamtvermögen in EUR, siehe core/kredit.js
    events: [],          // [{type:'expense'|'income'|'parttime', year, to, amount}]
    custom: null, crashes: null
  };

  /* Bis 1.33.0 war ein Einstandskurs von 30.000 als Beispiel eingetragen, und in Österreich galt der Bestand ohne Rückfrage als steuerfreier Altbestand.
     Eingaben von damals erkennt man am fehlenden atAlt. */
  function upgrade(inp) {
    if (!inp || "atAlt" in inp) return inp;
    var I = Object.assign({ needBase: "retire" }, inp, { atAlt: false }); if (+I.costBasis === 30000) I.costBasis = 0;
    return I;
  }
  // Laufende Eingaben (kein gespeicherter Plan) von damals: Bedarf wie im Haushaltsplan in heutiger Kaufkraft
  function renew(inp) { return !inp || "atAlt" in inp ? inp : Object.assign(upgrade(inp), { needBase: "today" }); }

  // Ist ein Los (Kaufjahr ly) beim Verkauf im Jahr y steuerpflichtig?
  function taxable(country, ly, y) {
    if (country === "CH") return false;
    if (country === "DE") return ly >= y - 1;          // Haltefrist 1 Jahr (vereinfacht: Käufe des Vorjahrs gelten als < 1 Jahr)
    if (country === "AT") return ly !== -Infinity;     // Altbestand (vor 1.3.2021) steuerfrei
    return true;                                         // US (vereinfacht Langfrist-Satz), anderes Land
  }

  function etfRate(I) { var t = TAX[I.tax]; return (I.taxEtf != null ? +I.taxEtf : t && t.etf != null ? t.etf : +I.taxRate || 0) / 100; }

  /* Eine Simulation mit festem Ausstiegsjahr X (ab X keine Sparrate, Entnahmen ab X).
     prices[k] = Kurs (Währung) am 1.1. des Jahres y0+k, k = 0..n (n = Folgejahr für den Kaufkurs). */
  function simulate(I, X, prices, y0, n, rowsOut) {
    var cy = BN.model.currentYear(), country = I.tax, rate = country === "CH" ? 0 : (+I.taxRate || 0) / 100;
    var infl = (+I.inflation || 0) / 100, inc = (+I.saveIncrease || 0) / 100, ev = I.events || [];
    // Lose (FIFO)
    var lotY = [(country === "DE" && I.startTaxFree) || (country === "AT" && I.atAlt) ? -Infinity : cy], lotB = [+I.btc || 0], lotC = [+I.costBasis || 0], head = 0;
    var brokeYear = null, shortTotal = 0, tot = { saved: 0, savedEtf: 0, net: 0, tax: 0, income: 0, expense: 0, loan: 0, kv: 0, pension: 0 };
    var hasLoan = !!BN.kredit && BN.kredit.active(I), loanF = I.loanF || 1;   // loanF = Sicherheitsfaktor bei der Suche
    // ETF-Depot: der heutige Wert gilt als Einstand, Steuer fällt nur auf künftige Gewinne an
    var etf = +I.etf || 0, etfBas = etf, etfSave = 12 * (+I.etfSave || 0), rE = 1 + (+I.etfReturn || 0) / 100, tE = etfRate(I), rent = 12 * (+I.rent || 0);
    // Bedarf in Kaufkraft von heute (Basis aktuelles Jahr) oder ab Rentenbeginn (Basis Ausstiegsjahr)
    var infBase = I.needBase === "retire" ? X : cy;
    var btcAt = null, valAt = null, btcPre = null, valPre = null, etfPre = 0, btc = +I.btc || 0, lastNeed = 0, lastValue = 0;

    // Verkauf: netto-Betrag beschaffen; mutate=false = Probelauf
    function sell(net, P, y, r, mutate) {
      var got = 0, gross = 0, tax = 0, gain = 0, sold = 0, i = head, rest;   // gain: nur Gewinne, für die die Freigrenze gilt
      while (got < net - 1e-9 && i < lotB.length) {
        var b = lotB[i]; if (b <= 0) { i++; continue; }
        var nw = country === "DE" ? BN.model.holdTax(I, lotY[i]) : 0, q = nw || (taxable(country, lotY[i], y) ? r : 0), g = Math.max(0, P - lotC[i]), perNet = P - q * g;
        var need = (net - got) / perNet, take = need < b ? need : b;
        got += take * perNet; gross += take * P; sold += take;
        tax += take * q * g; if (!nw && taxable(country, lotY[i], y)) gain += take * g;
        if (mutate) { lotB[i] = b - take; if (lotB[i] <= 1e-12) { lotB[i] = 0; } }
        if (take >= b) i++;
      }
      if (mutate) { head = i; while (head < lotB.length && lotB[head] <= 0) head++; }
      rest = net - got;
      return { gross: gross, tax: tax, gain: gain, sold: sold, short: rest > 1e-6 ? rest : 0, net: got };
    }
    function withdraw(net, P, y) {
      if (net <= 0) return { gross: 0, tax: 0, sold: 0, short: 0, net: 0 };
      if (country === "DE" && rate > 0) {
        var probe = sell(net, P, y, 0, false);            // Freigrenze: Gewinn bei steuerfreiem Verkauf < 1.000 € → alles frei
        if (probe.gain < DE_FREIGRENZE) return sell(net, P, y, 0, true);
        return sell(net, P, y, rate, true);
      }
      return sell(net, P, y, rate, true);
    }
    function fromEtf(net, sum) {   // netto aus dem Depot, sum = [brutto, netto] wächst mit
      var d = etf > 0 && net > 0 ? BN.calc.haushalt.draw(etf, etfBas, tE, net) : [0, 0]; if (!(d[0] > 0)) return;
      etfBas *= 1 - d[0] / etf; etf -= d[0]; if (etf < 1e-6) etf = etfBas = 0;
      sum[0] += d[0]; sum[1] += d[1];
    }
    function buy(amount, P, y) { if (amount <= 0) return 0; var b = amount / P; lotY.push(y); lotB.push(b); lotC.push(P); btc += b; return b; }

    // Vom laufenden Jahr zählen die restlichen Monate zum heutigen Kurs, wie im Haushaltsplan. Eine Zeile gibt es dafür nicht
    var left = X > cy ? BN.calc.haushalt.restMonths() : 0;
    if (left > 0) {
      var pt = null, spot = prices.now || BN.model.D.spot.USD * BN.model.fx(I.cur);
      ev.forEach(function (e) { if (e.type === "parttime" && cy >= +e.year && cy <= +(e.to || e.year)) pt = +e.amount || 0; });
      var s0 = left * (pt != null ? pt : +I.saveRate || 0), e0 = pt != null ? 0 : left * (+I.etfSave || 0);
      buy(s0, spot, cy); tot.saved += s0; tot.savedEtf += e0;
      etfBas += e0; var g0 = Math.pow(rE * (prices.etf && prices.etf[cy] || 1), left / 24); etf = (etf * g0 + e0) * g0;
    }

    for (var k = 0; k < n; k++) {
      var y = y0 + k, P = prices[k], retired = y >= X;
      var needY = (+I.need || 0) * Math.pow(1 + infl, y - infBase);
      var save = 0, saveEtf = 0, rentY = 0, loanY = 0, kvY = 0, penY = 0, part = null, extraOut = 0, extraIn = 0;
      for (var j = 0; j < ev.length; j++) {
        var e = ev[j], a = +e.amount || 0;
        if (e.type === "parttime" && y >= +e.year && y <= +(e.to || e.year)) part = a;
        else if (e.type === "expense" && +e.year === y) extraOut += a;
        else if (e.type === "income" && +e.year === y) extraIn += a;
      }
      var netW = 0, bought = 0;
      if (!retired) {
        save = 12 * (part != null ? part : (+I.saveRate || 0) * Math.pow(1 + inc, k));
        bought = buy(save, P, y);   // Sparrate des Jahres zum Kurs am 1.1. (wie im Sparplan-Rechner)
        tot.saved += save;
        saveEtf = part != null ? 0 : etfSave * Math.pow(1 + inc, k);   // in Teilzeit zählt nur die dort eingetragene Rate
        tot.savedEtf += saveEtf;
      } else {
        rentY = rent * (I.rentIndex ? Math.pow(1 + infl, y - cy) : 1);   // Miete in heutigen Beträgen
        if (hasLoan) loanY = loanF * BN.kredit.due(I, y, X, y0 + n - 1);
        tot.loan += loanY;
        var pen = BN.rente.year(I, y, X); penY = pen.p1 + pen.p2; kvY = loanF * pen.kv;   // der Sicherheitsfaktor gilt auch für die Krankenversicherung
        tot.kv += kvY; tot.pension += Math.min(penY, needY + loanY + kvY);
        netW = Math.max(0, needY + loanY + kvY - (part != null ? 12 * part : 0) - penY - rentY);
      }
      if (extraIn > 0) { bought += buy(extraIn, P, y); tot.income += extraIn; }
      if (y === X && btcPre == null) { btcPre = btc; valPre = btc * P + etf; etfPre = etf; }
      // Zuerst aus dem ETF-Depot, der Rest aus Bitcoin. Gespart und ausgegeben wird übers Jahr verteilt, gerechnet zur Jahresmitte wie im Haushaltsplan:
      // halbe Rendite, Sparraten und Entnahme, halbe Rendite. Nur die Ablösung von Krediten ist schon am 1.1. fällig
      var target = netW + extraOut, half = Math.sqrt(rE * (prices.etf && prices.etf[y] || 1)), d = [0, 0];
      if (I.loanMode === "payoff" && loanY > 0) fromEtf(Math.min(target, loanY), d);
      etf = etf * half + saveEtf; etfBas += saveEtf;
      fromEtf(target - (I.loanMode === "payoff" ? Math.min(target, loanY) : 0), d);
      etf *= half;
      var w = withdraw(target - d[1], P, y);
      btc -= w.sold; if (btc < 1e-12) btc = 0;
      tot.net += w.net + d[1]; tot.tax += w.tax + d[0] - d[1]; tot.expense += extraOut;
      if (w.short > 0) { shortTotal += w.short; if (brokeYear == null) brokeYear = y; }
      if (y === X) { btcAt = btc; valAt = btc * P + etf; }
      if (y === X - 1) { btcPre = btc; valPre = btc * P + etf; etfPre = etf; }   // Bestand bei Renteneintritt, bewertet mit dem Kurs des letzten Sparjahres
      lastNeed = needY; lastValue = btc * P + etf;
      if (rowsOut) rowsOut.push({
        year: y, age: +I.age + (y - cy), retired: retired, price: P, need: retired ? needY + loanY + kvY : 0, loan: loanY, kv: kvY, pension: Math.min(penY, needY + loanY + kvY), saved: save, bought: bought,
        target: target, net: w.net + d[1], fromEtf: d[1], rent: Math.max(0, Math.min(rentY, needY + loanY + kvY - penY)), savedEtf: saveEtf, gross: w.gross + d[0], tax: w.tax + d[0] - d[1], sold: w.sold, short: w.short, extraIn: extraIn, extraOut: extraOut,
        part: part, btc: btc, btcValue: btc * P, etfValue: etf, value: btc * P + etf
      });
    }
    var bufferNeed = (+I.bufferYears || 0) * lastNeed;
    return {
      brokeYear: brokeYear, short: shortTotal, endBtc: btc, endValue: lastValue, lastNeed: lastNeed,
      bufferNeed: bufferNeed, bufferOk: lastValue >= bufferNeed - 1e-6, btcAtExit: btcAt, valueAtExit: valAt, btcAtRetire: btcPre, valueAtRetire: valPre, etfAtRetire: etfPre, totals: tot
    };
  }

  function priceArray(opt, y0, n, fx) {
    var a = new Array(n + 1);
    for (var k = 0; k <= n; k++) a[k] = BN.model.priceUSD(y0 + k, opt) * fx;
    a.now = BN.model.priceUSD(y0 - 1, opt) * fx;   // laufendes Jahr: heutiger Kurs
    return a;
  }

  // Suche des frühesten tragfähigen Ausstiegsjahrs (ohne Crash/Override → bleibt im Stress-Test fest)
  var cache = new Map();
  function keyOf(tag, I, y0, n, fx, extra) {
    return JSON.stringify([tag, extra, I.age, I.btc, I.saveRate, I.saveIncrease, I.need, I.inflation, I.needBase, I.endAge, I.tax, I.taxRate, I.taxEtf, I.hold, I.costBasis, I.startTaxFree, I.atAlt,
      I.etf, I.etfSave, I.etfReturn, I.rent, I.rentIndex, I.pension1, I.pensionAge1, I.pensionIndex, I.taxIncome, I.kv1, I.partner, I.partnerAge, I.pension2, I.pensionAge2, I.kv2, I.pensionHave1, I.pensionHave2, I.pensionCut, I.pensionRise, I.pensionStart1, I.pensionStart2, I.birthMonth, I.birthFirst, I.partnerBirthMonth, I.partnerBirthFirst, I.bufferYears, I.safety, I.floorCheck, I.model, I.ownReturn, I.fromToday, BN.model.PL.floor, I.custom, I.cur, I.events, I.loans, I.loanMode, y0, n, fx, BN.model.D.spot.USD, BN.model.todayDay()]);
  }
  function remember(key, v) { if (cache.size > 60) cache.clear(); cache.set(key, v); return v; }
  /* Tragfähig = das Geld reicht auch dann, wenn jedes Jahr Sicherheitsfaktor × Bedarf entnommen wird (wie die Referenz).
     Angezeigt wird danach der Verlauf mit dem echten Bedarf; der Überschuss ist der Sicherheitsabstand. */
  function viableAt(I, X, base, floor, y0, n) {
    var f = Math.max(1, +I.safety || 1);
    if (f !== 1) I = Object.assign({}, I, { need: I.need * f, loanF: f, events: (I.events || []).map(function (e) { return e.type === "expense" ? Object.assign({}, e, { amount: (+e.amount || 0) * f }) : e; }) });
    var s = simulate(I, X, base, y0, n, null);
    if (s.brokeYear != null || !s.bufferOk) return false;
    return !(floor && simulate(I, X, floor, y0, n, null).brokeYear != null);
  }
  /* Kleinste Sparrate pro Monat (auf ganze Einheiten aufgerundet), mit der der Plan bei Ausstieg X tragfähig ist; null = nicht erreichbar */
  function searchRate(I, X, y0, n, fx, crashes) {
    var key = keyOf("rate", I, y0, n, fx, crashes ? [X, crashes] : X);
    if (cache.has(key)) return cache.get(key);
    var base = priceArray({ model: I.model, own: I.ownReturn, fromToday: I.fromToday, custom: I.custom, crashes: crashes || null }, y0, n, fx);
    var floor = I.floorCheck ? priceArray({ model: "floor" }, y0, n, fx) : null;
    var J = Object.assign({}, I), test = function (r) { J.saveRate = r; return viableAt(J, X, base, floor, y0, n); };
    if (test(0)) return remember(key, 0);
    if (X <= y0) return remember(key, null);              // keine Sparjahre mehr
    var lo = 0, hi = 100;
    while (!test(hi)) { lo = hi; hi *= 2; if (hi > 1e8) return remember(key, null); }
    while (hi - lo > 0.5) { var mid = (lo + hi) / 2; if (test(mid)) hi = mid; else lo = mid; }
    var r = Math.ceil(hi);
    while (r > 0 && test(r - 1)) r--;
    return remember(key, r);
  }
  function search(I, y0, n, fx) {
    var key = keyOf("exit", I, y0, n, fx, null);
    if (cache.has(key)) return cache.get(key);
    var base = priceArray({ model: I.model, own: I.ownReturn, fromToday: I.fromToday, custom: I.custom }, y0, n, fx);
    var floor = I.floorCheck ? priceArray({ model: "floor" }, y0, n, fx) : null;
    var found = null;
    for (var X = y0; X <= y0 + n - 1; X++) if (viableAt(I, X, base, floor, y0, n)) { found = X; break; }
    return remember(key, found);
  }

  // Jahre bis zum Planungsalter (letztes Jahr: Alter = Planungsalter), mit Partner bis beide es erreicht haben
  function horizon(I) { return Math.max(1, Math.round(I.endAge - (I.partner && I.partnerAge != null ? Math.min(I.age, I.partnerAge) : I.age))); }

  // etfYear (optional): { jahr: Faktor } auf die ETF-Rendite dieses Jahres. Sparrate und Ausstieg werden weiter mit fester Rendite gesucht
  function run(inp, priceOverride, etfYear) {
    var m = BN.model, I = m.ages(Object.assign({}, DEFAULTS, inp));
    var cy = m.currentYear(), y0 = cy + 1, fx = m.fx(I.cur);
    I.need = 12 * (+I.needMonthly || 0);                             // intern: Jahresbedarf
    var n = horizon(I);
    var rateMode = I.calcMode !== "exit", auto, found, X, needRate = null, noRes = null;
    if (rateMode) {
      auto = false;
      X = Math.max(y0, Math.min(y0 + n - 1, cy + Math.round(+I.retireAge - +I.age)));
      needRate = searchRate(I, X, y0, n, fx);
      found = needRate != null;
      I.saveRate = needRate != null ? needRate : 0;
    } else {
      auto = I.exitMode !== "fixed" || !I.exitYear;
      found = auto ? search(I, y0, n, fx) : null;
      // Zum Vergleich: frühestes Jahr ohne Sicherheitsfaktor und Puffer (nicht in den Verläufen des Monte Carlo)
      if (auto && !priceOverride && (+I.safety > 1 || +I.bufferYears > 0)) noRes = { year: search(Object.assign({}, I, { safety: 1, bufferYears: 0 }), y0, n, fx) };
      var fallback = Math.min(y0 + n - 1, Math.max(y0, cy + Math.max(0, 67 - +I.age)));
      X = auto ? (found != null ? found : fallback) : Math.max(y0, Math.min(y0 + n, +I.exitYear));
    }
    var opt = { model: I.model, own: I.ownReturn, fromToday: I.fromToday, custom: I.custom, crashes: I.crashes, override: priceOverride };
    var prices = priceArray(opt, y0, n, fx), rows = []; prices.etf = etfYear || null;
    var s = simulate(I, X, prices, y0, n, rows);
    for (var k = 0; k < rows.length; k++) rows[k].phase = I.model === "cycle" ? (rows[k].year > cy + 1 ? m.phase(rows[k].year) : "Start") : BN.model.label(I.model).replace(" (Power Law)", "");
    return {
      input: I, rows: rows, startYear: y0, endYear: y0 + n - 1,
      mode: rateMode ? "rate" : "exit", needRate: needRate, rateFound: rateMode ? found : null, saveRate: I.saveRate,
      auto: auto, found: auto ? found != null : null, exitYear: X, exitAge: +I.age + (X - cy),
      noReserve: noRes,   // {year} oder null, wenn keine Reserve eingestellt ist; year null = auch ohne Reserve kein Jahr
      brokeYear: s.brokeYear, short: s.short, endBtc: s.endBtc, endValue: s.endValue, endValueReal: s.endValue / Math.pow(1 + (+I.inflation || 0) / 100, y0 + n - 1 - cy), lastNeed: s.lastNeed,
      bufferNeed: s.bufferNeed, bufferOk: s.bufferOk, btcAtExit: s.btcAtExit, valueAtExit: s.valueAtExit, btcAtRetire: s.btcAtRetire, valueAtRetire: s.valueAtRetire, etfAtRetire: s.etfAtRetire, firstNeed: I.need * Math.pow(1 + (+I.inflation || 0) / 100, I.needBase === "retire" ? 0 : X - cy), totals: s.totals,
      loan: BN.kredit ? BN.kredit.retire(I, X, y0 + n - 1) : null, endDefl: Math.pow(1 + (+I.inflation || 0) / 100, y0 + n - 1 - cy),
      viable: s.brokeYear == null && s.bufferOk,
      ok: s.brokeYear == null
    };
  }

  /* Sparrate für den Ernstfall: kleinste Rate, mit der der Plan auch einen Crash von −75 % (zum Vorjahr)
     genau im Ausstiegsjahr übersteht, Erholung in 4 Jahren – wie „Crash zum ungünstigsten Zeitpunkt“ im Stress-Test */
  function crashRate(inp) {
    var m = BN.model, I = m.ages(Object.assign({}, DEFAULTS, inp)), cy = m.currentYear(), y0 = cy + 1, fx = m.fx(I.cur);
    I.need = 12 * (+I.needMonthly || 0);
    var n = horizon(I);
    var X = Math.max(y0, Math.min(y0 + n - 1, cy + Math.round(+I.retireAge - +I.age)));
    return searchRate(I, X, y0, n, fx, (I.crashes || []).concat([{ year: X, depth: 0.75, recovery: 4 }]));
  }

  BN.calc.fire = { TAX: TAX, etfRate: etfRate, DEFAULTS: DEFAULTS, upgrade: upgrade, renew: renew, run: run, crashRate: crashRate, simulate: simulate, taxable: taxable, _cache: cache };
})(typeof window !== "undefined" ? window : globalThis);
