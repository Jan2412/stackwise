/* Haushaltsplan: Welcher Höchstanteil Bitcoin trägt am besten? Derselbe Plan mit mehreren Höchstanteilen, ab dem Ruhestand oder schrittweise bis dahin,
   jeweils im strengen Zufallstest (core/sim.js). Rechenlogik ohne DOM, view baut die Karte. */
(function (root) {
  var BN = root.BN = root.BN || {};
  var SHARES = [70, 50, 30, 10], N = 4000;   // die ersten N der 10.000 Verläufe aus dem Stress-Test: auf etwa einen Punkt genau und auch am Handy flott
  var SAME = 0.02;   // weniger Unterschied sagt nichts aus

  // Alle Varianten: erst ohne Grenze, dann je Höchstanteil beide Wege, zuletzt nach Bedarf. Ein eigener Höchstanteil kommt dazu
  function variants(I) {
    var own = Math.max(0, Math.min(100, +I.btcMax || 0)), s = SHARES.slice(), out = [{ max: 100, mode: "off", I: Object.assign({}, I, { btcShift: "off" }) }];
    if ((I.btcShift === "retire" || I.btcShift === "step") && own < 100 && s.indexOf(own) < 0) s.push(own);
    s.sort(function (a, b) { return b - a; }).forEach(function (x) {
      ["retire", "step"].forEach(function (m) { out.push({ max: x, mode: m, I: Object.assign({}, I, { btcShift: m, btcMax: x }) }); });
    });
    out.push({ max: "need", mode: "need", I: Object.assign({}, I, { btcShift: "need" }) });   // ohne festen Anteil
    return out;
  }
  // Anteil der Verläufe ohne Lücke. byTrend = dasselbe, wenn Bitcoin kaum noch, etwa halb so stark oder fast wie bisher wächst
  function rate(I, n) {
    n = n || N;
    var H = BN.calc.haushalt.run(I).endYear - BN.model.currentYear(), P = BN.sim.strict(H), ok = 0, by = [0, 0, 0], all = [0, 0, 0];
    n = Math.min(n, P.N);
    for (var p = 0; p < n; p++) {
      var b = Math.min(2, Math.floor(P.trend[p] * 3)); all[b]++;
      if (BN.calc.haushalt.run(I, BN.sim.pathOverride(P, p), BN.sim.pathEtf(P, p)).ok) { ok++; by[b]++; }
    }
    return { rate: ok / n, byTrend: by.map(function (x, i) { return all[i] ? x / all[i] : null; }) };
  }
  // Dieselbe Variante mit den anderen Zielen, damit sichtbar wird, was ein ruhigeres Ziel bringt oder kostet
  var AIM = { etf: "ETFs", cash: "Tagesgeld", bond: "Anleihen" };
  function aimOf(I) { return I.shiftTo in AIM ? I.shiftTo : "etf"; }
  function others(v) {
    return v.mode === "off" ? [] : Object.keys(AIM).filter(function (k) { return k !== aimOf(v.I); }).map(function (k) { return { to: k, I: Object.assign({}, v.I, { shiftTo: k, calmReturn: null }) }; });
  }
  function aims(v, more) {
    return more.length ? "Umgeschichtet wird dabei in " + AIM[aimOf(v.I)] + ". " + more.map(function (x, i) { return (i ? "mit " : "Mit ") + AIM[x.to] + (i ? " " : " wären es ") + pct(x.res.rate); }).join(", ") + "." : "";
  }
  // Rechnet list[i].res eine Variante nach der anderen, dazwischen kann die Seite reagieren. Bricht ab, sobald box nicht mehr auf der Seite steht
  function work(list, box, onStep, onDone) {
    var i = 0, step = function () {
      if (!box.isConnected) return;
      list[i].res = rate(list[i].I); i++;
      if (i < list.length) { onStep(); setTimeout(step, 20); } else onDone();
    };
    setTimeout(step, 30);
  }
  // Beste Variante. Bei fast gleichem Ergebnis die mit dem höheren Anteil, dann ab dem Ruhestand: Sie ändert am wenigsten. Nach Bedarf gewinnt nur mit spürbarem Vorsprung
  function best(list) {
    var top = Math.max.apply(null, list.map(function (v) { return v.res.rate; }));
    return list.filter(function (v) { return v.res.rate >= top - SAME; })[0];
  }
  function pct(x) { return Math.round(x * 100) + "\u00a0%"; }
  function name(v, I) { return v.mode === "need" ? "das Umschichten nach Bedarf" : "höchstens " + v.max + "\u00a0% Bitcoin, " + (v.mode === "step" ? "schrittweise ab " + from(I) : "ab dem Ruhestand"); }
  function from(I) { return Math.max(+I.btcFrom || 0, BN.model.currentYear() + 1); }
  function verdict(I, list) {
    var b = best(list), a = list[0], g = function (v) { return v.res.byTrend[2]; };
    if (b === a) return "Umschichten bringt hier nichts: Ohne reicht das Geld in " + pct(a.res.rate) + " der Verläufe, mit nicht spürbar öfter.";
    return "Am besten trägt " + name(b, I) + ": Das Geld reicht in " + pct(b.res.rate) + " der Verläufe statt in " + pct(a.res.rate) + " ohne Grenze." +
      (g(a) != null && g(b) != null ? " Wächst Bitcoin fast so stark weiter wie bisher, sind es " + pct(g(b)) + " statt " + pct(g(a)) + "." : "");
  }

  var done = {}, order = [];   // fertige Vergleiche dieser Sitzung
  function keyOf(I) {
    var J = Object.assign({}, I, { btcMax: I.btcShift === "off" || I.btcShift === "need" ? 0 : +I.btcMax }); delete J.btcShift; J.btcFrom = from(I); J.shiftTo = aimOf(I); if (J.shiftTo === "etf") J.calmReturn = null;
    if (SHARES.indexOf(J.btcMax) >= 0) J.btcMax = 0;   // steht ohnehin in der Tabelle
    return JSON.stringify(J);   // ohne Tageskurs: Kleine Kursbewegungen sollen das Ergebnis nicht verwerfen
  }
  function view(I, set) {
    if (!BN.planhalt.hasBtc(I)) return null;
    var h = BN.ui.h, key = keyOf(I), ready = done[key], box = h("div", {});
    var table = function (list) {
      var b = ready ? best(list) : null, rows = [];
      list.forEach(function (v) { var r = rows[rows.length - 1]; if (r && r.max === v.max) r[v.mode] = v; else { r = { max: v.max }; r[v.mode] = v; rows.push(r); } });
      var cell = function (v) { return h("td", { class: v === b ? "c-good" : "" }, [v.res ? pct(v.res.rate) : "…"]); };
      var on = I.btcShift === "retire" || I.btcShift === "step" ? +I.btcMax : I.btcShift === "need" ? "need" : 100;
      return h("div", { class: "scroll" }, [h("table", { class: "data halt", "data-keep": "all", "data-even": "" }, [
        h("thead", {}, [h("tr", {}, [["Bitcoin höchstens", "Höchstens"], ["Ab dem Ruhestand", "Ab Ruhestand"], ["Schrittweise ab " + from(I), "Schrittweise"]].map(function (c) { return BN.ui.colHead({ label: c[0], short: c[1] }); }))]),
        h("tbody", {}, rows.map(function (r) { return h("tr", { class: r.max === on ? "planrow" : "" }, [h("td", {}, [r.off ? "ohne Grenze" : r.need ? "nach Bedarf" : r.max + "\u00a0%"]), cell(r.off || r.need || r.retire), cell(r.off || r.need || r.step)]); }))
      ])]);
    };
    var draw = function (list, busy) {
      box.innerHTML = "";
      if (!list) {
        box.appendChild(h("p", {}, ["Ist fast alles in Bitcoin, hängt der Ruhestand an einem einzigen Kurs. Der Vergleich rechnet " + (I.partner ? "euren" : "deinen") + " Plan mit verschiedenen Höchstanteilen und mit dem Umschichten nach Bedarf durch. Er zeigt, womit das Geld am häufigsten reicht."]));
        box.appendChild(h("button", { class: "btn pri", onclick: start }, ["Varianten vergleichen"])); return;
      }
      box.appendChild(h("p", { role: "status" }, [busy ? "Rechne … " + list.filter(function (v) { return v.res; }).length + " von " + list.length : verdict(I, list)]));
      box.appendChild(table(list));
      if (!busy && list.more && list.more.length) box.appendChild(h("p", { id: "ziele" }, [aims(best(list), list.more)]));
      if (busy) return;
      var b = best(list), isOn = b.mode === "off" ? I.btcShift === "off" : I.btcShift === b.mode && (b.mode === "need" || +I.btcMax === b.max);
      if (!isOn) box.appendChild(h("div", { class: "row" }, [h("button", { class: "btn", onclick: function () { if (b.mode !== "off" && b.mode !== "need") set("btcMax", b.max); set("btcShift", b.mode); } }, ["In den Plan übernehmen"])]));
      box.appendChild(h("p", { class: "mut sm" }, ["So oft reicht das Geld bis zum Planungsalter, in " + BN.fmt.num(N, 0) + " Verläufen des strengen Zufallstests" + (+I.cutPct > 0 ? ", mit " + BN.fmt.num(+I.cutPct, 0) + "\u00a0% weniger Ausgaben in knappen Jahren" : "") + ". Dort wächst Bitcoin mal gar nicht mehr, mal wie bisher, und auch ETFs schwanken. Tagesgeld ist mit " + BN.calc.haushalt.CALM.cash + "\u00a0% und Anleihen mit " + BN.calc.haushalt.CALM.bond + "\u00a0% Zinsen gerechnet, wenn du nichts anderes einträgst. Das sind Annahmen, keine Prognose. Bei weniger als 2 Punkten Unterschied gelten Varianten als gleich gut, vorgeschlagen wird dann die mit dem höheren festen Anteil. Das Kursmodell des Plans spielt hier keine Rolle."]));
    };
    function start() {
      var list = variants(I); draw(list, true);
      work(list, box, function () { draw(list, true); }, function () {
        var more = others(best(list)), end = function () { list.more = more; done[key] = ready = list; order.push(key); if (order.length > 8) delete done[order.shift()]; draw(list); };
        if (more.length) work(more, box, function () {}, end); else end();
      });
    }
    draw(ready);
    return h("section", { class: "card", id: "umschichten" }, [h("h2", {}, ["Wie viel Bitcoin im Ruhestand?"]), box]);
  }
  BN.umschichten = { SHARES: SHARES, N: N, variants: variants, rate: rate, others: others, aims: aims, work: work, best: best, verdict: verdict, view: view };
})(typeof window !== "undefined" ? window : globalThis);
