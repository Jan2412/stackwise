/* Rechenlogik der Analyse-Seiten (Power Law, Altersvorsorge-Vergleich, Bitcoin vs. Welt). Ohne DOM, in Node testbar.
   Braucht BN.model, BN.sim, BN.market (für Power Law/Welt) und BN.calc.dca (monthPricer, für den Bitcoin-Pfad). */
(function (root) {
  var BN = root.BN = root.BN || {};
  var DAY = 864e5, G = Date.UTC(2009, 0, 1);
  function M() { return BN.model; }
  function jan1(y) { return (Date.UTC(y, 0, 1) - G) / DAY; }
  function yearOfDay(d) { return new Date(G + d * DAY).getUTCFullYear(); }

  /* ======================= Power Law ======================= */
  var ZONES = [
    { id: "Kaufzone", lo: 0, hi: 0.5, color: "#2f9e44" },
    { id: "Günstig", lo: 0.5, hi: 0.8, color: "#82c91e" },
    { id: "Fair", lo: 0.8, hi: 1.5, color: "#868e96" },
    { id: "Teuer", lo: 1.5, hi: 2.5, color: "#e8a317" },
    { id: "Überhitzt", lo: 2.5, hi: Infinity, color: "#d6336c" }
  ];
  function zoneOf(mult) { for (var i = 0; i < ZONES.length; i++) if (mult < ZONES[i].hi) return ZONES[i]; return ZONES[ZONES.length - 1]; }
  // Vielfaches des Fair Value an Tag d bei Kurs usd
  function multAt(d, usd) { return usd / M().fairUSD(d); }

  // Wochenreihe mit Vielfachem (Daten bis maxDay)
  function plSeries(maxDay) {
    return BN.market.weekly().filter(function (r) { return r.usd > 0 && (maxDay == null || r.day <= maxDay); })
      .map(function (r) { return { day: r.day, usd: r.usd, mult: multAt(r.day, r.usd) }; });
  }
  // Anteil der Wochen in der Historie (bis maxDay), in denen das Vielfache ≤ mult war (0…1)
  function histPercentile(mult, maxDay) {
    var s = plSeries(maxDay); if (!s.length) return null;
    var n = 0; s.forEach(function (r) { if (r.mult <= mult) n++; });
    return n / s.length;
  }
  // Fit mit festem Exponenten b: bester Achsenabschnitt a = Mittel(log10 P − b·log10 d)
  function fitFixed(b, maxDay) {
    var s = plSeries(maxDay), sum = 0;
    s.forEach(function (r) { sum += Math.log10(r.usd) - b * Math.log10(r.day); });
    return { a: s.length ? sum / s.length : NaN, b: b, n: s.length };
  }
  function fairFrom(fit, d) { return Math.pow(10, fit.a + fit.b * Math.log10(d)); }
  // Jahresanfänge als Achsenmarken (Tage), für log-log auch nur ausgewählte Jahre
  function yearTicks(minDay, maxDay, log) {
    var out = [], y0 = yearOfDay(Math.max(1, minDay)), y1 = yearOfDay(maxDay);
    for (var y = y0; y <= y1 + 1; y++) {
      var d = jan1(y); if (d < minDay || d > maxDay || d <= 0) continue;
      if (log && y > 2016 && [2018, 2020, 2022, 2025, 2030, 2035, 2040].indexOf(y) < 0) continue;
      if (!log && maxDay - minDay > 4000 && y % 2) continue;
      out.push(d);
    }
    return out;
  }
  // Kurven-Stützstellen (log-gleichmäßig in Tagen)
  function curveDays(d0, d1, n) {
    var out = [], l0 = Math.log(d0), l1 = Math.log(d1);
    for (var i = 0; i < n; i++) out.push(Math.exp(l0 + (l1 - l0) * i / (n - 1)));
    return out;
  }

  /* Index k des Pfads (= 1.1. des Jahres startYear+k), der mindestens n Jahre ab heute abdeckt (Toleranz 15 Tage).
     Beispiel 20.12.2026: n = 1 → k = 2 (1.1.2028), weil der 1.1.2027 nur 12 Tage entfernt ist. */
  // Simulation in vollen Jahresschritten ab heute: Index n = n Jahre ab heute
  function horizonIndex(P, n) { return Math.max(1, Math.round(n)); }
  /* Zielkurs-Wahrscheinlichkeit aus Monte-Carlo-Pfaden P (BN.sim.paths):
     Anteil der Pfade, die targetUSD an mindestens einem 1.1. bis zum Stichtag erreichen. Stichtag je Horizont n Jahre =
     erster 1.1., der mindestens n Jahre ab heute liegt. horizons = [1,2,5,10]. */
  function targetProb(P, targetUSD, horizons, todayDay) {
    horizons = horizons || [1, 2, 5, 10];
    var td = todayDay != null ? todayDay : M().todayDay();
    var ks = horizons.map(function (n) { return horizonIndex(P, n, td); });
    var maxH = Math.min(P.W - 1, Math.max.apply(null, ks)), first = new Int32Array(maxH + 2), N = P.N;
    for (var p = 0; p < N; p++) {
      var o = p * P.W, k = 1;
      for (; k <= maxH; k++) if (P.usd[o + k] >= targetUSD) break;
      first[Math.min(k, maxH + 1)]++;
    }
    var cum = [0]; for (var k2 = 1; k2 <= maxH + 1; k2++) cum.push(cum[k2 - 1] + first[k2]);
    return horizons.map(function (hz, i) {
      var hh = Math.min(ks[i], maxH), y = P.startYear + hh;
      return { years: hz, k: hh, year: y, span: hh, prob: cum[hh] / N, capped: ks[i] > maxH };
    });
  }
  // Fächer: Perzentile je Jahr aus Pfaden (Jahre bis lastYear)
  function fan(P, lastYear, qs) {
    var pc = BN.sim.percentiles(P, qs || [0.05, 0.25, 0.5, 0.75, 0.95]), n = Math.min(pc.years.length, lastYear - P.startYear + 1);
    return { years: pc.years.slice(0, n), q: pc.q, v: pc.v.map(function (a) { return a.slice(0, n); }) };
  }

  /* Zyklen übereinander: mode 'halving' (Start am Halving-Tag) oder 'low' (Start am Zyklustief:
     tiefster Wochenkurs zwischen dem Zyklushoch (höchster Kurs 900–300 Tage vor dem Halving) und dem Halving; fürs nächste Halving bis heute).
     Rückgabe [{label, start (Tag), startUsd, pts:[{x: Tage seit Start, y: Vielfaches}], current}] */
  function cycles(mode, maxDays) {
    maxDays = maxDays || 1500;
    var w = plSeries(), mk = BN.market, hs = mk.HALVINGS.map(function (h) { return mk.dayOf(h.date); }), nh = mk.nextHalving().day, today = M().todayDay();
    var starts = [];
    if (mode === "low") {
      hs.concat([nh]).forEach(function (hd) {
        var to = Math.min(hd, today), peak = null, best = null;
        if (hd - 900 > today) return;
        w.forEach(function (r) { if (r.day >= hd - 900 && r.day <= Math.min(hd - 300, today) && (!peak || r.usd > peak.usd)) peak = r; });
        if (!peak) return;
        w.forEach(function (r) { if (r.day >= peak.day && r.day <= to && (!best || r.usd < best.usd)) best = r; });
        if (best && (!starts.length || best.day > starts[starts.length - 1].day + 365)) starts.push({ day: best.day, usd: best.usd, label: "Tief " + mk.dateOf(best.day).slice(0, 7) });
      });
    } else {
      hs.forEach(function (hd, i) {
        var r = null; w.forEach(function (x) { if (!r && x.day >= hd) r = x; });
        if (r) starts.push({ day: r.day, usd: r.usd, label: "Halving " + mk.HALVINGS[i].date.slice(0, 4) });
      });
    }
    return starts.map(function (s, i) {
      var pts = [];
      w.forEach(function (r) { var x = r.day - s.day; if (x >= 0 && x <= maxDays) pts.push({ x: x, y: r.usd / s.usd }); });
      return { label: s.label, start: s.day, startUsd: s.usd, pts: pts, current: i === starts.length - 1 };
    });
  }
  // Käufe (BN.ledger-Buchungen) als Punkte: Datum, Kaufkurs (USD), Zone am Kaufdatum (Marktkurs/Fair)
  function purchasePoints(txs) {
    var m = M(), td = m.todayDay();
    return (txs || []).filter(function (t) { return (t.type === "buy" || t.type === "start") && +t.btc > 0; }).map(function (t) {
      var d = m.daysSince(Date.parse(t.date + "T00:00:00Z")); if (!(d > 0)) return null;
      var mkt = d >= td - 0.5 ? m.D.spot.USD : m.histUSD(d);
      var paid = +t.fiat > 0 ? (+t.fiat / +t.btc) / m.fx(t.cur || "EUR") : mkt;
      var mult = multAt(d, mkt);
      return { day: d, date: t.date, btc: +t.btc, usd: paid, marketUsd: mkt, mult: mult, zone: zoneOf(mult).id };
    }).filter(Boolean).sort(function (a, b) { return a.day - b.day; });
  }

  /* ======================= Altersvorsorge-Vergleich ======================= */
  // Pfad-Vorlagen. cap/bonus in Landeswährung (ccy) je Jahr. bonus(Y) = Zuschuss für Jahresbeitrag Y (bereits gekappt).
  var PRODUCTS = {
    btc: { label: "Bitcoin", kind: "btc", color: "btc" },
    etf: { label: "ETF (MSCI World)", kind: "rate", ret: 8, color: "blue" },
    immo: { label: "Immobilie", kind: "immo", ret: 2, color: "teal" },
    gold: { label: "Gold", kind: "rate", ret: 7, color: "#9c7f2a" },
    bav: { label: "bAV", kind: "rate", ret: 3, ccy: "EUR", cap: 4248, bonusRate: 0.15, bonusText: "15 % Arbeitgeber-Zuschuss, gefördert bis 4 % der BBG ≈ 4.248 €/J (2027)", color: "violet" },
    ruerup: { label: "Rürup", kind: "rate", ret: 3, ccy: "EUR", cap: 32308, bonusRate: 0.42, bonusText: "42 % Steuerbonus, wieder angelegt, gefördert bis 32.308 €/J (2027)", color: "grey" },
    avd: { label: "Altersvorsorgedepot", kind: "rate", ret: 8, ccy: "EUR", cap: 1800, tiered: true, bonusText: "Zulage 50 % auf die ersten 360 €, 25 % bis 1.800 € Jahresbeitrag (max. 540 €/J, ab 2027)", color: "good" },
    bvg: { label: "BVG / Säule 2", kind: "rate", ret: 1.75, ccy: "CHF", cap: Infinity, bonusRate: 1, bonusText: "100 % Arbeitgeber-Beitrag", color: "violet" },
    s3a: { label: "Säule 3a", kind: "rate", ret: 4, ccy: "CHF", cap: 7258, bonusRate: 0.3, hardCap: true, bonusText: "30 % Steuerbonus; Einzahlung gesetzlich max. CHF 7.258/J", color: "good" },
    k401: { label: "401(k)", kind: "rate", ret: 8, ccy: "USD", cap: 24500, bonusRate: 0.5, hardCap: true, bonusText: "50 % Arbeitgeber-Match; Einzahlung gesetzlich max. $24.500/J", color: "violet" },
    roth: { label: "Roth IRA", kind: "rate", ret: 8, ccy: "USD", cap: 7500, bonusRate: 0, hardCap: true, bonusText: "keine Zulage, Erträge steuerfrei; Einzahlung gesetzlich max. $7.500/J", color: "good" },
    mix: { label: "Mix Bitcoin/ETF", kind: "mix", color: "debt", pro: true }
  };
  var COUNTRY_PATHS = {
    DE: ["btc", "etf", "immo", "gold", "bav", "ruerup", "avd", "mix"],
    AT: ["btc", "etf", "immo", "gold", "mix"],
    CH: ["btc", "etf", "immo", "gold", "bvg", "s3a", "mix"],
    US: ["btc", "etf", "immo", "gold", "k401", "roth", "mix"],
    other: ["btc", "etf", "immo", "gold", "mix"]
  };
  var VDEFAULTS = {
    rate: 500, years: 20, country: "DE", model: "cycle", ownReturn: 8, fromToday: false, cur: "EUR", floorOnly: false, real: false, inflation: 2,
    paths: ["btc", "etf", "immo", "gold", "avd"], ret: {}, mixShare: 50,
    start: 0,                        // Startkapital: fließt zu Beginn in jeden Pfad, bei der Immobilie ist es das Eigenkapital
    immoRate: 3.5, immoGrowth: 2
  };
  // Zulage für Jahresbeitrag Y (in Landeswährung des Produkts)
  function bonusFor(prod, Y) {
    if (prod.tiered) return 0.5 * Math.min(Y, 360) + 0.25 * Math.max(0, Math.min(Y, 1800) - 360);
    if (!prod.bonusRate) return 0;
    return prod.bonusRate * Math.min(Y, prod.cap == null ? Infinity : prod.cap);
  }
  // Umrechnung Landeswährung → Anzeigewährung (heutiger Kurs)
  function ccyFactor(from, to) { var m = M(); return m.fx(to) / m.fx(from); }

  /* Sparplan mit monatlicher Verzinsung: Startkapital zu Beginn, Einzahlung am Monatsanfang, dann ein Monat Rendite.
     Zulage einmal je Jahr am Jahresende (nach Dezember). Rückgabe je Jahr {year, k, deposit, bonus, value} */
  function ratePath(rate, years, retPct, bonusFn, start) {
    start = start || 0;
    var g = Math.pow(1 + retPct / 100, 1 / 12), bal = start, dep = start, bon = 0, rows = [];   // Jahresrendite wie in den anderen Rechnern, auf Monate verteilt
    for (var k = 1; k <= years; k++) {
      for (var mo = 0; mo < 12; mo++) { bal = (bal + rate) * g; dep += rate; }
      var b = bonusFn ? bonusFn(rate * 12 + (k === 1 ? start : 0)) : 0; bal += b; bon += b;
      rows.push({ k: k, deposit: dep, bonus: bon, value: bal });
    }
    return rows;
  }
  /* Bitcoin wie Sparplan-Rechner: Monatskäufe zum Modellkurs des Jahres (1.1.), im laufenden Jahr zum heutigen Kurs. Die erste Rate kommt im nächsten Monat,
     so zählen nur Monate, die wirklich noch kommen. Planjahr k endet nach 12·k Raten im Jahr cy + k und wird zu dessen Kurs am 1.1. bewertet. */
  function btcPath(rate, years, opt, cur, start, hold) {
    var m = M(), cy = m.currentYear(), mo0 = m.D.today.getUTCMonth() + 1, P = BN.calc.dca.monthPricer(opt, cy, cy + years + 1, m.fx(cur));
    var btc = start > 0 ? start / P.year(cy) : 0, dep = start || 0, rows = [], bN = 0, paidN = 0;   // Käufe, für die keine Haltefrist gilt
    for (var k = 1; k <= years; k++) {
      for (var mo = 0; mo < 12; mo++) { var i = mo0 + 12 * (k - 1) + mo, b = rate / P(cy, i); btc += b; dep += rate; if (m.holdTax({ hold: hold }, cy + Math.floor(i / 12))) { bN += b; paidN += rate; } }
      var px = P.year(cy + k), tax = m.HOLD.rate / 100 * Math.max(0, bN * px - paidN);   // wie beim ETF: als würde dann alles verkauft
      rows.push({ k: k, deposit: dep, bonus: 0, value: btc * px - tax, tax: tax, btc: btc, price: px });
    }
    return rows;
  }
  /* Immobilie, Eigenkapital-Sicht (vereinfachtes Annuitätenmodell): Kauf sofort zu Planbeginn.
     Eigenkapital = Startkapital (auch 0, dann ist der Kauf voll finanziert). Das Darlehen ist so groß, dass die Monatsrate = Sparrate ist
     und es bis zum Ende genau getilgt wird. Kaufpreis K = Startkapital + Darlehen, Wert = K × (1+Wertsteigerung)^t − Restschuld.
     Annahmen: Miete/Nutzungswert deckt Nebenkosten und Instandhaltung, keine Kaufnebenkosten, keine Steuern. */
  function immoPath(rate, years, start, ratePct, growthPct) {
    var N = years * 12, i = ratePct / 100 / 12, gm = Math.pow(1 + growthPct / 100, 1 / 12);
    var loan = rate * (i > 0 ? (1 - Math.pow(1 + i, -N)) / i : N), K = start + loan, debt = loan, rows = [];
    for (var t = 1; t <= N; t++) {
      debt = Math.max(0, debt * (1 + i) - rate);
      if (t % 12 === 0) {
        if (debt < 1e-6 * Math.max(1, K)) debt = 0;
        var prop = K * Math.pow(gm, t);
        rows.push({ k: t / 12, deposit: start + rate * t, bonus: 0, value: prop - debt, debt: debt, propValue: prop });
      }
    }
    return { rows: rows, price: K, loan: loan, annuity: loan > 0 ? rate : 0, equity0: start, ltvActual: K > 0 ? loan / K : 0 };
  }

  function compare(inp, priceOverride) {
    var m = M(), I = Object.assign({}, VDEFAULTS, inp), cy = m.currentYear(), y0 = cy + 1, mo1 = m.D.today.getUTCMonth() + 1;   // erste Rate im nächsten Monat; Planjahr k endet im Jahr cy + k
    var n = Math.max(1, Math.min(50, Math.round(+I.years || 1))), rate = Math.max(0, +I.rate || 0), start = Math.max(0, +I.start || 0), cur = I.cur || "EUR";
    var allowed = COUNTRY_PATHS[I.country] || COUNTRY_PATHS.other;
    var ids = (I.paths || []).filter(function (id) { return allowed.indexOf(id) >= 0; });
    var opt = { model: I.floorOnly ? "floor" : I.model, own: I.ownReturn, fromToday: I.fromToday && !I.floorOnly, custom: I.custom, crashes: I.crashes, override: priceOverride };
    var infl = I.real ? (+I.inflation || 0) / 100 : 0;
    function ret(id) { var r = I.ret && I.ret[id] != null ? +I.ret[id] : PRODUCTS[id].ret; return isFinite(r) ? r : 0; }
    // Steuer auf ETF-Gewinne, als würde im jeweiligen Jahr alles verkauft
    var tE = Math.max(0, +I.taxEtf || 0) / 100;
    function taxed(rows) { return tE > 0 ? rows.map(function (r) { return Object.assign({}, r, { value: r.value - tE * Math.max(0, r.value - r.deposit) }); }) : rows; }
    var btcRows = null;
    function getBtc(r, st) { return btcPath(r, n, opt, cur, st, I.hold); }
    var out = ids.map(function (id) {
      var P = PRODUCTS[id], rows, extra = {};
      if (P.kind === "btc") rows = btcRows = getBtc(rate, start);
      else if (P.kind === "immo") { var im = immoPath(rate, n, start, +I.immoRate, +I.immoGrowth); rows = im.rows; extra = im; }
      else if (P.kind === "mix") {
        var s = Math.min(100, Math.max(0, +I.mixShare)) / 100, a = getBtc(rate * s, start * s), b = taxed(ratePath(rate * (1 - s), n, ret("etf"), null, start * (1 - s)));
        rows = a.map(function (r, j) { return { k: r.k, deposit: r.deposit + b[j].deposit, bonus: 0, value: r.value + b[j].value, btcPart: r.value, etfPart: b[j].value }; });
        extra.share = s;
      } else {
        var f = P.ccy ? ccyFactor(P.ccy, cur) : 1, bfn = P.bonusRate || P.tiered ? function (Y) { return bonusFor(P, Y / f) * f; } : null;
        extra.capDisplay = P.cap && isFinite(P.cap) ? P.cap * f : null;
        extra.overCap = extra.capDisplay != null && rate * 12 > extra.capDisplay + 1e-9;
        if (P.hardCap && (extra.overCap || start > 0)) {
          // gesetzliche Einzahlungsgrenze: ins Produkt nur bis Höchstbetrag, Überschuss und Startkapital in den ETF (ETF-Rendite)
          var inRate = Math.min(rate, extra.capDisplay / 12), a2 = ratePath(inRate, n, ret(id), bfn), b2 = taxed(ratePath(rate - inRate, n, ret("etf"), null, start));
          rows = a2.map(function (r, j) { return { k: r.k, deposit: r.deposit + b2[j].deposit, bonus: r.bonus, value: r.value + b2[j].value, productPart: r.value, etfPart: b2[j].value }; });
          extra.excessRate = rate - inRate; extra.inRate = inRate; extra.excessEtf = true;
        } else { rows = ratePath(rate, n, ret(id), bfn, start); if (id === "etf") rows = taxed(rows); }
      }
      rows.forEach(function (r) { r.year = y0 + r.k - 1; r.real = r.value / Math.pow(1 + infl, r.k); r.shown = I.real ? r.real : r.value; });
      var last = rows[rows.length - 1];
      return Object.assign({ id: id, label: P.label + (P.kind === "mix" ? " " + Math.round(+I.mixShare) + "/" + (100 - Math.round(+I.mixShare)) : "") + (extra.excessEtf ? " + Überschuss im ETF" : ""), hardCap: !!P.hardCap, color: P.color, ret: P.kind === "rate" ? ret(id) : null,
        bonusText: P.bonusText || null, rows: rows, final: last.shown, finalNominal: last.value, deposit: last.deposit, bonus: last.bonus, multiple: last.deposit > 0 ? last.value / last.deposit : 0 }, { extra: extra });
    });
    var ranking = out.slice().sort(function (a, b) { return b.final - a.final; });
    return { input: I, first: { year: mo1 > 11 ? cy + 1 : cy, month: mo1 % 12 + 1 }, endYear: cy + n, valueDate: (cy + n) + "-01-01", years: n, paths: out, ranking: ranking,
      btc: out.find(function (p) { return p.id === "btc"; }) || null, start: start, deposits: start + rate * 12 * n, ok: true };
  }

  /* ======================= Bitcoin vs. Welt ======================= */
  // Größen in Bio. USD – Annahmen (gerundete Schätzungen), Stand 2025/26
  var WORLD_TOTAL = 865;
  var CLASSES = [
    { id: "immo", label: "Immobilien", size: 393, max: 30, src: "Savills, Global Real Estate (Schätzung)" },
    { id: "bonds", label: "Anleihen", size: 145, max: 30, src: "SIFMA Capital Markets Fact Book (Schätzung)" },
    { id: "stocks", label: "Aktien", size: 126, max: 30, src: "SIFMA / World Federation of Exchanges (Schätzung)" },
    { id: "m2", label: "Geldmenge M2", size: 110, max: 100, src: "Summe großer Zentralbanken (Schätzung)" },
    { id: "gold", label: "Gold", size: 30, max: 100, src: "World Gold Council, Bestand × Goldpreis (Annahme)" },
    { id: "art", label: "Kunst", size: 2.2, max: 100, src: "Art Basel/UBS Art Market Report (Schätzung)" },
    { id: "collect", label: "Sammelobjekte", size: 1, max: 100, src: "Branchenschätzungen (Uhren, Autos, Wein u. a.)" }
  ];
  function otherSize() { return Math.max(0, WORLD_TOTAL - CLASSES.reduce(function (a, c) { return a + c.size; }, 0)); }
  var PRESETS = [
    { id: "reset", label: "Zurücksetzen", shares: {} },
    { id: "gold", label: "Gold ersetzen", shares: { gold: 100 } },
    { id: "sov", label: "Store of Value", shares: { gold: 50, art: 25, collect: 25, m2: 10, bonds: 5, immo: 3 } },
    { id: "ten", label: "10 % von allem", shares: { immo: 10, bonds: 10, stocks: 10, m2: 10, gold: 10, art: 10, collect: 10 } },
    { id: "world", label: "Weltwährung", shares: { m2: 50, gold: 75, bonds: 20, stocks: 5, immo: 5 } },
    { id: "max", label: "Maximalszenario", shares: { immo: 30, bonds: 30, stocks: 30, m2: 100, gold: 100, art: 100, collect: 100 } }
  ];
  /* neuer Marktwert = heutiger Marktwert + Effekt × Σ(Anteil × Klassengröße); impliziter Kurs = neuer Marktwert / Umlauf.
     shares in Prozent je Klasse, Größen in Bio. USD. */
  function world(shares, effect, opts) {
    opts = opts || {};
    var m = M(), day = opts.day != null ? opts.day : m.todayDay();
    var supply = opts.supply != null ? opts.supply : BN.market.supply(day), spot = opts.spotUSD != null ? opts.spotUSD : m.D.spot.USD;
    var capToday = spot * supply, inflow = 0, parts = [];
    CLASSES.forEach(function (c) {
      var s = Math.min(c.max, Math.max(0, +(shares || {})[c.id] || 0)) / 100, v = s * c.size * 1e12;
      inflow += v; parts.push({ id: c.id, label: c.label, share: s, size: c.size * 1e12, inflow: v });
    });
    effect = +effect || 1;
    var capNew = capToday + effect * inflow, implied = capNew / supply, worldUSD = WORLD_TOTAL * 1e12;
    return { supply: supply, spotUSD: spot, capToday: capToday, inflow: inflow, effect: effect, capNew: capNew, implied: implied,
      multiple: implied / spot, shareWorld: capNew / (worldUSD + capNew), shareWorldToday: capToday / (worldUSD + capToday), parts: parts, worldUSD: worldUSD };
  }

  BN.analysis = {
    ZONES: ZONES, zoneOf: zoneOf, multAt: multAt, plSeries: plSeries, histPercentile: histPercentile, fitFixed: fitFixed, fairFrom: fairFrom,
    yearTicks: yearTicks, curveDays: curveDays, jan1: jan1, yearOfDay: yearOfDay, targetProb: targetProb, horizonIndex: horizonIndex, fan: fan, cycles: cycles, purchasePoints: purchasePoints,
    PRODUCTS: PRODUCTS, COUNTRY_PATHS: COUNTRY_PATHS, VDEFAULTS: VDEFAULTS, bonusFor: bonusFor, ratePath: ratePath, btcPath: btcPath, immoPath: immoPath, compare: compare,
    WORLD_TOTAL: WORLD_TOTAL, CLASSES: CLASSES, PRESETS: PRESETS, otherSize: otherSize, world: world
  };
})(typeof window !== "undefined" ? window : globalThis);
