/* Haushaltsplan, „Hält der Plan?“: Was wäre wenn Rendite und Schwankung anders sind? Rendite und Schwankung von Bitcoin und ETFs lassen sich probeweise
   ändern, daneben steht derselbe Plan mit unveränderten Werten. Der gespeicherte Plan bleibt, wie er ist.
   Beide Seiten rechnen mit denselben Zufallsschwankungen (core/sim.js), der Unterschied kommt also nur von den Reglern. */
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

  // Werte, mit denen der Plan selbst rechnet: Bitcoin im Schnitt bis Planende, Schwankungen wie im strengen Zufallstest
  function planned(I) {
    var S = BN.sim.STRICT, fixed = I.model === "own" && !I.custom, end = BN.calc.haushalt.run(I).endYear;
    var b = fixed ? (I.ownReturn == null ? BN.model.OWN_DEFAULT : +I.ownReturn) : BN.model.perYear(end, optOf(I));
    return { btc: b == null ? null : r1(b), btcVol: S.sigma * 100, etf: r1(+I.etfReturn || 0), etfVol: Math.round(S.etf * 100) };
  }
  // Nur, was wirklich vom Plan abweicht. Ohne geänderte Bitcoin-Rendite bleibt es beim Kursmodell des Plans
  function changes(I, X, plan) {
    var o = {}; plan = plan || planned(I);
    FIELDS.forEach(function (f) { if (X[f.id] != null && X[f.id] !== plan[f.id]) o[f.id] = X[f.id]; });
    return o;
  }

  /* Rechnet einen Plan mit den Abweichungen X. step(ms) rechnet höchstens so lange und gibt true zurück, solange etwas fehlt. Danach steht in res
     { rate (Anteil der Verläufe, in denen das Geld reicht), bad (bis zu diesem Jahr reicht es in neun von zehn Verläufen mindestens, null = nicht einmal
       bis zum Ruhestand), mid (Vermögen am Ende im mittleren Verlauf, heutige Kaufkraft), calm (Ergebnis ohne Schwankungen: { ok, reach }) } */
  function job(I, X, n) {
    var H = BN.calc.haushalt, S = BN.sim, J = X.etf == null ? I : Object.assign({}, I, { etfReturn: X.etf });
    var opt = X.btc == null ? optOf(I) : { model: "own", own: X.btc }, vb = X.btcVol == null ? S.STRICT.sigma * 100 : X.btcVol;
    var r0 = H.run(J), P = S.strict(r0.endYear - BN.model.currentYear()), N = Math.min(n || BN.umschichten.N, P.N), t = S.trendOf(P, opt), p = 0, ok = 0, reach = [], end = [], me = { res: null };
    var years = function (y) { return y < r0.retireYear ? null : y; };
    me.step = function (ms) {
      var stop = Date.now() + ms;
      do {
        if (p >= N) {
          var num = function (a, b) { return a - b; }, flat = {}; reach.sort(num); end.sort(num);
          t.forEach(function (v, k) { flat[P.startYear + k] = v; });
          var c = H.run(J, flat);
          me.res = { rate: ok / N, bad: years(reach[Math.floor(0.1 * N)]), mid: end[Math.floor(N / 2)], calm: { ok: c.ok, reach: years(c.reachYear) }, end: r0.endYear };
          return false;
        }
        var r = H.run(J, S.shakenOverride(P, p, t, vb), S.pathEtf(P, p, X.etfVol)); p++;
        if (r.ok) ok++;
        reach.push(r.reachYear); end.push(r.totals.wealthEndReal);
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
  function verdict(I, C, a, b) {
    var we = I.partner ? "euer" : "dein", d = Math.round(b.rate * 100) - Math.round(a.rate * 100);
    return "Mit " + names(C) + " reicht " + we + " Geld in " + pct(b.rate) + " der Verläufe" + (Math.abs(d) < 2 ? ", also etwa so oft wie mit den Werten des Plans (" + pct(a.rate) + ")." : " statt in " + pct(a.rate) + " mit den Werten des Plans.");
  }

  var X = {}, done = {}, order = [];   // Regler und fertige Ergebnisse dieser Sitzung
  function keyOf(I, C) { return JSON.stringify([I, C, BN.model.PL.floor]); }   // ohne Tageskurs, wie bei den anderen Vergleichen
  function keepRes(k, r) { if (!done[k]) order.push(k); done[k] = r; if (order.length > 24) delete done[order.shift()]; }
  function report(I) {
    var C = changes(I, X), a = done[keyOf(I, {})], b = done[keyOf(I, C)];
    return Object.keys(C).length && a && b ? "Was wäre wenn: " + verdict(I, C, a, b) : null;
  }

  function view(I) {
    var plan = planned(I); if (plan.btc == null) return null;
    var h = BN.ui.h, out = h("div", {}), els = {}, run = 0;
    var table = function (a, b) {
      var yr = function (y) { return y == null ? "nicht bis zum Ruhestand" : String(y); }, tone = function (x) { return x ? "c-good" : "c-bad"; };
      var rows = [
        ["Geld reicht in", function (r) { return pct(r.rate) + " der Verläufe"; }],
        ["In 9 von 10 Verläufen mindestens bis", function (r) { return yr(r.bad); }],
        ["Ganz ohne Schwankungen bis", function (r) { return (r.calm.ok ? "✓ " : "✗ ") + yr(r.calm.reach); }, function (r) { return tone(r.calm.ok); }],
        ["Am Ende im mittleren Verlauf (heutige Kaufkraft)", function (r) { return BN.fmt.short(r.mid); }]
      ];
      return h("div", { class: "scroll" }, [h("table", { class: "data halt", "data-keep": "all", "data-even": "" }, [
        h("thead", {}, [h("tr", {}, ["", I.partner ? "Euer Plan" : "Dein Plan", "Was wäre wenn"].map(function (c) { return BN.ui.colHead({ label: c }); }))]),
        h("tbody", {}, rows.map(function (r) { return h("tr", {}, [h("td", {}, [r[0]])].concat([a, b].map(function (x) { return h("td", { class: x && r[2] ? r[2](x) : "" }, [x ? r[1](x) : "…"]); }))); }))
      ])]);
    };
    var show = function (C, a, b, busy) {
      out.innerHTML = "";
      if (!Object.keys(C).length) { out.appendChild(h("p", { class: "mut sm", role: "status" }, ["Noch ist alles wie im Plan. Sobald du einen Wert änderst, steht hier der Vergleich."])); return; }
      out.appendChild(h("p", { role: "status" }, [busy ? "Rechne …" : verdict(I, C, a, b)]));
      out.appendChild(table(a, b));
      out.appendChild(h("div", { class: "row" }, [h("button", { class: "btn", onclick: function () { X = {}; FIELDS.forEach(fill); update(); } }, ["Zurück auf die Werte des Plans"])]));
      if (!busy) out.appendChild(h("p", { class: "mut sm" }, ["Beide Spalten rechnen mit denselben " + BN.fmt.num(BN.umschichten.N, 0) + " Zufallsverläufen, der Unterschied kommt also nur von deinen Werten. " +
        (C.btc == null ? "Der Bitcoin-Kurs folgt dem Kursmodell des Plans und schwankt darum." : "Mit eigener Bitcoin-Rendite steigt der Trend jedes Jahr gleich stark, statt dem Kursmodell des Plans zu folgen.") +
        " Im strengen Zufallstest wächst Bitcoin dagegen in vielen Verläufen kaum noch, deshalb stehen dort andere Quoten. Renditen vor Abzug der Inflation. Das sind Annahmen, keine Prognose."]));
    };
    function update() {
      var C = changes(I, X, plan), ka = keyOf(I, {}), kb = keyOf(I, C), me = ++run;
      if (!Object.keys(C).length || done[ka] && done[kb]) { show(C, done[ka], done[kb]); return; }
      show(C, done[ka], done[kb], true);
      var S = null, k = null, go = function () {
        if (me !== run || !out.isConnected) return;   // neuer Wert oder Karte neu gezeichnet
        if (!S) { k = done[ka] ? kb : ka; S = job(I, k === ka ? {} : C); }
        if (!S.step(30)) { keepRes(k, S.res); S = null; if (done[ka] && done[kb]) { show(C, done[ka], done[kb]); return; } show(C, done[ka], done[kb], true); }
        setTimeout(go, 5);
      };
      setTimeout(go, 30);
    }
    function now(f) { return X[f.id] == null ? plan[f.id] : X[f.id]; }
    function fill(f) { var e = els[f.id]; e.num.value = BN.fmt.num(now(f), f.dec); e.bar.value = now(f); }
    function set(f, v) { if (v === plan[f.id]) delete X[f.id]; else X[f.id] = v; fill(f); update(); }
    var grid = h("div", { class: "grid ww" }, FIELDS.map(function (f) {
      var id = "ww-" + f.id, e = els[f.id] = {};
      e.num = h("input", { id: id, inputmode: "decimal", onfocus: function () { e.num.select(); }, onkeydown: function (ev) { if (ev.key === "Enter") e.num.blur(); },
        onchange: function () { var n = BN.ui.parseNum(e.num.value, "pct"); if (!isFinite(n)) { fill(f); return; } set(f, Math.max(f.min, Math.min(f.max, f.dec ? r1(n) : Math.round(n)))); } });
      e.bar = h("input", { id: id + "-bar", type: "range", min: f.lo, max: f.hi, step: f.step, "aria-label": f.label + ", Regler", oninput: function () { e.num.value = BN.fmt.num(+e.bar.value, f.dec); }, onchange: function () { set(f, +e.bar.value); } });
      return h("div", {}, [h("label", { for: id }, [f.label]), h("span", { class: "fw" }, [e.num, h("span", { class: "sx" }, ["%"])]), e.bar,
        h("small", { class: "mut" }, [(/Vol$/.test(f.id) ? "Sonst gerechnet mit " : "Im Plan: ") + (f.id === "btc" && !(I.model === "own" && !I.custom) ? "im Schnitt " : "") + val(f, plan[f.id])])]);
    }));
    FIELDS.forEach(fill); update();
    return h("div", { class: "teaser", id: "waswaere" }, [h("h3", {}, ["Was wäre wenn: Rendite und Schwankung"]),
      h("p", {}, ["Probier andere Werte aus. " + (I.partner ? "Euer" : "Dein") + " Plan ändert sich dadurch nicht. Schwankung (Volatilität) heißt, wie stark der Kurs in einem Jahr üblicherweise vom Trend abweicht."]), grid, out]);
  }
  BN.waswaere = { FIELDS: FIELDS, planned: planned, changes: changes, job: job, verdict: verdict, report: report, view: view };
})(typeof window !== "undefined" ? window : globalThis);
