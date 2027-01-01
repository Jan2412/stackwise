/* Gesamtvermögen: Konten, ETF, Immobilien, Kredite und Bitcoin – Nettovermögen und Bitcoin-Anteil. */
(function (root) {
  var BN = root.BN = root.BN || {};
  if (!BN.page || typeof document === "undefined") return;
  var h = function () { return BN.ui.h.apply(null, arguments); };
  var F = function () { return BN.fmt; };
  var V = function () { return BN.vermoegen; };
  var COL = { btc: "btc", konto: "blue", etf: "teal", immobilie: "violet", sonstiges: "grey" };
  var CSS = [
    ".vm-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px 14px;margin-top:8px}",
    ".vm-grid label{display:block;font-size:13px;color:var(--mut);margin-bottom:3px}",
    ".vm-grid input[type=month],.vm-grid input:not([type]),.vm-grid select{width:100%;box-sizing:border-box;min-width:0}",
    ".vm-grid .fw{display:flex;align-items:center;gap:6px}.vm-grid .fw input{flex:1;min-width:0}",
    ".vm-foot{display:flex;flex-wrap:wrap;gap:8px;justify-content:flex-end;align-items:center;margin-top:16px}.vm-foot .del{margin-right:auto;color:var(--bad)}.vm-err{color:var(--bad);margin:10px 0 0}.vm-err:empty{display:none}",
    ".vm-grid input[type=date]{width:100%;box-sizing:border-box;min-width:0}.vm-tx{margin-top:14px;max-height:46vh;overflow:auto}",
    ".vm-ret td small{display:block;font-size:12px;color:var(--mut)}.vm-ret tr.sum td{font-weight:600;border-top:2px solid var(--line)}.vm-ret table.data td small{font-weight:400}.vm-ret .lst-dot{display:inline-block;margin-right:8px}.vm-ret .up{color:var(--good)}.vm-ret .dn{color:var(--bad)}",
    "@media(max-width:640px){.vm-ret thead{display:none}.vm-ret table.data,.vm-ret tbody{display:block}.vm-ret tr{display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px 12px;padding:12px 0;border-bottom:1px solid var(--line)}.vm-ret tr.sum{border-top:2px solid var(--line)}.vm-ret table.data td,.vm-ret tr.sum td{display:block;text-align:left;border:0;padding:0}.vm-ret table.data td:first-child{grid-column:1/-1;font-weight:600}.vm-ret td[data-l]::before{content:attr(data-l);display:block;font-size:12px;font-weight:400;color:var(--mut)}}",
    ".vm-loan h3{margin:18px 0 6px}.vm-cmp{display:flex;align-items:center;gap:12px;padding:10px 14px}.vm-cmp+.vm-cmp{border-top:1px solid var(--line)}.vm-cmp .lst-nm{flex:1;min-width:0}.vm-warn{border-left:4px solid var(--warn,#e8a317);padding:6px 12px;margin:10px 0}",
    ".vm-segs{display:flex;flex-wrap:wrap;gap:10px 24px}.vm-segs>div>small{display:block;color:var(--mut);margin-bottom:4px}.vm-out{margin-top:14px}.vm-out .mine{margin-top:4px}.vm-out td small{display:block;font-size:12px;color:var(--mut);font-weight:400}.vm-out tr.sum td{font-weight:600;border-top:2px solid var(--line)}",
    "@media(max-width:640px){.vm-out table.data{font-size:13px}.vm-out table.data th,.vm-out table.data td{padding-left:2px;padding-right:2px}.vm-out table.data th,.vm-out td small{white-space:normal}}",
    ".vm-add{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px}"
  ].join("\n");
  function injectCss() { if (document.getElementById("vm-css")) return; var s = document.createElement("style"); s.id = "vm-css"; s.textContent = CSS; document.head.appendChild(s); }
  function uid() { return "v" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function thisMonth() { return new Date().toISOString().slice(0, 7); }
  function todayIso() { return new Date().toISOString().slice(0, 10); }
  function dTxt(d) { return !d ? "–" : d.length === 7 ? mTxt(d) : d.split("-").reverse().join("."); }
  function uTxt(n) { return (+n || 0).toLocaleString("de-DE", { maximumFractionDigits: 4 }); }
  var DAYS = {};   // Tageskurse je ISIN, nur für diese Sitzung
  /* Bitcoin-Kurs in EUR an einem Tag. Mit Add-on echte Euro-Tageskurse seit September 2014 (BTC-EUR), sonst der Dollarkurs mit heutigem Wechselkurs */
  var BTCEUR = { state: 0, p: null, first: "" };
  function btcPrice(d) {
    if (!BTCEUR.p || d >= todayIso() || d < BTCEUR.first) return BN.ledger.priceAt(d, "EUR");
    for (var i = 0, t = Date.parse(d); i < 8; i++) { var v = BTCEUR.p[new Date(t - i * 864e5).toISOString().slice(0, 10)]; if (v > 0) return v; }
    return BN.ledger.priceAt(d, "EUR");
  }
  function loadBtc(done) {
    if (BTCEUR.state || !BN.server || !BN.server.on) return;
    BTCEUR.state = 1;
    BN.server.req("GET", "api/quote-history?q=BTC-EUR").then(function (q) {
      var ks = Object.keys(q.prices || {}).sort(); if (q.error || q.cur !== "EUR" || !ks.length) throw new Error("kein Kurs");
      BTCEUR.p = q.prices; BTCEUR.first = ks[0]; done();
    }).catch(function () { BTCEUR.state = 0; BTCEUR.failed = true; });
  }
  function mTxt(m) { return m ? m.slice(5, 7) + "/" + m.slice(0, 4) : "–"; }
  // Beträge sind in EUR gespeichert; Anzeige in der gewählten Währung
  function show(eur, dec) { var c = BN.state.cur, M = BN.model; return F().money(eur * M.fx(c) / M.fx("EUR"), c, dec); }
  function toEur(cur) { return V().toEur(cur); }
  function data() { return V().data(); }
  function btcInfo(d) { return V().btcInfo(d); }

  function render(el) {
    injectCss();
    var D = data(), fetched = {}, histAsked = {}, range = 36, retRange = 0, view = "flat";   // view: Kursannahme im Diagramm des Ausblicks oder "all"
    function save(redraw) {
      D.edit = uid();   // Kennung dieser Eingabe, siehe base() in util.js
      BN.store.set("vermoegen", D);
      if (redraw !== false) draw();
    }
    function sum() { var b = btcInfo(D); return V().summary(D, b.btc * BN.model.spot("EUR"), new Date(), toEur); }

    function fld(it, key, def) {
      var id = it.id + "-" + key, o = {}; o[id] = it[key];
      return h("div", {}, [h("label", { for: "f-" + id }, [def.label]), BN.ui.input(Object.assign({}, def, { id: id }), o, function (k, v) {
        if (it.type === "konto" && key === "value") V().standLog(it, new Date());
        it[key] = v;
        if (key === "isin") { it.isin = String(v || "").replace(/\s+/g, "").toUpperCase(); it.lastPrice = null; it.lastDate = null; it.quoteError = null; it.hist = null; fetched[it.id] = histAsked[it.id] = false; }
        if (it.type === "etf" && (key === "units" || key === "value")) it.date = todayIso();   // neuer Bestand gilt ab heute
        if (it.type === "konto" && key === "value") it.date = todayIso();
        if (it.type === "konto" && key === "rate") { pinStand(it); it.credit = it.credit || "month"; }   // Zinsen brauchen einen festen Anfangstag
        save();
      })]);
    }
    function monthFld(it, key, label) {
      var inp = h("input", { type: "month", id: "f-" + it.id + "-" + key, value: V().parseMonth((it[key] || "").slice(0, 7)) || "", onchange: function () {
        var v = V().parseMonth(inp.value);
        if (inp.value && !v) { inp.value = V().parseMonth((it[key] || "").slice(0, 7)) || ""; BN.ui.toast("Bitte Monat und Jahr eingeben, etwa 06.2015"); return; }
        it[key] = v; save();
      } });
      return h("div", {}, [h("label", { for: inp.id }, [label]), inp]);
    }
    function dayFld(it, key, label) {
      var v = it[key] || ""; if (v.length === 7) v = V().standDay(it, new Date());
      var inp = h("input", { type: "date", id: "f-" + it.id + "-" + key, value: v, max: todayIso(), onchange: function () { it[key] = inp.value || null; save(); } });
      return h("div", {}, [h("label", { for: inp.id }, [label]), inp]);
    }
    var money = function (label) { return { type: "money", label: label, suffix: "€", min: 0 }; };

    function fetchQuote(it, silent) {
      if (!it.isin || !BN.server || !BN.server.on) return;
      fetched[it.id] = true;
      BN.server.req("GET", "api/quote?q=" + encodeURIComponent(it.isin)).then(function (q) {
        if (!el.isConnected) return;   // Seite inzwischen verlassen oder neu gezeichnet: dort nichts überschreiben
        if (q.error) throw new Error(q.error);
        it.lastPrice = q.price; it.lastCur = q.cur; it.lastDate = new Date(q.time * 1000).toISOString().slice(0, 10); it.symbol = q.symbol; if (!it.name || it.name === "ETF") it.name = q.name;
        it.quoteError = null; save();
      }).catch(function (e) { if (!el.isConnected) return; it.quoteError = "Kurs nicht abrufbar" + (e && e.message && e.message.indexOf("HTTP") < 0 ? ": " + e.message : ""); save(); if (!silent) BN.ui.toast(it.quoteError); });
    }

    /* Frühere Tageskurse: für Buchungen, Sparpläne und den Verlauf. Gespeichert werden nur die Monatsschlusskurse. done(ok) */
    function loadHist(it, done) {
      done = done || function () { };
      if (!it.isin || !BN.server || !BN.server.on) return done(false);
      if (DAYS[it.isin]) return done(true);
      var isin = it.isin;
      BN.server.req("GET", "api/quote-history?q=" + encodeURIComponent(isin)).then(function (q) {
        if (q.error) throw new Error(q.error);
        var r = V().applyHist(it.isin === isin && el.isConnected ? it : {}, q, new Date(), toEur); DAYS[isin] = r.days;
        if (r.changed) BN.ui.toast(r.changed + (r.changed === 1 ? " geschätzter Kauf" : " geschätzte Käufe") + " mit echten Kursen nachgerechnet");
        done(true);
      }).catch(function () { done(false); });
    }
    // Kurs in EUR an einem Tag; ohne frühere Kurse der heutige, als geschätzt markiert
    function priceOn(it, date) {
      var D0 = DAYS[it.isin], q = D0 && V().dayPrice(D0.list, date);
      if (q) return { price: q.price * toEur(D0.cur), date: q.date, est: q.est || !!D0.ref || q.date < D0.own };
      return +it.lastPrice > 0 ? { price: +it.lastPrice * toEur(it.lastCur || "EUR"), date: date, est: date !== todayIso() } : null;
    }
    function pinStand(it) { if (!it.date || it.date.length === 7) it.date = V().standDay(it, new Date()); }
    // fällige Sparplan-Käufe eintragen; Rückgabe: Anzahl
    function runPlan(it) {
      var r = V().planDue(it, new Date(), function (d) { return priceOn(it, d); }); if (!r.txs.length) return 0;
      pinStand(it); it.plan.last = r.last; it.txs = (it.txs || []).concat(r.txs); return r.txs.length;
    }
    function planOpen(it) { return !!it.plan && V().planDue(it, new Date(), function (d) { return { price: 1, date: d }; }).txs.length > 0; }
    /* Beim Öffnen: Kurse einmal im Monat erneuern, Sparpläne fortschreiben. Mit Add-on bucht nur der Dienst im Hintergrund,
       sonst könnten beide denselben Monat eintragen oder einen gelöschten Kauf zurückholen. */
    function refreshEtf(it) {
      var addon = BN.server && BN.server.on;
      if (histAsked[it.id] || !((!addon && planOpen(it)) || (V().hasTx(it) && it.isin && !V().histFresh(it, new Date())))) return;
      histAsked[it.id] = true;
      loadHist(it, function (ok) {
        if (!el.isConnected || D.items.indexOf(it) < 0) return;
        var n = !addon && (ok || !it.isin) ? runPlan(it) : 0;   // Kurse gerade nicht erreichbar: beim nächsten Öffnen nachholen
        if (n) BN.ui.toast(n + (n === 1 ? " Kauf" : " Käufe") + " aus dem Sparplan eingetragen");
        if (n || ok) save();
      });
    }
    function histNote(it) {
      var hs = it.hist && Object.keys(it.hist.p || {}).length;
      return !hs ? "Frühere Kurse liegen nicht vor. Verlauf und Rendite rechnen mit den Preisen deiner Käufe." : it.hist.ref ? "Zu diesem Fonds gibt es keine früheren Kurse. Ersatzweise dient der Verlauf eines anderen MSCI-World-ETF (" + it.hist.ref + "), das ist eine Schätzung." : it.hist.early ? "Frühere Monate rechnen mit den damaligen Kursen. Vor dem " + dTxt(it.hist.early.to) + " gibt es für diesen Fonds keine, dort dient ersatzweise ein anderer ETF auf denselben Index (" + it.hist.early.ref + ")." : "Frühere Monate rechnen mit den damaligen Kursen.";
    }
    function planTxt(it) { var p = it.plan; var m = thisMonth(), a = p.start > m ? p.start : m, late = (p.steps || []).filter(function (s) { return s.from > a; });
      return "Sparplan: € " + F().num(V().planRate(p, a), 0) + " " + V().planDayTxt(p) + ", " + (p.start > m ? "ab " : "seit ") + mTxt(p.start) + late.map(function (s) { return ", ab " + mTxt(s.from) + " € " + F().num(s.amount, 0); }).join("") + (p.end ? ", bis " + mTxt(p.end) : ""); }

    /* Buchungen eines ETF: Liste, Kauf oder Verkauf, Sparplan */
    function bookings(it, view, tx) {
      var box = h("div"), dlg = BN.ui.modal("Buchungen: " + (it.name || "ETF"), box);
      var commit = function () { save(); };
      var show = function (v, t) { box.innerHTML = ""; box.appendChild(v === "tx" ? txForm(t) : v === "plan" ? planForm() : list()); };
      var lab = function (label, inp, help) { return h("div", { class: "fld" }, [h("label", { for: inp.id }, [label]), inp, help ? h("small", {}, [help]) : null]); };
      var numIn = function (id, v, dec) { return h("input", { id: id, inputmode: "decimal", value: v == null || v === "" ? "" : (+v).toLocaleString("de-DE", { maximumFractionDigits: dec }) }); };
      var read = function (i) { var n = BN.ui.parseNum(i.value, "btc"); return isFinite(n) ? n : null; };
      var foot = function (kids) { return h("div", { class: "vm-foot" }, kids); };
      var err = h("p", { class: "vm-err", role: "alert" });

      function list() {
        var tx = (it.txs || []).slice().sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; }), g = V().hasTx(it) ? V().etfGain(it, new Date(), toEur) : null, a = g && V().etfAt(it, todayIso(), new Date(), toEur);
        var kids = [];
        if (g) kids.push(BN.ui.kpis([{ label: "Bestand", value: uTxt(g.units) + " Stück", sub: showVal(g.value) }, { label: "Einstand", value: showVal(g.cost), sub: g.base > 0 ? "für " + uTxt(g.booked) + " gebuchte Stück" : g.booked > 0 ? "€ " + F().num(g.cost / g.booked, 2) + " je Stück" : null },
          { label: "Gewinn", value: showVal(g.gain), sub: g.cost > 0 ? F().num(g.gain / g.cost * 100, 1) + "\u00a0%" : null, tone: g.gain >= 0 ? "good" : "bad" }]));
        else kids.push(h("p", { class: "mut" }, ["Noch keine Buchungen. Trag Käufe einzeln ein oder lass sie von einem Sparplan eintragen, auch rückwirkend."]));
        if (g && a.own > 0) kids.push(h("p", { class: "mut sm" }, ["Eingetragener Bestand am " + dTxt(a.stand) + ": " + uTxt(a.own) + " Stück. Buchungen bis zu diesem Tag sind darin enthalten, spätere kommen dazu." + (a.base > 0 ? " Ohne Buchung sind " + uTxt(a.base) + " Stück." : "")]));
        kids.push(h("div", { class: "vm-add" }, [h("button", { class: "btn", onclick: function () { show("tx"); } }, ["+ Kauf oder Verkauf"]), h("button", { class: "btn", onclick: function () { show("plan"); } }, [it.plan ? "Sparplan ändern" : "+ Sparplan"])]));
        if (it.plan) kids.push(h("p", { class: "sm" }, [planTxt(it) + "."]));
        if (tx.length) kids.push(h("div", { class: "lst vm-tx" }, tx.map(function (t) {
          return BN.ui.listRow({ color: t.type === "sell" ? "debt" : "teal", title: (t.type === "sell" ? "Verkauf " : "Kauf ") + uTxt(t.units) + " Stück", sub: dTxt(t.date) + (t.plan ? " · Sparplan" : "") + (t.est ? " · Stück geschätzt" : ""), value: showVal(+t.fiat || 0, 2), onclick: function () { show("tx", t); } });
        })));
        if (tx.some(function (t) { return t.est; })) kids.push(h("p", { class: "mut sm" }, [histNote(it) + " Geschätzte Stückzahlen kannst du nach deiner Abrechnung ändern."]));
        return h("div", {}, kids);
      }
      function showVal(eur, dec) { return F().money(eur * BN.model.fx(BN.state.cur) / BN.model.fx("EUR"), BN.state.cur, dec); }

      function txForm(t) {
        var type = t ? t.type : "buy", date = h("input", { type: "date", id: "etx-d", max: todayIso(), value: t ? t.date : todayIso() }), units = numIn("etx-u", t && t.units, 6), fiat = numIn("etx-f", t && t.fiat, 2);
        var seg = h("div"), del = false;
        var drawSeg = function () { seg.innerHTML = ""; seg.appendChild(BN.ui.input({ id: "etx-t", type: "seg", label: "Art", options: [{ v: "buy", l: "Kauf" }, { v: "sell", l: "Verkauf" }] }, { "etx-t": type }, function (k, v) { type = v; drawSeg(); })); }; drawSeg();
        var delBtn = t ? h("button", { class: "lnk del", onclick: function () { if (!del) { del = true; delBtn.textContent = "Wirklich löschen"; return; } it.txs = it.txs.filter(function (x) { return x !== t; }); commit(); show("list"); } }, ["Löschen"]) : null;
        var go = function () {
          var u = read(units), f = read(fiat), d = date.value, est = false;
          if (!d || d > todayIso()) { err.textContent = "Wähle ein Datum, das nicht in der Zukunft liegt."; return; }
          if (!(u > 0) && !(f > 0)) { err.textContent = "Trag Stück und Betrag ein, eins von beiden genügt mit bekanntem Kurs."; return; }
          var fin = function () {
            if (!(u > 0) || !(f > 0)) {
              var q = priceOn(it, d); if (!q) { err.textContent = "Ohne Kurs lässt sich der fehlende Wert nicht ausrechnen. Trag Stück und Betrag ein."; return; }
              if (!(u > 0)) u = Math.round(f / q.price * 1e4) / 1e4; else f = Math.round(u * q.price * 100) / 100; est = true;
            }
            pinStand(it); it.txs = it.txs || [];
            var n = t || { id: uid() }; if (t && t.units === u && t.fiat === f) est = !!t.est;
            n.date = d; n.type = type; n.units = u; n.fiat = f; n.est = est; if (!t) it.txs.push(n);
            commit(); show("list");
          };
          if (u > 0 && f > 0) fin(); else loadHist(it, fin);
        };
        return h("div", {}, [seg, h("div", { class: "vm-grid" }, [lab("Datum", date), lab("Stück", units), lab("Betrag in €", fiat, "Kauf inklusive, Verkauf nach Gebühren")]),
          h("p", { class: "mut sm" }, ["Fehlt Stück oder Betrag, rechnet Stackwise den Wert mit dem Kurs vom Tag aus."]), err,
          foot([delBtn, h("button", { class: "btn", onclick: function () { show("list"); } }, ["Zurück"]), h("button", { class: "btn pri", onclick: go }, ["Speichern"])])]);
      }

      function planForm() {
        var p = it.plan, steps = !!p && !!(p.steps || []).length, mine = function () { return (it.txs || []).filter(function (x) { return p && x.plan === p.id; }); }, del = false;
        var amt = numIn("ep-a", p && p.amount, 2), day = numIn("ep-d", p ? p.day : 1, 0), st = h("input", { type: "month", id: "ep-s", value: p ? p.start : thisMonth(), disabled: !!p }), en = h("input", { type: "month", id: "ep-e", value: p && p.end || "" });
        if (steps) { amt.disabled = en.disabled = true; amt.value = F().num(V().planRate(p, thisMonth()), 0); }
        var delBtn = p ? h("button", { class: "lnk del", onclick: function () {
          if (!del) { del = true; delBtn.textContent = "Wirklich löschen, mit " + mine().length + " Käufen"; return; }
          it.txs = it.txs.filter(function (x) { return x.plan !== p.id; }); it.plan = null; commit(); show("list");
        } }, ["Sparplan löschen"]) : null;
        var go = function () {
          var a = read(amt), d = Math.round(read(day) || 1);
          if (!steps && !(a > 0)) { err.textContent = "Trag die Rate ein."; return; }
          if (!/^\d{4}-\d{2}$/.test(st.value)) { err.textContent = "Trag den ersten Monat ein."; return; }
          if (d < 1 || d > 28) { err.textContent = "Der Tag muss zwischen 1 und 28 liegen."; return; }
          if (en.value && en.value < st.value) { err.textContent = "Das Ende liegt vor dem Beginn."; return; }
          var next = Object.assign({}, p || { id: uid(), last: null }, { amount: steps ? p.amount : a, day: d, start: st.value, end: en.value || null });
          loadHist(it, function (ok) {
            var old = it.plan; it.plan = next;
            if (it.isin && BN.server && BN.server.on && !ok) { it.plan = old; err.textContent = "Die früheren Kurse sind gerade nicht abrufbar. Versuch es später noch einmal."; return; }
            var later = p && BN.server && BN.server.on, n = later ? 0 : runPlan(it);   // Änderung am laufenden Plan: weiter bucht der Dienst
            if (!n && !later && planOpen(it)) { it.plan = old; err.textContent = "Ohne Kurs lässt sich die Stückzahl nicht ausrechnen. Mit ISIN holt das Add-on die Kurse, sonst trag die Käufe einzeln ein."; return; }
            commit(); if (n) BN.ui.toast(n + (n === 1 ? " Kauf" : " Käufe") + " eingetragen"); show("list");
          });
        };
        return h("div", {}, [h("div", { class: "vm-grid" }, [lab("Rate in €", amt), lab("Tag im Monat", day, "1 = erster Werktag. Am Wochenende oder Feiertag zählt der nächste Werktag."), lab("Seit", st), lab("Bis (optional)", en)]),
          h("p", { class: "mut sm" }, [steps ? "Dieser Sparplan hat wechselnde Raten aus „Mein Plan“. Ändere sie dort und übernimm sie neu. Der Tag gilt für die nächsten Käufe." : p ? "Änderungen gelten für die nächsten Käufe. Schon eingetragene bleiben, wie sie sind." : "Stackwise trägt für jeden Monat seit dem Beginn einen Kauf zum Kurs des Tages ein und danach jeden Monat weiter" + (BN.server && BN.server.on ? ", auch ohne dass du die App öffnest" : ", sobald du diese Seite öffnest") + ". Jeden Kauf kannst du einzeln ändern oder löschen."]), err,
          foot([delBtn, h("button", { class: "btn", onclick: function () { show("list"); } }, ["Zurück"]), h("button", { class: "btn pri", onclick: go }, [p ? "Speichern" : "Käufe eintragen"])])]);
      }
      show(view || "list", tx); return dlg;
    }

    function fields(it, v) {
      var g = [], note = null;
      g.push(h("div", {}, [h("label", { for: "f-" + it.id + "-name" }, ["Bezeichnung"]), BN.ui.input({ id: it.id + "-name", type: "text", label: "Bezeichnung" }, (function () { var o = {}; o[it.id + "-name"] = it.name; return o; })(), function (k, x) { it.name = x; save(); })]));
      if (it.type === "sonstiges") { g.push(fld(it, "value", money("Betrag"))); g.push(monthFld(it, "date", "Stand")); }
      if (it.type === "konto") {
        g.push(fld(it, "value", money("Betrag"))); g.push(dayFld(it, "date", "Stand vom"));
        g.push(fld(it, "rate", { type: "pct", label: "Zinssatz im Jahr (optional)", dec: 2, min: 0, max: 30 }));
        if (+it.rate > 0) {
          g.push(fld(it, "credit", { type: "select", label: "Zinsgutschrift", options: [{ v: "month", l: "monatlich" }, { v: "quarter", l: "vierteljährlich" }, { v: "year", l: "jährlich" }] }));
          g.push(fld(it, "tax", { type: "select", label: "Steuer auf die Zinsen", options: [{ v: "", l: "keine (Freistellungsauftrag)" }].concat([0, 8, 9].map(function (c) { var p = BN.etfTax.rate({ church: c }) * 100; return { v: p.toFixed(3), l: F().num(p, 2) + "\u00a0%" + (c ? " mit " + c + "\u00a0% Kirchensteuer" : "") }; })) }));
          note = "Gutgeschriebene Zinsen kommen ab dem Stand von selbst dazu. Ändert die Bank den Zins oder zahlst du etwas ein oder aus, trag den neuen Kontostand ein." + (it.credit === "month" ? "" : " Zinsen, die vor dem Stand aufgelaufen und noch nicht gutgeschrieben sind, fehlen in der nächsten Gutschrift.") + (it.tax ? "" : " Zinsen brauchen den Sparerpauschbetrag mit auf. Hast du auch ETFs, trag sie in der ETF-Steuer bei den anderen Kapitalerträgen ein.");
        }
      }
      if (it.type === "etf") {
        g.push(fld(it, "isin", { type: "text", label: "ISIN (optional)" }));
        g.push(fld(it, "units", { type: "num", label: "Stück (optional)", dec: 4, min: 0 }));
        g.push(fld(it, "value", money(+it.units > 0 && it.lastPrice ? "Summe (nur ohne Kurs)" : "Summe"))); g.push(dayFld(it, "date", "Stand vom"));
        var ret = h("input", { id: "f-" + it.id + "-ret", inputmode: "decimal", value: it.ret == null ? "" : (+it.ret).toLocaleString("de-DE", { maximumFractionDigits: 2 }), placeholder: "wie im Ausblick", onchange: function () {
          var n = BN.ui.parseNum(ret.value, "pct"); it.ret = isFinite(n) ? Math.max(-10, Math.min(20, n)) : null; save(); } });
        g.push(h("div", {}, [h("label", { for: ret.id }, ["Eigene Rendite in % p. a."]), ret]));
        if (+it.units > 0 && it.lastPrice) note = "Wert aus " + (+it.units).toLocaleString("de-DE", { maximumFractionDigits: 4 }) + " Stück × " + F().num(it.lastPrice, 2) + " " + (it.lastCur || "EUR") + (it.symbol ? " (" + it.symbol + ")" : "") + " vom " + it.lastDate.split("-").reverse().join(".") + "." + (isNaN(toEur(it.lastCur)) ? " Diese Währung kann Stackwise nicht umrechnen, trag die Summe von Hand ein." : "");
        else if (it.isin && +it.units > 0) note = it.quoteError || (BN.server && BN.server.on ? "Kurs wird geholt …" : "Den Kurs holt nur das Home-Assistant-Add-on. Hier zählt die Summe.");
        else if (it.isin) note = (it.quoteError ? it.quoteError + ". " : "") + "Trag noch die Stückzahl ein, dann rechnet Stackwise mit dem aktuellen Kurs" + (it.lastPrice ? " (zuletzt " + F().num(it.lastPrice, 2) + " " + (it.lastCur || "EUR") + ")" : "") + ". Bis dahin zählt die Summe.";
        else note = "Mit ISIN und Stückzahl holt das Add-on den Kurs selbst. Ohne beides zählt die Summe.";
        if (V().hasTx(it)) {
          var e = V().etfAt(it, todayIso(), new Date(), toEur);
          note = "Bestand aus " + it.txs.length + (it.txs.length === 1 ? " Buchung" : " Buchungen") + (e.base > 0 ? " und " + uTxt(e.base) + " Stück ohne Buchung" : "") + ". " + (e.own > 0 ? "Die eingetragenen " + uTxt(e.own) + " Stück gelten am " + dTxt(e.stand) + " und enthalten alle Buchungen bis dahin. " : "") + (it.plan ? planTxt(it) + ". " : "") + histNote(it) + (it.quoteError ? " " + it.quoteError + "." : "");
        }
      }
      if (it.type === "immobilie") {
        g.push(fld(it, "buyPrice", money("Kaufpreis"))); g.push(monthFld(it, "buyDate", "Gekauft"));
        g.push(fld(it, "growth", { type: "pct", label: "Wertänderung pro Jahr", dec: 1, min: -20, max: 20 }));
        g.push(fld(it, "rent", money("Miete im Monat (optional)")));
        g.push(fld(it, "value", money("Marktwert (optional)"))); g.push(monthFld(it, "date", "Marktwert vom"));
        note = +it.value > 0 ? "Gerechnet ab deinem Marktwert" + (it.date ? " vom " + mTxt(it.date) : "") + " mit der Wertänderung pro Jahr. Ohne Marktwert rechnet Stackwise ab Kaufpreis und Kaufdatum." :
          "Gerechnet ab Kaufpreis" + (it.buyDate ? " und Kaufdatum" : " (ohne Kaufdatum ohne Wertänderung)") + " mit der Wertänderung pro Jahr. Kennst du einen aktuellen Marktwert, etwa aus einem Gutachten, trag ihn ein, dann rechnet Stackwise ab dort.";
        note += " Wohnst du selbst darin, lass die Miete leer. Mieteinnahmen trägst du ohne Nebenkosten und nach laufenden Ausgaben ein. Haushaltsplan und FIRE-Rechner zählen sie ab dem Ruhestand. Eine Kreditrate zieh hier nicht ab, laufende Kredite rechnen beide selbst mit.";
      }
      if (it.type === "kredit") {
        g.push(fld(it, "balance", money("Restschuld"))); g.push(monthFld(it, "date", "Restschuld vom"));
        g.push(fld(it, "rate", { type: "pct", label: "Sollzins", dec: 2, min: 0, max: 30 })); g.push(fld(it, "payment", money("Monatsrate")));
        var props = D.items.filter(function (x) { return x.type === "immobilie"; });
        if (props.length) g.push(fld(it, "linkTo", { type: "select", label: "Gehört zu", options: [{ v: "", l: "keiner Immobilie" }].concat(props.map(function (p) { return { v: p.id, l: p.name || "Immobilie" }; })) }));
        var L = V().loan(it, new Date());
        g.push(monthFld(it, "fixEnd", "Zinsbindung bis (optional)")); g.push(fld(it, "nextRate", { type: "pct", label: "Zins danach (Annahme)", dec: 2, min: 0, max: 30 }));
        g.push(fld(it, "extraMax", money("Max. Sondertilgung/Jahr")));
        note = L.never ? "Die Rate deckt nicht einmal die Zinsen, die Restschuld sinkt so nicht." : "Stackwise rechnet die Restschuld Monat für Monat mit Zins und Rate fort.";
      }
      return { g: g, note: note };
    }
    function subline(it, v) {
      if (it.type === "konto" || it.type === "sonstiges") return [it.type === "konto" && +it.rate > 0 ? F().num(+it.rate, 2) + "\u00a0% Zinsen" : "", it.date ? "Stand " + dTxt(it.date) : ""].filter(Boolean).join(" · ");
      var off = it.type === "etf" ? V().soldOn(it, new Date(), toEur) : null;
      if (off) return "Verkauft am " + dTxt(off);
      if (V().hasTx(it)) {
        var g = V().etfGain(it, new Date(), toEur);
        return uTxt(g.units) + " Stück" + (it.lastPrice ? " × " + F().num(it.lastPrice, 2) + " " + (it.lastCur || "EUR") : it.quoteError ? " · ⚠ " + it.quoteError : " zum letzten gebuchten Preis") + (g.cost > 0 && !(g.base > 0) ? " · " + (g.gain >= 0 ? "+" : "−") + F().num(Math.abs(g.gain / g.cost * 100), 1) + "\u00a0%" : "") + (it.plan ? " · Sparplan" : "");
      }
      if (it.type === "etf") return +it.units > 0 && it.lastPrice ? (+it.units).toLocaleString("de-DE", { maximumFractionDigits: 4 }) + " Stück × " + F().num(it.lastPrice, 2) + " " + (it.lastCur || "EUR") : it.quoteError ? "⚠ " + it.quoteError : "Summe" + (it.date ? ", Stand " + dTxt(it.date) : "");
      if (it.type === "immobilie") return +it.buyPrice > 0 ? "seit Kauf " + (v >= +it.buyPrice ? "+" : "−") + F().num(Math.abs(v / +it.buyPrice - 1) * 100, 1) + "\u00a0%" + (+it.growth ? " · " + F().num(+it.growth, 1) + " % im Jahr" : "") + (+it.rent > 0 ? " · Miete " + show(+it.rent) + " im Monat" : "") : "Kaufpreis fehlt";
      if (it.type === "kredit") { var L = V().loan(it, new Date()); return F().num(L.rate, 2) + " % · " + show(L.pay) + " im Monat · " + (L.never ? "sinkt nicht" : L.payoff ? "abbezahlt " + mTxt(L.payoff) : "abbezahlt"); }
      return "";
    }
    /* Kredit: Zinsbindung, Tilgungsverlauf, Sondertilgungen, Vergleich mit Anlegen */
    var eur = function (v, dec) { return F().money(v, "EUR", dec); };
    function loanPanel(it, box) {
      var K = BN.kredit, T = new Date(), now = thisMonth(), L = V().loan(it, T), from = (it.date || now).slice(0, 7);
      if (!(+it.balance > 0) || !(+it.payment > 0)) { box.appendChild(h("p", { class: "mut sm" }, ["Mit Restschuld und Monatsrate siehst du hier den Tilgungsverlauf und kannst Sondertilgungen eintragen."])); return; }
      var P = K.plan(it, T), kp = [], pc = function (v, d) { return F().num(v, d == null ? 2 : d) + "\u00a0%"; };
      var warn = function (t) { box.appendChild(h("p", { class: "vm-warn" }, [t])); };
      if (it.fixEnd && it.fixEnd < now && from < it.fixEnd) warn("Die Zinsbindung ist seit " + mTxt(it.fixEnd) + " vorbei. " + (it.nextRate != null ? "Stackwise rechnet seitdem mit deiner Annahme weiter. " : "Stackwise rechnet mit dem alten Zins weiter. ") + "Trag Restschuld, Stand, Zins und Rate aus dem neuen Vertrag ein.");
      if (P.fix) {
        var f = P.fix, mid = f.pays.filter(function (x) { return x.rate === f.rate; })[0], oth = f.pays.filter(function (x) { return x !== mid; });
        kp.push({ label: "Restschuld Ende " + mTxt(f.m), value: eur(f.bal), sub: f.bal > 0 ? P.has ? "ohne Sondertilgung " + eur(f.base) : "am Ende der Zinsbindung" : "dann schon abbezahlt" });
        if (f.bal > 0) kp.push({ label: "Rate danach bei " + pc(f.rate), value: eur(mid.pay), sub: oth.map(function (x) { return "bei " + pc(x.rate) + ": " + eur(x.pay); }).join(" · ") });
      }
      if (P.has && P.saved != null) kp.push({ label: "Gesparte Zinsen", value: eur(P.saved), sub: "durch Sondertilgung, über die ganze Laufzeit", tone: "good" });
      if (P.payoff) kp.push({ label: "Abbezahlt", value: mTxt(P.payoff), sub: P.has && P.basePayoff && P.basePayoff !== P.payoff ? "ohne Sondertilgung " + mTxt(P.basePayoff) : null });
      if (kp.length) box.appendChild(BN.ui.kpis(kp));
      if (P.fix && P.fix.bal > 0) box.appendChild(h("p", { class: "mut sm" }, ["Die Rate danach ist so gewählt, dass du gleich schnell fertig wirst wie mit dem alten Zins. " + (P.fix.set ? "Mit ihr rechnet Stackwise nach der Zinsbindung weiter." : "Trag den erwarteten Zins ein, bis dahin gilt der heutige auch danach.")]));

      if (P.rows.length > 1) {
        var line = function (label, key, color, dash) { return { label: label, data: P.rows.map(function (x) { return x[key]; }), borderColor: BN.ui.col(color), backgroundColor: BN.ui.col(color), borderWidth: dash ? 2 : 2.5, borderDash: dash, pointRadius: 0, pointHoverRadius: 5 }; };
        box.appendChild(h("h3", {}, ["Tilgungsverlauf"]));
        box.appendChild(BN.ui.chart({ type: "line", data: { labels: P.rows.map(function (x) { return mTxt(x.m); }), datasets: [line(P.has ? "mit Sondertilgung" : "Restschuld", "bal", "blue")].concat(P.has ? [line("ohne Sondertilgung", "base", "grey", [5, 4])] : []) },
          options: { scales: { y: { min: 0, ticks: { callback: function (v) { return F().short(v, "EUR"); } } } }, plugins: { tooltip: { callbacks: { label: function (c) { return c.dataset.label + ": " + eur(c.parsed.y); } } } } } }, 240));
      }

      box.appendChild(h("h3", {}, ["Sondertilgungen"]));
      var ex = (it.extras || []).slice().sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
      if (ex.length) box.appendChild(h("div", { class: "lst" }, ex.map(function (x) {
        var inc = x.date.slice(0, 7) <= from;
        return BN.ui.listRow({ color: "blue", title: x.yearly ? "Jedes Jahr am " + x.date.slice(8) + "." + x.date.slice(5, 7) + "." : dTxt(x.date), sub: (x.yearly ? "ab " + x.date.slice(0, 4) + (x.until ? " bis " + mTxt(x.until) : "") : x.date <= todayIso() ? "gezahlt" : "geplant") + (inc ? x.yearly ? " · bis " + mTxt(from) + " in der Restschuld enthalten" : " · in der Restschuld enthalten" : ""), value: eur(+x.amount || 0), onclick: function () { extraForm(it, x); } });
      })));
      else box.appendChild(h("p", { class: "mut sm" }, ["Noch keine eingetragen."]));
      if (P.over) warn(P.over.year + " kommen " + eur(P.over.sum) + " zusammen, erlaubt sind " + eur(+it.extraMax) + " im Jahr. Für den Rest kann die Bank eine Vorfälligkeitsentschädigung verlangen.");
      box.appendChild(h("div", { class: "vm-add" }, [h("button", { class: "btn", onclick: function () { extraForm(it); } }, ["+ Sondertilgung"])]));
      box.appendChild(h("p", { class: "mut sm" }, ["Geplante Sondertilgungen zählen im Nettovermögen ab ihrem Tag. Das Geld zieht Stackwise nicht von deinen Konten ab, den Kontostand passt du selbst an."]));

      if (L.now > 0) comparePart(it, box, pc);
    }
    function comparePart(it, box, pc) {
      if (it.cmpAmount == null) it.cmpAmount = Math.min(10000, Math.floor(V().loan(it, new Date()).now / 2)); if (it.cmpEtf == null) it.cmpEtf = 5;
      var R = BN.ledger.rules(BN.ledger.store.taxRules()), c = BN.kredit.compare(it, it.cmpAmount, it.cmpEtf, BN.etfTax.rate(R), new Date());
      box.appendChild(h("h3", {}, ["Sondertilgen oder anlegen?"]));
      box.appendChild(h("div", { class: "vm-grid" }, [fld(it, "cmpAmount", money("Betrag heute")), fld(it, "cmpEtf", { type: "pct", label: "ETF-Rendite pro Jahr (Annahme)", dec: 1, min: -10, max: 20 })]));
      if (!c) return;
      if (c.full) { box.appendChild(h("p", { class: "sm" }, ["Der Betrag löst den Kredit ganz oder fast ganz ab (Restschuld " + eur(c.now) + "). Dafür gibt es keinen Vergleich."])); return; }
      var row = function (color, title, sub, v) { return h("div", { class: "vm-cmp" }, [h("span", { class: "lst-dot", style: "background:" + BN.ui.col(color) }), h("span", { class: "lst-nm" }, [h("b", {}, [title]), h("small", {}, [sub])]), h("span", { class: "lst-v" }, [eur(v)])]); };
      box.appendChild(h("p", {}, ["Das wird aus " + eur(+it.cmpAmount) + " bis " + mTxt(c.to) + (c.atFix ? ", dem Ende der Zinsbindung:" : ":")]));
      box.appendChild(h("div", { class: "lst" }, [
        row("blue", "Sondertilgung", "sicher: so viel weniger Restschuld", c.repay),
        row("teal", "Aktien-ETF", "Annahme " + pc(+it.cmpEtf, 1) + " im Jahr, nach Steuern", c.etf),
        row("btc", "Bitcoin, unteres Band", "Kursmodell, " + (c.needBtc == null ? "vor Steuern" : "steuerfrei nach einem Jahr"), c.low),
        row("btc", "Bitcoin, Median", "nur wenn der Kurs zum Fair Value zurückkehrt", c.mid)]));
      box.appendChild(h("p", {}, ["Anlegen lohnt sich ab " + pc(c.needEtf, 1) + " im Jahr mit einem ETF" + (c.needBtc == null ? "." : " und ab " + pc(c.needBtc, 1) + " mit Bitcoin.")]));
      if (c.over) box.appendChild(h("p", { class: "vm-warn" }, ["Mit diesem Betrag kommen " + c.over.year + " " + eur(c.over.sum) + " Sondertilgung zusammen, erlaubt sind " + eur(+it.extraMax) + ". Eine Vorfälligkeitsentschädigung ist im Vergleich nicht enthalten."]));
      box.appendChild(h("p", { class: "mut sm" }, ["Nur die Sondertilgung ist sicher, ETF und Bitcoin können auch im Minus enden. Vereinfacht nach deutschem Steuerrecht: Die Steuer auf den ETF fällt beim Verkauf an, ohne Sparerpauschbetrag und Vorabpauschale." + (c.atFix ? "" : " Ohne laufende Zinsbindung reicht der Vergleich höchstens 10 Jahre.") + " Halte vorher eine Reserve zurück, an getilgtes Geld kommst du nicht mehr heran."]));
    }
    function extraForm(it, x) {
      var from = (it.date || thisMonth()).slice(0, 7), del = false, yearly = !!(x && x.yearly), err = h("p", { class: "vm-err", role: "alert" });
      var lab = function (label, inp) { return h("div", { class: "fld" }, [h("label", { for: inp.id }, [label]), inp]); };
      var date = h("input", { type: "date", id: "lx-d", value: x ? x.date : todayIso() }), amt = h("input", { id: "lx-a", inputmode: "decimal", value: x ? (+x.amount).toLocaleString("de-DE", { maximumFractionDigits: 2 }) : "" }), until = h("input", { type: "month", id: "lx-u", value: (x && x.until) || "" });
      var ub = lab("Bis (optional)", until), seg = h("div");
      var drawSeg = function () { ub.style.display = yearly ? "" : "none"; seg.innerHTML = ""; seg.appendChild(BN.ui.input({ id: "lx-y", type: "seg", label: "Wiederholung", options: [{ v: 0, l: "Einmalig" }, { v: 1, l: "Jedes Jahr" }] }, { "lx-y": yearly ? 1 : 0 }, function (k, v) { yearly = !!v; drawSeg(); })); }; drawSeg();
      var delBtn = x ? h("button", { class: "lnk del", onclick: function () { if (!del) { del = true; delBtn.textContent = "Wirklich löschen"; return; } it.extras = it.extras.filter(function (y) { return y !== x; }); dlg.close(); save(); } }, ["Löschen"]) : null;
      var go = function () {
        var a = BN.ui.parseNum(amt.value, "money");
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date.value)) { err.textContent = "Wähle ein Datum."; return; }
        if (!(a > 0)) { err.textContent = "Trag den Betrag ein."; return; }
        if (yearly && until.value && until.value < date.value.slice(0, 7)) { err.textContent = "Das Ende liegt vor dem Beginn."; return; }
        var n = x || { id: uid() }; n.date = date.value; n.amount = a; n.yearly = yearly; n.until = yearly && until.value || null;
        if (!x) it.extras = (it.extras || []).concat([n]);
        dlg.close(); save();
      };
      var dlg = BN.ui.modal("Sondertilgung: " + (it.name || "Kredit"), h("div", {}, [seg, h("div", { class: "vm-grid" }, [lab("Datum", date), lab("Betrag in €", amt), ub]),
        h("p", { class: "mut sm" }, ["Deine Restschuld ist mit dem Stand " + mTxt(from) + " eingetragen. Sondertilgungen bis einschließlich diesem Monat gelten als darin enthalten und ändern den heutigen Stand nicht. Hast du im selben Monat erst nach dem Eintragen getilgt, trag stattdessen die neue Restschuld ein."]), err,
        h("div", { class: "vm-foot" }, [delBtn, h("button", { class: "btn pri", onclick: go }, ["Speichern"])])]));
    }
    // Konto: Zinsen im Jahr, bisher und bei der nächsten Gutschrift
    function interest(it) {
      var z = V().savings(it, new Date()), net = it.tax ? "nach Steuern" : "ohne Steuerabzug"; if (!z.next) return null;
      return BN.ui.kpis([{ label: "Zinsen im Jahr", value: eur(z.year, 2), sub: net }, { label: "Nächste Gutschrift", value: eur(z.next.amount, 2), sub: "am " + dTxt(z.next.date) },
        { label: "Gutgeschrieben", value: eur(z.credited, 2), sub: "seit " + dTxt(V().standDay(it, new Date())) }]);
    }
    var confirmDel = null, openNew = null;
    function row(it, sub) {
      var T = V().TYPES[it.type], v = V().value(it, new Date(), toEur), f = fields(it, v);
      var del = confirmDel === it.id, more = it.type === "kredit" ? h("div", { class: "vm-loan" }) : it.type === "konto" ? interest(it) : null;
      var d = h("details", { class: "lst-row" + (sub ? " lst-sub" : ""), "data-k": "vm:" + it.id }, [
        h("summary", {}, [h("span", { class: "lst-dot", style: "background:" + BN.ui.col(COL[it.type] || "debt") }),
          h("span", { class: "lst-nm" }, [h("b", {}, [it.name || T.label]), h("small", {}, [subline(it, v)])]),
          h("span", { class: "lst-v" + (T.debt ? " neg" : "") }, [(T.debt ? "−" : "") + show(v)])]),
        h("div", { class: "lst-body" }, [h("div", { class: "vm-grid" }, f.g), f.note ? h("p", { class: "lst-note" }, [f.note]) : null, more,
          h("div", { class: "lst-act" }, [
            it.type === "etf" ? h("button", { class: "lnk", onclick: function () { bookings(it); } }, [V().hasTx(it) ? "Buchungen (" + it.txs.length + ")" : "Käufe und Sparplan eintragen"]) : null,
            it.type === "etf" ? h("a", { class: "lnk", href: "#etfsteuer" }, ["Steuer"]) : null,
            it.type === "etf" && it.isin && BN.server && BN.server.on ? h("button", { class: "lnk", onclick: function () { fetchQuote(it); } }, ["Kurs jetzt holen"]) : null,
            del ? h("button", { class: "lnk", onclick: function () { confirmDel = null; draw(); } }, ["Abbrechen"]) : null,
            h("button", { class: "lnk del", onclick: function () {
              if (!del) { confirmDel = it.id; draw(); return; }
              confirmDel = null; D.items = D.items.filter(function (x) { return x !== it; });
              D.items.forEach(function (x) { if (x.linkTo === it.id) x.linkTo = ""; }); save();
            } }, [del ? "Wirklich entfernen" : "Entfernen"])])])]);
      if (more && it.type === "kredit") {   // Diagramm erst zeichnen, wenn es sichtbar ist. Schon offene Posten sofort füllen, sonst ginge beim Neuzeichnen der Fokus verloren
        var fill = function () { if (d.open && !more.firstChild) loanPanel(it, more); };
        fill(); d.addEventListener("toggle", fill);
      }
      if (openNew === it.id) { d.setAttribute("open", ""); setTimeout(function () { var n = document.getElementById("f-" + it.id + "-name"); if (n) { n.focus(); n.select(); } }, 0); }
      return d;
    }
    function postenCard(s, b) {
      var list = h("div", { class: "lst" }), items = D.items;
      var add = function (title, total, neg) { list.appendChild(h("div", { class: "lst-gh" }, [h("span", {}, [title]), h("span", {}, [total == null ? "" : (neg ? "−" : "") + show(total)])])); };
      // Bitcoin
      add("Bitcoin", s.btc);
      var bt = [];
      if (b.src === "manual") bt.push(h("div", {}, [h("label", { for: "f-vm-btc" }, ["Bitcoin-Bestand"]), BN.ui.input({ id: "vm-btc", type: "btc", dec: 8, min: 0, label: "Bitcoin-Bestand" }, { "vm-btc": D.btcManual }, function (k, v) { D.btcManual = v; save(); })]));
      bt.push(h("div", {}, [h("label", { for: "f-vm-target" }, ["Ziel-Anteil am Vermögen (optional)"]), BN.ui.input({ id: "vm-target", type: "pct", dec: 0, min: 0, max: 100, label: "Ziel-Anteil" }, { "vm-target": D.target }, function (k, v) { D.target = v; save(); })]));
      list.appendChild(h("details", { class: "lst-row", "data-k": "vm:btc" }, [
        h("summary", {}, [h("span", { class: "lst-dot", style: "background:" + BN.ui.col("btc") }),
          h("span", { class: "lst-nm" }, [h("b", {}, ["Bitcoin"]), h("small", {}, [F().btc(b.btc, 4) + (b.src === "ledger" ? " aus deinen Bitcoin-Käufen" : " von Hand") + (s.target != null ? " · Ziel " + F().num(s.target * 100, 0) + "\u00a0%" : "")])]),
          h("span", { class: "lst-v" }, [show(s.btc)])]),
        h("div", { class: "lst-body" }, [h("div", { class: "vm-grid" }, bt),
          h("p", { class: "lst-note" }, [b.src === "ledger" ? "Bestand aus „Bitcoin-Käufe“ zum aktuellen Kurs. " : "Noch keine Buchungen in „Bitcoin-Käufe“, trag deinen Bestand hier ein. ", h("a", { href: "#kaeufe" }, ["Bitcoin-Käufe →"])]),
          s.target != null ? h("div", { class: "lst-act" }, [h("button", { class: "lnk", onclick: function () { D.target = null; save(); } }, ["Ziel entfernen"])]) : null])]));
      var of = function (t) { return items.filter(function (x) { return x.type === t; }); }, val = function (x) { return V().value(x, new Date(), toEur); };
      var tot = function (arr) { return arr.reduce(function (a, x) { return a + val(x); }, 0); };
      [["konto", "Konten und Bargeld"], ["etf", "Depots"]].forEach(function (g) { var a = of(g[0]); if (!a.length) return;
        var p = V().splitSold(a, new Date(), toEur);
        add(g[1], tot(a)); p.held.forEach(function (x) { list.appendChild(row(x)); });
        if (p.sold.length) list.appendChild(BN.ui.listArchive("vm:sold", "Verkaufte ETFs", p.sold.length + " im Archiv", p.sold.map(function (x) { return row(x); })));
      });
      var props = of("immobilie"), linked = {};
      if (props.length) {
        add("Immobilien", tot(props));
        props.forEach(function (p) {
          list.appendChild(row(p));
          var ls = items.filter(function (x) { return x.type === "kredit" && x.linkTo === p.id; });
          ls.forEach(function (l) { linked[l.id] = 1; list.appendChild(row(l, true)); });
          if (ls.length) list.appendChild(h("div", { class: "lst-eq" }, [h("span", {}, ["Eigenkapital in " + (p.name || "der Immobilie")]), h("span", {}, [show(val(p) - tot(ls))])]));
        });
      }
      var so = of("sonstiges"); if (so.length) { add("Sonstiges", tot(so)); so.forEach(function (x) { list.appendChild(row(x)); }); }
      var kr = items.filter(function (x) { return x.type === "kredit" && !linked[x.id]; }); if (kr.length) { add("Kredite", tot(kr), true); kr.forEach(function (x) { list.appendChild(row(x)); }); }
      list.appendChild(h("div", { class: "lst-total" }, [h("span", {}, ["Nettovermögen"]), h("span", {}, [show(s.net)])]));
      openNew = null;
      return h("section", { class: "card" }, [h("h2", {}, ["Deine Posten"]),
        h("p", { class: "mut sm" }, ["Tippe auf einen Posten, um ihn zu bearbeiten. Alle Beträge in Euro."]),
        list,
        h("div", { class: "vm-add" }, Object.keys(V().TYPES).map(function (k) {
          return h("button", { class: "btn", onclick: function () {
            var n = k === "immobilie" ? { id: uid(), type: k, name: "", growth: 0 } : { id: uid(), type: k, name: "", date: thisMonth(), value: 0 };
            if (k === "kredit") { var p = of("immobilie"); if (p.length === 1) n.linkTo = p[0].id; }
            D.items.push(n); openNew = n.id; save();
          } }, ["+ " + V().TYPES[k].label]);
        })),
        h("p", { class: "mut sm" }, ["Kredite rechnet Stackwise ab dem eingetragenen Stand mit Zins und Monatsrate fort, das Nettovermögen zeigt also von selbst die sinkende Restschuld. " + (BN.server && BN.server.on ? "Nettovermögen und Bitcoin-Anteil gibt es auch als Sensoren in Home Assistant." : "")])]);
    }

    function priceOpts(s, b) { return { btcNow: s.btc, txs: b.src === "ledger" ? BN.ledger.store.ownTxs() : [], btcManual: D.btcManual, fx: toEur, price: btcPrice }; }

    /* Rendite je Anlagegruppe, Kennzahlen wie bei Finanzfluss */
    function returnsCard(s, b) {
      var R = BN.rendite, T = new Date(), g = R.groups(D, priceOpts(s, b), retRange, T);
      var card = h("section", { class: "card" }, [h("h2", {}, ["Rendite je Anlagegruppe"])]);
      if (!g.rows.length) {
        card.appendChild(h("p", { class: "mut sm" }, ["Die Rendite erscheint, sobald Käufe in „Bitcoin-Käufe“ stehen, ein ETF Buchungen oder eine Immobilie Kaufpreis und Kaufdatum hat."]));
        return card;
      }
      card.appendChild(BN.ui.input({ id: "vm-ret", type: "seg", label: "Zeitraum", options: [{ v: "ytd", l: "Lfd. Jahr" }, { v: 1, l: "1 J" }, { v: 3, l: "3 J" }, { v: 5, l: "5 J" }, { v: 0, l: "Gesamt" }] }, { "vm-ret": retRange }, function (id, v) { retRange = v; draw(); }));
      var pct = function (v) { return v == null || !isFinite(v) ? "–" : (v > 0 ? "+" : v < 0 ? "−" : "") + F().num(Math.abs(v) * 100, Math.abs(v) >= 10 ? 0 : 1) + "\u00a0%"; };
      var tone = function (v) { return v == null || !isFinite(v) || Math.abs(v) < 0.0005 ? "" : v > 0 ? "up" : "dn"; };
      var from = R.since(retRange, T), short = false;
      var line = function (name, color, r, cls) {
        var head = h("td", {}, [color ? h("span", { class: "lst-dot", style: "background:" + BN.ui.col(color) }) : null, name, r && (!from || r.start > from) ? h("small", {}, ["seit " + dTxt(r.start) + (r.value < 0.01 ? ", bis " + dTxt(r.end) : "")]) : null]);
        if (!r) return h("tr", { class: cls || "" }, [head].concat(["Wert", "Gewinn", "TWROR", "IZF", "Inflation", "Realrendite"].map(function (l) { return h("td", { "data-l": l }, ["–"]); })));
        if (r.short) short = true;
        var per = r.short ? "im Zeitraum" : "pro Jahr", cell = function (l, txt, c, sub) { return h("td", { "data-l": l, class: c || "" }, [txt, sub ? h("small", {}, [sub]) : null]); };
        return h("tr", { class: cls || "" }, [head, cell("Wert", show(r.value)), cell("Gewinn", (r.gain > 0 ? "+" : "") + show(r.gain), tone(r.gain)), cell("TWROR", pct(r.twror), tone(r.twror), "im Zeitraum"),
          cell("IZF", pct(r.izf), tone(r.izf), per), cell("Inflation", pct(r.inflation).replace("+", ""), "", per), cell("Realrendite", pct(r.real), tone(r.real), per)]);
      };
      var names = { btc: "Bitcoin", etf: "ETFs", immobilie: "Immobilien" };
      card.appendChild(h("div", { class: "scroll vm-ret" }, [h("table", { class: "data" }, [
        h("thead", {}, [h("tr", {}, ["Anlagegruppe", "Wert", "Gewinn", "TWROR", "IZF", "Inflation", "Realrendite"].map(function (l) { return h("th", { scope: "col" }, [l]); }))]),
        h("tbody", {}, g.rows.map(function (x) { return line(names[x.k], COL[x.k], x.r); }).concat(g.rows.length > 1 && g.rows[0].k === "btc" && g.rows[1].k === "etf" ? [line("Bitcoin und ETFs", null, g.all, "sum")] : []))])]));
      card.appendChild(h("p", { class: "mut sm" }, BN.ui.terms("TWROR zeigt, wie sich die Anlagen selbst entwickelt haben. IZF berücksichtigt, wann du wie viel eingezahlt hast. Realrendite ist IZF minus Inflation. Der Gewinn enthält Verkäufe und Ausschüttungen, vor Steuern.", [
        { w: ["TWROR"], t: "TWROR", d: "Zeitgewichtete Rendite über den ganzen Zeitraum, nicht pro Jahr. Ein- und Auszahlungen verändern sie nicht, deshalb eignet sie sich für den Vergleich mit einem Index." },
        { w: ["IZF"], t: "Interner Zinsfuß", d: "Der jährliche Zins, mit dem deine Käufe, Verkäufe und Ausschüttungen auf den heutigen Wert kommen. Große Käufe kurz vor einem Kursrückgang drücken ihn." },
        { w: ["Inflation"], t: "Inflation", d: "Verbraucherpreisindex des Statistischen Bundesamts, für denselben Zeitraum wie die Rendite. Veröffentlicht bis " + mTxt(R.cpiMonth()) + ", spätere Monate sind mit der Teuerung der zwölf Monate davor fortgeschrieben." }])));
      var n = [];
      if (short) n.push("Bei weniger als einem Jahr gelten IZF, Inflation und Realrendite für den Zeitraum und sind nicht aufs Jahr hochgerechnet.");
      if (g.est) n.push("Für ETFs ohne frühere Kurse zählen die Kurse eines anderen ETF auf denselben Index oder die Preise deiner Käufe, das ist geschätzt. Der Gewinn und der IZF über „Gesamt“ sind davon nicht betroffen, kürzere Zeiträume und die TWROR schon.");
      if (g.noCost) n.push("ETF-Bestand ohne Buchung zählt erst ab der ersten Buchung, weil sein Kaufpreis fehlt.");
      if (g.rows.some(function (x) { return x.k === "btc"; }) && !BTCEUR.p && (BTCEUR.failed || !BN.server || !BN.server.on)) n.push("Frühere Bitcoin-Kurse sind mit dem heutigen Wechselkurs in Euro umgerechnet.");
      if (g.rows.some(function (x) { return x.k === "immobilie"; })) n.push("Bei Immobilien zählt nur dein geschätzter Objektwert, ohne Miete, Kredit und Nebenkosten.");
      var miss = g.out.map(function (x) { return x.name || V().TYPES[x.type].label; }); if (b.src === "manual" && b.btc > 0) miss.unshift("Bitcoin");
      if (miss.length) n.push("Nicht enthalten, weil Käufe oder Kaufdatum fehlen: " + miss.join(", ") + ".");
      if (n.length) card.appendChild(h("p", { class: "mut sm" }, [n.join(" ")]));
      return card;
    }

    /* Ausblick: Angaben am Datenstand (D.outlook), gerechnet in prognose.js. rows = null, wenn er aus ist */
    function outlook(s, b) {
      var P = BN.prognose, o = Object.assign({}, P.DEFAULTS, D.outlook), T = new Date(), n = o.years * 12;
      if (!(n > 0) || !(s.gross > 0 || s.debt > 0)) return { o: o, rows: null };
      o.btcReturn = ownReturn(); if (BN.shared.etfReturn() != null) o.etfReturn = BN.shared.etfReturn(); o.inflation = BN.shared.inflation((D.outlook || {}).inflation);
      var all = P.run(D, { btcReturn: o.btcReturn, btc: b.btc, months: o.goal > 0 ? P.MAX : n, etfReturn: o.etfReturn, etfTax: BN.shared.etfTax(), hold: BN.shared.hold(), btcSave: o.btcSave, fx: toEur, plan: BN.anlageplan.data() }, T);
      if (o.real) all = P.real(all, o.inflation, T);
      return { o: o, rows: all.slice(0, n + 1), reach: o.goal > 0 ? P.reach(all, o.goal) : null, until: all[all.length - 1].month, span: b.btc > 0 || o.btcSave > 0 };
    }
    function setOutlook(k, v) { if (k === "etfReturn" && BN.shared.on()) BN.shared.set({ etfReturn: v }); D.outlook = Object.assign({}, D.outlook); D.outlook[k] = v; save(); }
    // Inflation: die gemeinsame aus „Meine Daten“, eine Änderung gilt für alle Rechner
    function setInflation(v) {
      D.outlook = Object.assign({}, D.outlook); if (BN.shared.on()) { BN.shared.set({ inflation: +v }); delete D.outlook.inflation; } else D.outlook.inflation = v; save();
    }
    // Eigene Bitcoin-Rendite: dieselbe wie in den Rechnern, solange dort gemeinsame Annahmen gelten
    function ownReturn() {
      var g = BN.shared.on() ? BN.shared.values().ownReturn : null, x = g != null ? g : (D.outlook || {}).btcReturn;
      return x != null ? +x : BN.model.OWN_DEFAULT;
    }
    function setOwnReturn(v) {
      if (BN.shared.on()) BN.shared.set({ ownReturn: v });
      setOutlook("btcReturn", v);
    }
    // Rendite je Annahme, passend zu den Beträgen: in heutiger Kaufkraft nach Abzug der Inflation
    function rate(X, c) { return BN.prognose.yearly(X.rows, c, new Date(), X.o.real ? X.o.inflation : 0); }
    function rateTxt(X, c) { return BN.ui.perYear(rate(X, c), c === "own" || c === "flat"); }
    var CASE = { flat: "Kurs wie heute", own: "Eigene Rendite", low: "Unteres Band", mid: "Median" };
    function outlookPart(X, b) {
      var P = BN.prognose, o = X.o, rows = X.rows, z = rows[rows.length - 1], cs = X.span ? P.CASES : ["flat"], T = new Date(), pc = function (v) { return F().num(v, 0) + "\u00a0%"; };
      var box = h("div", { class: "vm-out" }, [h("h3", {}, ["Ausblick bis " + mTxt(z.month)])]), g = [], nw = o.real ? " Nettovermögen in heutiger Kaufkraft." : " Nettovermögen.";
      var inp = function (k, def) { var v = {}; v["vm-o-" + k] = o[k] || (def.type === "pct" ? 0 : null); return h("div", {}, [h("label", { for: "f-vm-o-" + k }, [def.label]), BN.ui.input(Object.assign({ id: "vm-o-" + k }, def), v, function (id, x) { setOutlook(k, x); })]); };
      box.appendChild(h("p", {}, [X.span ? "Bleibt der Bitcoin-Kurs wie heute, hast du dann " + show(z.net.flat) + nw + " Folgt er dem unteren Band des Kursmodells, sind es " + show(z.net.low) + "." : "Mit deinen Angaben hast du dann " + show(z.net.flat) + nw]));
      g.push(inp("goal", money(o.real ? "Dein Ziel in heutiger Kaufkraft" : "Dein Ziel beim Nettovermögen")));
      var etf = D.items.some(function (x) { return x.type === "etf"; }); if (etf) g.push(inp("etfReturn", { type: "pct", label: "ETF-Rendite pro Jahr (Annahme)", dec: 1, min: -10, max: 20 }));
      var sv = inp("btcSave", money("Bitcoin-Sparrate im Monat")), avg = b.src === "ledger" ? Math.round(P.avgBuy(BN.ledger.store.ownTxs(), T)) : 0;
      if (avg > 0) sv.appendChild(Math.round(o.btcSave) === avg ? h("small", { class: "mine on" }, ["✓ Schnitt deiner Käufe aus 12 Monaten"]) : h("button", { type: "button", class: "mine", onclick: function () { setOutlook("btcSave", avg); } }, ["Schnitt aus 12 Monaten übernehmen: " + eur(avg)]));
      g.push(sv);
      if (X.span) g.push(h("div", {}, [h("label", { for: "f-vm-o-btcReturn" }, ["Eigene Bitcoin-Rendite pro Jahr (Annahme" + (o.real ? ", vor Inflation" : "") + ")"]),
        BN.ui.input({ id: "vm-o-btcReturn", type: "pct", label: "Eigene Bitcoin-Rendite pro Jahr", dec: 1, min: -50, max: 100 }, { "vm-o-btcReturn": o.btcReturn }, function (id, v) { setOwnReturn(v); })]));
      var gi = BN.shared.inflation(), ib = h("div", {}, [h("label", { for: "f-vm-o-inflation" }, ["Inflation pro Jahr (Annahme)"]),
        BN.ui.input({ id: "vm-o-inflation", type: "pct", label: "Inflation pro Jahr", dec: 1, min: 0, max: 20 }, { "vm-o-inflation": o.inflation }, function (id, v) { setInflation(v); })]);
      if (BN.shared.on() && o.inflation !== gi) ib.appendChild(h("button", { type: "button", class: "mine", onclick: function () { setInflation(gi); } }, ["Wert aus „Meine Daten“ übernehmen: " + F().num(gi, 1) + "\u00a0%"]));
      g.push(ib); box.appendChild(h("div", { class: "vm-grid" }, g));
      box.appendChild(h("p", {}, [BN.ui.input({ id: "vm-o-real", type: "check", label: "Beträge in heutiger Kaufkraft zeigen" }, { "vm-o-real": o.real }, function (id, v) { setOutlook("real", v); })]));

      if (X.reach) box.appendChild(BN.ui.kpis(cs.map(function (c) {
        var m = X.reach[c], done = m === rows[0].month;
        return { label: X.span ? "Ziel erreicht: " + CASE[c] : "Ziel erreicht", value: done ? "schon heute" : m ? m.slice(0, 4) : "nicht bis " + X.until.slice(0, 4), sub: done ? null : m ? "im " + BN.calc.dca.MONTHS[+m.slice(5, 7) - 1] : "mit diesen Angaben" };
      })));

      var line = function (name, f, sub, cls) { return h("tr", { class: cls || "" }, [h("td", {}, [].concat(name))].concat(cs.map(function (c) { return h("td", {}, [f(c), sub ? h("small", {}, [sub(c)]) : null]); }))); };
      var sh = function (v) { var c = BN.state.cur; return F().short(v * BN.model.fx(c) / BN.model.fx("EUR"), c); }, body = [];
      if (X.span) {
        body.push(line(["Bitcoin-Kurs", h("small", {}, [o.real ? "Kurs vor, Prozent im Jahr nach Inflation" : "Prozent im Jahr"])], function (c) { return sh(z.price[c]); }, function (c) { return c === "flat" && !o.real ? "gleich" : rateTxt(X, c).replace(" im Jahr", ""); }));
        body.push(line("Bitcoin", function (c) { return sh(z.btc[c]); }));
      }
      ["etf", "konto", "immobilie", "sonstiges", "kredit"].forEach(function (k) { if (D.items.some(function (x) { return x.type === k; })) body.push(line({ etf: "ETFs", konto: "Konten" }[k] || V().TYPES[k].plural, function () { return sh(k === "kredit" && z.by[k] > 0.5 ? -z.by[k] : z.by[k]); })); });
      body.push(line("Nettovermögen", function (c) { return sh(z.net[c]); }, null, "sum"));
      box.appendChild(h("div", { class: "scroll" }, [h("table", { class: "data" }, [h("thead", {}, [h("tr", {}, [h("th", { scope: "col" }, ["Ende " + mTxt(z.month)])].concat(cs.map(function (c) { return h("th", { scope: "col" }, [X.span ? CASE[c] : "Wert"]); })))]), h("tbody", {}, body)])]));

      if (X.span) box.appendChild(h("p", { class: "vm-warn" }, [rate(X, "low") < 1 ? "Der Median ist ein sehr optimistisches Kursmodell. Bitcoin kann auch unter das untere Band fallen." : "Die Kursmodelle sind sehr optimistisch: Schon das untere Band heißt, dass Bitcoin bis dahin im Schnitt um " + pc(rate(X, "low")) + " im Jahr steigt, der Median um " + pc(rate(X, "mid")) + (o.real ? ", jeweils nach Inflation" : "") + ". Plane eher mit dem gleichbleibenden Kurs oder einer niedrigen eigenen Rendite. Bitcoin kann auch fallen."]));
      var plans = V().forCalc(D, T, toEur).etfSave, n = [];
      var AP = BN.anlageplan, AD = AP.data(), pots = AD.pots.filter(function (p) { return AP.item(p, D.items) && AP.first(p); }), ret = D.items.filter(function (x) { return x.type === "etf" && x.ret != null; });
      if (pots.length) n.push("Für " + pots.map(function (p) { return p.name || "einen Topf"; }).join(", ") + " gelten die Beträge aus „Mein Plan“" + (pots.some(function (p) { return +p.goal > 0; }) ? ", höchstens bis zum Ziel" : "") + "." + (pots.some(function (p) { return AP.loan(p, D.items); }) ? " Sondertilgungen gehen vom Topf dafür ab. Reicht er nicht, kommt der Rest von außerhalb." : ""));
      if (ret.length) n.push("Eine eigene Rendite hast du eingetragen für: " + ret.map(function (x) { return (x.name || "ETF") + " " + F().num(+x.ret, 1) + "\u00a0%"; }).join(", ") + ".");
      n.push((plans && !pots.length ? "ETF-Sparpläne laufen mit zurzeit " + eur(plans) + " im Monat weiter, bis zu ihrem Ende. " : "") + "Zinsen, Raten, Sondertilgungen und die Wertänderung deiner Immobilien kommen aus deinen Posten.");
      if (etf && BN.shared.etfTax() > 0) n.push("Bei ETFs sind " + BN.shared.show("etfTax", BN.shared.etfTax()) + " Steuer auf Gewinne ab heute abgezogen, so als würdest du dann verkaufen. Den Satz änderst du unter „Meine Daten“.");
      if (o.btcSave > 0 && !BN.shared.hold()) n.push("Bitcoin sind ohne Haltefrist gerechnet: Auf Gewinne aus Käufen ab 2027 gehen " + F().num(BN.model.HOLD.rate, 3) + "\u00a0% Steuer ab.");
      n.push("Nicht enthalten sind anderes Sparen" + (D.items.some(function (x) { return x.type === "immobilie" && +x.rent > 0; }) ? ", Mieteinnahmen" : "") + (etf && BN.shared.etfTax() > 0 ? " und Steuern auf andere Verkäufe" : " und Steuern beim Verkauf") + ". Fällt eine Kreditrate weg, zählt das frei werdende Geld nicht als gespart.");
      var inf = F().num(o.inflation, 1) + "\u00a0% Inflation im Jahr";
      n.push(o.real ? "Heutige Kaufkraft heißt: Alle Beträge im Ausblick sind um " + inf + " gekürzt, und auch dein Ziel gilt in heutigem Geld. Sparraten und Kreditraten bleiben im Betrag gleich und steigen nicht mit der Inflation." :
        "Die Inflation ist nicht abgezogen: Bei " + inf + " sind " + show(100000) + " dann noch so viel wert wie heute " + show(100000 / Math.pow(1 + o.inflation / 100, o.years)) + ".");
      box.appendChild(h("p", { class: "mut sm" }, [n.join(" ")]));
      return box;
    }

    /* Verlauf: gespeicherte Monate durchgezogen, zurückgerechnete gestrichelt, dahinter auf Wunsch der Ausblick */
    function historyCard(s, b) {
      var cur = BN.state.cur, k = BN.model.fx(cur) / BN.model.fx("EUR");
      var all = V().series(D, priceOpts(s, b), new Date()), X = outlook(s, b), fut = X.rows;
      var card = h("section", { class: "card" }, [h("h2", {}, ["Verlauf"])]), segs = h("div", { class: "vm-segs" });
      var seg = function (label, id, opts, on, fn) { segs.appendChild(h("div", {}, [h("small", {}, [label]), BN.ui.input({ id: id, type: "seg", label: label, options: opts.map(function (r) { return { v: r[0], l: r[1], s: r[2] }; }) }, (function () { var o = {}; o[id] = on; return o; })(), function (x, v) { fn(v); })])); };
      var few = all.length < 2;
      if (few) card.appendChild(h("p", { class: "mut sm" }, ["Hier entsteht dein Verlauf, Monat für Monat. Rückwirkend rechnet Stackwise ihn aus, sobald Buchungen in „Bitcoin-Käufe“ stehen, ein ETF Buchungen oder eine Immobilie ein Kaufdatum hat."]));
      var opts = [[12, "1 Jahr"], [36, "3 Jahre"], [60, "5 Jahre"]].filter(function (r) { return all.length > r[0] + 1; });
      if (opts.length) {
        opts.push([0, "Alles"]);
        var on = opts.some(function (r) { return r[0] === range; }) ? range : 0;
        seg("Rückblick", "vm-range", opts, on, function (v) { range = v; draw(); });
        if (on) all = all.slice(-on - 1);
      }
      if (s.gross > 0 || s.debt > 0) seg("Ausblick", "vm-years", [[0, "Aus"], [5, "5 Jahre"], [10, "10 Jahre"], [20, "20 Jahre"]], X.o.years, function (v) { setOutlook("years", v); });
      if (fut && X.span) seg("Bitcoin-Kurs im Ausblick", "vm-case", BN.prognose.CASES.map(function (c) { return [c, CASE[c], rateTxt(X, c)]; }).concat([["all", "Vergleich", "alle vier"]]), view, function (v) { view = v; draw(); });
      if (segs.firstChild) card.appendChild(segs);
      if (few && !fut) return card;
      var h0 = all.length, next = fut ? fut.slice(1) : [], cmp = !!fut && X.span && view === "all", kind = X.span && !cmp ? view : "flat";
      var est = all.some(function (p) { return !p.saved; }), dots = all.map(function (p, i) { return p.saved && !(all[i - 1] && all[i - 1].saved) && !(all[i + 1] && all[i + 1].saved) ? 4 : 0; });   // einzelner Stand ohne Nachbarn wäre sonst unsichtbar
      // Farbe = was die Linie zeigt, Strichart = woher der Wert kommt. Jede Linie läuft hinter „heute“ in derselben Farbe gepunktet weiter
      var line = function (label, key, color, w, f) {
        return { label: label, data: all.map(function (p) { return p[key] * k; }).concat(next.map(function (r) { return cmp ? null : f(r) * k; })), borderColor: BN.ui.col(color), backgroundColor: BN.ui.col(color), borderWidth: w, pointRadius: dots.concat(next.map(function () { return 0; })), pointHoverRadius: 5,
          segment: { borderDash: function (c) { return c.p1DataIndex >= h0 ? [2, 3] : all[c.p0DataIndex].saved && all[c.p1DataIndex].saved ? undefined : [5, 4]; } } };
      };
      var sets = [line("Nettovermögen", "net", "blue", 2.5, function (r) { return r.net[kind]; })], marks = [];
      if (cmp) {   // eine Größe, vier Annahmen: je Annahme eine Farbe, der Name steht am Ende der Linie
        var lead = all.slice(1).map(function () { return null; });
        BN.prognose.CASES.forEach(function (c) {
          var co = BN.ui.col({ flat: "teal", own: "violet", low: "#e8590c", mid: "grey" }[c]);
          sets.push({ label: CASE[c], data: lead.concat(fut.map(function (r) { return r.net[c] * k; })), borderColor: co, backgroundColor: co, borderWidth: 2, borderDash: [2, 3], pointRadius: 0, pointHoverRadius: 5, ahead: true });
        });
      } else {
        if (b.btc > 0 || X.span || all.some(function (p) { return p.btc > 0; })) sets.push(line("davon Bitcoin", "btc", "btc", 2, function (r) { return r.btc[kind]; }));
        if (all.some(function (p) { return p.etf > 0; }) || (fut && fut[fut.length - 1].by.etf > 0)) sets.push(line("davon ETFs", "etf", "teal", 2, function (r) { return r.by.etf || 0; }));
      }
      if (fut) {
        if (X.o.goal > 0) sets.push({ label: "Ziel", data: all.concat(next).map(function () { return X.o.goal * k; }), borderColor: BN.ui.col("good"), backgroundColor: BN.ui.col("good"), borderWidth: 1.5, pointRadius: 0, pointHoverRadius: 0 });
        marks.push({ id: "heute", afterDatasetsDraw: function (ch) {
          var c = ch.ctx, a = ch.chartArea, x = ch.scales.x.getPixelForValue(h0 - 1); c.save(); c.strokeStyle = c.fillStyle = BN.ui.css("--mut"); c.lineWidth = 1; c.beginPath(); c.moveTo(x, a.top); c.lineTo(x, a.bottom); c.stroke();
          c.font = "12px Inter, system-ui, sans-serif"; c.textBaseline = "top"; c.fillText("heute", x + 5, a.top + 2);
          // Namen über den Linienenden, ohne Überlappung. Am Handy lägen sie auf den Nachbarlinien, dort reicht die Legende
          if (a.right - a.left < 420) { c.restore(); return; }
          c.font = "600 12px Inter, system-ui, sans-serif"; c.fillStyle = BN.ui.css("--ink"); c.textAlign = "right"; c.textBaseline = "bottom"; c.strokeStyle = BN.ui.css("--card"); c.lineWidth = 4; c.lineJoin = "round";
          var ends = []; sets.forEach(function (d, i) { if (d.ahead && ch.isDatasetVisible(i)) { var q = ch.getDatasetMeta(i).data[d.data.length - 1]; if (q) ends.push({ t: d.label, y: q.y }); } });
          ends.sort(function (p, q) { return q.y - p.y; }); var low = Infinity;
          ends.forEach(function (e) { var y = Math.max(a.top + 14, Math.min(e.y - 6, low - 16)); low = y; c.strokeText(e.t, a.right - 4, y); c.fillText(e.t, a.right - 4, y); });
          c.restore(); } });
      }
      card.appendChild(BN.ui.chart({ type: "line", plugins: marks, data: { labels: all.concat(next).map(function (p) { return mTxt(p.month); }), datasets: sets },
        options: { scales: { y: { ticks: { callback: function (v) { return F().short(v, cur); } } } }, plugins: { tooltip: { filter: function (c) { return c.dataIndex !== h0 - 1 || !c.dataset.ahead; }, callbacks: {
          title: function (t) { var i = t.length ? t[0].dataIndex : -1; return i < 0 ? "" : t[0].label + (i >= h0 ? " (Ausblick" + (X.span && !cmp ? ", " + CASE[kind] : "") + ")" : all[i].saved ? "" : " (zurückgerechnet)"); },
          label: function (c) { return c.dataset.label + ": " + F().money(c.parsed.y, cur); } } } } } }, fut ? 340 : 300));
      if (fut && X.span) card.appendChild(h("p", { class: "mut sm" }, ["Gepunktet ist der Ausblick" + (X.o.real ? " in heutiger Kaufkraft" : "") + ", " + (cmp ? "hier das Nettovermögen bei allen vier Annahmen zum Bitcoin-Kurs." : { flat: "wenn der Bitcoin-Kurs bleibt wie heute.", own: "wenn Bitcoin jedes Jahr um " + F().num(X.o.btcReturn, X.o.btcReturn % 1 ? 1 : 0) + "\u00a0% steigt.", low: "wenn Bitcoin dem unteren Band des Kursmodells folgt.", mid: "wenn Bitcoin dem Median des Kursmodells folgt." }[kind]) + (kind === "mid" || cmp ? " Der Median ist sehr optimistisch." : "") + " Die Prozente oben sind die angenommene Rendite von Bitcoin: So stark ändert sich der Kurs im Schnitt pro Jahr bis " + mTxt(fut[fut.length - 1].month) + (X.o.real ? ", nach Abzug von " + F().num(X.o.inflation, 1) + "\u00a0% Inflation." : ", ohne Abzug der Inflation.")]));
      if (est) {
        var has = function (f) { return D.items.some(f); }, fix = [];
        if (has(function (x) { return x.type === "konto"; })) fix.push("Konten");
        var txd = D.items.filter(function (x) { return V().hasTx(x); });
        if (has(function (x) { return x.type === "etf" && !V().hasTx(x); })) fix.push(txd.length ? "Depots ohne Buchungen" : "Depots");
        if (has(function (x) { return x.type === "sonstiges"; })) fix.push("Sonstiges");
        if (has(function (x) { return x.type === "kredit" && !has(function (p) { return p.type === "immobilie" && p.id === x.linkTo; }); })) fix.push("Kredite ohne Immobilie");
        if (b.src === "manual" && b.btc > 0) fix.push("dein Bitcoin-Bestand");
        var calc = [b.src === "ledger" ? "Bitcoin aus deinen Käufen und dem damaligen Kurs" : null, has(function (x) { return x.type === "immobilie"; }) ? "Immobilien aus Kaufdatum, Wertänderung und Tilgung" : null,
          txd.length ? "Depots aus deren Buchungen und " + (txd.every(function (x) { return x.hist && Object.keys(x.hist.p || {}).length; }) ? txd.some(function (x) { return x.hist.ref || x.hist.early; }) ? "teils geschätzten Kursen" : "damaligem Kurs" : "damaligem Kurs oder, wo er fehlt, den Preisen deiner Käufe") : null].filter(Boolean);
        card.appendChild(h("p", { class: "mut sm" }, ["Gestrichelt ist zurückgerechnet" + (calc.length ? ": " + calc.join(", ") : "") + "." +
          (fix.length ? " Für " + fix.join(", ").replace(/, ([^,]*)$/, " und $1") + " gibt es keine früheren Werte, sie zählen dort mit dem ältesten bekannten Stand." : "") +
          " Ab jetzt merkt sich Stackwise jeden Monat" + (BN.server && BN.server.on ? ", auch ohne dass du die App öffnest." : ", in dem du diese Seite öffnest.")]));
      }
      if (fut) card.appendChild(outlookPart(X, b));
      return card;
    }

    function draw() {
      BN.ui.clearCharts();
      var s = sum(), b = btcInfo(D), cur = BN.state.cur;
      if (V().remember(D, s, new Date())) BN.store.set("vermoegen", D);
      el.innerHTML = "";
      el.appendChild(h("header", { class: "phead" }, [h("div", { class: "crumb" }, ["Mein Vermögen / Gesamtvermögen"]), h("h1", {}, ["Gesamtvermögen"]),
        h("p", { class: "lead" }, ["Bitcoin, Konten, Depot, Immobilie und Kredite zusammen: Was gehört dir unterm Strich, und wie groß ist der Bitcoin-Anteil?"])]));
      var tgt = s.target, off = s.offTarget, dev = tgt != null ? s.share - tgt : null;
      el.appendChild(h("section", { class: "result" }, [
        h("div", { class: "hero t-" + (s.net >= 0 ? "neutral" : "bad") }, [h("div", { class: "hv" }, [show(s.net)]), h("div", { class: "hl" }, ["Nettovermögen"]),
          h("p", {}, ["Bitcoin macht " + F().num(s.share * 100, 1) + " % deines Vermögens aus" + (tgt != null ? " (Ziel " + F().num(tgt * 100, 0) + " %)." : ".") +
            (dev != null && Math.abs(dev) >= 0.05 ? " Das sind " + F().num(Math.abs(dev) * 100, 1) + " Prozentpunkte " + (dev > 0 ? "über" : "unter") + " deinem Ziel, gleich " + show(Math.abs(off)) + " in Bitcoin." : dev != null ? " Das liegt nah an deinem Ziel." : "")])]),
        BN.ui.kpis([
          { label: "Bitcoin", value: show(s.btc), sub: F().btc(b.btc, 4) + (b.src === "ledger" ? " aus deinen Bitcoin-Käufen" : " (von Hand)") },
          { label: "Übriges Vermögen", value: show(s.assets) },
          { label: "Schulden", value: s.debt ? "−" + show(s.debt) : show(0), tone: s.debt ? "warn" : null },
          { label: "Bitcoin-Anteil", value: F().num(s.share * 100, 1) + "\u00a0%", sub: tgt != null ? "Ziel " + F().num(tgt * 100, 0) + "\u00a0%" : "kein Ziel gesetzt" }
        ])]));

      el.appendChild(postenCard(s, b));

      el.appendChild(historyCard(s, b));

      el.appendChild(returnsCard(s, b));
      if (b.btc > 0 || b.src === "ledger") loadBtc(function () { if (el.isConnected) draw(); });

      // Aufteilung
      var parts = [{ k: "btc", l: "Bitcoin", v: s.btc }].concat(["konto", "etf", "immobilie", "sonstiges"].map(function (k) { return { k: k, l: V().TYPES[k].plural, v: s.by[k] || 0 }; })).filter(function (p) { return p.v > 0; });
      if (parts.length) el.appendChild(h("section", { class: "card" }, [h("div", { class: "two" }, [h("div", {}, [h("h3", {}, ["Aufteilung"]), BN.ui.chart({ type: "doughnut", data: { labels: parts.map(function (p) { return p.l; }), datasets: [{ data: parts.map(function (p) { return p.v * BN.model.fx(cur) / BN.model.fx("EUR"); }), backgroundColor: parts.map(function (p) { return BN.ui.col(COL[p.k]); }), borderWidth: 0 }] },
        options: { scales: { x: { display: false }, y: { display: false } }, plugins: { tooltip: { callbacks: { label: function (c) { return c.label + ": " + F().money(c.parsed, cur) + " (" + F().num(c.parsed / (s.gross * BN.model.fx(cur) / BN.model.fx("EUR")) * 100, 1) + " %)"; } } } } } }, 260)])])]));

      el.appendChild(h("p", { class: "disc" }, ["Deine eigene Aufstellung, keine Bewertung durch Dritte. Keine Anlageberatung."]));

      // ETF-Kurse einmal am Tag automatisch holen
      var today = new Date().toISOString().slice(0, 10);
      D.items.forEach(function (it) { if (it.type === "etf" && it.isin && it.lastDate !== today && !fetched[it.id]) fetchQuote(it, true); if (it.type === "etf") refreshEtf(it); });
    }
    BN.onChange(function () { if (el.isConnected) draw(); });
    draw();
  }

  BN.page("vermoegen", { title: "Gesamtvermögen", group: "Mein Vermögen", render: render });
})(typeof window !== "undefined" ? window : globalThis);
