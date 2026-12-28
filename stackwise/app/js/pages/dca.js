/* Sparplan-Rechner (DCA) – Seitenkonfiguration */
(function () {
  var F = BN.fmt, C = BN.calc.dca;
  var mName = function (mo) { return C.MONTHS[(mo - 1) % 12]; };
  var dateTxt = function (d) { return mName(d.month) + " " + d.year; };
  var lastTxt = function (r) { var mo = r.endDate.month - 1, y = r.endDate.year; if (mo < 1) { mo = 12; y--; } return mName(mo) + " " + y; };
  var y0Of = function (I) { return +(I.startYear || BN.model.currentYear() + 1); };

  // Rate verschieben: Bitcoin- und ETF-Anteil an derselben Summe
  var sum = function (I) { return (+I.rate || 0) + (+I.etfSave || 0); };

  BN.calcPage({
    id: "dca", title: "Sparplan-Rechner", planName: "Sparplan", group: "Rechner",
    lead: "Jeden Monat einen festen Betrag in Bitcoin und, wenn du magst, parallel in ETFs. Sieh, wie viel du am Ende hättest.",
    help: "<p>Beim Sparplan (Dollar-Cost-Averaging) kaufst du jeden Monat für denselben Betrag. Ist der Kurs niedrig, bekommst du mehr Bitcoin, ist er hoch, weniger. So glättest du den Einstiegskurs.</p>" +
      "<p>Liegt der Start in der Vergangenheit, rechnet der Plan mit echten historischen Kursen (Monatsanfang). Für die Zukunft gilt für alle Käufe eines Jahres der Modellkurs dieses Jahres (1. Januar); der Wert am Ende ist dein Bestand mal Kurs des letzten Planjahres. Ein Startbestand in BTC zählt mit seinem Wert zum Start als Einsatz, ein Einmalbetrag wird im ersten Monat gekauft.</p>" +
      "<p>Daneben kannst du einen ETF-Sparplan mit eigener Rate laufen lassen. Stackwise zeigt beide einzeln und zusammen. Der ETF wächst mit fester Rendite (Standard 5 % p. a. wie im FIRE-Rechner und Haushaltsplan, monatlich verzinst), auch wenn der Start in der Vergangenheit liegt. Vom ETF geht Steuer auf den Gewinn ab, so als würdest du am Ende verkaufen (Standard 26,375 % mit 30 % Teilfreistellung, also 18,46 %). Ein Depot, das du schon hast, zählt dabei mit seinem Wert zum Start als Einsatz. Kosten sind nicht abgezogen, und bei Bitcoin geht keine Steuer ab (in Deutschland nach einem Jahr Haltedauer steuerfrei). Nimmst du das Häkchen bei der Haltefrist weg, geht sie auf Käufe ab 2027 ab.</p>" +
      "<p>Zum Vergleich rechnet der Plan dieselben Einzahlungen in einen S&amp;P-500-Fonds mit fester Rendite (Standard 10 % p. a., monatlich verzinst, ohne Kosten). Auch davon geht am Ende die ETF-Steuer auf den Gewinn ab.</p>",
    calc: C,
    defaults: { startYear: BN.model.currentYear() + 1 },
    sentence: function (I) {
      return ["Ich spare ab ", { f: "startMonth" }, " ", { f: "startYear" }, " jeden Monat ", { f: "rate" }, " in Bitcoin und ", { f: "etfSave" }, " in ETFs, ", { f: "years" }, " lang, und erhöhe " + (C.usesEtf(I) ? "beide Raten" : "die Rate") + " jedes Jahr um ", { f: "increase" }, "."];
    },
    fields: function (I) {
      var cy = BN.model.currentYear();
      return [
        { label: "Sparplan", items: [
          { id: "rate", label: "Sparrate Bitcoin pro Monat", type: "money", min: 0, max: 1e7 },
          { id: "startMonth", label: "Startmonat", type: "select", options: C.MONTHS.map(function (n, i) { return { v: i + 1, l: n }; }) },
          { id: "startYear", label: "Startjahr", type: "year", min: 2012, max: cy + 40, help: "Liegt der Start in der Vergangenheit, zählen echte Kurse." },
          { id: "years", label: "Dauer", type: "num", suffix: "Jahre", min: 1, max: 50 },
          { id: "increase", label: "Sparrate steigt jährlich um", type: "pct", dec: 1, min: 0, max: 50, help: "gilt für Bitcoin und ETF" },
          { id: "startBtc", mine: true, label: "Bitcoin, die du schon hast", type: "btc", dec: 4, min: 0, max: 10000 },
          { id: "startAmount", label: "Einmalbetrag zum Start in Bitcoin", type: "money", min: 0, help: "wird im ersten Monat zusätzlich gekauft" },
          { id: "goalBtc", label: "Sparziel (optional)", type: "btc", dec: 4, min: 0, max: 10000, help: "0 = kein Ziel" }
        ] },
        { label: "ETF-Sparplan", inSimple: true, open: C.usesEtf(I), sub: function (I) { return C.usesEtf(I) ? F.num(I.etfReturn, 1) + "\u00a0% Rendite" : "nicht mitgerechnet"; }, items: [
          { id: "etfSave", mine: true, label: "Sparrate ETF pro Monat", type: "money", min: 0, max: 1e7, help: "Läuft neben dem Bitcoin-Sparplan, mit gleichem Start und gleicher Dauer. 0 = nur Bitcoin." },
          { id: "etf", mine: true, label: "ETF-Depot zum Start", type: "money", min: 0 },
          { id: "etfReturn", label: "ETF-Rendite p. a.", type: "pct", dec: 1, min: -10, max: 20 }
        ].concat(BN.shared.etfFields(I)) },
        { label: "Steuer auf Bitcoin", open: false, sub: function (I) { return "Haltefrist " + BN.shared.show("hold", I.hold); }, items: [BN.shared.holdField()] },
        { label: "Vergleich mit dem S&P 500", open: false, sub: function (I) { return I.spOn ? F.num(I.spReturn, 1) + " % p. a." : "aus"; }, items: [
          { id: "spOn", label: "Dieselben Einzahlungen im S&P 500 zeigen", type: "check", help: "Bitcoin und ETFs, die du schon hast, zählen auf beiden Seiten mit ihrem Wert zu Beginn." },
          { id: "spReturn", label: "Rendite S&P 500", type: "pct", dec: 1, min: -20, max: 30, show: function (I) { return I.spOn; }, help: "langjähriger Schnitt rund 10 % p. a. (nominal, Dividenden reinvestiert)" }
        ] },
        Object.assign(BN.modelFields(), { inSimple: true })
      ];
    },
    hero: function (r) {
      if (r.etf.on) return heroBoth(r);
      var tone = r.multiple >= 1.5 ? "good" : r.multiple >= 1 ? "warn" : "bad";
      var t = "Du zahlst von " + mName(r.startMonth) + " " + r.startYear + " bis " + lastTxt(r) + " insgesamt " + F.money(r.invested) + " ein und kaufst dafür " + F.btc(r.boughtBtc) +
        " zum Durchschnittskurs von " + F.money(r.avgPrice) + ". " + (r.endInPast ? "Wert am Ende (" + dateTxt(r.endDate) + ", echter Kurs): " : "Wert am Ende laut Kursmodell (Kurs " + r.endYear + "): ") + F.money(r.valueEnd) +
        (r.multiple >= 1 ? " – das " + F.num(r.multiple, 1) + "-Fache deines Einsatzes." : " – weniger, als du eingezahlt hast.");
      if (r.endInPast) t += " Heute wären die " + F.btc(r.btc) + " " + F.money(r.valueToday) + " wert.";
      if (r.goal > 0) t += r.goalYear ? " Dein Sparziel von " + F.btc(r.goal) + " erreichst du " + r.goalYear + "." : " Dein Sparziel von " + F.btc(r.goal) + " erreichst du in dieser Zeit nicht.";
      return { value: F.btc(r.btc), label: "BTC am Ende (" + lastTxt(r) + ")", tone: tone, text: t };
    },
    kpis: function (r) {
      if (r.etf.on) return kpisBoth(r);
      return [
        { label: "Investiert gesamt", value: F.money(r.invested), sub: r.startValue > 0 ? "plus Startbestand im Wert von " + F.money(r.startValue) : r.rows.length + (r.rows.length === 1 ? " Kalenderjahr" : " Kalenderjahre") },
        { label: "Wert am Ende", value: F.money(r.valueEnd), sub: "Kurs " + F.money(r.endPrice) + btcTax(r) },
        { label: "Durchschnittskaufkurs", value: F.money(r.avgPrice), sub: "Spanne " + F.short(r.minPrice) + " bis " + F.short(r.maxPrice) },
        { label: "Vervielfachung", value: F.num(r.multiple, 2) + "×", sub: (r.gain >= 0 ? "Gewinn " : "Verlust ") + F.money(Math.abs(r.gain)), tone: r.multiple >= 1 ? "good" : "bad" }
      ].concat(spKpi(r), goalKpi(r));
    },
    compareKpis: function (r) {
      return [
        { label: "Wert am Ende (" + r.endYear + ")", value: F.money(r.total.value), n: r.total.value, better: 1 },
        { label: "Bitcoin am Ende", value: F.btc(r.btc), n: r.btc, better: 1 },
        { label: "ETF am Ende", value: r.etf.on ? F.money(r.etf.value) : "–" },
        { label: "Eingezahlt", value: F.money(r.total.invested), n: r.total.invested, better: 0 },
        { label: "Durchschnittskaufkurs", value: F.money(r.avgPrice), n: r.avgPrice, better: -1 },
        { label: "Vervielfachung", value: F.num(r.total.multiple, 2) + "×", n: r.total.multiple, better: 1 },
        { label: "Plan vs. S&P 500", value: r.sp.on ? (r.sp.diff >= 0 ? "+" : "−") + F.money(Math.abs(r.sp.diff)) : "–" },
        { label: "Sparziel erreicht", value: r.goal > 0 ? (r.goalYear || "nein") + "" : "–" }
      ];
    },
    scenario: {
      headline: "Am meisten Vermögen", headlineIdx: 0,
      goals: [
        { id: "value", label: "Mehr Wert am Ende", name: function (r) { return "Wert am Ende (" + r.endYear + ")"; }, get: function (r) { return r.total.value; }, fmt: F.money, diff: F.money, better: 1 },
        { id: "btc", label: "Mehr Bitcoin", name: function () { return "Bitcoin am Ende"; }, get: function (r) { return r.btc; }, fmt: function (v) { return F.btc(v); }, diff: function (v) { return F.btc(v); }, better: 1 }
      ],
      changes: function (I) {
        var r10 = function (v) { return Math.max(10, Math.round(v / 10) * 10); }, sb = +I.startBtc || 0, sb2 = sb > 0 ? Math.round(sb * 1.25 * 1e4) / 1e4 : 0.1;
        return [
          { group: "Dauer", label: (+I.years + 5) + " statt " + I.years + " Jahre", I: { years: +I.years + 5 } },
          { group: "Dauer", label: Math.max(1, +I.years - 5) + " statt " + I.years + " Jahre", I: { years: Math.max(1, +I.years - 5) } },
          { group: "Startbestand", label: F.num(sb2, 4).replace(/,?0+$/, "") + " statt " + F.num(sb, 4).replace(/,?0+$/, "").replace(/^$/, "0") + " BTC zu Beginn", I: { startBtc: sb2 } },
          { group: "Sparrate", label: (+I.etfSave > 0 ? "Bitcoin-Sparrate " : "Sparrate ") + F.money(r10(I.rate * 1.25)) + " statt " + F.money(I.rate), I: { rate: r10(I.rate * 1.25) } },
          { group: "Sparrate", label: (+I.etfSave > 0 ? "Bitcoin-Sparrate " : "Sparrate ") + F.money(r10(I.rate * 0.75)) + " statt " + F.money(I.rate), I: { rate: r10(I.rate * 0.75) } }
        ].concat(+I.etfSave > 0 ? [
          { group: "ETF-Sparrate", label: "ETF-Sparrate " + F.money(r10(I.etfSave * 1.25)) + " statt " + F.money(I.etfSave), I: { etfSave: r10(I.etfSave * 1.25) } }
        ] : [], sum(I) > 0 ? [[1, "Alles in Bitcoin"], [0.5, "Hälfte Bitcoin, Hälfte ETF"], [0, "Alles in ETFs"]].map(function (x) {
          var b = Math.round(sum(I) * x[0]);
          return { group: "Aufteilung", label: x[1] + " (zusammen " + F.money(sum(I)) + " im Monat)", I: { rate: b, etfSave: sum(I) - b } };
        }).filter(function (x) { return x.I.rate !== +I.rate; }) : []);
      }
    },
    charts: function (r) {
      var years = r.rows.map(function (x) { return x.year; }), ui = BN.ui;
      var tip = function (c) { return c.dataset.label + ": " + F.money(c.parsed.y); };
      return [
        r.etf.on ? chartBoth(r, years, tip) : { label: "Wert vs. Einzahlungen", note: "Projektionsjahre: Bestand am Jahresende × Kurs des Jahres (1. Januar), vergangene Jahre mit echtem Kurs zum Jahresende. Die Fläche zwischen Bitcoin und Einzahlungen ist dein Gewinn oder Verlust." + (r.sp.on ? " Blau: dieselben Einzahlungen im S&P 500" + (r.startValue > 0 ? ", dazu der Wert deines Startbestands zu Beginn." : ".") : ""), config: {
          type: "line", data: { labels: years, datasets: [
            { label: "Wert deiner Bitcoin", data: r.rows.map(function (x) { return x.value; }), borderColor: ui.col("btc"), backgroundColor: "rgba(242,169,0,.15)", fill: "+1", pointRadius: 2, borderWidth: 2.5, tension: 0.2 },
            { label: "Eingezahlt (inkl. Startbestand)", data: r.rows.map(function (x) { return x.invested + r.startValue; }), borderColor: ui.col("grey"), borderDash: [5, 4], pointRadius: 0, borderWidth: 2, stepped: false }
          ].concat(r.sp.on ? [{ label: "S&P 500 (" + F.num(r.sp.rate, 1) + " % p. a.)", data: r.rows.map(function (x, i) { return i === r.rows.length - 1 ? r.sp.value : x.sp; }), borderColor: ui.col("blue"), pointRadius: 0, borderWidth: 2, tension: 0.2 }] : []) }, options: { scales: { x: {}, y: { ticks: { callback: function (v) { return F.short(v); } } } }, plugins: { tooltip: { callbacks: { label: tip } } } }
        } },
        { label: "BTC-Bestand", note: "Balken: in diesem Jahr gekauft. Linie: Bestand zum Jahresende.", config: {
          type: "bar", data: { labels: years, datasets: [
            { type: "line", label: "Bestand", data: r.rows.map(function (x) { return x.btc; }), borderColor: ui.col("btc"), backgroundColor: ui.col("btc"), pointRadius: 2, borderWidth: 2.5, tension: 0.2, yAxisID: "y" },
            { type: "bar", label: "Gekauft im Jahr", data: r.rows.map(function (x) { return x.boughtBtc; }), backgroundColor: "rgba(77,124,254,.45)", yAxisID: "y" }
          ] }, options: { scales: { x: {}, y: { beginAtZero: true, ticks: { callback: function (v, i, ts) { return F.num(v, BN.kaeufe.tickDec(ts)); } } } },
            plugins: { tooltip: { callbacks: { label: function (c) { return c.dataset.label + ": " + F.btc(c.parsed.y, 5); } } } } }
        } }
      ];
    },
    keep: ["value", "total", "btc", "etf", "btcReturn", "deposit", "boughtBtc"],
    columns: function (r, I) {
      var on = r.etf.on, B = on ? " Bitcoin" : "";
      return [
        { id: "year", label: "Jahr", fmt: function (x) { return x.year + " · " + x.phase; } },
        { id: "deposit", label: "Eingezahlt" + B, fmt: function (x) { return F.money(x.deposit) + (x.oneOff ? " (inkl. Einmalkauf)" : "") + (x.paused ? " · Pause" : ""); } },
        { id: "avgPrice", label: "Ø Kaufkurs", fmt: function (x) { return x.boughtBtc > 0 ? F.money(x.avgPrice) : "–"; } },
        { id: "boughtBtc", label: "Gekauft", fmt: function (x) { return F.num(x.boughtBtc, 5); } },
        { id: "btc", label: "BTC gesamt", fmt: function (x) { return F.num(x.btc, 5); } },
        { id: "invested", label: "Eingezahlt gesamt" + B, def: !on, fmt: function (x) { return F.money(x.invested); } },
        { id: "valuePrice", label: "Kurs Jahresende", fmt: function (x) { return F.money(x.valuePrice); }, def: false },
        BN.returnColumn(I, true),
        { id: "value", label: "Wert" + B, fmt: function (x) { return F.money(x.value); } }
      ].concat(on ? [
        { id: "etfDeposit", label: "Eingezahlt ETF", fmt: function (x) { return F.money(x.etfDeposit) + (x.etfOneOff ? " (inkl. Einmalkauf)" : ""); } },
        { id: "etf", label: r.etf.tax > 0 ? "Wert ETF nach Steuer" : "Wert ETF", short: "Wert ETF", fmt: function (x) { return F.money(x.etf); } },
        { id: "total", label: "Zusammen", fmt: function (x) { return F.money(x.total); } },
        BN.wealthColumn(I, r.rows, function (x) { return [[x.value, null], [x.etf, +I.etfReturn || 0]]; }, function (p) { return [[(+I.startBtc || 0) * p, null], [+I.etf || 0, +I.etfReturn || 0]]; }, true)
      ] : [], [
        { id: "sp", label: "S&P 500", fmt: function (x) { return F.money(x.sp); }, def: false },
        { id: "multiple", label: "Faktor", fmt: function (x) { return F.num(x.multiple, 2) + "×"; } }
      ]);
    },
    whatif: [
      { id: "floor", show: function (I) { return I.model !== "own" && !C.run(I).endInPast; }, label: function () { return "Kurs nur am unteren Band"; }, apply: function (I) { return Object.assign({}, I, { model: "floor", fromToday: false }); } },
      { id: "endcrash", show: function (I) { return C.run(I).endYear > BN.model.currentYear(); }, label: function (I) { var r = C.run(I); return "Kurs halbiert sich im letzten Planjahr (" + r.endYear + ")"; },
        apply: function (I) { var r = C.run(I); return Object.assign({}, I, { crashes: (I.crashes || []).concat([{ year: r.endYear, depth: 0.5, recovery: 1 }]) }); } }
    ],
    events: [
      { type: "pause", label: "Sparpause", range: true, amount: false, hint: "keine Käufe in diesen Jahren" },
      { type: "rate", label: "Andere Bitcoin-Sparrate", range: false, amountLabel: "pro Monat", defAmount: 400, hint: "gilt ab diesem Jahr" },
      { type: "buy", label: "Einmalkauf Bitcoin", range: false, amountLabel: "Betrag", defAmount: 5000, hint: "z. B. Bonus, Erbe" },
      { type: "etfRate", label: "Andere ETF-Sparrate", range: false, amountLabel: "pro Monat", defAmount: 200, hint: "gilt ab diesem Jahr" },
      { type: "etfBuy", label: "Einmalkauf ETF", range: false, amountLabel: "Betrag", defAmount: 5000, hint: "z. B. Bonus, Erbe" }
    ],
    stress: {
      etf: true,   // der strenge Zufallstest lässt auch ETFs schwanken
      rule: "Grün heißt: Am Ende ist dein Plan mehr wert, als du eingezahlt hast. Die festen Abstürze treffen nur Bitcoin. ETFs schwanken nur im strengen Zufallstest.",
      success: function (r) { return r.ok; },
      score: function (r) { return r.total.value > 0 ? r.total.capital / r.total.value : 1e9; },
      metric: function (r) { return F.money(r.total.value) + " bei " + F.money(r.total.capital) + " Einsatz (" + F.num(r.total.multiple, 2) + "×)"; },
      value: function (r) { return r.rows.map(function (x) { return x.total; }); },
      mcLabel: "der Verläufe enden mit mehr Wert als eingezahlt",
      levers: [
        { label: "Sparrate +20 %", apply: function (I) { return Object.assign({}, I, { rate: Math.round(I.rate * 1.2), etfSave: Math.round((+I.etfSave || 0) * 1.2) }); } },
        { label: "3 Jahre länger", apply: function (I) { return Object.assign({}, I, { years: (+I.years || 0) + 3 }); } }
      ]
    }
  });

  function btcTax(r) { return r.btcTax > 0.5 ? " nach " + F.money(r.btcTax) + " Steuer" : ""; }   // nur ohne Haltefrist
  function spKpi(r) {
    return r.sp.on ? [{ label: (r.etf.on ? "Plan" : "Bitcoin") + " vs. S&P 500", value: F.money(Math.abs(r.sp.diff)) + (r.sp.diff >= 0 ? " besser" : " schlechter"), sub: "S&P 500 bei " + F.num(r.sp.rate, 1) + " % p. a.: " + F.money(r.sp.value) + (r.etf.taxRate > 0 ? " nach Steuer" : ""), tone: r.sp.diff >= 0 ? "good" : "bad" }] : [];
  }
  function goalKpi(r) {
    return r.goal > 0 ? [{ label: "Sparziel " + F.btc(r.goal), value: r.goalYear ? "erreicht " + r.goalYear : "nicht erreicht", sub: r.goalYear ? "" : "am Ende " + F.btc(r.btc), tone: r.goalYear ? "good" : "warn" }] : [];
  }

  // Ansichten mit ETF-Sparplan: beide einzeln und zusammen
  function heroBoth(r) {
    var t = r.total, e = r.etf;
    var s = "Du zahlst von " + mName(r.startMonth) + " " + r.startYear + " bis " + lastTxt(r) + " insgesamt " + F.money(t.invested) + " ein, davon " + F.money(r.invested) + " in Bitcoin und " + F.money(e.invested) + " in ETFs. Am Ende hast du " +
      F.btc(r.btc) + (r.endInPast ? " (echter Kurs) im Wert von " : " im Wert von ") + F.money(r.valueEnd) + " und " + F.money(e.value) + " in ETFs" + (e.tax > 0.5 ? " nach " + F.money(e.tax) + " Steuer" : "") +
      (t.multiple >= 1 ? ", zusammen das " + F.num(t.multiple, 1) + "-Fache deines Einsatzes." : ", zusammen weniger als dein Einsatz.");
    if (r.goal > 0) s += r.goalYear ? " Dein Sparziel von " + F.btc(r.goal) + " erreichst du " + r.goalYear + "." : " Dein Sparziel von " + F.btc(r.goal) + " erreichst du in dieser Zeit nicht.";
    return { value: F.money(t.value), label: "Bitcoin und ETF am Ende (" + lastTxt(r) + ")", tone: t.multiple >= 1.5 ? "good" : t.multiple >= 1 ? "warn" : "bad", text: s };
  }
  function kpisBoth(r) {
    var t = r.total, e = r.etf, plus = function (v) { return (v >= 0 ? "Gewinn " : "Verlust ") + F.money(Math.abs(v)); };
    return [
      { label: "Investiert gesamt", value: F.money(t.invested), sub: t.start > 0 ? "plus Startbestand im Wert von " + F.money(t.start) : "Bitcoin " + F.money(r.invested) + ", ETF " + F.money(e.invested) },
      { label: "Bitcoin am Ende", value: F.money(r.valueEnd), sub: F.btc(r.btc) + " · " + plus(r.gain) + btcTax(r) },
      { label: "ETF am Ende", value: F.money(e.value), sub: F.num(e.rate, 1) + "\u00a0% p. a. · " + plus(e.gain) + (e.tax > 0.5 ? " nach Steuer" : "") },
      { label: "Vervielfachung", value: F.num(t.multiple, 2) + "×", sub: plus(t.gain), tone: t.multiple >= 1 ? "good" : "bad" },
      { label: "Durchschnittskaufkurs", value: r.boughtBtc > 0 ? F.money(r.avgPrice) : "–", sub: "Spanne " + F.short(r.minPrice) + " bis " + F.short(r.maxPrice) }
    ].concat(spKpi(r), goalKpi(r));
  }
  function chartBoth(r, years, tip) {
    var ui = BN.ui, col = function (k) { return r.rows.map(function (x) { return x[k]; }); };
    return { label: "Wert vs. Einzahlungen", note: "Die Flächen liegen übereinander, die obere Kante ist beides zusammen. Bitcoin: Bestand am Jahresende × Kurs des Jahres (1. Januar), vergangene Jahre mit echtem Kurs zum Jahresende. ETF: feste Rendite von " + F.num(r.etf.rate, 1) + " % p. a." + (r.etf.tax > 0 ? ", Gewinne nach " + BN.shared.show("etfTax", r.etf.taxRate) + " Steuer." : "") +
      (r.sp.on ? " Blau: alle Einzahlungen zusammen im S&P 500" + (r.total.start > 0 ? ", dazu der Wert deiner Startbestände." : ".") : ""), config: {
      type: "line", data: { labels: years, datasets: [
        { label: "ETF", data: col("etf"), borderColor: ui.col("good"), backgroundColor: "rgba(47,158,68,.18)", fill: "origin", pointRadius: 0, borderWidth: 2, tension: 0.2, stack: "v" },
        { label: "Bitcoin", data: col("value"), borderColor: ui.col("btc"), backgroundColor: "rgba(242,169,0,.22)", fill: "-1", pointRadius: 0, borderWidth: 2, tension: 0.2, stack: "v" },
        { label: r.total.start > 0 ? "Eingezahlt (inkl. Startbestand)" : "Eingezahlt", data: col("totalCapital"), borderColor: ui.col("grey"), borderDash: [5, 4], pointRadius: 0, borderWidth: 2, stack: "e" }
      ].concat(r.sp.on ? [{ label: "S&P 500 (" + F.num(r.sp.rate, 1) + " % p. a.)", data: r.rows.map(function (x, i) { return i === r.rows.length - 1 ? r.sp.value : x.sp; }), borderColor: ui.col("blue"), pointRadius: 0, borderWidth: 2, tension: 0.2, stack: "s" }] : []) },
      options: { interaction: { mode: "index", intersect: false }, scales: { x: {}, y: { stacked: true, ticks: { callback: function (v) { return F.short(v); } } } },
        plugins: { tooltip: { callbacks: { label: tip, footer: function (it) { return it.length ? "Bitcoin und ETF zusammen: " + F.money(r.rows[it[0].dataIndex].total) : ""; } } } } }
    } };
  }
})();
