/* ETF-Steuer: Vorabpauschale, Ausschüttungen und Verkäufe mit Teilfreistellung und Sparerpauschbetrag. Daten = ETF-Posten aus „Gesamtvermögen“. */
(function (root) {
  var BN = root.BN = root.BN || {};
  if (!BN.page || typeof document === "undefined") return;
  var h = function () { return BN.ui.h.apply(null, arguments); };
  var F = function () { return BN.fmt; }, E = function () { return BN.etfTax; }, V = function () { return BN.vermoegen; };
  var CSS = [
    ".et-form{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(210px,100%),1fr));gap:12px;margin:8px 0 14px;align-items:start}.et-form input[type=date],.et-form select{width:100%;box-sizing:border-box;min-width:0}",
    ".et-form label:not(.chk){display:block}.et-foot{display:flex;flex-wrap:wrap;gap:8px;align-items:center}.et-err{color:var(--bad)}.et-err:empty{display:none}",
    ".et-list{list-style:none;padding:0;margin:0 0 10px}.et-list li{display:flex;flex-wrap:wrap;justify-content:space-between;gap:4px 12px;padding:7px 0;border-bottom:1px solid var(--line)}"
  ].join("\n");
  function injectCss() { if (document.getElementById("et-css")) return; var s = document.createElement("style"); s.id = "et-css"; s.textContent = CSS; document.head.appendChild(s); }
  function eur(v, dec) { return F().money(v, "EUR", dec); }   // Steuer fällt in Euro an, unabhängig von der Anzeigewährung
  function ca(est, t) { return (est ? "≈ " : "") + t; }
  function dTxt(d) { return d ? d.split("-").reverse().join(".") : "–"; }
  function todayIso() { return new Date().toISOString().slice(0, 10); }
  function uTxt(n) { return (+n || 0).toLocaleString("de-DE", { maximumFractionDigits: 4 }); }
  function pct(x, d) { return F().num(x * 100, d) + "\u00a0%"; }
  function fld(label, ctl, help) { return h("div", { class: "fld" }, [h("label", { for: ctl.id || null }, [label]), ctl, help ? h("small", {}, [help]) : null]); }

  function render(el) {
    injectCss();
    var D = V().data(), asked = {}, sim = { id: null, units: null }, fillNext = null, toEur = V().toEur;
    function rules() { return BN.ledger.rules(BN.ledger.store.taxRules()); }
    function saveRules(p) { BN.ledger.store.saveTaxRules(Object.assign({}, BN.ledger.store.taxRules(), p)); draw(); }
    function save() { D.edit = "s" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);   // Kennung dieser Eingabe, siehe base() in util.js
      BN.store.set("vermoegen", D); draw(); }

    // Kurse und Ausschüttungen einmal im Monat holen (dieselben wie im Gesamtvermögen)
    function refresh(it) {
      if (asked[it.id] || !it.isin || !BN.server || !BN.server.on || V().histFresh(it, new Date())) return;
      asked[it.id] = "läuft";
      var isin = it.isin;
      BN.server.req("GET", "api/quote-history?q=" + encodeURIComponent(isin)).then(function (q) {
        if (!el.isConnected || it.isin !== isin) return;
        if (q.error) throw new Error(q.error);
        var r = V().applyHist(it, q, new Date(), toEur); asked[it.id] = "da";
        if (r.changed) BN.ui.toast(r.changed + (r.changed === 1 ? " geschätzter Kauf" : " geschätzte Käufe") + " mit echten Kursen nachgerechnet");
        save();
      }).catch(function () { asked[it.id] = "fehlt"; if (el.isConnected) draw(); });
    }

    function head() {
      return h("header", { class: "phead" }, [h("div", { class: "crumb" }, ["Mein Vermögen / ETF-Steuer"]), h("h1", {}, ["ETF-Steuer"]),
        h("p", { class: "lead" }, ["Was kosten deine ETF an Steuern: im Januar mit der Vorabpauschale, bei Ausschüttungen und beim Verkauf?"]),
        h("details", { class: "help" }, [h("summary", {}, ["So rechnet Stackwise"]), h("div", { html:
          "<p>Bei ETF gibt es keine Haltefrist wie bei Bitcoin. Gewinne kosten immer 25 % Abgeltungsteuer plus Soli, zusammen 26,375 %, mit Kirchensteuer etwas mehr.</p>" +
          "<p><b>Teilfreistellung:</b> Bei Aktienfonds bleiben 30 % aller Erträge steuerfrei, bei Mischfonds 15 %, bei Immobilienfonds 60 %, mit Schwerpunkt im Ausland 80 %.</p>" +
          "<p><b>Vorabpauschale:</b> Eine jährliche Mindeststeuer auf Fonds, die wenig oder nichts ausschütten. Grundlage ist der Kurs am Jahresanfang mal 70 % des Basiszinses (2026: 3,20 %), höchstens aber der Wertzuwachs des Jahres samt Ausschüttungen. Ausschüttungen gehen davon ab. Im Kaufjahr zählt sie nur anteilig ab dem Kaufmonat. Die Bank zieht die Steuer Anfang des Folgejahres ein, und sie zählt auch für das Folgejahr.</p>" +
          "<p><b>Verkauf:</b> Die ältesten Stücke gehen zuerst. Schon angesetzte Vorabpauschalen mindern den Gewinn, du zahlst also nicht doppelt. Verluste gehen in die Folgejahre.</p>" +
          "<p><b>Sparerpauschbetrag:</b> 1.000 € im Jahr bleiben frei, bei gemeinsamer Veranlagung 2.000 € zusammen (bis 2022: 801 und 1.602 €). Was die eine Person nicht braucht, nutzt die andere. Die Bank berücksichtigt ihn nur mit Freistellungsauftrag, sonst holst du ihn dir über die Steuererklärung.</p>" +
          "<p><b>Vereinfacht:</b> Stackwise rechnet mit Börsenkursen statt mit den Rücknahmepreisen des Fonds, kleine Abweichungen zur Bank sind normal. Fonds in Fremdwährung rechnen mit dem heutigen Wechselkurs. Nicht enthalten sind die Günstigerprüfung, ausländische Quellensteuer und die Sonderregeln für Käufe vor 2018.</p>" })])]);
    }
    function disc() { return h("p", { class: "disc" }, ["Rechenhilfe, keine Steuerberatung. Maßgeblich ist die Abrechnung deiner Bank."]); }

    function draw() {
      BN.ui.clearCharts(); el.innerHTML = ""; el.appendChild(head());
      var R = rules(), etf = D.items.filter(function (x) { return x.type === "etf"; });
      if (R.country !== "DE") { el.appendChild(h("section", { class: "card" }, [h("p", {}, ["Diese Seite kennt nur die deutschen Regeln. Eingestellt ist " + R.label + ". ", h("a", { href: "#steuer" }, ["Steuerland im Steuerplaner ändern →"])])])); el.appendChild(disc()); return; }
      if (!etf.length) { el.appendChild(h("section", { class: "card" }, [h("h2", {}, ["Noch kein ETF eingetragen"]), h("p", {}, ["Lege deinen ETF unter „Gesamtvermögen“ mit ISIN und Käufen an, dann rechnet Stackwise hier die Steuer."]), h("a", { class: "btn pri", href: "#vermoegen" }, ["Zum Gesamtvermögen"])])); el.appendChild(disc()); return; }
      etf.forEach(refresh);   // vor der Anzeige, damit sie weiß, welche Kurse noch unterwegs sind
      var C = E().compute(D.items, R, new Date(), toEur);
      el.appendChild(result(C, R));
      var fc = refillCard(C, R); if (fc) el.appendChild(fc);
      el.appendChild(fundsCard(C));
      if (C.positions.some(function (p) { return p.ok && p.units > 0; })) el.appendChild(saleCard(C, R));
      el.appendChild(yearsCard(C));
      el.appendChild(rulesCard(R));
      el.appendChild(disc());
    }

    // Welche ETF in der Summe fehlen: Kurse kommen gerade noch oder sind nicht zu finden
    function gapTxt(C, year) {
      var miss = C.positions.filter(function (p) { return p.ok && (p.years[year] || {}).noPrice; });
      if (miss.some(function (p) { return asked[p.it.id] === "läuft"; })) return " Fehlende Kurse werden gerade geholt, der Betrag ist noch nicht vollständig.";
      return " Der Kurs vom Jahresanfang fehlt für " + miss.map(function (p) { return "„" + (p.it.name || "ETF") + "“"; }).join(", ") + ". Die Vorabpauschale dafür ist nicht enthalten.";
    }
    function result(C, R) {
      // Im Januar zieht die Bank die Vorabpauschale des Vorjahres ein; bis zum Basiszins des neuen Jahres gibt es auch noch nichts Neues zu rechnen
      var last = new Date().getMonth() === 0 || C.next.noBase, n = C.now, x = (last ? n : C.next).advance, cy = n.year, vy = x.year, all = {}, open = C.positions.filter(function (p) { return p.ok && p.units > 0; });
      open.forEach(function (p) { all[p.it.id] = { units: p.units }; });
      var s = E().sale(D.items, R, new Date(), toEur, all), k = C.rate;
      var paid = x.due < todayIso(), txt = x.noBase ? "Der Basiszins für " + vy + " ist in dieser Version noch nicht hinterlegt. Er erscheint jedes Jahr im Januar und kommt mit einem Update." :
        x.vp > 0 ? "Vorabpauschale für " + vy + ": " + eur(x.vp) + ". Nach der Teilfreistellung zählen " + eur(x.taxable) + (x.lossUsed > 0 ? ", davon gleicht ein früherer Verlust " + eur(x.lossUsed) + " aus" : "") + (x.used > 0 ? ", davon deckt der Pauschbetrag für " + (vy + 1) + " " + eur(x.used) : "") + ". " + (x.tax > 0 ? "Die Bank zieht die Steuer meist im Januar vom Verrechnungskonto ein." : "Mit ausreichendem Freistellungsauftrag zieht die Bank nichts ein.") :
        (last ? "Für " + vy + " fällt keine Vorabpauschale an." : "Für " + vy + " fällt nach heutigem Stand keine Vorabpauschale an.");
      if (last && !x.noBase) txt += C.next.noBase ? " Die Vorabpauschale für " + cy + " folgt, sobald der neue Basiszins feststeht und mit einem Update kommt. Fällig wird sie am " + dTxt(C.due) + "." : " Die nächste ist am " + dTxt(C.due) + " fällig, nach heutigem Stand mit " + eur(C.next.tax) + " Steuer.";
      return h("section", { class: "result" }, [
        h("div", { class: "hero t-" + (x.noPrice || x.noBase ? "warn" : x.tax > 0 ? "neutral" : "good") }, [h("div", { class: "hv" }, [x.noBase ? "offen" : ca(x.est || x.noPrice, eur(x.tax))]), h("div", { class: "hl" }, ["Steuer auf die Vorabpauschale " + vy + ", " + (paid ? "war fällig am " : "fällig am ") + dTxt(x.due)]), h("p", {}, [txt + (x.noPrice ? gapTxt(C, vy) : "")])]),
        BN.ui.kpis([
          { label: "Steuer " + cy + " bisher", value: ca(n.est || n.noPrice, eur(n.tax)), sub: n.taxable > 0 ? eur(n.taxable) + " steuerpflichtig" : "keine steuerpflichtigen Erträge" },
          { label: "Pauschbetrag " + cy + " übrig", value: ca(n.est || n.noPrice, eur(n.left)), sub: "von " + eur(n.allowance) + (R.joint ? ", gemeinsam" : ""), tone: n.left > 0 ? "good" : null },
          { label: "Steuer bei Verkauf heute", value: s.noCost > 0 && !(s.proceeds > 0 && s.gain) ? "unbekannt" : ca(s.est || s.noCost > 0, eur(Math.max(0, s.taxNow))), sub: s.noCost > 0 ? "Kaufpreis fehlt für " + uTxt(s.noCost) + " Stück" : "alle ETF, Gewinn " + eur(s.gain) },
          { label: "Steuersatz", value: F().num(k * 100, 2) + "\u00a0%", sub: +R.church ? "mit Soli und Kirchensteuer" : "mit Soli, ohne Kirchensteuer" }
        ]),
        [C.now, C.next].some(function (r) { return r.est || r.noPrice; }) || s.est ? h("p", { class: "mut sm" }, ["≈ bedeutet geschätzt oder unvollständig. Den Grund siehst du unten beim jeweiligen ETF."]) : null]);
    }

    /* Ein ETF: Fondsart, Ausschüttungen, Bestand ohne Buchung, Vorabpauschale je Jahr */
    function why(p) {
      var it = p.it, a = [], ref = it.hist && it.hist.ref;
      if (ref) a.push("Zu diesem Fonds gibt es keine früheren Kurse. Die Rechnung nutzt ersatzweise den Verlauf eines anderen MSCI-World-ETF (" + ref + ").");
      var early = it.hist && it.hist.early;
      if (early && (it.txs || []).some(function (t) { return t.date < early.to; })) a.push("Vor dem " + dTxt(early.to) + " gibt es zu diesem Fonds keine Kurse. Die Vorabpauschalen bis " + early.to.slice(0, 4) + " nutzen ersatzweise den Verlauf eines anderen ETF auf denselben Index (" + early.ref + ").");
      var n = (it.txs || []).filter(function (t) { return t.est; }).length;
      if (n) a.push(n + (n === 1 ? " Buchung hat" : " Buchungen haben") + " geschätzte Stückzahlen oder Beträge. Mit den Werten aus deiner Abrechnung wird die Rechnung genau.");
      if (p.base > 0 && !it.baseDate) a.push("Für " + uTxt(p.base) + " Stück ohne Buchung fehlt das Kaufdatum. Sie zählen als ganzjährig gehalten, die Vorabpauschale ist damit eher zu hoch.");
      if (p.noCost > 0) a.push("Für " + uTxt(p.noCost) + " Stück ohne Buchung fehlt der Kaufpreis, der Gewinn beim Verkauf bleibt deshalb unbekannt.");
      if (p.before2018) a.push("Käufe vor 2018 folgen eigenen Übergangsregeln, die Stackwise nicht rechnet.");
      var ys = Object.keys(p.years).filter(function (y) { return p.years[y].noPrice; });
      if (ys.length) a.push("Für " + ys.join(", ") + (asked[it.id] === "läuft" ? " werden die Kurse gerade geholt." : " fehlen Kurse vom Jahresanfang, die Vorabpauschale ist dort nicht gerechnet." + (it.isin ? "" : " Trag beim Posten die ISIN ein.") + (BN.server && BN.server.on ? "" : " Kurse holt nur das Home-Assistant-Add-on.")));
      return a;
    }
    function fundsCard(C) {
      var cy = C.now.year, list = h("div", { class: "lst" }), parts = V().splitSold(C.positions, new Date(), toEur, function (p) { return p.it; });
      var line = function (p) {
        var it = p.it, nm = it.name || "ETF";
        if (!p.ok) return BN.ui.listRow({ href: "#vermoegen", color: "grey", title: nm, sub: p.reason === "currency" ? "Diese Währung kann Stackwise nicht umrechnen" : "Stückzahl oder Käufe fehlen, unter „Gesamtvermögen“ eintragen", value: "–" });
        var y = p.years[cy] || {}, notes = why(p), set = function (k, v) { it[k] = v; save(); };
        var kind = h("select", { id: "et-k-" + it.id, onchange: function () { set("fund", kind.value); } }, Object.keys(E().FUNDS).map(function (k) { return h("option", { value: k, selected: k === p.fund }, [E().FUNDS[k].label + " · " + pct(E().FUNDS[k].free, 0) + " frei"]); }));
        var f = [fld("Fondsart", kind, it.fund ? null : "angenommen, steht im Factsheet des Fonds")];
        if (p.base > 0 || it.baseDate || it.basePrice) {
          var bd = h("input", { type: "date", id: "et-d-" + it.id, max: todayIso(), value: it.baseDate || "", onchange: function () { set("baseDate", bd.value || null); } });
          var bp = h("input", { id: "et-p-" + it.id, inputmode: "decimal", value: +it.basePrice > 0 ? F().num(it.basePrice, 2) : "", onchange: function () { var n = BN.ui.parseNum(bp.value, "btc"); set("basePrice", n > 0 ? n : null); } });
          f.push(fld("Kauf ohne Buchung am", bd, "bei mehreren Käufen ein mittleres Datum"), fld("Kaufpreis je Stück in €", bp, "Durchschnitt aus deiner Depotübersicht"));
        }
        var rows = Object.keys(p.years).map(Number).filter(function (k) { var o = p.years[k]; return k >= 2018 && (o.vp || o.dist || o.gain || o.noPrice || o.start); }).sort(function (a, b) { return b - a; });
        var off = V().soldOn(it, new Date(), toEur);
        return BN.ui.listRow({ color: "teal", key: "et:" + it.id, title: nm, sub: (off ? "Verkauft am " + dTxt(off) : uTxt(p.units) + " Stück") + " · " + E().FUNDS[p.fund].label + (it.fund ? "" : " (angenommen)") + (notes.length ? " · teils geschätzt" : ""),
          value: y.noPrice || y.noBase ? "–" : ca(y.est, eur(y.vp || 0)), note: "Vorabpauschale " + cy, body: [
            h("div", { class: "et-form" }, f),
            notes.length ? h("div", { class: "note" }, notes.map(function (t) { return h("p", { class: "sm" }, [t]); })) : null,
            rows.length ? h("div", { class: "scroll" }, [h("table", { class: "data", "data-keep": "6,1,2", "data-even": "" }, [h("thead", {}, [h("tr", {}, ["Jahr", "Kurs Anfang", "Kurs Ende", "Basiszins", "Ausschüttung je Stück", "Vorabpauschale je Stück", "Vorabpauschale"].map(function (t) { return h("th", {}, [t]); }))]),
              h("tbody", {}, rows.map(function (k) {
                var o = p.years[k], b = E().BASE[k];
                return h("tr", {}, [String(k) + (k === cy ? " bisher" : ""), o.start ? eur(o.start, 2) : "–", o.end ? eur(o.end, 2) : "–", b == null ? "–" : F().num(b, 2) + "\u00a0%", o.distShare != null ? eur(o.distShare, 3) : "–", o.perShare != null ? eur(o.perShare, 3) : "–",
                  o.noPrice ? "Kurs fehlt" : ca(o.est && o.vp > 0, eur(o.vp, 2))].map(function (t) { return h("td", {}, [t]); }));
              }))])]) : null,
            dists(p),
            h("div", { class: "lst-act" }, [h("a", { class: "lnk", href: "#vermoegen" }, ["Käufe im Gesamtvermögen →"])])
          ] });
      };
      parts.held.forEach(function (p) { list.appendChild(line(p)); });
      if (parts.sold.length) list.appendChild(BN.ui.listArchive("et:sold", "Verkaufte ETFs", parts.sold.length + " im Archiv", parts.sold.map(line)));
      return h("section", { class: "card" }, [h("h2", {}, ["Deine ETF"]), h("p", { class: "mut sm" }, ["Tippe auf einen ETF für Fondsart, Ausschüttungen und die Rechnung je Jahr. Die Vorabpauschale steht hier vor Teilfreistellung und Pauschbetrag."]), list]);
    }
    function dists(p) {
      var it = p.it, own = (it.dists || []).slice().sort(function (a, b) { return a.date < b.date ? 1 : -1; }), err = h("p", { class: "et-err sm", role: "alert" });
      var auto = Object.keys(p.years).filter(function (y) { return p.years[y].auto && p.years[y].dist > 0; }).sort().reverse();
      var d = h("input", { type: "date", id: "et-dd-" + it.id, max: todayIso() }), a = h("input", { id: "et-da-" + it.id, inputmode: "decimal" });
      var add = function () {
        var n = BN.ui.parseNum(a.value, "btc");
        if (!d.value || d.value > todayIso() || !(n > 0)) { err.textContent = "Trag Datum und Betrag ein."; return; }
        it.dists = (it.dists || []).concat({ id: "d" + Date.now().toString(36), date: d.value, fiat: n }); save();
      };
      return h("div", {}, [h("h3", {}, ["Ausschüttungen"]),
        own.length || auto.length ? h("ul", { class: "et-list sm" }, own.map(function (x) {
          return h("li", {}, [h("span", {}, [dTxt(x.date) + " · von Hand"]), h("span", {}, [eur(x.fiat, 2) + " ", h("button", { class: "lnk", "aria-label": "Ausschüttung vom " + dTxt(x.date) + " löschen", onclick: function () { it.dists = it.dists.filter(function (z) { return z !== x; }); save(); } }, ["Löschen"])])]);
        }).concat(auto.map(function (y) { return h("li", {}, [h("span", {}, [y + " · aus den Kursdaten"]), h("span", {}, [ca(p.years[y].est, eur(p.years[y].dist, 2))])]); })))
          : h("p", { class: "mut sm" }, ["Keine bekannt. Schüttet dein ETF aus, trag die Beträge ein, denn sie senken die Vorabpauschale."]),
        h("details", { "data-k": "et-dist:" + it.id }, [h("summary", {}, ["Ausschüttung von Hand eintragen"]),
          h("div", { class: "et-form" }, [fld("Datum", d), fld("Betrag vor Steuern in €", a, "für alle Stück zusammen")]), err,
          h("div", { class: "et-foot" }, [h("button", { class: "btn", onclick: add }, ["Eintragen"]), h("small", { class: "mut" }, ["Einträge von Hand ersetzen die automatischen desselben Jahres."])])])]);
    }

    // Rest des Pauschbetrags: so viele Anteile verkaufen und gleich wieder kaufen
    function refillCard(C, R) {
      var a = E().refill(C, false), b = C.next.noBase ? null : E().refill(C, true), cy = C.now.year;
      if (!C.positions.some(function (p) { return p.ok && p.units > 0; })) return null;
      var useNext = b && (fillNext == null ? !(a.left >= 10 && a.list.length) : fillNext), x = useNext ? b : a, top = x.list[0], T = [];
      var nm = function (p) { return "„" + (p.it.name || "ETF") + "“"; };
      if (!(x.left > 1)) T.push(h("p", {}, ["Der Pauschbetrag " + x.year + " ist schon aufgebraucht."]));
      else if (top) T.push(h("p", {}, ["Vom Pauschbetrag " + x.year + (useNext ? " bleiben nach der Vorabpauschale voraussichtlich " : " sind noch ") + ca(top.est, eur(x.left)) + (useNext ? "" : " übrig") + ". Verkaufe " + (top.all ? "alle " : "") + uTxt(top.units) + " Stück " + nm(top.p) + " und kaufe sie gleich wieder: " + ca(top.est, eur(top.gain)) + " Gewinn bleiben steuerfrei" +
        (top.saves >= 0.5 ? ", und du sparst später bis zu " + eur(top.saves) + " Steuer." : ".") + (top.all && x.room - top.taxable > 1 ? " Den Pauschbetrag füllt das noch nicht ganz." : "")]));
      else T.push(h("p", {}, ["Vom Pauschbetrag " + x.year + " sind " + eur(x.left) + " frei. " + (x.unknown.length ? "Wie viele Stück dafür nötig sind, lässt sich nicht rechnen, weil für " + x.unknown.map(nm).join(", ") + " der Kaufpreis fehlt." : "Zurzeit hat kein ETF einen Gewinn, den du damit steuerfrei mitnehmen könntest.")]));
      if (x.left > 1 && top && x.list.length > 1) T.push(h("p", { class: "sm" }, ["Du brauchst nur einen davon:"]), h("ul", { class: "et-list sm" }, x.list.map(function (l) {
        return h("li", {}, [h("span", {}, [(l.p.it.name || "ETF") + ": " + (l.all ? "alle " : "") + uTxt(l.units) + " Stück"]), h("span", {}, [ca(l.est, eur(l.gain)) + " Gewinn, " + eur(l.proceeds) + " Verkaufswert"])]);
      })));
      else if (x.left > 1 && top) T.push(h("p", { class: "sm" }, ["Verkaufswert: " + eur(top.proceeds) + " beim heutigen Kurs."]));
      if (x.carry > 1 && top) T.push(h("p", { class: "sm" }, ["Darin sind " + eur(x.carry) + " aus einem früheren Verlust enthalten. Er wird zuerst verrechnet."]));
      if (x.left > 1 && top) T.push(h("p", { class: "mut sm" }, ["Der Pauschbetrag verfällt am Jahresende" + (useNext ? "" : ", der Verkauf muss also noch " + cy + " ausgeführt sein") + ". Nötig ist ein Freistellungsauftrag bei der Bank" + (R.joint ? ", bei Paaren ein gemeinsamer" : "") + ". Zieh Ordergebühren und den Unterschied zwischen Kauf- und Verkaufskurs von der Ersparnis ab. Die Bank verkauft die ältesten Stücke zuerst, liegt derselbe ETF bei mehreren Banken, rechnet jede für sich." + (useNext ? " Kommen im Lauf des Jahres noch Ausschüttungen oder Zinsen dazu, bleibt weniger übrig, deshalb lohnt sich ein Blick gegen Jahresende." : "")]));
      return h("section", { class: "card", id: "et-refill" }, [h("h2", {}, ["Pauschbetrag ausnutzen"]),
        b ? BN.ui.tabs([{ id: false, label: "Noch " + cy }, { id: true, label: "Ab Januar " + (cy + 1) }], function (v) { fillNext = v; draw(); }, !!useNext) : null].concat(T));
    }
    function saleCard(C, R) {
      var open = C.positions.filter(function (p) { return p.ok && p.units > 0; }), p = open.find(function (x) { return x.it.id === sim.id; }) || open[0];
      var u = sim.id === p.it.id && sim.units != null ? Math.min(sim.units, p.units) : p.units, o = {}; o[p.it.id] = { units: u };
      var s = E().sale(D.items, R, new Date(), toEur, o), cy = C.now.year, lost = s.noCost > 0;
      var sel = h("select", { id: "et-sim", onchange: function () { sim = { id: sel.value, units: null }; draw(); } }, open.map(function (x) { return h("option", { value: x.it.id, selected: x === p }, [x.it.name || "ETF"]); }));
      return h("section", { class: "card" }, [h("h2", {}, ["Verkauf durchspielen"]),
        h("div", { class: "et-form" }, [open.length > 1 ? fld("ETF", sel) : null, h("div", { class: "fld" }, [h("label", { for: "f-et-units" }, ["Stück"]), BN.ui.input({ id: "et-units", type: "num", dec: 4, min: 0, max: p.units, label: "Stück" }, { "et-units": u }, function (k, v) { sim = { id: p.it.id, units: v }; draw(); }), h("small", {}, ["von " + uTxt(p.units) + (open.length > 1 ? "" : " Stück " + (p.it.name || "ETF"))])])]),
        BN.ui.kpis([{ label: "Erlös", value: eur(s.proceeds), sub: "zum Kurs von heute" }, { label: "Gewinn", value: lost && !s.gain ? "unbekannt" : ca(s.est || lost, eur(s.gain)), sub: lost ? "ohne " + uTxt(s.noCost) + " Stück mit unbekanntem Kaufpreis" : "nach Abzug alter Vorabpauschalen" },
          { label: "Zusätzliche Steuer " + cy, value: lost && !s.gain ? "unbekannt" : ca(s.est || lost, eur(s.taxNow)), sub: "nach Teilfreistellung und Pauschbetrag" }, { label: "Bleibt", value: lost && !s.gain ? "unbekannt" : ca(s.est || lost, eur(s.proceeds - s.taxNow)), sub: lost ? "höchstens, ein Teil der Steuer ist unbekannt" : "nach Steuer", tone: "good" }]),
        s.taxNext < -0.5 ? h("p", { class: "sm" }, ["Dafür sinkt die Steuer im Januar " + (cy + 1) + " um " + eur(-s.taxNext) + ", weil für die verkauften Stücke keine Vorabpauschale mehr anfällt."]) : null,
        !lost && s.gain > 0 && C.now.left > 0 ? h("p", { class: "mut sm" }, ["Vom Pauschbetrag " + cy + " sind noch " + eur(C.now.left) + " übrig. Bei diesem ETF bleiben damit rund " + eur(C.now.left / (1 - p.free)) + " Gewinn steuerfrei."]) : null]);
    }

    function yearsCard(C) {
      var has = function (r) { return r.dist || r.vp || r.gain || r.noCost || r.noPrice || r.carryIn || r.year >= C.now.year; }, rows = C.rows.filter(has).reverse();
      var loss = rows.some(function (r) { return r.lossUsed > 0 || r.carryOut > 0; });
      var cols = ["Jahr", "Ausschüttungen", "Vorabpauschale (Vorjahr)", "Verkaufsgewinn", "Steuerpflichtig"].concat(loss ? ["Verlustvortrag danach"] : [], ["Pauschbetrag genutzt", "Steuer"]);
      return h("section", { class: "card" }, [h("h2", {}, ["Steuer je Jahr"]), h("div", { class: "scroll" }, [h("table", { class: "data", "data-keep": (cols.length - 1) + ",4,2", "data-even": "" }, [h("thead", {}, [h("tr", {}, cols.map(function (t) { return h("th", {}, [t]); }))]),
        h("tbody", {}, rows.map(function (r) {
          var inc = r.est || r.noPrice || r.noCost > 0;
          return h("tr", {}, [r.year + (r.planned ? " Ausblick" : r.year === C.now.year ? " bisher" : ""), eur(r.dist), r.noPrice || r.noBase ? (r.vp ? "≈ " + eur(r.vp) : "offen") : eur(r.vp), eur(r.gain), eur(r.taxable)].concat(loss ? [eur(r.carryOut)] : [], [eur(r.used), r.noBase ? "offen" : ca(inc, eur(r.tax))]).map(function (t) { return h("td", {}, [t]); }));
        }))])]),
        h("p", { class: "mut sm" }, ["„Steuerpflichtig“ ist der Rest nach der Teilfreistellung. Der Ausblick enthält nur die Vorabpauschale für " + C.now.year + ", künftige Ausschüttungen und Verkäufe kommen dazu. Deine Bank rechnet nur mit dem Depot bei ihr, die Summe über mehrere Banken kann abweichen."])]);
    }

    function rulesCard(R) {
      var ch = h("select", { id: "et-church", onchange: function () { saveRules({ church: +ch.value }); } }, Object.keys(E().CHURCH).map(function (k) { return h("option", { value: k, selected: +k === (+R.church || 0) }, [E().CHURCH[k]]); }));
      return h("section", { class: "card" }, [h("h2", {}, ["Deine Angaben"]), h("div", { class: "et-form" }, [
        h("div", { class: "fld" }, [h("label", { for: "f-joint" }, ["Veranlagung"]), BN.ui.input({ id: "joint", type: "check", label: "Zusammenveranlagung", text: "gemeinsam mit Ehe- oder Lebenspartner" }, { joint: !!R.joint }, function (k, v) { saveRules({ joint: v }); }), h("small", {}, ["gilt auch im Steuerplaner"])]),
        fld("Kirchensteuer", ch),
        h("div", { class: "fld" }, [h("label", { for: "f-capitalOther" }, ["Andere Kapitalerträge im Jahr"]), BN.ui.input({ id: "capitalOther", type: "money", suffix: "€", min: 0, max: 1e7, label: "Andere Kapitalerträge im Jahr" }, { capitalOther: +R.capitalOther || 0 }, function (k, v) { saveRules({ capitalOther: v }); }), h("small", {}, ["Zinsen und Dividenden, sie verbrauchen den Pauschbetrag zuerst"])])])]);
    }
    BN.onChange(function () { if (el.isConnected) draw(); });
    draw();
  }
  BN.page("etfsteuer", { title: "ETF-Steuer", group: "Mein Vermögen", render: render });
})(typeof window !== "undefined" ? window : globalThis);
