/* Altersvorsorge-Vergleich (#vergleich): Bitcoin-Sparplan gegen ETF, Immobilie, Gold und geförderte Produkte je Land.
   Rechenlogik in BN.analysis.compare (js/core/analysis.js). */
(function (root) {
  var BN = root.BN = root.BN || {};
  if (!BN.page || typeof document === "undefined") return;

  var CSS = [
    ".vg-in{display:grid;gap:14px}",
    ".vg-line{display:flex;flex-wrap:wrap;gap:10px 16px;align-items:center}",
    ".vg-line>label,.vg-line>span.l{font-size:14px;color:var(--mut)}",
    ".vg-chip.on{background:var(--acc);border-color:var(--acc);color:var(--on-acc)}",
    ".vg-chip .pro{margin-left:6px}",
    ".vg-head{font:500 clamp(22px,3vw,30px)/1.25 Spectral,serif;margin:6px 0 4px}",
    ".vg-rank{display:grid;gap:8px;margin:8px 0}",
    ".vg-r{display:grid;grid-template-columns:minmax(110px,190px) minmax(0,1fr) 13em;gap:10px;align-items:center;font-size:15px}",
    ".vg-r .bar{height:18px;border-radius:5px;background:var(--line);overflow:hidden}.vg-r .bar i{display:block;height:100%;border-radius:5px}",
    ".vg-r b{font-variant-numeric:tabular-nums;white-space:nowrap;text-align:right}",
    "@media(max-width:600px){.vg-r{grid-template-columns:minmax(0,1fr) auto}.vg-r .bar{grid-column:1/-1;grid-row:2}}",
    ".vg-adv .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(190px,100%),1fr));gap:12px}",
    ".vg-notes{margin:6px 0 0;padding-left:18px;font-size:14px}.vg-notes li{margin:4px 0}",
    ".vg-h2{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px}.vg-h2 h2{margin:0}"
  ].join("\n");
  function injectCss() { if (document.getElementById("vg-css")) return; var s = document.createElement("style"); s.id = "vg-css"; s.textContent = CSS; document.head.appendChild(s); }

  var h = function () { return BN.ui.h.apply(null, arguments); };
  var F = function () { return BN.fmt; };
  var A = function () { return BN.analysis; };
  var COUNTRIES = [{ v: "DE", l: "Deutschland" }, { v: "AT", l: "Österreich" }, { v: "CH", l: "Schweiz" }, { v: "US", l: "USA" }, { v: "other", l: "anderes Land" }];

  function render(el) {
    injectCss();
    var I = Object.assign({}, A().VDEFAULTS, BN.store.get("vergleich:in", {}));
    BN.shared.takeV(I); I.ret = Object.assign({}, I.ret || {});
    var ownInfl = BN.shared.ownVergleich(BN.store.get("vergleich:in", {}));   // selbst eingetragen, sonst gilt der Wert aus „Meine Daten“
    I.inflation = BN.shared.inflation(ownInfl);
    var ownEtf = I.ret.etf != null ? +I.ret.etf : null;   // ebenso die ETF-Rendite; ist auch dort nichts festgelegt, gilt der Startwert
    function useEtf(v) { ownEtf = v != null && v !== BN.shared.etfReturn() ? v : null; var x = ownEtf != null ? ownEtf : BN.shared.etfReturn(); if (x != null) I.ret.etf = x; else delete I.ret.etf; }
    useEtf(ownEtf);
    function setInfl(v) { if (BN.shared.on()) BN.shared.set({ inflation: +v }); ownInfl = BN.shared.on() ? null : +v; I.inflation = BN.shared.inflation(ownInfl); }
    function keep() { var o = Object.assign({}, I); delete o.inflation; delete o.inflOwn; o.ret = Object.assign({}, I.ret); if (ownEtf == null) delete o.ret.etf; if (ownInfl != null) { o.inflation = ownInfl; o.inflOwn = true; } BN.store.set("vergleich:in", o); }
    var S = { scale: BN.store.get("vergleich:scale", "lin") };
    function set(id, v) { I[id] = v; BN.shared.pushV(id, I); keep(); draw(); }
    BN.onChange(function () { if (el.isConnected) draw(); });

    function fld(fd) { var o = {}; o[fd.id] = fd.get ? fd.get() : I[fd.id]; return BN.ui.input(fd, o, function (id, v) { if (fd.set) fd.set(v); else { I[id] = v; BN.shared.pushV(id, I); } keep(); draw(); }, !!fd.inline); }

    function draw() {
      BN.ui.clearCharts();
      el.innerHTML = "";
      var cur = BN.state.cur, R = A().compare(Object.assign({}, I, { cur: cur, taxEtf: BN.shared.etfTax(I.country), hold: BN.shared.hold(I.country) })), n = R.years, P = A().PRODUCTS;
      el.appendChild(h("header", { class: "phead" }, [
        h("div", { class: "crumb" }, ["Rechner / Altersvorsorge-Vergleich"]),
        h("h1", {}, ["Altersvorsorge-Vergleich"]),
        h("p", { class: "lead" }, ["Dasselbe Geld, verschiedene Wege: Was wird aus deinem Geld in Bitcoin, ETF, Immobilie, Gold oder einem geförderten Vorsorgeprodukt?"]),
        h("details", { class: "help" }, [h("summary", {}, ["So wird gerechnet"]), h("div", { html:
          "<p><b>Zeitraum</b>: " + n + (n === 1 ? " Sparjahr" : " Sparjahre") + " mit je 12 Monatsraten, die erste im " + BN.calc.dca.MONTHS[R.first.month - 1] + " " + R.first.year + ". <b>Bitcoin</b>: Jeden Monat wird für die Sparrate gekauft, im laufenden Jahr zum heutigen Kurs, danach alle Käufe eines Jahres zum Modellkurs am 1.1. dieses Jahres. Bewertet wird jedes Jahr zum Kurs am 1.1. des Jahres, der Endwert also zum Kurs am 1.1." + R.endYear + ", wie im Sparplan-Rechner. Das Startkapital kauft sofort zum heutigen Kurs.</p>" +
          "<p><b>Andere Pfade</b>: gleiche Zahl an Monatsraten. Einzahlung am Monatsanfang, danach ein Monat Rendite (so verteilt, dass es im Jahr genau die eingetragene Rendite ergibt). Zuschüsse und Steuerboni werden einmal im Jahr nach der 12. Rate gutgeschrieben und weiter verzinst. Höchstbeträge in fremder Währung werden mit dem heutigen Wechselkurs umgerechnet.</p>" +
          "<p><b>Höchstbeträge</b>: Bei bAV, Rürup und Altersvorsorgedepot ist der Höchstbetrag ein Förderdeckel – die ganze Rate fließt ins Produkt, gefördert wird nur der Teil bis zum Höchstbetrag. Bei Säule 3a, 401(k) und Roth IRA ist er eine gesetzliche Einzahlungsgrenze – ins Produkt geht nur der Höchstbetrag, der Überschuss wird im ETF angelegt (ausgewiesen als „+ Überschuss im ETF“).</p>" +
          "<p><b>Startkapital</b>: Es fließt zu Beginn in jeden Pfad, damit der Vergleich fair bleibt. Bei der Immobilie ist es das Eigenkapital. Bei Säule 3a, 401(k) und Roth IRA geht es wegen der Einzahlungsgrenze in den ETF.</p>" +
          "<p><b>Immobilie (Eigenkapital-Sicht)</b>: Gekauft wird sofort zu Beginn, auch ohne Eigenkapital. Das Darlehen (" + F().num(I.immoRate, 1) + " % Zins) ist so groß, dass die Monatsrate gleich der Sparrate ist und es bis zum Ende genau getilgt wird; Kaufpreis = Startkapital + Darlehen. Der Wert ist der Objektwert (" + F().num(I.immoGrowth, 1) + " % Wertsteigerung p. a.) minus Restschuld. Vereinfacht: Miete bzw. gesparte Miete deckt Nebenkosten und Instandhaltung, keine Kaufnebenkosten, keine Steuern. Ohne Eigenkapital verlangen Banken oft einen höheren Zins, den kannst du unter „Erweitert“ anpassen.</p>" +
          "<p>Beim ETF, auch im Mix und beim Überschuss, geht Steuer auf den Gewinn ab, so als würdest du am Ende verkaufen. Den Satz legst du unter „Meine Daten“ fest. Bei allen anderen Wegen sind Steuern nicht berücksichtigt. Bitcoin und Gold sind in Deutschland nach einem Jahr steuerfrei (schaltest du die Haltefrist unter „Meine Daten“ aus, gilt das nur noch für Käufe bis Ende 2026), auf Auszahlungen aus geförderten Produkten fällt dagegen später Steuer an. „Real“ zinst alle Werte mit der Inflation auf heutige Kaufkraft ab.</p>" })])
      ]));
      el.appendChild(inputs(cur, R.endYear));
      if (!R.paths.length) { el.appendChild(h("p", { class: "note" }, ["Wähle mindestens einen Pfad aus."])); return; }
      el.appendChild(result(R, cur));
      el.appendChild(chartCard(R));
      el.appendChild(tableCard(R));
      el.appendChild(h("p", { class: "disc" }, ["Projektion, keine Prognose. Renditen und Förderregeln sind vereinfachte Annahmen (Stand 2025/26), keine Anlage-, Steuer- oder Rechtsberatung."]));
    }

    function inputs(cur, endYear) {
      var allowed = A().COUNTRY_PATHS[I.country] || A().COUNTRY_PATHS.other, P = A().PRODUCTS;
      var mf = BN.ui.modelField(endYear, I), of = BN.ui.ownField(), tf = BN.ui.fromTodayField(), tOn = tf.show(I) && !I.floorOnly, yrsPreset = [10, 20, 30].indexOf(+I.years) >= 0;
      var card = h("section", { class: "card vg-in" }, [
        h("p", { class: "sentence" }, ["Ich spare ", fld({ id: "rate", type: "money", label: "Sparrate pro Monat", min: 0, inline: true }), " im Monat für ",
          fld({ id: "years", type: "num", label: "Jahre", min: 1, max: 50, inline: true, suffix: "Jahre" }), "."]),
        h("div", { class: "vg-line" }, [h("label", { for: "f-start" }, ["Startkapital (bei der Immobilie das Eigenkapital)"]), fld({ id: "start", type: "money", label: "Startkapital", min: 0 })]),
        h("div", { class: "vg-line" }, [h("span", { class: "l" }, ["Dauer"]),
          h("div", { class: "seg small", role: "group", "aria-label": "Dauer" }, [10, 20, 30].map(function (y) { return h("button", { type: "button", class: +I.years === y ? "on" : "", onclick: function () { set("years", y); } }, [y + " J"]); })
            .concat(yrsPreset ? [] : [h("button", { type: "button", class: "on" }, [I.years + " J"])])),
          h("label", { for: "f-country" }, ["Land"]), fld({ id: "country", type: "select", label: "Land", options: COUNTRIES })]),
        h("div", { class: "vg-line" }, [h("span", { class: "l" }, ["Kursmodell Bitcoin"]), fld(mf), I.model === "own" ? h("label", { for: "f-ownReturn" }, [of.label]) : null, I.model === "own" ? fld(of) : null, mf.note ? h("small", { class: "mut" }, [mf.note]) : null]),
        tOn ? h("div", { class: "vg-line" }, [BN.ui.input(tf, I, set), BN.ui.info(tf.help, tf.label), tf.note(I) ? h("small", { class: "mut" }, [tf.note(I)]) : null]) : null,
        h("div", { class: "vg-line" }, [fld({ id: "floorOnly", type: "check", text: "Bitcoin nur am unteren Band" }), fld({ id: "real", type: "check", text: "Real rechnen (Inflation " + F().num(+I.inflation, 1) + " %)" })]),
        h("div", { class: "chips", role: "group", "aria-label": "Pfade" }, allowed.map(function (id) {
          var on = I.paths.indexOf(id) >= 0;
          return h("button", { type: "button", class: "chip vg-chip" + (on ? " on" : ""), "aria-pressed": on ? "true" : "false", onclick: function () {
            set("paths", on ? I.paths.filter(function (x) { return x !== id; }) : I.paths.concat(id));
          } }, [P[id].label, P[id].pro ? null : null]);
        }))
      ]);
      if (I.real && BN.shared.on() && I.inflation !== BN.shared.inflation()) card.appendChild(h("p", { class: "note" }, ["Dieser Vergleich rechnet mit " + F().num(I.inflation, 1) + "\u00a0% Inflation, unter ", h("a", { href: "#daten" }, ["Meine Daten"]), " stehen " + F().num(BN.shared.inflation(), 1) + "\u00a0%. ",
        h("button", { class: "lnk", onclick: function () { setInfl(BN.shared.inflation()); keep(); draw(); } }, ["Hier mit " + F().num(BN.shared.inflation(), 1) + "\u00a0% rechnen"])]));
      var adv = [];
      allowed.forEach(function (id) {
        var p = P[id]; if (p.kind !== "rate") return;
        adv.push(fldBox(p.label + " Rendite", { id: "ret_" + id, type: "pct", label: p.label + " Rendite", min: -10, max: 30, get: function () { return I.ret[id] != null ? I.ret[id] : p.ret; }, set: function (v) { if (id === "etf") { if (BN.shared.on()) BN.shared.set({ etfReturn: v }); useEtf(v); } else I.ret[id] = v; } }));
      });
      adv.push(fldBox("Immobilie: Zins", { id: "immoRate", type: "pct", label: "Zins", min: 0, max: 15 }));
      adv.push(fldBox("Immobilie: Wertsteigerung", { id: "immoGrowth", type: "pct", label: "Wertsteigerung", min: -5, max: 15 }));
      adv.push(fldBox("Inflation (für „real“)", { id: "inflation", type: "pct", label: "Inflation", min: 0, max: 20, set: setInfl }));
      adv.push(fldBox("Mix: Anteil Bitcoin", { id: "mixShare", type: "pct", label: "Anteil Bitcoin im Mix", min: 0, max: 100, dec: 0 }));
      card.appendChild(h("details", { class: "grp vg-adv" }, [h("summary", {}, [h("b", {}, ["Erweitert"]), h("span", { class: "mut" }, [" Renditen und Annahmen ändern"])]), h("div", { class: "grid" }, adv)]));
      return card;
    }
    function fldBox(label, fd) { return h("div", { class: "fld" }, [h("label", { for: "f-" + fd.id }, [label]), fld(fd)]); }

    function result(R, cur) {
      var b = R.btc, n = R.years, top = R.ranking[0].final, box = h("section", { class: "card" });
      var real = I.real ? " (heutige Kaufkraft)" : "";
      if (b) box.appendChild(h("p", { class: "vg-head" }, ["Bitcoin nach " + n + (n === 1 ? " Jahr: " : " Jahren: ") + F().money(b.final) + real]));
      box.appendChild(h("p", { class: "mut" }, ["Eigene Einzahlungen " + F().money(R.deposits) + " · Bitcoin bewertet zum Kurs am 1.1." + R.endYear + "" +
        (b ? " · Bitcoin " + F().num(b.multiple, 1) + "-fach, " + F().btc(b.rows[b.rows.length - 1].btc, 4) + (I.floorOnly ? " · nur unteres Band" : "") : " · Bitcoin ist nicht ausgewählt")]));
      box.appendChild(h("div", { class: "vg-rank" }, R.ranking.map(function (p) {
        var w = top > 0 ? Math.max(0.5, p.final / top * 100) : 0;
        return h("div", { class: "vg-r" }, [h("span", {}, [p.label]), h("div", { class: "bar" }, [h("i", { style: "width:" + w + "%;background:" + BN.ui.col(p.color) })]),
          h("b", {}, [F().money(p.final) + " · " + F().num(p.final / R.deposits, 1) + "×"])]);
      })));
      var notes = [];
      R.paths.forEach(function (p) {
        if (p.bonusText) notes.push(p.label + ": " + F().num(p.ret, p.ret % 1 ? 2 : 0) + " % p. a., " + p.bonusText + (p.bonus > 0 ? " – zusammen " + F().money(p.bonus) + " Förderung" : "") + ".");
        if (p.extra.overCap && p.extra.excessEtf) notes.push(p.label + ": Deine Jahreseinzahlung (" + F().money(+I.rate * 12) + ") liegt über der gesetzlichen Grenze von " + F().money(p.extra.capDisplay) + ". Ins Produkt fließen " + F().money(p.extra.inRate) + "/Monat, die übrigen " + F().money(p.extra.excessRate) + "/Monat in den ETF (" + F().num(I.ret.etf != null ? +I.ret.etf : A().PRODUCTS.etf.ret, 1) + " %).");
        else if (p.extra.overCap) notes.push(p.label + ": Deine Jahreseinzahlung (" + F().money(+I.rate * 12) + ") liegt über dem Förderdeckel von " + F().money(p.extra.capDisplay) + ". Alles fließt ins Produkt, gefördert wird aber nur der Teil bis dahin.");
        if (p.hardCap && R.start > 0) notes.push(p.label + ": Das Startkapital von " + F().money(R.start) + " geht wegen der gesetzlichen Einzahlungsgrenze in den ETF.");
        if (p.id === "etf" && BN.shared.etfTax(I.country) > 0) notes.push(p.label + ": nach " + BN.shared.show("etfTax", BN.shared.etfTax(I.country)) + " Steuer auf den Gewinn. Bei den anderen Wegen ist keine Steuer abgezogen" + (BN.shared.hold(I.country) ? "." : ", außer bei Bitcoin."));
        if (p.id === "btc" && !BN.shared.hold(I.country)) notes.push("Bitcoin: ohne Haltefrist gerechnet, auf Gewinne aus Käufen ab 2027 gehen " + F().num(BN.model.HOLD.rate, 3) + "\u00a0% Steuer ab. Das änderst du unter „Meine Daten“.");
        if (p.id === "immo") notes.push("Immobilie: Kauf sofort, Kaufpreis " + F().money(p.extra.price) + ", davon Eigenkapital " + F().money(p.extra.equity0) + " (" + F().pct(p.extra.price > 0 ? 1 - p.extra.ltvActual : 0, 0) + ") und Darlehen " + F().money(p.extra.loan) + ", Rate = Sparrate " + F().money(+I.rate) + "/Monat.");
        if (p.id === "mix") notes.push("Mix: " + Math.round(p.extra.share * 100) + " % des Geldes in Bitcoin, Rest in den ETF (" + F().num(I.ret.etf != null ? I.ret.etf : A().PRODUCTS.etf.ret, 1) + " %).");
      });
      if (notes.length) box.appendChild(h("ul", { class: "vg-notes mut" }, notes.map(function (t) { return h("li", {}, [t]); })));
      return box;
    }

    function chartCard(R) {
      var labels = R.paths[0].rows.map(function (r) { return String(r.year); });
      var ds = R.paths.map(function (p) { return { label: p.label, data: p.rows.map(function (r) { return r.shown; }), borderColor: BN.ui.col(p.color), borderWidth: p.id === "btc" ? 3 : 2, pointRadius: 0, fill: false }; });
      ds.push({ label: "Einzahlungen", data: R.paths[0].rows.map(function (r) { return R.start + +I.rate * 12 * r.k; }), borderColor: BN.ui.col("grey"), borderDash: [5, 4], borderWidth: 1.5, pointRadius: 0, fill: false });
      var log = S.scale === "log";
      return h("section", { class: "card" }, [
        h("div", { class: "vg-h2" }, [h("h2", {}, ["Verlauf" + (I.real ? " (real)" : "")]),
          h("div", { class: "seg small", role: "group", "aria-label": "Achse" }, [["lin", "linear"], ["log", "logarithmisch"]].map(function (o) {
            return h("button", { type: "button", class: S.scale === o[0] ? "on" : "", onclick: function () { S.scale = o[0]; BN.store.set("vergleich:scale", o[0]); draw(); } }, [o[1]]);
          }))]),
        h("p", { class: "mut sm" }, ["Bitcoin zum Kurs am 1.1. des Planjahres, andere Pfade nach den 12 Raten des Jahres."]),
        BN.ui.chart({ type: "line", data: { labels: labels, datasets: ds }, options: {
          plugins: { tooltip: { callbacks: { label: function (it) { return it.dataset.label + ": " + F().money(it.parsed.y); } } } },
          scales: { y: { type: log ? "logarithmic" : "linear", ticks: { callback: function (v) { return log && !/^[125]/.test(String(v)) ? "" : F().short(v); } } } }
        } }, window.innerWidth < 600 ? 300 : 380)
      ]);
    }

    function tableCard(R) {
      var ps = R.paths, rc = ps.some(function (p) { return p.id === "btc" || p.id === "mix"; }) ? BN.returnColumn(Object.assign({}, I, I.floorOnly ? { model: "floor", fromToday: false } : {})) : null;
      var t = h("table", { class: "data", "data-keep": "2,3", "data-even": "" }, [
        h("thead", {}, [h("tr", {}, [h("th", {}, ["Planjahr"]), h("th", {}, ["Einzahlungen"])].concat(ps.map(function (p) { return h("th", {}, [p.label]); }), rc ? [h("th", {}, [rc.label])] : []))]),
        h("tbody", {}, ps[0].rows.map(function (r, i) {
          return h("tr", {}, [h("td", {}, [String(r.year)]), h("td", {}, [F().money(R.start + +I.rate * 12 * r.k)])].concat(ps.map(function (p) { return h("td", {}, [F().money(p.rows[i].shown)]); }), rc ? [h("td", {}, [rc.fmt(r)])] : []));
        }))
      ]);
      return h("section", { class: "card" }, [h("h2", {}, ["Jahr für Jahr"]), h("p", { class: "mut sm" }, ["Zeile = Planjahr nach seinen 12 Raten; Bitcoin zum Kurs am 1.1. des Jahres" + (I.real ? ", Werte in heutiger Kaufkraft" : "") + "; Einzahlungen nominal." + (rc ? " " + BN.returnNote(ps[0].rows, I.floorOnly ? { model: "floor" } : I) : "")]), h("div", { class: "tblw" }, [h("div", { class: "scroll" }, [t])])]);
    }

    draw();
  }

  BN.page("vergleich", { title: "Altersvorsorge-Vergleich", group: "Rechner", render: render });
})(typeof window !== "undefined" ? window : globalThis);
