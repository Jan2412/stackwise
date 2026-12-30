/* Was wäre wenn Rendite und Schwankung anders sind? Gemeinsamer Baustein für Haushaltsplan, FIRE-Rechner, Entnahmeplan, Buy. Borrow. Die. und Sparplan.
   Rendite und Schwankung von Bitcoin und ETFs lassen sich probeweise ändern, daneben steht derselbe Plan mit unveränderten Werten.
   Der gespeicherte Plan bleibt, wie er ist. Beide Seiten rechnen mit denselben Zufallsschwankungen (core/sim.js), der Unterschied kommt also nur
   von den Reglern. Was sich je Rechner unterscheidet, steht in SPECS. */
(function (root) {
  var BN = root.BN = root.BN || {};
  var FIELDS = [
    { id: "btc", label: "Bitcoin-Rendite im Jahr", dec: 1, min: -50, max: 100, lo: -20, hi: 50, step: 1 },   // lo, hi = Bereich des Reglers, im Feld geht mehr
    { id: "btcVol", label: "Bitcoin-Schwankung im Jahr", dec: 0, min: 0, max: 150, lo: 0, hi: 120, step: 5 },
    { id: "etf", label: "ETF-Rendite im Jahr", dec: 1, min: -10, max: 20, lo: -5, hi: 15, step: 0.5 },
    { id: "etfVol", label: "ETF-Schwankung im Jahr", dec: 0, min: 0, max: 60, lo: 0, hi: 40, step: 1 }
  ];
  function r1(x) { return Math.round(x * 10) / 10; }
  function optOf(I) { return { model: I.model, own: I.ownReturn, custom: I.custom, fromToday: I.fromToday, crashes: I.crashes }; }

  function money(v) { return BN.fmt.short(v); }
  function year(y) { return y == null ? "nicht bis zum Ruhestand" : String(y); }
  function ltv(v) { return v >= 10 ? "über 1.000\u00a0%" : pct(v); }
  /* Je Rechner: btc, etf = welche Regler etwas bewirken; plan(I, r) = Eingaben für die Verläufe; says(I, p) = Satzteil mit der Quote p;
     rows = Zeilen der Tabelle: goal (Quote, in der das Ziel erreicht ist, oder share = Quote für share(r)), sonst of(r) = Zahl je Verlauf und
     q = welcher Verlauf zählt (0,1 = nur jeder zehnte liegt darunter), calm = Ergebnis ganz ohne Schwankungen. fmt(v, I) macht daraus Text */
  var SPECS = {
    haushalt: {
      btc: function (I) { return BN.planhalt.hasBtc(I); }, etf: function () { return true; },
      says: function (I, p) { return "reicht " + (I.partner ? "euer" : "dein") + " Geld in " + p; },
      rows: [
        { label: "Geld reicht in", goal: true },
        { label: "In 9 von 10 Verläufen mindestens bis", q: 0.1, of: function (r) { return r.reachYear < r.retireYear ? null : r.reachYear; }, fmt: year },
        { label: "Ganz ohne Schwankungen bis", calm: true, of: function (r) { return r.reachYear < r.retireYear ? null : r.reachYear; }, fmt: year },
        { label: "Am Ende im mittleren Verlauf (heutige Kaufkraft)", q: 0.5, of: function (r) { return r.totals.wealthEndReal; }, fmt: money }
      ]
    },
    fire: {
      btc: function () { return true; }, etf: function (I) { return +I.etf > 0 || +I.etfSave > 0; },
      // Sparrate und Ausstieg festhalten, sonst suchte der Rechner sie zur neuen Rendite neu. Ohne Lösung gibt es nichts zu vergleichen
      plan: function (I, r) { return r.rateFound === false || r.found === false ? null : Object.assign({}, I, { calcMode: "exit", exitMode: "fixed", exitYear: r.exitYear, saveRate: r.saveRate }); },
      note: "Sparrate und Ausstieg bleiben dabei wie im Plan. ",
      says: function (I, p) { return "reicht " + (I.partner ? "euer" : "dein") + " Geld in " + p; },
      rows: [
        { label: "Geld reicht in", goal: true },
        { label: "In 9 von 10 Verläufen mindestens bis", q: 0.1, of: fireReach, fmt: year },
        { label: "Ganz ohne Schwankungen bis", calm: true, of: fireReach, fmt: year },
        { label: "Am Ende im mittleren Verlauf (heutige Kaufkraft)", q: 0.5, of: function (r) { return r.endValueReal; }, fmt: money }
      ]
    },
    entnahme: {
      btc: function () { return true; }, etf: function () { return false; },
      says: function (I, p) { return "reicht dein Bitcoin in " + p; },
      rows: [
        { label: "Bitcoin reicht in", goal: true },
        { label: "In 9 von 10 Verläufen mindestens bis", q: 0.1, of: function (r) { return r.reachYear; }, fmt: notYear1 },
        { label: "Ganz ohne Schwankungen bis", calm: true, of: function (r) { return r.reachYear; }, fmt: notYear1 },
        { label: "Rest am Ende im mittleren Verlauf", q: 0.5, of: function (r) { return r.totals.valueLeft; }, fmt: money }
      ]
    },
    bbd: {
      btc: function () { return true; }, etf: function () { return false; },
      says: function (I, p) { return "bleibt dein Kredit ohne Margin Call in " + p; },
      rows: [
        { label: "Ohne Margin Call in", goal: true },
        { label: "Liquidation in", share: function (r) { return r.liquidationYear != null; } },
        { label: "Höchster LTV im mittleren Verlauf", q: 0.5, of: function (r) { return r.maxLtv.v; }, fmt: ltv },
        { label: "Höchster LTV in 9 von 10 Verläufen höchstens", q: 0.9, of: function (r) { return r.maxLtv.v; }, fmt: ltv },
        { label: "Höchster LTV ganz ohne Schwankungen", calm: true, of: function (r) { return r.maxLtv.v; }, fmt: ltv }
      ]
    },
    dca: {
      btc: function (I) { return +I.rate > 0 || +I.startBtc > 0 || +I.startAmount > 0 || (I.events || []).some(function (e) { return e.type === "rate" || e.type === "buy"; }); },
      etf: function (I) { return BN.calc.dca.usesEtf(I); },
      plan: function (I, r) { return r.endInPast ? null : I; },
      says: function (I, p) { return "ist dein Plan am Ende mehr wert als eingezahlt in " + p; },
      rows: [
        { label: "Mehr wert als eingezahlt in", goal: true },
        { label: "Wert am Ende, schlechter Verlauf (jeder zehnte liegt darunter)", q: 0.1, of: function (r) { return r.total.value; }, fmt: money },
        { label: "Wert am Ende, mittlerer Verlauf", q: 0.5, of: function (r) { return r.total.value; }, fmt: money },
        { label: "Wert am Ende, guter Verlauf (jeder zehnte liegt darüber)", q: 0.9, of: function (r) { return r.total.value; }, fmt: money },
        { label: "Ganz ohne Schwankungen", calm: true, of: function (r) { return r.total.value; }, fmt: money }
      ]
    }
  };
  function fireReach(r) { var y = r.brokeYear == null ? r.endYear : r.brokeYear - 1; return y < r.exitYear ? null : y; }
  function notYear1(y) { return y == null ? "nicht einmal ein Jahr" : String(y); }
  function fields(id, I) { var s = SPECS[id], b = s.btc(I), e = s.etf(I); return FIELDS.filter(function (f) { return f.id.indexOf("btc") === 0 ? b : e; }); }

  // Werte, mit denen der Plan selbst rechnet: Bitcoin im Schnitt bis Planende, Schwankungen wie im strengen Zufallstest
  function planned(id, I, res) {
    var S = BN.sim.STRICT, fixed = I.model === "own" && !I.custom, end = (res || BN.calc[id].run(I)).endYear;
    var b = fixed ? (I.ownReturn == null ? BN.model.OWN_DEFAULT : +I.ownReturn) : BN.model.perYear(end, optOf(I));
    return { btc: b == null ? null : r1(b), btcVol: S.sigma * 100, etf: r1(+I.etfReturn || 0), etfVol: Math.round(S.etf * 100) };
  }
  // Nur, was wirklich vom Plan abweicht. Ohne geänderte Bitcoin-Rendite bleibt es beim Kursmodell des Plans
  function changes(id, I, X, plan) {
    var o = {}; plan = plan || planned(id, I);
    fields(id, I).forEach(function (f) { if (X[f.id] != null && X[f.id] !== plan[f.id]) o[f.id] = X[f.id]; });
    return o;
  }

  /* Rechnet den Plan J (aus SPECS.plan) mit den Abweichungen X. step(ms) rechnet höchstens so lange und gibt true zurück, solange etwas fehlt.
     Danach steht in res { rate = Anteil der Verläufe, in denen das Ziel erreicht ist, calmOk = ohne Schwankungen erreicht, cells = Zahl je Zeile } */
  function job(id, J, X, n) {
    var C = BN.calc[id], S = BN.sim, rows = SPECS[id].rows; if (X.etf != null) J = Object.assign({}, J, { etfReturn: X.etf });
    var opt = X.btc == null ? optOf(J) : { model: "own", own: X.btc }, vb = X.btcVol == null ? S.STRICT.sigma * 100 : X.btcVol;
    var P = S.strict(C.run(J).endYear - BN.model.currentYear()), N = Math.min(n || BN.umschichten.N, P.N), t = S.trendOf(P, opt), p = 0, ok = 0, me = { res: null };
    var vals = rows.map(function () { return []; }), low = function (v) { return v == null ? -Infinity : v; };
    me.step = function (ms) {
      var stop = Date.now() + ms;
      do {
        if (p >= N) {
          var flat = {}; t.forEach(function (v, k) { flat[P.startYear + k] = v; });
          var c = C.run(J, flat);
          me.res = { rate: ok / N, calmOk: c.ok, cells: rows.map(function (r, i) {
            if (r.goal) return ok / N; if (r.share) return vals[i].length / N; if (r.calm) return r.of(c);
            var v = vals[i].sort(function (a, b) { return a < b ? -1 : a > b ? 1 : 0; })[Math.min(N - 1, Math.floor(r.q * N))]; return v === -Infinity ? null : v;
          }) };
          return false;
        }
        var x = C.run(J, S.shakenOverride(P, p, t, vb), S.pathEtf(P, p, X.etfVol)); p++;
        if (x.ok) ok++;
        rows.forEach(function (r, i) { if (r.share) { if (r.share(x)) vals[i].push(1); } else if (r.q != null) vals[i].push(low(r.of(x))); });
      } while (Date.now() < stop);
      return true;
    };
    return me;
  }

  function pct(x) { return Math.round(x * 100) + "\u00a0%"; }
  function val(f, v) { return BN.fmt.num(v, v === Math.round(v) ? 0 : f.dec).replace("-", "−") + "\u00a0%"; }
  function names(C) {
    var part = function (who, a, b) {
      var l = [a, b].map(function (id, i) { var f = FIELDS.filter(function (x) { return x.id === id; })[0]; return C[id] == null ? null : val(f, C[id]) + (i ? " Schwankung" : " Rendite"); }).filter(Boolean);
      return l.length ? l.join(" und ") + " bei " + who : null;
    };
    return [part("Bitcoin", "btc", "btcVol"), part("ETFs", "etf", "etfVol")].filter(Boolean).join(", dazu ");
  }
  function verdict(id, I, C, a, b) {
    var d = Math.round(b.rate * 100) - Math.round(a.rate * 100);
    return "Mit " + names(C) + " " + SPECS[id].says(I, pct(b.rate) + " der Verläufe") + (Math.abs(d) < 2 ? ", also etwa so oft wie mit den Werten des Plans (" + pct(a.rate) + ")." : " statt in " + pct(a.rate) + " mit den Werten des Plans.");
  }

  var SET = {}, done = {}, order = [];   // Regler je Rechner und fertige Ergebnisse dieser Sitzung
  function keyOf(id, I, C) { return JSON.stringify([id, I, C], function (k, v) { return k === "plFloor" ? undefined : v; }) + BN.model.PL.floor; }   // plFloor trägt die Seite erst beim Zeichnen ein. Ohne Tageskurs, wie bei den anderen Vergleichen
  function keepRes(k, r) { if (!done[k]) order.push(k); done[k] = r; if (order.length > 24) delete done[order.shift()]; }
  // Satz für den Bericht, null solange nichts verglichen ist
  function report(id, I) {
    if (!SPECS[id] || !SET[id]) return null;
    var C = changes(id, I, SET[id]), a = done[keyOf(id, I, {})], b = done[keyOf(id, I, C)];
    return Object.keys(C).length && a && b ? "Was wäre wenn: " + verdict(id, I, C, a, b) : null;
  }

  // Block für die Seite des Rechners id, null wenn es nichts einzustellen gibt. res = Ergebnis des Plans
  function view(id, I, res) {
    var spec = SPECS[id], F = spec ? fields(id, I) : []; if (!F.length) return null;
    var J = spec.plan ? spec.plan(I, res) : I, plan = planned(id, I, res); if (!J || plan.btc == null) return null;
    var X = SET[id] = SET[id] || {}, h = BN.ui.h, out = h("div", {}), els = {}, run = 0;
    var table = function (a, b) {
      var cell = function (r, i, x) { return h("td", { class: x && r.calm ? (x.calmOk ? "c-good" : "c-bad") : "" }, [!x ? "…" : r.goal || r.share ? pct(x.cells[i]) + " der Verläufe" : (r.calm ? (x.calmOk ? "✓ " : "✗ ") : "") + r.fmt(x.cells[i])]); };
      return h("div", { class: "scroll" }, [h("table", { class: "data halt", "data-keep": "all", "data-even": "" }, [
        h("thead", {}, [h("tr", {}, ["", I.partner ? "Euer Plan" : "Dein Plan", "Was wäre wenn"].map(function (c) { return BN.ui.colHead({ label: c }); }))]),
        h("tbody", {}, spec.rows.map(function (r, i) { return h("tr", {}, [h("td", {}, [r.label]), cell(r, i, a), cell(r, i, b)]); }))
      ])]);
    };
    var show = function (C, a, b, busy) {
      out.innerHTML = "";
      if (!Object.keys(C).length) { out.appendChild(h("p", { class: "mut sm", role: "status" }, ["Noch ist alles wie im Plan. Sobald du einen Wert änderst, steht hier der Vergleich."])); return; }
      out.appendChild(h("p", { role: "status" }, [busy ? "Rechne …" : verdict(id, I, C, a, b)]));
      out.appendChild(table(a, b));
      out.appendChild(h("div", { class: "row" }, [h("button", { class: "btn", onclick: function () { F.forEach(function (f) { delete X[f.id]; fill(f); }); update(); } }, ["Zurück auf die Werte des Plans"])]));
      if (!busy) out.appendChild(h("p", { class: "mut sm" }, ["Beide Spalten rechnen mit denselben " + BN.fmt.num(BN.umschichten.N, 0) + " Zufallsverläufen, der Unterschied kommt also nur von deinen Werten. " + (spec.note || "") +
        (!spec.btc(I) ? "" : C.btc == null ? "Der Bitcoin-Kurs folgt dem Kursmodell des Plans und schwankt darum." : "Mit eigener Bitcoin-Rendite steigt der Trend jedes Jahr gleich stark, statt dem Kursmodell des Plans zu folgen.") +
        (!spec.btc(I) ? "" : " Im strengen Zufallstest wächst Bitcoin dagegen in vielen Verläufen kaum noch, deshalb stehen dort andere Quoten. ") + "Renditen vor Abzug der Inflation. Das sind Annahmen, keine Prognose."]));
    };
    function update() {
      var C = changes(id, I, X, plan), ka = keyOf(id, I, {}), kb = keyOf(id, I, C), me = ++run;
      if (!Object.keys(C).length || done[ka] && done[kb]) { show(C, done[ka], done[kb]); return; }
      show(C, done[ka], done[kb], true);
      var S = null, k = null, go = function () {
        if (me !== run || !out.isConnected) return;   // neuer Wert oder Karte neu gezeichnet
        if (!S) { k = done[ka] ? kb : ka; S = job(id, J, k === ka ? {} : C); }
        if (!S.step(30)) { keepRes(k, S.res); S = null; if (done[ka] && done[kb]) { show(C, done[ka], done[kb]); return; } show(C, done[ka], done[kb], true); }
        setTimeout(go, 5);
      };
      setTimeout(go, 30);
    }
    function now(f) { return X[f.id] == null ? plan[f.id] : X[f.id]; }
    function fill(f) { var e = els[f.id]; e.num.value = BN.fmt.num(now(f), f.dec); e.bar.value = now(f); }
    function set(f, v) { if (v === plan[f.id]) delete X[f.id]; else X[f.id] = v; fill(f); update(); }
    var grid = h("div", { class: "grid" }, F.map(function (f) {
      var dom = "ww-" + f.id, e = els[f.id] = {};
      e.num = h("input", { id: dom, inputmode: "decimal", onfocus: function () { e.num.select(); }, onkeydown: function (ev) { if (ev.key === "Enter") e.num.blur(); },
        onchange: function () { var n = BN.ui.parseNum(e.num.value, "pct"); if (!isFinite(n)) { fill(f); return; } set(f, Math.max(f.min, Math.min(f.max, f.dec ? r1(n) : Math.round(n)))); } });
      e.bar = h("input", { id: dom + "-bar", type: "range", min: f.lo, max: f.hi, step: f.step, "aria-label": f.label + ", Regler", oninput: function () { e.num.value = BN.fmt.num(+e.bar.value, f.dec); }, onchange: function () { set(f, +e.bar.value); } });
      return h("div", {}, [h("label", { for: dom }, [f.label]), h("span", { class: "fw" }, [e.num, h("span", { class: "sx" }, ["%"])]), e.bar,
        h("small", { class: "mut" }, [(/Vol$/.test(f.id) ? "Sonst gerechnet mit " : "Im Plan: ") + (f.id === "btc" && !(I.model === "own" && !I.custom) ? "im Schnitt " : "") + val(f, plan[f.id])])]);
    }));
    F.forEach(fill); update();
    return h("div", { class: "teaser", id: "waswaere" }, [h("h3", {}, ["Was wäre wenn: Rendite und Schwankung"]),
      h("p", {}, ["Probier andere Werte aus. " + (I.partner ? "Euer" : "Dein") + " Plan ändert sich dadurch nicht. Schwankung (Volatilität) heißt, wie stark der Kurs in einem Jahr üblicherweise vom Trend abweicht."]), grid, out]);
  }
  BN.waswaere = { FIELDS: FIELDS, SPECS: SPECS, fields: fields, planned: planned, changes: changes, job: job, verdict: verdict, report: report, view: view };
})(typeof window !== "undefined" ? window : globalThis);
