/* App-Gerüst: Seitenregister, Navigation, Routing, Startseite, Meine Daten */
(function (root) {
  var BN = root.BN = root.BN || {};
  var pages = {};
  BN.page = function (id, def) { pages[id] = def; };
  BN.pages = pages;

  /* Menü: je Gruppe die Seiten der Reihe nach. Verwandte Seiten teilen sich einen Eintrag { title, tabs } und haben oben einen Umschalter.
     Was hier fehlt, steht unter „Alle Seiten“. */
  var MENU = {
    "Mein Vermögen": ["vermoegen", "anlageplan", "kaeufe", "plancheck", { title: "Steuern", tabs: [["steuer", "Bitcoin"], ["etfsteuer", "ETF"]] }, "notfall"],
    "Rechner": [{ title: "Sparplan-Rechner", tabs: [["dca", "Fester Betrag"], ["smartdca", "Nach Bewertung"]] }, "fire", "entnahme", "bbd", "haushalt", "vergleich",
      { title: "Kurs & Sats", tabs: [["kursrechner", "Kurs"], ["breakeven", "Break-even"], ["sats", "Sats"]] }],
    "Analyse": ["chart", "powerlaw", "indikatoren", "netzwerk", "news", "welt"]
  };
  var GROUPS = Object.keys(MENU);
  // Eintrag mit Umschalter, zu dem eine Seite gehört, sonst null
  function family(id) {
    var out = null;
    GROUPS.forEach(function (g) { MENU[g].forEach(function (e) { if (e.tabs && e.tabs.some(function (t) { return t[0] === id; })) out = e; }); });
    return out;
  }
  function familyTabs(id) {
    var f = family(id); if (!f) return null;
    return h("nav", { class: "fam", "aria-label": f.title }, [h("div", { class: "seg" }, f.tabs.map(function (t) { return h("a", { href: "#" + t[0], class: t[0] === id ? "on" : "", "aria-current": t[0] === id ? "page" : null }, [t[1]]); }))]);
  }
  var ICONS = {   // schlichte Linien-Symbole je Gruppe
    "Mein Vermögen": "M3 7h15a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7zm0 0 2-3h11v3M16 13h1",
    "Analyse": "M3 17l5-6 4 3 7-9M15 5h4v4",
    "Übersicht": "M3 10l8-7 8 7v9h-5v-6H8v6H3z",
    "Vermögen": "M11 3a8 8 0 1 0 8 8h-8zM14 2.5A8 8 0 0 1 19.5 8H14z",
    "Menü": "M4 6h14M4 11h14M4 16h14",
    "Rechner": "M5 4h14v16H5zM8 8h8M8 12h3m2 0h3M8 16h3m2 0h3"
  };
  function icon(g) { var s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); s.setAttribute("viewBox", "0 0 22 22"); s.setAttribute("aria-hidden", "true"); s.setAttribute("class", "ngi"); var p = document.createElementNS("http://www.w3.org/2000/svg", "path"); p.setAttribute("d", ICONS[g] || ""); s.appendChild(p); return s; }

  function h() { return BN.ui.h.apply(null, arguments); }

  function nav() {
    var cur = (location.hash || "#start").slice(1), curGroup = pages[cur] && pages[cur].group;
    if (cur === "profis") curGroup = "Analyse";
    var openState = BN.store.get("nav:open", {});
    if (openState["Mein Vermögen"] == null) openState["Mein Vermögen"] = openState["Mein Bitcoin"];   // so hieß die Gruppe bis 1.26
    if (openState["Rechner"] == null) openState["Rechner"] = openState["Strategien"];   // bis 1.35
    var n = document.getElementById("nav"); n.innerHTML = "";
    n.appendChild(h("a", { href: "#start", class: "brand" }, [h("img", { class: "logo", src: "img/marke.png", alt: "" }), h("span", { class: "wort", role: "img", "aria-label": "Stackwise" })]));
    n.appendChild(h("a", { href: "#start", class: "navhome" + (cur === "start" || !pages[cur] ? " on" : "") }, [icon("Übersicht"), h("span", {}, ["Übersicht"])]));
    GROUPS.forEach(function (g) {
      var items = MENU[g].map(function (e) {
        return e.tabs ? { id: e.tabs[0][0], title: e.title, on: e.tabs.some(function (t) { return t[0] === cur; }) } : { id: e, title: pages[e].title, on: e === cur || (e === "indikatoren" && cur === "profis") };
      });
      var open = g === curGroup || (openState[g] != null ? openState[g] : g === "Mein Vermögen");
      var list = h("div", { class: "ngitems", id: "ng-" + g.replace(/\W/g, "") }, items.map(function (x) {
        return h("a", { href: "#" + x.id, class: x.on ? "on" : "" }, [x.title]);
      }));
      var head = h("button", { type: "button", class: "nghead", "aria-expanded": open ? "true" : "false", "aria-controls": list.id, onclick: function () {
        var st = BN.store.get("nav:open", {}); st[g] = !(head.getAttribute("aria-expanded") === "true"); BN.store.set("nav:open", st);
        head.setAttribute("aria-expanded", st[g] ? "true" : "false"); grp.classList.toggle("open", st[g]);
      } }, [icon(g), h("span", {}, [g]), h("span", { class: "chev", "aria-hidden": "true" }, ["›"])]);
      var grp = h("div", { class: "ng" + (open ? " open" : "") }, [head, list]);
      n.appendChild(grp);
    });
    n.appendChild(h("div", { class: "navfoot" }, [
      h("a", { href: "#tools", class: cur === "tools" ? "on" : "" }, ["Alle Seiten"]),
      h("a", { href: "#daten", class: cur === "daten" ? "on" : "" }, ["Meine Daten"])
    ]));
  }
  // Handy: Leiste am unteren Rand, mit dem Daumen erreichbar
  var DOCK = [["start", "Übersicht", "Übersicht"], ["kaeufe", "Käufe", "Mein Vermögen"], ["vermoegen", "Vermögen", "Vermögen"], ["chart", "Chart", "Analyse"]];
  function dock() {
    var cur = (location.hash || "#start").slice(1); if (!pages[cur]) cur = "start";
    var d = document.getElementById("dock"); d.innerHTML = "";
    DOCK.forEach(function (x) { d.appendChild(h("a", { href: "#" + x[0], class: x[0] === cur ? "on" : "", "aria-current": x[0] === cur ? "page" : null }, [icon(x[2]), h("span", {}, [x[1]])])); });
    d.appendChild(h("button", { type: "button", id: "menubtn", "aria-expanded": "false", "aria-controls": "nav", onclick: function () { openMenu(!document.body.classList.contains("navopen")); } }, [icon("Menü"), h("span", {}, ["Menü"])]));
  }
  function openMenu(on) {
    document.body.classList.toggle("navopen", on);
    var b = document.getElementById("menubtn"); if (b) b.setAttribute("aria-expanded", on ? "true" : "false");
  }
  function topbar() {
    var t = document.getElementById("top"); t.innerHTML = "";
    var D = BN.model.D, c = BN.state.cur;
    t.appendChild(h("div", { class: "spot" }, [h("span", { class: "dot " + (D.live ? "live" : "") }), "BTC ", h("b", {}, [BN.fmt.money(BN.model.spot(c))]),
      h("small", { class: "mut" }, [" " + BN.priceStand() + (D.live && BN.server.on ? " · Add-on" : "")])]));
    t.appendChild(h("div", { class: "seg small", role: "group", "aria-label": "Währung" }, ["EUR", "USD", "CHF"].map(function (k) {
      return h("button", { type: "button", class: k === c ? "on" : "", onclick: function () { BN.setCur(k); } }, [k]);
    })));
  }

  /* Zwischenspeicher auf den Stand des Add-ons bringen, wenn die App wieder in den Vordergrund kommt (Handy und PC im Wechsel) */
  function applyStored() {
    BN.state.cur = BN.store.get("cur", "EUR");
    BN.model.setFloor(BN.store.get("pl:floor", null) || BN.model.FLOOR_DEFAULT);   // eigener Faktor fürs untere Band
  }
  // Neu zeichnen, sobald niemand gerade tippt oder einen Dialog offen hat
  var redrawDue = false;
  function busy() { var a = document.activeElement; return !!document.querySelector(".modalbg") || !!(a && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName)); }
  function redraw() {
    redrawDue = busy(); if (redrawDue) return;
    applyStored(); var y = window.scrollY; BN.route(true); window.scrollTo(0, y);
  }
  function watchDevices() {
    // Bleibt die App lange offen (etwa auf einem Tablet), kommen Änderungen des Dienstes und anderer Geräte auch ohne Wechsel an
    BN.server.onMerged = function () { setTimeout(redraw, 0); };
    setInterval(function () {
      if (document.visibilityState === "hidden" || busy()) return;
      BN.server.refresh().then(function (keys) { if (redrawDue || keys.some(BN.store.isData)) redraw(); });
    }, 5 * 60000);
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "hidden") { BN.server.flush(true); return; }
      BN.server.refresh().then(function (keys) {
        if (!keys.some(BN.store.isData)) return;
        applyStored();
        if (document.querySelector(".modalbg")) return;   // offener Dialog: nicht wegzeichnen, Speichern liest den neuen Stand
        var y = window.scrollY; BN.route(true); window.scrollTo(0, y);
      });
    });
    window.addEventListener("pagehide", function () { BN.server.flush(true); });
  }

  var lastRoute = null;
  BN.route = function (force) {
    var id = (location.hash || "#start").slice(1);
    if (!pages[id]) id = "start";
    if (!force && id === lastRoute) return;
    var moved = id !== lastRoute;
    lastRoute = id;
    openMenu(false);
    BN.ui.clearCharts();
    if (moved) document.querySelectorAll(".modalbg").forEach(function (m) { m.remove(); });   // offene Dialoge gehören zur alten Seite
    var main = document.getElementById("main"); main.innerHTML = "";
    BN.state.listeners = [];
    nav(); topbar(); dock();
    var fam = familyTabs(id), el = h("div", { class: "page p-" + id }); if (fam) main.appendChild(fam); main.appendChild(el);
    try { pages[id].render(el); } catch (e) { el.appendChild(h("pre", { class: "err" }, ["Fehler: " + e.message])); console.error(e); }
    document.title = pages[id].title + " · Stackwise";
    main.focus({ preventScroll: true }); window.scrollTo(0, 0);
  };

  // Startseite: eigene Zahlen, Markt und Einstieg in die Rechner
  function mineLists() {   // Zeilen „Mein Vermögen“ und „Meine Pläne“; null, solange nichts eingetragen ist
    var F = BN.fmt, c = BN.state.cur, L = BN.ledger, V = BN.vermoegen, R = BN.ui.listRow, H = BN.ui.listHead;
    var txs = L.store.ownTxs(), D = V.data(), plans = BN.plans.all(), out = { hero: null, lists: [] }, mine = [];
    if (D.items.length) {
      var info = V.btcInfo(D), w = V.summary(D, info.btc * BN.model.spot("EUR"), new Date(), V.toEur), net = F.money(w.net * BN.model.fx(c) / BN.model.fx("EUR"));
      out.hero = { value: net, label: "Dein Gesamtvermögen heute" + (w.debt > 0 ? ", nach Abzug der Schulden" : ""), tone: w.net < 0 ? "bad" : "neutral",
        text: info.btc > 0 || txs.length ? ["Bitcoin: ", h("b", {}, [F.money(info.btc * BN.model.spot(c))]), " (" + F.btc(info.btc, 4) + ")."] : ["Bitcoin ist noch nicht eingetragen."] };
      mine.push(R({ href: "#vermoegen", color: "violet", title: "Gesamtvermögen", sub: "Bitcoin-Anteil " + F.pct(w.share) + (w.target != null ? " · Ziel " + F.pct(w.target, 0) : ""), value: net }));
    }
    var A = BN.anlageplan, AD = A.data();
    if (!A.empty(AD)) {
      var T = new Date(), per = A.periods(AD, T)[0], open = A.tasks(AD, T).filter(function (x) { return !x.s.done; }), late = open.filter(function (x) { return x.s.over || x.s.now; }).length, later = per && per.from > T.toISOString().slice(0, 7);
      mine.push(R({ href: "#anlageplan", color: "teal", title: "Mein Plan", sub: (late ? (late === 1 ? "1 Aufgabe" : late + " Aufgaben") + " fällig" : open.length ? open.length === 1 ? "1 offene Aufgabe" : open.length + " offene Aufgaben" : "Keine offenen Aufgaben") + (later ? " · ab " + per.from.slice(5) + "/" + per.from.slice(0, 4) : ""),
        value: per ? F.money(per.total * BN.model.fx(c) / BN.model.fx("EUR")) : null, note: per ? "im Monat" : null }));
    }
    if (txs.length) {
      var s = BN.kaeufe.summary(txs, L.store.wallets(), c, L.store.taxRules(), L.today()), pct = s.cost > 0 ? s.gain / s.cost : null;
      var gain = pct == null ? null : F.money(Math.abs(s.gain)) + " (" + F.pct(Math.abs(pct)) + ") " + (s.gain >= 0 ? "im Plus" : "im Minus");
      if (out.hero) { if (gain) out.hero.text.push(" Eingekauft für " + F.money(s.cost) + ", das sind ", h("span", { class: s.gain >= 0 ? "c-good" : "c-bad" }, [gain]), "."); }
      else out.hero = { value: F.money(s.value), label: "Dein Bitcoin heute", tone: pct == null ? "neutral" : s.gain >= 0 ? "good" : "bad",   // nur Bitcoin eingetragen
        text: [F.btc(s.total, 4) + (gain ? ", eingekauft für " + F.money(s.cost) + ". Das sind " + gain + "." : ".")] };
      mine.push(R({ href: "#kaeufe", color: "btc", title: "Bitcoin-Käufe", sub: txs.length === 1 ? "1 Buchung" : txs.length + " Buchungen", value: F.btc(s.total, 4) }));
      if (!s.noRule) mine.push(R({ href: "#steuer", color: "good", title: "Bitcoin schon steuerfrei", sub: s.next ? "Nächster Posten am " + s.next.split("-").reverse().join(".") : "Keine Haltefrist offen", value: F.btc(s.freeBtc, 4) }));
    }
    if (mine.length) out.lists.push(h("div", { class: "lst" }, [H("Mein Vermögen")].concat(mine)));
    if (plans.length) out.lists.push(h("div", { class: "lst" }, [H("Meine Pläne")].concat(plans.slice().sort(function (a, b) { return a.updated < b.updated ? 1 : -1; }).slice(0, 4).map(function (p) {
      return R({ href: "#" + p.type, onclick: function () { openPlan(p); }, color: "blue", title: p.name, sub: ((pages[p.type] || {}).title || p.type) + " · " + new Date(p.updated).toLocaleDateString("de-DE") });
    }))));
    return out.lists.length ? out : null;
  }
  function openPlan(p) { BN.store.set("in:" + p.type, p.inputs); BN.holding.mark(p.type, p.inputs); BN.store.set("plan:" + p.type, p.id); }

  BN.page("start", {
    title: "Übersicht", group: "", nav: false,
    render: function (el) {
      var m = BN.model, c = BN.state.cur, F = BN.fmt, R = BN.ui.listRow, H = BN.ui.listHead, fair = m.fairToday(c), spot = m.spot(c), pos = spot / fair;
      var zone = pos < 0.5 ? "Kaufzone" : pos < 0.8 ? "Günstig" : pos < 1.5 ? "Fair" : pos < 2.5 ? "Teuer" : "Überhitzt";
      var mine = mineLists();
      el.appendChild(h("header", { class: "phead" }, mine ? [h("h1", {}, ["Übersicht"])] : [
        h("h1", {}, ["Wie lange trägt dich dein Bitcoin?"]),
        h("p", { class: "lead" }, ["Plane Sparen, Entnehmen und Beleihen mit dem Power Law, prüfe deinen Plan gegen Crashs und 10.000 simulierte Kursverläufe."]),
        h("div", { class: "row" }, [h("a", { class: "btn pri", href: "#assistent" }, ["Passenden Rechner finden"]), h("a", { class: "btn", href: "#kaeufe" }, ["Käufe eintragen"])])
      ]));
      if (mine && mine.hero) el.appendChild(h("div", { class: "hero t-" + mine.hero.tone }, [h("div", { class: "hv" }, [mine.hero.value]), h("div", { class: "hl" }, [mine.hero.label]), h("p", {}, mine.hero.text)]));
      el.appendChild(h("div", { class: "lst-cols" }, (mine ? mine.lists : []).concat([
        h("div", { class: "lst" }, [H("Markt"),
          R({ href: "#chart", color: "btc", title: "Kurs heute", sub: BN.priceStand(), value: F.money(spot) }),
          R({ href: "#powerlaw", color: "blue", title: "Fair Value", sub: "Power Law · unteres Band " + F.money(fair * m.PL.floor), value: F.money(fair) }),
          R({ href: "#indikatoren", color: pos < 0.8 ? "good" : pos < 1.5 ? "grey" : "bad", title: "Zone: " + zone, sub: "Kurs im Verhältnis zum Fair Value", value: F.num(pos, 2) + "×" })]),
        h("div", { class: "lst" }, [H("Rechner")].concat([
          ["dca", "Sparplan-Rechner", "Was wird aus deiner Sparrate?"],
          ["fire", "FIRE-Rechner", "Ab wann kannst du aufhören zu arbeiten?"],
          ["entnahme", "Entnahmeplan", "Wie lange reicht dein Bitcoin?"],
          ["bbd", "Buy. Borrow. Die.", "Beleihen statt verkaufen."],
          ["haushalt", "Haushaltsplan", "Bitcoin, Rente, ETF und Partner zusammen."],
          ["assistent", "Passenden Rechner finden", "Ein paar Fragen, dann öffnet er sich ausgefüllt."]
        ].map(function (x) { return R({ href: "#" + x[0], title: x[1], sub: x[2] }); })))
      ])));
    }
  });

  // Meine Daten: Sicherung, Import
  // Gemeinsame Annahmen aller Rechner (BN.shared aus calcpage.js)
  function sharedCard() {
    var SH = BN.shared, v = SH.values(), T = BN.calc.fire.TAX;
    var on = h("input", { type: "checkbox", id: "shared-on", checked: SH.on(), onchange: function () { SH.setOn(on.checked); BN.route(true); } });
    var cy = BN.model.currentYear(), EDIT = {   // direkt hier festlegen
      inflation: { type: "pct", dec: 1, min: 0, max: 20, unit: "im Jahr" }, etfReturn: { type: "pct", dec: 1, min: -10, max: 20, unit: "im Jahr" }, etfTax: {},
      taxCountry: { type: "select", options: Object.keys(T).map(function (c) { return { v: c, l: T[c].label }; }) }, taxRate: { type: "pct", dec: 2, min: 0, max: 60, unit: v.taxCountry === "DE" ? "nur bei Verkauf innerhalb eines Jahres nach dem Kauf, dein persönlicher Einkommensteuersatz" : "auf Bitcoin-Gewinne" }, hold: { type: "check", text: "1 Jahr gilt", unit: SH.holdField().note(v) },
      birthYear: { type: "year", min: cy - 100, max: cy - 18 }, planAge: { type: "num", min: 50, max: 110 }, need: { type: "money", min: 0, unit: "heutige Kaufkraft, ohne extra eingetragene Krankenversicherung" },
      pension1: { type: "money", min: 0, unit: "heutige Kaufkraft, bei Beiträgen bis zum Rentenalter" }, pensionAge1: { type: "num", min: 50, max: 80 }, kv1: { type: "money", min: 0, unit: "vom Ruhestand bis zum Rentenalter, kommt zum Bedarf dazu" },
      partner: { type: "check", text: "ja" }, partnerBirthYear: { type: "year", min: cy - 100, max: cy - 18 },
      pension2: { type: "money", min: 0, unit: "heutige Kaufkraft, bei Beiträgen bis zum Rentenalter" }, pensionAge2: { type: "num", min: 50, max: 80 }, kv2: { type: "money", min: 0, unit: "vom Ruhestand bis zum Rentenalter, kommt zum Bedarf dazu" },
      taxIncome: { type: "pct", dec: 1, min: 0, max: 60, unit: "0 %, wenn die Renten schon nach Abzügen eingetragen sind" }, pensionIndex: { type: "check", text: "ja" }, pensionRise: { type: "pct", dec: 1, min: 0, max: 10, unit: "0 % = die Renten bleiben gleich hoch" },
      birthMonth: { type: "select", options: BN.birthMonths(), unit: v.birthMonth ? "" : "damit rechnet der Plan den Rentenbeginn aus" }, birthFirst: { type: "check", text: "ja", unit: "die Rente beginnt dann einen Monat früher" },
      partnerBirthMonth: { type: "select", options: BN.birthMonths(), unit: v.partnerBirthMonth ? "" : "damit rechnet der Plan den Rentenbeginn aus" }, partnerBirthFirst: { type: "check", text: "ja", unit: "die Rente beginnt dann einen Monat früher" },
      pensionStart1: { type: "month", unit: v.pensionStart1 ? "ab diesem Monat" : "leer = wird berechnet" }, pensionStart2: { type: "month", unit: v.pensionStart2 ? "ab diesem Monat" : "leer = wird berechnet" },
      pensionHave1: { type: "money", min: 0, unit: +v.pensionHave1 > 0 ? "Rente ohne weitere Beiträge" : "0 = der Plan schätzt den Betrag" }, pensionHave2: { type: "money", min: 0, unit: +v.pensionHave2 > 0 ? "Rente ohne weitere Beiträge" : "0 = der Plan schätzt den Betrag" }, pensionCut: { type: "check", text: "ja", unit: "weil ab dem Ruhestand keine Beiträge mehr fließen" }
    };
    var name = function (id) { return id === "vermoegen" ? "Ausblick im Gesamtvermögen" : (pages[id] || {}).title || id; };
    var put = function (k, x) { var n = {}; n[k] = x; SH.set(k === "taxCountry" ? SH.country(x) : n); BN.route(true); };
    var edit = function (k) {
      var d = EDIT[k], I = {}, has = k in v, c; I["shared-" + k] = v[k];
      if (k === "etfTax") return h("div", { class: "sh-tax" }, SH.etfFields(v).map(function (f) {   // Steuersatz und Teilfreistellung, daraus der wirksame Satz
        if (!f.show(Object.assign({ tax: v.taxCountry }, v))) return null;
        var c = BN.ui.input(f, v, function (id, x) { var I = { etfGross: v.etfGross, etfTf: v.etfTf }; I[id] = x; SH.etfInput(I, id); SH.set({ etfTax: I.taxEtf, etfTf: !!I.etfTf }); BN.route(true); });
        return h("div", { class: f.type === "check" ? "" : "sh-in" }, [c]);
      }));
      if (d.type === "select" && !has) return null;   // erst einen der Werte wählen
      c = BN.ui.input(Object.assign({ id: "shared-" + k, label: SH.FIELDS[k].label }, d), I, function (id, x) { put(k, x); });
      if (!has) { c.querySelector("input").value = ""; c.querySelector("input").placeholder = "–"; }
      return h("div", { class: d.type === "check" ? "sh-tax" : d.type === "month" ? "sh-in sh-mon" : "sh-in" }, [c]);
    };
    // Die Rechner hatten verschiedene Werte: einen für alle wählen
    var pick = function (k) {
      return [h("div", {}, [h("b", {}, ["Noch verschieden"]), ", wähle einen Wert für alle:"])].concat(SH.choices(k).map(function (c) {
        return h("div", {}, [h("button", { class: "lnk", onclick: function () { put(k, c.x); } }, [SH.show(k, c.x)]), h("small", { class: "mut" }, [" bisher in: " + c.ids.map(name).join(", ")])]);
      }));
    };
    var dev = SH.others(), open = SH.get().open || {};
    var rows = Object.keys(SH.FIELDS).filter(function (k) { return k === "hold" ? v.taxCountry === "DE" : (["partnerBirthYear", "partnerBirthMonth", "partnerBirthFirst", "pension2", "pensionAge2", "pensionStart2", "kv2", "pensionHave2"].indexOf(k) < 0 || v.partner) && (k !== "birthFirst" || v.birthMonth) && (k !== "partnerBirthFirst" || v.partnerBirthMonth) && (k !== "pensionRise" || v.pensionIndex === false) && (k.indexOf("pensionHave") < 0 || v.pensionCut); }).map(function (k) {
      var has = k in v, d = EDIT[k], unit = d && d.unit || "";
      return h("tr", {}, [h("td", {}, [SH.FIELDS[k].label]), h("td", {}, (d ? [edit(k)] : has ? [SH.show(k, v[k])] : []).concat(
        has ? h("small", { class: "mut" }, [(k === "etfTax" ? "abgezogen werden " + SH.show(k, v[k]) + " vom Gewinn" : d ? unit : "") + (SH.isStd(k) ? " (Standard)" : "")]) : open[k] ? pick(k) : h("small", { class: "mut" }, [k.indexOf("pensionHave") === 0 ? "nicht eingetragen, der Plan schätzt den Betrag" : "noch nicht eingetragen" + (SH.RENTE.indexOf(k) < 0 ? ", die Rechner nehmen Beispielwerte" : "")])))]);
    });
    return h("section", { class: "card", id: "gemeinsam" }, [h("h2", {}, ["Gemeinsame Annahmen"]),
      h("p", { class: "mut sm" }, ["Diese Werte gelten in allen Rechnern, im Ausblick und im Altersvorsorge-Vergleich. Änderst du einen davon hier oder in einem Rechner, übernehmen ihn alle anderen. Ein geöffneter gespeicherter Plan behält seine Werte, beim Ergebnis steht dann, wo er abweicht. Der Faktor fürs untere Band gilt immer überall."]),
      h("label", { class: "chk" }, [on, " Annahmen in allen Rechnern gemeinsam verwenden"]),
      SH.on() ? h("div", { class: "tblw" }, [h("div", { class: "scroll" }, [h("table", { class: "data" }, [h("tbody", {}, rows)])])]) : null,
      dev.length ? h("div", { class: "note", id: "abweichungen", style: "margin:14px 0" }, [h("b", {}, ["Hier gelten gerade andere Werte"]),
        h("ul", {}, dev.map(function (x) {
          return h("li", {}, [h("a", { href: "#" + x.id }, [name(x.id)]), (x.plan ? " (geöffneter Plan)" : "") + ": " +
            x.keys.map(function (k) { return SH.FIELDS[k].label + " " + SH.show(k, SH.val(k, x.id, x.I)) + " statt " + SH.show(k, v[k]); }).join(", ")]);
        })),
        h("button", { class: "lnk", onclick: function () { SH.everywhere(); BN.route(true); BN.ui.toast("Überall gelten jetzt die gemeinsamen Werte. Gespeicherte Pläne bleiben unverändert."); } }, ["Überall die gemeinsamen Werte verwenden"])]) : null,
      SH.on() && SH.canReset() ? h("button", { class: "lnk", onclick: function () { SH.reset(); BN.route(true); BN.ui.toast("Es gelten wieder die Standardwerte. Persönliche Angaben wie Geburtsjahr, Bedarf und Renten bleiben."); } }, ["Standardwerte wiederherstellen"]) : null]);
  }

  BN.page("daten", {
    title: "Meine Daten", group: "", nav: false,
    render: function (el) {
      var plans = BN.plans.all();
      el.appendChild(h("header", { class: "phead" }, [h("h1", {}, ["Meine Daten"]), h("p", { class: "lead" }, [BN.server.on ? "Deine Daten liegen im Home-Assistant-Add-on. Eine zusätzliche Sicherung als Datei schadet nie." : "Alles liegt nur in diesem Browser. Sichere es ab und zu als Datei."])]));
      el.appendChild(h("section", { class: "card" }, [h("h2", {}, [plans.length + " gespeicherte Pläne (max. " + BN.plans.MAX + ")"]),
        plans.length ? h("ul", { class: "plist" }, plans.map(function (p) {
          return h("li", {}, [h("a", { href: "#" + p.type, onclick: function () { openPlan(p); } }, [p.name]),
            h("small", { class: "mut" }, [" " + ((pages[p.type] || {}).title || p.type) + " · " + new Date(p.updated).toLocaleDateString("de-DE")]),
            h("button", { class: "lnk", onclick: function () { BN.plans.remove(p.id); BN.route(true); } }, ["Löschen"])]);
        })) : h("p", { class: "mut" }, ["Noch keine Pläne gespeichert."])]));
      el.appendChild(sharedCard());
      var S = BN.server;
      if (S.on) el.appendChild(h("section", { class: "card" }, [h("h2", {}, ["Home-Assistant-Add-on"]),
        h("p", {}, ["Deine Daten liegen im Add-on (Version " + S.info.version + ") und sind Teil der Home-Assistant-Backups. Kurse kommen live. KI-Einordnung in Live-News: " + (S.info.news ? "an" : "aus (kein API-Schlüssel)") + "."])]));
      if (S.on && S.info.haSensors) {
        var sl = h("div", {}, [h("p", { class: "mut" }, ["Lade Sensoren …"])]);
        el.appendChild(h("section", { class: "card", id: "ha-sensoren" }, [h("h2", {}, ["Sensoren in Home Assistant"]),
          h("p", { class: "mut sm" }, ["Das Add-on meldet diese Werte alle paar Minuten an Home Assistant. Du findest sie unter Einstellungen → Entitäten und kannst sie in Dashboards und eigenen Automationen nutzen. Bestand, Gewinn und Steuerfrei-Termine kommen aus „Bitcoin-Käufe“, Nettovermögen und Bitcoin-Anteil aus dem Gesamtvermögen. Alles bleibt aktuell, auch wenn du die App nicht öffnest."]), sl]));
        BN.server.req("GET", "api/ha").then(function (r) {
          sl.innerHTML = "";
          if (r.error) sl.appendChild(h("p", { class: "sm" }, ["⚠ Letzte Meldung fehlgeschlagen: " + r.error]));
          sl.appendChild(r.states.length ? h("div", { class: "tblw" }, [h("div", { class: "scroll" }, [h("table", { class: "data" }, [h("tbody", {}, r.states.map(function (x) {
            var v = typeof x.state === "number" ? x.state.toLocaleString("de-DE", { maximumFractionDigits: x.unit === "BTC" ? 8 : x.unit === "×" ? 3 : 2 }) : /^\d{4}-\d\d-\d\d$/.test(x.state) ? x.state.split("-").reverse().join(".") : x.state;
            return h("tr", {}, [h("td", {}, [x.name]), h("td", {}, [v + (x.unit ? " " + x.unit : "")]), h("td", {}, [h("code", {}, [x.id])])]);
          }))])])]) : h("p", { class: "mut" }, ["Noch keine Werte (der Kurs fehlt noch)."]));
          if (r.last) sl.appendChild(h("p", { class: "mut sm" }, ["Zuletzt gemeldet: " + new Date(r.last * 1000).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" }) + " Uhr"]));
        }).catch(function () { sl.innerHTML = ""; sl.appendChild(h("p", { class: "mut" }, ["Sensoren nicht abrufbar."])); });
      }
      if (S.on && S.info.backups) {
        var bl = h("div", {}, [h("p", { class: "mut" }, ["Lade Sicherungen …"])]);
        el.appendChild(h("section", { class: "card" }, [h("h2", {}, ["Tagessicherungen"]),
          h("p", { class: "mut sm" }, ["Das Add-on sichert deinen Datenstand einmal am Tag, bevor er zum ersten Mal geändert wird, und behält die letzten 14 Tage. Beim Zurückspielen wird der aktuelle Stand vorher ebenfalls gesichert, du kannst also jederzeit zurück."]), bl]));
        S.req("GET", "api/backups").then(function (list) {
          bl.innerHTML = "";
          if (!list.length) { bl.appendChild(h("p", { class: "mut" }, ["Noch keine Sicherung vorhanden. Die erste entsteht, sobald du heute etwas änderst."])); return; }
          bl.appendChild(h("ul", { class: "plist" }, list.map(function (b) {
            var when = b.before_restore ? new Date(b.time * 1000).toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" }) + " (vor dem Zurückspielen)" : new Date(b.date + "T12:00:00").toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "long", year: "numeric" });
            return h("li", {}, [h("b", {}, [when]),
              h("small", { class: "mut" }, [" " + b.purchases + " Buchungen · " + b.wallets + " Wallets · " + b.plans + " Pläne"]),
              h("button", { class: "lnk", onclick: function (ev) {
                var btn = ev.currentTarget; if (btn.dataset.sure !== "1") { btn.dataset.sure = "1"; btn.textContent = "Wirklich zurückspielen? Nochmal klicken"; return; }
                btn.disabled = true;
                S.req("POST", "api/backups/restore", { name: b.name }).then(function () {
                  BN.store.clearLocal(); BN.ui.toast("Sicherung zurückgespielt – lade neu …"); setTimeout(function () { location.reload(); }, 600);
                }).catch(function (e) { btn.disabled = false; BN.ui.toast("Zurückspielen fehlgeschlagen: " + e.message); });
              } }, ["Zurückspielen"])]);
          })));
        }).catch(function () { bl.innerHTML = ""; bl.appendChild(h("p", { class: "mut" }, ["Sicherungen konnten nicht geladen werden."])); });
      }
      var ta = h("textarea", { rows: 6, placeholder: "Sicherung hier einfügen …", style: "width:100%" });
      var file = h("input", { type: "file", accept: ".json,application/json", onchange: function () { var fr = new FileReader(); fr.onload = function () { ta.value = fr.result; }; if (file.files[0]) fr.readAsText(file.files[0]); } });
      el.appendChild(h("section", { class: "card" }, [h("h2", {}, ["Sichern und wiederherstellen"]),
        h("p", { id: "umfang" }, ["Aktuell gespeichert: " + scope() + "."]),
        h("p", { class: "mut sm" }, ["Die Datei enthält alles, was du eingetragen hast, auch die Eingaben der Rechner" + (S.on ? " und das News-Archiv. Nur die Add-on-Einstellungen in Home Assistant (KI-Anbieter und Schlüssel) gehören nicht dazu" : "") + "." + (BN.store.get("notfall", null) ? " Der Notfallordner ist samt Schlüssel dabei, bewahr die Datei deshalb sicher auf." : "")]),
        h("div", { class: "row" }, [
          h("button", { class: "btn pri", onclick: function () { BN.plans.exportFull().then(function (t) { BN.ui.download("stackwise-sicherung-" + new Date().toISOString().slice(0, 10) + ".json", t); }).catch(function (e) { BN.ui.toast("Sichern fehlgeschlagen: " + e.message); }); } }, ["Als Datei sichern"]),
          h("button", { class: "btn", onclick: function () { BN.plans.exportFull().then(BN.ui.copyText).catch(function (e) { BN.ui.toast("Sichern fehlgeschlagen: " + e.message); }); } }, ["Sicherung kopieren"])]),
        h("p", { class: "mut sm" }, ["Wiederherstellen: Datei wählen oder Text einfügen. „Ergänzen“ behält alles Vorhandene und fügt nur Neues hinzu. „Ersetzen“ stellt den kompletten Stand aus der Datei wieder her. Sicherungen aus Versionen vor 1.23.1 enthalten nur Käufe, Wallets, Steuerregeln, Monatseinträge, Gesamtvermögen und Pläne."]), h("div", { class: "row" }, [file]), ta,
        h("div", { class: "row" }, [
          h("button", { class: "btn", onclick: function () { try { var n = BN.plans.importAll(ta.value, "merge"); BN.ui.toast("Ergänzt – " + n + " Pläne vorhanden"); BN.route(true); } catch (e) { BN.ui.toast(e.message); } } }, ["Ergänzen"]),
          h("button", { class: "btn ghost", onclick: function (ev) {
            var b = ev.currentTarget; if (b.dataset.sure !== "1") { b.dataset.sure = "1"; b.textContent = "Wirklich ersetzen? Nochmal klicken"; return; }
            b.disabled = true;
            BN.plans.replaceAll(ta.value).then(function (reload) {
              if (!reload) { BN.ui.toast("Ersetzt"); BN.route(true); return; }
              BN.ui.toast("Alles wiederhergestellt – lade neu …"); setTimeout(function () { location.reload(); }, 600);
            }).catch(function (e) { b.disabled = false; BN.ui.toast("Wiederherstellen fehlgeschlagen: " + e.message); }); } }, ["Ersetzen …"])])]));
    }
  });

  // Umfang des Datenstands, um ihn nach dem Wiederherstellen zu vergleichen
  function scope() {
    var S = BN.server, v = BN.store.get("vermoegen", null), n = function (x, one, many) { return x + " " + (x === 1 ? one : many); };
    var out = [n(BN.store.get("purchases", []).length, "Buchung", "Buchungen"), n(BN.store.get("wallets", []).length, "Wallet", "Wallets"), n(BN.plans.all().length, "Plan", "Pläne"),
      n(v && Array.isArray(v.items) ? v.items.length : 0, "Posten", "Posten") + " im Gesamtvermögen"];
    if (S.on && S.info.archive != null) out.push(n(S.info.archive, "Ereignis", "Ereignisse") + " im News-Archiv");
    return out.join(" · ");
  }

  /* Im Home-Assistant-Add-on (Ingress, gleiche Herkunft) Hell/Dunkel und die Grundfarben des aktiven HA-Themes übernehmen */
  var HA_VARS = { "--bg": "--primary-background-color", "--card": "--card-background-color", "--nav": "--sidebar-background-color",
    "--bg2": "--secondary-background-color", "--ink": "--primary-text-color", "--mut": "--secondary-text-color", "--line": "--divider-color" };
  BN.syncHaTheme = function () {
    try {
      if (window.parent === window) return false;
      var pd = window.parent.document, ha = pd.querySelector("home-assistant"), root = document.documentElement;
      var dark = ha && ha.hass && ha.hass.themes ? !!ha.hass.themes.darkMode : null;
      var before = root.dataset.theme + "|" + root.getAttribute("style");
      if (dark != null) root.dataset.theme = dark ? "dark" : "light";
      var cs = window.parent.getComputedStyle(pd.documentElement);
      Object.keys(HA_VARS).forEach(function (k) { var v = cs.getPropertyValue(HA_VARS[k]).trim(); if (v) root.style.setProperty(k, v); else root.style.removeProperty(k); });
      return before !== root.dataset.theme + "|" + root.getAttribute("style");
    } catch (e) { return false; }  // nicht eingebettet oder fremde Herkunft: eigene Farben nach Systemeinstellung
  };

  BN.start = function () {
    BN.syncHaTheme();
    try {
      if (window.parent !== window) {
        var resync = function () { if (BN.syncHaTheme()) BN.route(true); };   // Diagramme lesen die Farben beim Zeichnen
        new window.parent.MutationObserver(resync).observe(window.parent.document.documentElement, { attributes: true, attributeFilter: ["style", "class"] });
        document.addEventListener("visibilitychange", resync);
      }
    } catch (e) { }
    document.getElementById("navbg").addEventListener("click", function () { openMenu(false); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") openMenu(false); });
    window.addEventListener("hashchange", function () { BN.route(); });
    watchDevices();
    BN.ui.watchTables();
    BN.server.init(function () {
      applyStored();
      BN.route(true);
      if (!BN.server.on) BN.live(function () { BN.route(true); });
      else { if (BN.server.info && BN.server.info.haSensors) BN.haSensor.sync(); setInterval(function () { BN.server.req("GET", "api/market").then(function (m) { BN.applyMarket(m); topbar(); }).catch(function () { BN.checkLive(); topbar(); }); }, 5 * 60000); }
    });
  };
})(typeof window !== "undefined" ? window : globalThis);
