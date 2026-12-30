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

  /* Dasselbe mit Schwankungen: kleinste Rendite, um die der Bitcoin-Trend jedes Jahr steigen muss, damit das Geld in GOAL der Verläufe reicht.
     Bitcoin, ETFs und Anleihen schwanken wie im strengen Zufallstest, nur der Trend ist fest statt zufällig (BN.sim.steadyOverride).
     Gesucht wird durch Halbieren auf 0,1 genau. Reicht ein Verlauf bei einer Rendite, reicht er auch bei jeder höheren, deshalb zählt jeder
     Schritt nur die Verläufe weiter, bei denen das noch offen ist. Bei dynamischen Ausgaben stimmt das nicht immer, weil gute Jahre die Ausgaben
     erhöhen: Dort zählt jeder Schritt alle Verläufe. calm = nötige Rendite ohne Schwankungen, dazu die Quote genau dort.
     step(k) rechnet höchstens k Verläufe und gibt true zurück, solange etwas fehlt. Danach steht in res { rate, calm, calmRate }, Grenzen wie bei needed */
  var GOAL = 0.8;
  function shaky(I, n) {
    var H = BN.calc.haushalt, P = BN.sim.strict(H.run(I).endYear - BN.model.currentYear()), N = Math.min(n || BN.umschichten.N, P.N), want = Math.ceil(GOAL * N);
    var lo = LOW * 10 - 1, hi = HIGH * 10 + 1, open = [], sure = 0, yes = [], no = [], i = 0, mid, calm = needed(I), hits = 0, j = calm == null ? N : 0, S = { res: null, done: 0 }, dyn = H.isDyn(I);
    for (var p = 0; p < N; p++) open.push(p);
    var good = function (p, rate) { return H.run(I, BN.sim.steadyOverride(P, p, rate), BN.sim.pathEtf(P, p)).ok; };
    S.step = function (k) {
      while (k-- > 0) {
        if (hi - lo > 1) {
          if (i === 0) mid = Math.round((lo + hi) / 2);
          if (i < open.length) { (good(open[i], mid / 10) ? yes : no).push(open[i]); i++; }
          if (i >= open.length) { var hit = sure + yes.length >= want; if (hit) hi = mid; else lo = mid; if (dyn) open = yes.concat(no); else if (hit) open = yes; else { sure += yes.length; open = no; } yes = []; no = []; i = 0; }
        } else if (j < N) { if (good(j, calm)) hits++; j++; }
        else { S.res = { rate: hi > HIGH * 10 ? null : hi / 10, calm: calm, calmRate: calm == null ? null : hits / N }; return false; }
        S.done++;
      }
      return true;
    };
    return S;
  }
  function pct0(x) { return Math.round(x * 100) + "\u00a0%"; }
  function rough(x) { return BN.fmt.num(Math.round(x), 0).replace("-", "−") + "\u00a0%"; }
  function shakyText(I, r) {
    var we = I.partner ? "euer" : "dein", goal = pct0(GOAL) + " der Verläufe";
    if (r.rate == null) return "Mit Schwankungen reicht " + we + " Geld selbst bei " + HIGH + "\u00a0% Anstieg im Jahr nicht in " + goal + ".";
    if (r.rate <= LOW) return "Auch mit Schwankungen reicht " + we + " Geld in mindestens " + goal + ", selbst wenn der Bitcoin-Kurs stark fällt.";
    return (r.rate < 0.5 ? "Mit Schwankungen reicht " + we + " Geld in " + goal + (r.rate < -0.5 ? ", wenn der Bitcoin-Kurs im Trend um höchstens " + rough(-r.rate) + " im Jahr fällt." : ", wenn der Bitcoin-Kurs im Trend so bleibt wie heute.") :
      "Mit Schwankungen müsste Bitcoin im Trend um rund " + rough(r.rate) + " im Jahr steigen, damit " + we + " Geld in " + goal + " reicht.") +
      (r.calm != null && r.calm > 0 && r.calmRate < GOAL ? " Bei den " + BN.fmt.num(r.calm, 1) + "\u00a0%, die ohne Schwankungen genügen, sind es nur " + pct0(r.calmRate) + "." : "");
  }
  // Fertige Ergebnisse dieser Sitzung, ohne Tageskurs. Das Kursmodell des Plans spielt keine Rolle
  var done = {}, order = [];
  function keyOf(I) { return JSON.stringify(Object.assign({}, I, { model: 0, ownReturn: 0, custom: 0, crashes: 0, fromToday: 0 })); }
  function shakyBox(I) {
    var h = BN.ui.h, key = keyOf(I), box = h("div", {});
    var draw = function (r) {
      box.innerHTML = "";
      box.appendChild(h("p", { role: "status" }, [shakyText(I, r)]));
      box.appendChild(h("p", { class: "mut sm" }, ["Gerechnet mit " + BN.fmt.num(BN.umschichten.N, 0) + " Verläufen, vor Abzug der Inflation. Der Trend steigt jedes Jahr gleich stark, der Kurs schwankt darum so kräftig wie im strengen Zufallstest, und auch ETFs schwanken. Das sind Annahmen, keine Prognose."]));
    };
    var start = function () {
      var S = null, status = h("p", { role: "status" }, ["Rechne …"]); box.innerHTML = ""; box.appendChild(status);
      var go = function () {
        if (!box.isConnected) return;   // Eingabe geändert, die Karte ist neu gezeichnet
        if (!S) S = shaky(I);
        if (S.step(200)) { status.textContent = "Rechne … " + BN.fmt.num(S.done, 0) + " Durchläufe"; setTimeout(go, 10); return; }
        done[key] = S.res; order.push(key); if (order.length > 8) delete done[order.shift()];
        draw(S.res);
      };
      setTimeout(go, 30);
    };
    if (done[key]) draw(done[key]);
    else {
      box.appendChild(h("p", {}, ["Bitcoin steigt nicht jedes Jahr gleich. Wie stark muss der Trend steigen, damit " + (I.partner ? "euer" : "dein") + " Geld trotz Schwankungen in " + pct0(GOAL) + " der Verläufe reicht?"]));
      box.appendChild(h("button", { class: "btn", onclick: start }, ["Nötige Rendite berechnen"]));
    }
    return h("div", { class: "teaser", id: "schwankung" }, [h("h3", {}, ["Und wenn der Kurs schwankt?"]), box]);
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
  // Inhalt für Karte und Bericht: { nodes, lines, more (nur Karte, rechnet auf Knopfdruck), extra (Ergebnis daraus für den Bericht oder null) }, null ohne Bitcoin im Plan
  function view(I, res) {
    if (!hasBtc(I)) return null;
    var h = BN.ui.h, list = rows(I), text = verdict(I, list, res.retireYear), cs = columns(I);
    var today = ["cycle", "median", "floor"].some(function (id) { return BN.model.fromTodayOn({ model: id, fromToday: I.fromToday }); });
    var sh = done[keyOf(I)];
    return {
      more: shakyBox(I), extra: sh ? shakyText(I, sh) : null,
      nodes: [h("p", {}, [text]), table(I, list), h("p", { class: "mut sm" }, ["Alle Zeilen rechnen mit denselben Angaben, nur der Bitcoin-Kurs ist anders. BTC-Rendite: Schnitt pro Jahr von heute bis " + res.endYear + ", vor Abzug der Inflation." +
        (today ? " Die Kursmodelle starten beim heutigen Kurs, soweit der Schalter dafür wirkt." : "")])],
      lines: [text, cs.map(function (c) { return c.label; }).join("\t")].concat(list.map(function (x) { return cs.map(function (c) { return c.fmt(x); }).join("\t"); }))
    };
  }
  BN.planhalt = { RATES: RATES, LOW: LOW, HIGH: HIGH, noBtc: noBtc, hasBtc: hasBtc, rows: rows, needed: needed, GOAL: GOAL, shaky: shaky, shakyText: shakyText, whyLess: whyLess, view: view };
})(typeof window !== "undefined" ? window : globalThis);
