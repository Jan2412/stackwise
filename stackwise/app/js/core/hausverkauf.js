/* Haushaltsplan: selbst bewohnte Immobilie verkaufen und zur Miete wohnen oder behalten? Derselbe Plan einmal mit und einmal ohne Verkauf.
   Gerechnet wird mit BN.calc.haushalt. Rechenlogik ohne DOM, view baut die Karte. */
(function (root) {
  var BN = root.BN = root.BN || {};
  var STEP = 10, MAX = 100000;

  /* Ein Weg in Zahlen, Beträge in heutiger Kaufkraft: reach = letztes gedecktes Jahr, end = Bitcoin und Anlagen am Planende,
     home = Wert der Immobilie am Planende abzüglich Restschuld (nur beim Behalten), total = beides zusammen */
  function side(r, keeps) {
    var I = r.input, C = BN.calc.haushalt, end = r.totals.wealthEndReal, home = 0;
    if (keeps) home = (C.homeAt(I, r.endYear + 1) - (r.loan && I.loanMode !== "payoff" ? r.loan.left : 0)) / r.endDefl;
    return { ok: r.ok, reach: r.reachYear, gap: r.rows.reduce(function (a, x) { return a + x.gap / x.defl; }, 0), end: end, home: home, total: end + home };
  }
  // → { sale, sell, keep, endYear }, null ohne Verkauf im Plan. res = fertiges Ergebnis des Plans
  function compare(I, res) {
    var C = BN.calc.haushalt, r = res || C.run(I); if (!r.sale) return null;
    return { sale: r.sale, endYear: r.endYear, retireYear: r.retireYear, sell: side(r, false), keep: side(C.run(Object.assign({}, I, { sellHome: false })), true) };
  }
  // Höchste Miete im Monat (heutiger Betrag, auf 10 abgerundet), mit der das Geld nach dem Verkauf bis zum Schluss reicht; null = reicht nicht einmal ohne Miete
  function maxRent(I) {
    var ok = function (k) { return BN.calc.haushalt.run(Object.assign({}, I, { homeRent: k * STEP })).ok; }, lo = 0, hi = 100;
    if (!ok(0)) return null;
    while (ok(hi)) { lo = hi; hi *= 2; if (hi * STEP > MAX) return MAX; }
    while (hi - lo > 1) { var k = Math.floor((lo + hi) / 2); if (ok(k)) lo = k; else hi = k; }
    return lo * STEP;
  }

  function reachText(x, first) { return x.reach < first ? "gar nicht" : String(x.reach); }
  function verdict(I, c, max) {
    var M = BN.fmt.money, we = I.partner ? "euer" : "dein", s = c.sell, k = c.keep, d = s.total - k.total, t;
    if (s.ok && k.ok) t = "Das Geld reicht mit und ohne Verkauf bis zum Schluss. " + (Math.abs(d) <= 0.01 * Math.max(Math.abs(s.total), Math.abs(k.total)) ? "Am Ende macht es zusammen mit der Immobilie kaum einen Unterschied." :
      "Rechnet man die Immobilie mit, " + (I.partner ? "habt ihr" : "hast du") + " am Ende mit Verkauf " + M(Math.abs(d)) + (d > 0 ? " mehr." : " weniger."));
    else if (s.ok) t = "Mit dem Verkauf reicht " + we + " Geld bis zum Schluss, ohne ihn " + (k.reach < c.retireYear ? "schon zu Beginn des Ruhestands nicht." : "nur bis " + k.reach + ".");
    else if (k.ok) t = "Ohne Verkauf reicht " + we + " Geld bis zum Schluss, mit Verkauf und Miete " + (s.reach < c.retireYear ? "nicht." : "nur bis " + s.reach + ".");
    else t = "Das Geld reicht in beiden Fällen nicht bis zum Schluss" + (s.reach === k.reach ? "." : ", mit Verkauf aber " + Math.abs(s.reach - k.reach) + (Math.abs(s.reach - k.reach) === 1 ? " Jahr " : " Jahre ") + (s.reach > k.reach ? "länger." : "kürzer."));
    return t + (max == null ? "" : max >= MAX ? "" : " Mit diesen Kursannahmen darf die Miete nach dem Verkauf heute bis zu " + M(max) + " im Monat kosten, damit " + we + " Geld bis zum Planungsalter reicht.");
  }

  function view(I, res) {
    if (!I.sellHome) return null;
    var h = BN.ui.h, M = BN.fmt.money, box = h("section", { class: "card", id: "hausverkauf" }, [h("h2", {}, ["Immobilie verkaufen oder behalten?"])]), p = function (t, c) { box.appendChild(h("p", { class: c || "" }, [t])); };
    var c = compare(I, res);
    if (!c) { p(+I.homeValue > 0 ? "Der Verkauf liegt nach dem Planende " + res.endYear + " und zählt deshalb nicht." : "Trag bei den Angaben ein, was die Immobilie heute wert ist. Erst dann rechnet der Plan den Verkauf mit.", "note"); return box; }
    var s = c.sale, noRent = !(+I.homeRent > 0);
    if (noRent) p("Die Miete nach dem Verkauf fehlt noch. Ohne sie sieht der Verkauf zu gut aus.", "note"); else p(verdict(I, c, maxRent(I)));
    var table = function (head, rows) {
      return h("div", { class: "scroll" }, [h("table", { class: "data", "data-keep": "all", "data-even": "" }, [h("thead", {}, [h("tr", {}, head.map(function (x) { return BN.ui.colHead({ label: x }); }))]),
        h("tbody", {}, rows.map(function (r) { return h("tr", {}, r.map(function (x) { return h("td", {}, [x]); })); }))])]);
    };
    var row = function (label, f) { return [label, f(c.keep), f(c.sell)]; };
    box.appendChild(table(["In heutiger Kaufkraft", "Behalten", "Verkaufen"], [
      row("Geld reicht bis", function (x) { return (x.ok ? "✓ " : "✗ ") + reachText(x, c.retireYear); })].concat(c.keep.gap + c.sell.gap > 0.5 ? [row("Es fehlen", function (x) { return x.gap > 0.5 ? M(x.gap) : "–"; })] : [], [
      row("Bitcoin und Anlagen " + c.endYear, function (x) { return M(x.end); }),
      ["Immobilie " + c.endYear + (res.loan || c.keep.home < 0 ? " abzüglich Restschuld" : ""), M(c.keep.home), "–"],
      row("Zusammen", function (x) { return M(x.total); })
    ])));
    box.appendChild(h("h3", {}, ["Was der Verkauf " + s.year + " bringt"]));
    box.appendChild(table(["Betrag im Jahr " + s.year, ""], [["Verkaufspreis", M(s.value)], ["Kosten des Verkaufs", "−" + M(s.cost)]].concat(s.penalty > 0 ? [["Vorfälligkeitsentschädigung", "−" + M(s.penalty)]] : [], s.debt > 0 ? [["Restschuld (" + s.names.join(", ") + ")", "−" + M(s.debt)]] : [], s.fund > 0 ? [["Rücklage, die frei wird", M(s.fund)]] : [], [["Bleibt für das Vermögen", M(s.net)]])));
    var more = res.rows.filter(function (x) { return !x.retired && x.homeMore != null; })[0], n = [];
    if (more) n.push("Bis zum Ruhestand vergleicht der Plan die Miete mit der bisherigen Kreditrate und den Eigentümerkosten" + (+I.homeFundSave > 0 ? " samt Rücklage" : "") + ". " + (more.homeMore > 0 ? "Im ersten Jahr kostet das Wohnen " + M(more.homeMore) + " mehr, das kommt aus dem Vermögen." : "Im ersten Jahr werden " + M(-more.homeMore) + " frei, die gehen in ETFs."));
    if (s.debt > 0 && s.fixed && !(s.penalty > 0)) n.push("Läuft die Zinsbindung beim Verkauf noch, verlangt die Bank meist eine Vorfälligkeitsentschädigung. Sie fehlt noch, trag sie bei den Angaben ein.");
    if (s.fund > 0 || +I.homeFundSave > 0) n.push("Beim Behalten zählt die Rücklage nicht zum Vermögen, weil sie für das Haus gedacht ist.");
    n.push("Der Wert der Immobilie steht sonst nirgends im Plan, auch nicht im Vermögen. Alle Angaben zum Verkauf sind Schätzungen, besonders Preis und Mietsteigerung.");
    p(n.join(" "), "mut sm");
    return box;
  }
  BN.hausverkauf = { compare: compare, maxRent: maxRent, verdict: verdict, view: view };
})(typeof window !== "undefined" ? window : globalThis);
