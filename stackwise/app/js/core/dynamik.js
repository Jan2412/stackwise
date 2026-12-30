/* Haushaltsplan: „Fest oder dynamisch ausgeben?“ Derselbe Plan mit festem Bedarf, mit dynamischer Entnahme und durchgehend mit dem Mindestbetrag,
   jeweils im strengen Zufallstest (core/sim.js). Neben der Quote steht, was im Monat zum Leben bleibt: Reicht das Geld öfter, kann das auch nur
   heißen, dass lange gespart wird. Die Regel selbst steht in calc/haushalt.js (DYN). Rechenlogik ohne DOM, view baut die Karte. */
(function (root) {
  var BN = root.BN = root.BN || {};
  var SAME = 0.02;   // weniger Unterschied sagt nichts aus
  function pct(x) { return Math.round(x * 100) + "\u00a0%"; }

  // Kleinster und größter Betrag im Monat in heutiger Kaufkraft
  function range(I) { var r = BN.calc.haushalt.dynRange(I); return [I.need * r[0], I.need * r[1]]; }
  // Der ganze Bedarf mal f, auch ein anderer Bedarf ab einem Jahr
  function scaled(I, f) { return Object.assign({}, I, { need: I.need * f, events: (I.events || []).map(function (e) { return e.type === "bedarf" ? Object.assign({}, e, { amount: e.amount * f }) : e; }) }); }
  // → [{ id, f = Anteil am normalen Bedarf, I }]. Ein fester Plan, der in knappen Jahren spart, bekommt eine eigene Spalte
  function variants(I) {
    var fix = Object.assign({}, I, { spendMode: "fix", cutPct: 0 }), lo = BN.calc.haushalt.dynRange(I)[0], out = [{ id: "fix", f: 1, I: fix }];
    if (!BN.calc.haushalt.isDyn(I) && +I.cutPct > 0) out.push({ id: "cut", f: 1, I: I });
    out.push({ id: "dyn", f: 1, I: Object.assign({}, I, { spendMode: "dyn" }) });
    if (lo < 1 && lo > 0) out.push({ id: "min", f: lo, I: scaled(fix, lo) });
    return out;
  }
  /* Was in einem Verlauf zum Leben blieb, in heutiger Kaufkraft: avg = Schnitt im Monat über den Ruhestand, eine Lücke geht ab.
     less = Jahre unter dem normalen Bedarf, years = Jahre im Ruhestand. f wie bei variants */
  function living(r, f) {
    var sum = 0, less = 0, n = 0;
    r.rows.forEach(function (x) {
      if (!x.retired) return;
      var v = Math.max(0, x.living - x.gap / x.defl / 12); sum += v; n++;
      if (v < x.needBase / f * 0.995) less++;
    });
    return { avg: n ? sum / n : 0, less: less, years: n };
  }
  /* Rechnet alle Varianten in denselben Verläufen. step(ms) rechnet höchstens so lange und gibt true zurück, solange etwas fehlt.
     Danach steht an jeder Variante res { rate, low, mid = Schnitt im Monat im schlechten (jeder zehnte liegt darunter) und mittleren Verlauf, less, years, end } */
  function job(list, n) {
    var H = BN.calc.haushalt, S = BN.sim, P = S.strict(H.run(list[0].I).endYear - BN.model.currentYear()), N = Math.min(n || BN.umschichten.N, P.N), i = 0, p = 0, ok = 0, avg = [], less = [], end = [], years = 0, me = { done: 0, all: N * list.length };
    var q = function (a, x) { return a.sort(function (b, c) { return b - c; })[Math.min(N - 1, Math.floor(x * N))]; };
    me.step = function (ms) {
      var stop = Date.now() + ms;
      do {
        if (i >= list.length) return false;
        var r = H.run(list[i].I, S.pathOverride(P, p), S.pathEtf(P, p)), l = living(r, list[i].f);
        if (r.ok) ok++; avg.push(l.avg); less.push(l.less); end.push(r.totals.wealthEndReal); years = l.years; p++; me.done++;
        if (p >= N) { list[i].res = { rate: ok / N, low: q(avg, 0.1), mid: q(avg, 0.5), less: q(less, 0.5), years: years, end: q(end, 0.5) }; i++; p = ok = 0; avg = []; less = []; end = []; }
      } while (Date.now() < stop);
      return i < list.length;
    };
    return me;
  }
  function get(list, id) { return list.filter(function (v) { return v.id === id; })[0]; }
  function verdict(I, list) {
    var M = BN.fmt.money, two = I.partner, a = get(list, "fix").res, b = get(list, "dyn").res, m = get(list, "min"), c = get(list, "cut"), d = b.rate - a.rate, lim = range(I);
    var t = (Math.abs(d) < SAME ? "Dynamisch oder fest macht hier kaum einen Unterschied: Das Geld reicht in " + pct(b.rate) + " der Verläufe, mit festen " + M(I.need) + " in " + pct(a.rate) + "." :
      "Mit dynamischen Ausgaben reicht " + (two ? "euer" : "dein") + " Geld in " + pct(b.rate) + " der Verläufe statt in " + pct(a.rate) + " mit festen " + M(I.need) + " im Monat.");
    if (c) t += " Dein Plan mit " + BN.fmt.num(+I.cutPct, 0) + "\u00a0% weniger in knappen Jahren kommt auf " + pct(c.res.rate) + ".";
    if (b.less > 0) t += " Dafür " + (two ? "habt ihr" : "hast du") + " im mittleren Verlauf in " + b.less + " von " + b.years + " Jahren weniger als " + M(I.need) + ".";
    if (m) t += m.res.rate >= b.rate ? " Öfter als in " + pct(m.res.rate) + " geht es mit diesem Mindestbetrag nicht, so viel wären es mit durchgehend " + M(lim[0]) + "." : "";
    return t;
  }
  // Satzteil für andere Karten: womit rechnet der Plan bei den Ausgaben? "" bei festem Bedarf
  function note(I) {
    if (BN.calc.haushalt.isDyn(I)) return "mit dynamischen Ausgaben ab " + BN.fmt.money(range(I)[0]) + " im Monat";
    return +I.cutPct > 0 ? "mit " + BN.fmt.num(+I.cutPct, 0) + "\u00a0% weniger Ausgaben in knappen Jahren" : "";
  }

  var done = {}, order = [];   // fertige Vergleiche dieser Sitzung, ohne Tageskurs
  function view(I, set) {
    if (!(+I.need > 0) || I.retireAge >= I.planAge) return null;
    var h = BN.ui.h, M = BN.fmt.money, on = BN.calc.haushalt.isDyn(I), key = JSON.stringify(I), box = h("div", {}), lim = range(I);
    var HEAD = { fix: ["Fest " + M(I.need), "Fest"], cut: ["−" + BN.fmt.num(+I.cutPct, 0) + "\u00a0% in knappen Jahren", "Knapp −" + BN.fmt.num(+I.cutPct, 0) + "\u00a0%"], dyn: ["Dynamisch ab " + M(lim[0]), "Dynamisch"], min: ["Immer " + M(lim[0]), "Immer Minimum"] };
    var table = function (list) {
      var row = function (label, f) { return h("tr", {}, [h("td", {}, [label])].concat(list.map(function (v) { return h("td", {}, [f(v.res)]); }))); };
      return h("div", { class: "scroll" }, [h("table", { class: "data halt", "data-keep": "all", "data-even": "" }, [
        h("thead", {}, [h("tr", {}, [BN.ui.colHead({ label: "In heutiger Kaufkraft" })].concat(list.map(function (v) { return BN.ui.colHead({ label: HEAD[v.id][0], short: HEAD[v.id][1] }); })))]),
        h("tbody", {}, [
          row("Geld reicht in", function (r) { return pct(r.rate); }),
          row("Im Monat, mittlerer Verlauf", function (r) { return M(r.mid); }),
          row("Im Monat, schlechter Verlauf", function (r) { return M(r.low); }),
          row("Jahre unter " + M(I.need), function (r) { return r.less + " von " + r.years; }),
          row("Vermögen am Ende", function (r) { return BN.fmt.short(r.end); })
        ])
      ])]);
    };
    var draw = function (list) {
      box.innerHTML = "";
      if (!list) {
        box.appendChild(h("p", {}, ["Was ändert sich, wenn " + (I.partner ? "ihr eure" : "du deine") + " Ausgaben jedes Jahr ans Vermögen " + "anpasst" + ", aber nie unter " + M(lim[0]) + " im Monat " + (I.partner ? "geht" : "gehst") + "? Der Vergleich zeigt, wie oft das Geld reicht und was dabei zum Leben bleibt."]));
        box.appendChild(h("button", { class: "btn pri", onclick: start }, ["Fest und dynamisch vergleichen"])); return;
      }
      box.appendChild(h("p", { role: "status" }, [verdict(I, list)]));
      box.appendChild(table(list));
      if (!on) box.appendChild(h("div", { class: "row" }, [h("button", { class: "btn", onclick: function () { set("spendMode", "dyn"); } }, ["Dynamisch in den Plan übernehmen"])]));
      box.appendChild(h("p", { class: "mut sm" }, ["Gerechnet in " + BN.fmt.num(BN.umschichten.N, 0) + " Verläufen des strengen Zufallstests. „Im Monat“ ist der Schnitt über den ganzen Ruhestand, ohne Kreditraten, eigene Miete und Krankenversicherung. Geht das Geld aus, zählen die Jahre danach mit dem, was Renten und andere Einkünfte noch bezahlen. Schlechter Verlauf: In jedem zehnten bleibt noch weniger. Jahre und Vermögen am Ende gelten für den mittleren Verlauf. Das sind Annahmen, keine Prognose."]));
    };
    function start() {
      var list = variants(I), J = null, status = h("p", { role: "status" }, ["Rechne …"]); box.innerHTML = ""; box.appendChild(status);
      var go = function () {
        if (!box.isConnected) return;   // Eingabe geändert, die Karte ist neu gezeichnet
        if (!J) J = job(list);
        if (J.step(60)) { status.textContent = "Rechne … " + pct(J.done / J.all); setTimeout(go, 10); return; }
        done[key] = list; order.push(key); if (order.length > 8) delete done[order.shift()];
        draw(list);
      };
      setTimeout(go, 30);
    }
    draw(done[key]);
    return h("section", { class: "card", id: "dynamik" }, [h("h2", {}, ["Fest oder dynamisch ausgeben?"]), box]);
  }
  BN.dynamik = { range: range, variants: variants, living: living, job: job, verdict: verdict, note: note, view: view };
})(typeof window !== "undefined" ? window : globalThis);
