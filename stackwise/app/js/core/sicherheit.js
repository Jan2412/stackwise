/* Haushaltsplan: „Wann reicht es wie sicher?“ Derselbe Plan mit mehreren Ruhestandsaltern und Bedarfen im strengen Zufallstest (core/sim.js).
   Gerechnet wird wie beim Vergleich der Höchstanteile (core/umschichten.js), dort steht auch die Quote. view baut die Karte. */
(function (root) {
  var BN = root.BN = root.BN || {};
  var AGES = [-2, 0, 2, 4, 6], NEEDS = [0.8, 0.9, 1], GOOD = 0.8, LOW = 0.5;   // ab 80 % grün, unter 50 % rot: gewählte Marken, nur zur Orientierung

  // Bedarf auf glatte 50 gerundet; ein anderer Bedarf ab einem Jahr (Lebensereignis) ändert sich im selben Verhältnis
  function withNeed(I, f) {
    if (f === 1) return I;
    return Object.assign({}, I, { need: Math.round(I.need * f / 50) * 50, events: (I.events || []).map(function (e) { return e.type === "bedarf" ? Object.assign({}, e, { amount: e.amount * f }) : e; }) });
  }
  // → [{ age, year, need, f, I }], Alter für Alter
  function variants(I) {
    var out = [], cy = BN.model.currentYear(), base = Math.max(+I.retireAge, +I.age + 1);
    AGES.forEach(function (d) {
      var a = base + d; if (a <= +I.age || a >= +I.planAge) return;
      NEEDS.forEach(function (f) { var J = Object.assign({}, withNeed(I, f), { retireAge: a }); out.push({ age: a, year: cy + a - I.age, plan: d === 0, f: f, need: J.need, I: J }); });
    });
    return out;
  }
  function pct(x) { return Math.round(x * 100) + "\u00a0%"; }
  function find(list, age, f) { return list.filter(function (v) { return v.age === age && v.f === f; })[0]; }
  function verdict(I, list) {
    var M = BN.fmt.money, p = list.filter(function (v) { return v.plan && v.f === 1; })[0]; if (!p) return "";
    var later = find(list, p.age + 2, 1), less = find(list, p.age, NEEDS[0]), t = "Mit Ruhestand ab " + p.age + " und " + M(p.need) + " im Monat reicht " + (I.partner ? "euer" : "dein") + " Geld in " + pct(p.res.rate) + " der Verläufe.";
    if (p.res.rate >= GOOD) return t + " Das ist für diesen strengen Test ein gutes Ergebnis.";
    t += (later ? " Zwei Jahre später sind es " + pct(later.res.rate) + (less ? ", mit " + M(less.need) + " Bedarf " + pct(less.res.rate) : "") + "." : less ? " Mit " + M(less.need) + " Bedarf sind es " + pct(less.res.rate) + "." : "");
    var full = list.filter(function (v) { return v.f === 1 && v.res.rate >= GOOD; })[0], any = list.filter(function (v) { return v.res.rate >= GOOD; }).sort(function (a, b) { return a.age - b.age || b.need - a.need; })[0], x = full || any;
    return t + (x ? " Auf mindestens " + pct(GOOD) + " kommst du mit Ruhestand ab " + x.age + (x === full ? " beim vollen Bedarf" : " und " + M(x.need) + " im Monat") + "." : " " + pct(GOOD) + " erreicht keine Kombination in der Tabelle.");
  }

  var done = {}, order = [];
  function view(I) {
    if (!(+I.need > 0) || !variants(I).length) return null;
    var h = BN.ui.h, key = JSON.stringify(I), box = h("div", {});
    var table = function (list) {
      var ages = list.filter(function (v) { return v.f === 1; });
      return h("div", { class: "scroll" }, [h("table", { class: "data halt", "data-keep": "all", "data-even": "" }, [
        h("thead", {}, [h("tr", {}, [BN.ui.colHead({ label: "Ruhestand ab", short: "Ab Alter" })].concat(NEEDS.map(function (f) { var m = BN.fmt.money(find(list, ages[0].age, f).need); return BN.ui.colHead({ label: m + " im Monat", short: m }); })))]),
        h("tbody", {}, ages.map(function (a) {
          return h("tr", { class: a.plan ? "planrow" : "" }, [h("td", {}, [a.age + " (" + a.year + ")"])].concat(NEEDS.map(function (f) {
            var r = find(list, a.age, f).res; return h("td", { class: !r ? "" : r.rate >= GOOD ? "c-good" : r.rate < LOW ? "c-bad" : "" }, [r ? pct(r.rate) : "…"]);
          })));
        }))
      ])]);
    };
    var draw = function (list, busy) {
      box.innerHTML = "";
      if (!list) {
        box.appendChild(h("p", {}, ["Wie viel sicherer wird der Plan, wenn " + (I.partner ? "ihr" : "du") + " später " + (I.partner ? "aufhört" : "aufhörst") + " oder weniger " + (I.partner ? "ausgebt" : "ausgibst") + "? Die Tabelle rechnet beides im strengen Zufallstest durch."]));
        box.appendChild(h("button", { class: "btn pri", onclick: start }, ["Tabelle berechnen"])); return;
      }
      box.appendChild(h("p", { role: "status" }, [busy ? "Rechne … " + list.filter(function (v) { return v.res; }).length + " von " + list.length : verdict(I, list)]));
      box.appendChild(table(list));
      if (!busy) box.appendChild(h("p", { class: "mut sm" }, ["So oft reicht das Geld bis zum Planungsalter, in " + BN.fmt.num(BN.umschichten.N, 0) + " Verläufen, auf etwa einen Punkt genau" + (+I.cutPct > 0 ? " und mit " + BN.fmt.num(+I.cutPct, 0) + "\u00a0% weniger Ausgaben in knappen Jahren" : "") + ". Grün ab " + pct(GOOD) + ", rot unter " + pct(LOW) + ". Alles andere bleibt wie im Plan, bei späterem Ruhestand laufen die Sparraten länger" + (I.pensionCut ? " und die Renten fallen höher aus" : "") + ". Der strenge Test ist bewusst vorsichtig: Bitcoin wächst dort mal gar nicht mehr, mal wie bisher. Das sind Annahmen, keine Prognose."]));
    };
    function start() {
      var list = variants(I); draw(list, true);
      BN.umschichten.work(list, box, function () { draw(list, true); }, function () { done[key] = list; order.push(key); if (order.length > 8) delete done[order.shift()]; draw(list); });
    }
    draw(done[key]);
    return h("section", { class: "card", id: "sicherheit" }, [h("h2", {}, ["Wann reicht es wie sicher?"]), box]);
  }
  BN.sicherheit = { AGES: AGES, NEEDS: NEEDS, variants: variants, verdict: verdict, view: view };
})(typeof window !== "undefined" ? window : globalThis);
