/* „Hält der Plan?“ im Haushaltsplan: derselbe Plan mit allen Kursmodellen, mit festen Bitcoin-Renditen und ohne Bitcoin.
   Gerechnet wird mit BN.calc.haushalt, hier ändert sich nur der Bitcoin-Kurs. Die Rechenlogik kommt ohne DOM aus. */
(function (root) {
  var BN = root.BN = root.BN || {};
  var RATES = [8, 4, 0];   // eigene Renditen in % im Jahr, die immer dabei sind
  var LOW = -50, HIGH = 100;   // Grenzen wie im Feld „Eigene Bitcoin-Rendite“

  function noBtc(I) { return Object.assign({}, I, { btc: 0, btcSave: 0, partnerBtc: 0, partnerBtcSave: 0 }, I.sellTo === "btc" ? { sellTo: "etf" } : {}); }
  function hasBtc(I) { return +I.btc > 0 || +I.btcSave > 0 || (!!I.partner && (+I.partnerBtc > 0 || +I.partnerBtcSave > 0)) || (!!I.sellHome && I.sellTo === "btc" && +I.homeValue > 0); }
  function withOwn(I, rate) { return Object.assign({}, I, { model: "own", ownReturn: rate, custom: null }); }

  /* → [{ id, label, plan (so rechnet dein Plan), perYear (mittlere BTC-Rendite bis Planende in %, sonst null), exact, ok, reach (letztes gedecktes Jahr,
          null = reicht nicht einmal bis zum Ruhestand), age, endReal, gapReal }], Beträge in heutiger Kaufkraft */
  function rows(I) {
    var m = BN.model, out = [], own = I.ownReturn == null ? m.OWN_DEFAULT : +I.ownReturn;
    var add = function (id, label, J, plan) {
      var r = BN.calc.haushalt.run(J), reach = r.reachYear < r.retireYear ? null : r.reachYear, fixed = J.model === "own" && !J.custom;
      out.push({ id: id, label: label, plan: !!plan, exact: fixed, ok: r.ok, reach: reach, age: reach == null ? null : r.input.age + reach - m.currentYear(),
        opt: id === "none" ? null : { model: J.model, own: J.ownReturn, custom: J.custom, fromToday: J.fromToday },
        perYear: id === "none" ? null : fixed ? +J.ownReturn : m.perYear(r.endYear, { model: J.model, own: J.ownReturn, custom: J.custom, fromToday: J.fromToday }),
        endReal: r.totals.wealthEndReal, gapReal: r.rows.reduce(function (a, x) { return a + x.gap / x.defl; }, 0) });
    };
    // Eigene Kursannahmen gehören nur zum Plan selbst, die übrigen Zeilen zeigen die Modelle ohne sie
    if (I.custom) add("plan", m.label(I.model, own) + " mit eigenen Annahmen", I, true);
    m.MODELS.forEach(function (x) { if (x.id !== "own") add(x.id, x.label, Object.assign({}, I, { model: x.id, custom: null }), !I.custom && I.model === x.id); });
    var mine = !I.custom && I.model === "own", rates = RATES.slice();
    if (mine && rates.indexOf(own) < 0) rates.push(own);
    rates.sort(function (a, b) { return b - a; }).forEach(function (r) { add("own" + r, "Eigene Rendite " + String(Math.round(r * 10) / 10).replace(".", ",").replace("-", "−") + "\u00a0%", withOwn(I, r), mine && r === own); });
    add("none", "Ganz ohne Bitcoin", noBtc(I));
    return out;
  }

  /* Kleinste gleichmäßige Bitcoin-Rendite in % im Jahr (auf 0,1 genau), mit der das Geld bis zum Schluss reicht.
     LOW = reicht selbst dann noch, null = reicht auch mit HIGH nicht */
  function needed(I) {
    var ok = function (k) { return BN.calc.haushalt.run(withOwn(I, k / 10)).ok; }, lo = LOW * 10, hi = HIGH * 10;
    if (ok(lo)) return LOW; if (!ok(hi)) return null;
    while (hi - lo > 1) { var k = Math.round((lo + hi) / 2); if (ok(k)) hi = k; else lo = k; }
    return hi / 10;
  }

  /* Die feste Rendite aus needed gilt in jedem Jahr gleich. Kursmodelle steigen in den ersten Jahren viel stärker als später, deshalb kann eins
     mit kleinerem Schnitt trotzdem reichen. → Satz dazu, "" wenn keine Zeile so aussieht */
  function whyLess(list, n, retireYear) {
    var m = BN.model, x = list.filter(function (r) { return r.ok && !r.exact && r.perYear != null && n != null && r.perYear < n; }).sort(function (a, b) { return a.perYear - b.perYear; })[0]; if (!x) return "";
    var y = Math.max(retireYear, m.currentYear() + 5), early = m.perYear(y, x.opt), pct = function (v) { return BN.fmt.num(v, 1) + "\u00a0%"; };
    return early > n ? " „" + x.label + "“ reicht mit durchschnittlich " + pct(x.perYear) + " trotzdem, weil der Kurs dort anfangs viel schneller steigt: bis " + y + " um " + pct(early) + " im Jahr, danach immer langsamer."
      : " „" + x.label + "“ reicht mit durchschnittlich " + pct(x.perYear) + " trotzdem, weil der Kurs dort nicht jedes Jahr gleich steigt.";
  }

  function end(x) { return x.ok ? BN.fmt.short(x.endReal) : "fehlen " + BN.fmt.short(x.gapReal); }
  function columns(I) {
    return [
      { label: "Bitcoin-Kurs", fmt: function (x) { return x.label + (x.plan ? (I.partner ? " · euer Plan" : " · dein Plan") : ""); } },
      { label: "BTC-Rendite", short: "BTC p. a.", fmt: function (x) { return x.perYear == null ? "–" : BN.ui.signed(x.perYear, x.exact); } },
      { label: "Geld reicht bis", short: "Reicht bis", tone: true, fmt: function (x) { return (x.ok ? "✓ " : "✗ ") + (x.reach == null ? "gar nicht" : x.reach); } },
      { label: "Dein Alter", short: "Alter", fmt: function (x) { return x.age == null ? "–" : String(x.age); } },
      { label: "Am Ende (heutige Kaufkraft)", short: "Am Ende", tone: true, fmt: end }
    ];
  }
  // Das Wichtigste in wenigen Sätzen
  function verdict(I, list, retireYear) {
    var F = BN.fmt, we = I.partner ? "euer" : "dein", all = list.filter(function (x) { return x.id !== "none" && x.id !== "plan"; }), held = all.filter(function (x) { return x.ok; }).length;
    var t = (I.partner ? "Euer" : "Dein") + " Plan hält bei " + held + " von " + all.length + " Kursannahmen. ";
    if (list[list.length - 1].ok) return t + "Auch ganz ohne Bitcoin reicht " + we + " Geld bis zum Schluss.";
    var n = needed(I);
    return t + (n == null ? "Selbst ein sehr stark steigender Bitcoin-Kurs reicht dafür nicht immer." : n <= LOW ? "Es reicht sogar, wenn der Bitcoin-Kurs stark fällt." :
      n < 0 ? "Bitcoin darf im Schnitt um bis zu " + F.num(-n, 1) + "\u00a0% im Jahr fallen, dann reicht " + we + " Geld noch bis zum Schluss." :
      n === 0 ? "Es reicht schon, wenn der Bitcoin-Kurs so bleibt wie heute." :
      "Stiege Bitcoin jedes Jahr gleich stark, müssten es mindestens " + F.num(n, 1) + "\u00a0% im Jahr sein, damit " + we + " Geld bis zum Schluss reicht." + whyLess(list, n, retireYear));
  }
  function table(I, list) {
    var h = BN.ui.h, cs = columns(I);
    return h("div", { class: "scroll" }, [h("table", { class: "data halt", "data-keep": "2,4,1,3", "data-even": "" }, [
      h("thead", {}, [h("tr", {}, cs.map(BN.ui.colHead))]),
      h("tbody", {}, list.map(function (x) { return h("tr", { class: x.plan ? "planrow" : "" }, cs.map(function (c) { return h("td", { class: c.tone ? (x.ok ? "c-good" : "c-bad") : "" }, [c.fmt(x)]); })); }))
    ])]);
  }
  // Inhalt für Karte und Bericht: { nodes, lines }, null ohne Bitcoin im Plan
  function view(I, res) {
    if (!hasBtc(I)) return null;
    var h = BN.ui.h, list = rows(I), text = verdict(I, list, res.retireYear), cs = columns(I);
    var today = ["cycle", "median", "floor"].some(function (id) { return BN.model.fromTodayOn({ model: id, fromToday: I.fromToday }); });
    return {
      nodes: [h("p", {}, [text]), table(I, list), h("p", { class: "mut sm" }, ["Alle Zeilen rechnen mit denselben Angaben, nur der Bitcoin-Kurs ist anders. BTC-Rendite: Schnitt pro Jahr von heute bis " + res.endYear + ", vor Abzug der Inflation." +
        (today ? " Die Kursmodelle starten beim heutigen Kurs, soweit der Schalter dafür wirkt." : "")])],
      lines: [text, cs.map(function (c) { return c.label; }).join("\t")].concat(list.map(function (x) { return cs.map(function (c) { return c.fmt(x); }).join("\t"); }))
    };
  }
  BN.planhalt = { RATES: RATES, LOW: LOW, HIGH: HIGH, noBtc: noBtc, hasBtc: hasBtc, rows: rows, needed: needed, whyLess: whyLess, view: view };
})(typeof window !== "undefined" ? window : globalThis);
