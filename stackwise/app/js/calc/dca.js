/* Sparplan-Rechner (monatlicher Sparplan) – reine Rechenlogik (ohne DOM).
   Bitcoin und ETF laufen nebeneinander, jeder mit eigener Rate. btc, invested, valueEnd, avgPrice und startValue im Ergebnis meinen nur Bitcoin,
   etf nur den ETF, total beide zusammen. Ohne ETF ist total gleich Bitcoin. Der ETF wächst mit fester Rendite, auch in der Vergangenheit. */
(function (root) {
  var BN = root.BN = root.BN || {}; BN.calc = BN.calc || {};

  var DEFAULTS = {
    rate: 500, startMonth: 1, startYear: null, years: 10, startBtc: 0, startAmount: 0, increase: 0,
    goalBtc: 0,                      // Sparziel in BTC (0 = aus)
    etfSave: 0, etf: 0, etfReturn: 5, taxEtf: null, etfTaxSeen: true, hold: true, // ETF-Sparplan daneben: Rate pro Monat, Depot zum Start, Rendite % p. a. (wie FIRE und Haushaltsplan), Steuer auf Gewinne in % (null = ohne)
    spOn: true, spReturn: 10,        // Vergleich S&P 500 (Rendite % p. a.)
    model: "cycle", ownReturn: 8, fromToday: false, cur: "EUR",
    events: [],          // [{type:'pause'|'rate'|'buy'|'etfRate'|'etfBuy', year, to, amount}]
    custom: null, crashes: null
  };
  var MONTHS = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];

  /* Kurs für einen Monatsanfang: Vergangenheit = echter Kurs (Historie),
     Projektion = Modellkurs des Jahres am 1.1. für alle Monate dieses Jahres . Jahreswerte gecacht. */
  function monthPricer(opt, y0, y1, fx) {
    var m = BN.model, today = m.todayDay(), yp = [], n = y1 - y0 + 2;
    for (var i = 0; i < n; i++) yp.push(NaN);
    function py(y) { var k = y - y0; if (k < 0 || k >= n) return m.priceUSD(y, opt); if (yp[k] !== yp[k]) yp[k] = m.priceUSD(y, opt); return yp[k]; }
    var f = function (y, mo) { // mo 0..11
      if (mo >= 12) { y += Math.floor(mo / 12); mo = mo % 12; }
      var d = m.daysSince(Date.UTC(y, mo, 1));
      if (d <= today) return m.histUSD(d) * fx;
      return py(y) * fx;
    };
    f.year = function (y) { return py(y) * fx; };
    return f;
  }

  // etfYear (optional): { jahr: Faktor } auf die ETF-Rendite dieses Jahres, für Zufallsverläufe mit schwankenden Kursen
  function run(inp, priceOverride, etfYear) {
    var m = BN.model, I = Object.assign({}, DEFAULTS, inp);
    var cy = m.currentYear(), today = m.todayDay(), y0 = +(I.startYear || cy + 1), mo0 = Math.min(12, Math.max(1, +I.startMonth || 1)) - 1;
    var N = Math.max(1, Math.round(+I.years * 12)), fx = m.fx(I.cur);
    var endIdx = mo0 + N, yEndDate = y0 + Math.floor(endIdx / 12), moEnd = endIdx % 12;   // 1. des Monats nach dem letzten Kauf
    var endDay = m.daysSince(Date.UTC(yEndDate, moEnd, 1)), endInPast = endDay <= today;
    var opt = { model: I.model, own: I.ownReturn, fromToday: I.fromToday, custom: I.custom, crashes: I.crashes, override: priceOverride };
    var P = monthPricer(opt, y0, yEndDate, fx);
    var ev = I.events || [], inc = (+I.increase || 0) / 100;
    var spOn = !!I.spOn, spM = Math.pow(1 + (+I.spReturn || 0) / 100, 1 / 12), sp = 0;
    var etfOn = usesEtf(I), etfM = Math.pow(1 + (+I.etfReturn || 0) / 100, 1 / 12), etfStart = +I.etf || 0, etf = etfStart, etfInv = 0;
    var tE = (+I.taxEtf || 0) / 100, spDep = 0;
    // Steuer auf den Gewinn, als würde zu diesem Zeitpunkt alles verkauft; das Depot zum Start zählt mit seinem Wert als Einsatz
    function net(v, paid) { return v - tE * Math.max(0, v - paid); }
    function etfGrow(y) { var x = etfYear && etfYear[y]; return x ? etfM * Math.pow(x, 1 / 12) : etfM; }   // Rendite eines Monats im Jahr y
    var goal = +I.goalBtc || 0, goalYear = null;
    var bN = 0, paidN = 0;   // Käufe, für die keine Haltefrist gilt
    var btc = +I.startBtc || 0, invested = 0, bought = 0, rows = [], row = null;
    var startPrice = P(y0, mo0), startValue = btc * startPrice;
    var minP = Infinity, maxP = 0;

    // Bewertungskurs eines Jahres: Projektion = Kurs dieses Jahres (1.1.); Vergangenheit = echter Kurs zum Jahresende (bzw. heute)
    function valuePrice(y, isEnd) {
      if (isEnd && endInPast) return P(yEndDate, moEnd);
      if (y > cy) return P.year(y);
      var d = m.jan1(y + 1);
      return d <= today ? m.histUSD(d) * fx : m.spot(I.cur);
    }
    function rateFor(t, y, start, type) { // Sparrate in Monat t (Kalenderjahr y); type = Ereignis, das sie ändert
      var base = +start || 0, from = -Infinity, k = Math.floor(t / 12);
      for (var j = 0; j < ev.length; j++) {
        var e = ev[j];
        if (e.type === "pause" && y >= +e.year && y <= +(e.to || e.year)) return 0;
        if (e.type === type && y >= +e.year && +e.year >= from) { base = +e.amount; from = +e.year; k = Math.max(0, y - Math.max(+e.year, y0)); }
      }
      return base * Math.pow(1 + inc, k);
    }
    function closeRow(isEnd) {
      if (!row) return;
      var vp = valuePrice(row.year, isEnd);
      row.btc = btc; row.invested = invested; row.valuePrice = vp; row.btcTax = m.HOLD.rate / 100 * Math.max(0, bN * vp - paidN); row.value = btc * vp - row.btcTax; row.sp = net(sp, startValue + etfStart + spDep);
      row.avgPrice = row.boughtBtc > 0 ? row.deposit / row.boughtBtc : 0;
      var eEnd = etf * etfGrow(row.year); row.etf = net(eEnd, etfInv + etfStart); row.etfTax = eEnd - row.etf; row.etfInvested = etfInv;   // ein Monat Rendite nach der letzten Einzahlung = Stand am 1. des Folgemonats
      row.total = row.value + row.etf; row.totalCapital = invested + startValue + etfInv + etfStart;
      row.multiple = row.totalCapital > 0 ? row.total / row.totalCapital : 0;
      if (goal > 0 && goalYear == null && btc >= goal - 1e-12) goalYear = row.year;
      rows.push(row);
    }
    for (var t = 0; t < N; t++) {
      var idx = mo0 + t, y = y0 + Math.floor(idx / 12), mo = idx % 12;
      if (!row || row.year !== y) {
        closeRow(false);
        row = { year: y, deposit: 0, boughtBtc: 0, oneOff: 0, etfDeposit: 0, etfOneOff: 0, paused: false, months: 0, phase: phaseLabel(I, y, cy) };
      }
      var p = P(y, mo), amt = rateFor(t, y, I.rate, "rate"), eAmt = etfOn ? rateFor(t, y, I.etfSave, "etfRate") : 0;
      if (amt === 0 && eAmt === 0) row.paused = true;
      if (t === 0 && +I.startAmount > 0) { amt += +I.startAmount; row.oneOff += +I.startAmount; }
      // Einmalkauf: im ersten Planmonat des Jahres
      if (t === 0 || mo === 0) for (var j = 0; j < ev.length; j++) {
        if (+ev[j].year !== y) continue;
        if (ev[j].type === "buy") { amt += +ev[j].amount; row.oneOff += +ev[j].amount; }
        if (ev[j].type === "etfBuy") { eAmt += +ev[j].amount; row.etfOneOff += +ev[j].amount; }
      }
      if (spOn) sp = t === 0 ? startValue + etfStart : sp * spM;    // S&P: startet mit dem Wert des Startbestands (Bitcoin und ETF); dann je Monat erst Rendite, dann Einzahlung
      if (amt > 0) { var b = amt / p; btc += b; bought += b; invested += amt; if (m.holdTax(I, y)) { bN += b; paidN += amt; } row.deposit += amt; row.boughtBtc += b; if (spOn) { sp += amt; spDep += amt; } }
      if (t > 0) etf *= etfGrow(mo ? y : y - 1);                            // wie beim S&P: erst Rendite, dann Einzahlung
      if (eAmt > 0) { etf += eAmt; etfInv += eAmt; row.etfDeposit += eAmt; if (spOn) { sp += eAmt; spDep += eAmt; } }
      row.months++;
      if (p < minP) minP = p; if (p > maxP) maxP = p;
    }
    if (spOn) sp *= spM;                                 // letzter Monat bis zum Enddatum
    closeRow(true);
    if (spOn) sp = rows[rows.length - 1].sp;             // nach Steuer
    var last = rows[rows.length - 1], endPrice = last.valuePrice, valueEnd = last.value, capital = invested + startValue;
    var etfEnd = last.etf, total = last.total, totalCap = last.totalCapital;
    return {
      input: I, rows: rows, startYear: y0, endYear: last.year, startMonth: mo0 + 1,
      endDate: { year: yEndDate, month: moEnd + 1 }, endInPast: endInPast, startsInPast: m.daysSince(Date.UTC(y0, mo0, 1)) <= today,
      btc: btc, boughtBtc: bought, invested: invested, startValue: startValue, capital: capital,
      valueEnd: valueEnd, btcTax: last.btcTax, endPrice: endPrice, valueToday: btc * m.spot(I.cur),
      avgPrice: bought > 0 ? invested / bought : 0, multiple: capital > 0 ? valueEnd / capital : 0,
      gain: valueEnd - capital, minPrice: minP, maxPrice: maxP,
      goal: goal, goalYear: goalYear,
      sp: spOn ? { on: true, rate: +I.spReturn || 0, value: sp, diff: total - sp } : { on: false },
      etf: { on: etfOn, rate: +I.etfReturn || 0, start: etfStart, invested: etfInv, capital: etfInv + etfStart, value: etfEnd, tax: last.etfTax, taxRate: tE * 100, gain: etfEnd - etfInv - etfStart },
      total: { invested: invested + etfInv, start: startValue + etfStart, capital: totalCap, value: total, gain: total - totalCap, multiple: totalCap > 0 ? total / totalCap : 0 },
      ok: total > totalCap
    };
  }
  function usesEtf(I) {
    return +I.etfSave > 0 || +I.etf > 0 || (I.events || []).some(function (e) { return (e.type === "etfRate" || e.type === "etfBuy") && +e.amount > 0; });
  }
  function phaseLabel(I, y, cy) {
    if (y <= cy) return "Historie";
    return I.model === "cycle" ? (y > cy + 1 ? BN.model.phase(y) : "Start") : BN.model.label(I.model).replace(" (Power Law)", "");
  }

  BN.calc.dca = { DEFAULTS: DEFAULTS, MONTHS: MONTHS, run: run, usesEtf: usesEtf, monthPricer: monthPricer };
})(typeof window !== "undefined" ? window : globalThis);
