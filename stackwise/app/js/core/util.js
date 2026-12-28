/* Format, Speicher, Live-Daten */
(function (root) {
  var BN = root.BN = root.BN || {};
  var SYM = { EUR: "€", USD: "$", CHF: "CHF" };

  // Währung vor dem Betrag: Minus ganz vorn, ohne Umbruchstelle dazwischen, damit „€“ nie allein am Zeilenende steht
  function withSym(v, cur, s) { return (v < 0 && /[1-9]/.test(s) ? "−\u2060" : "") + SYM[cur] + "\u00a0" + s; }

  BN.fmt = {
    money: function (v, cur, dec) {
      cur = cur || BN.state.cur; if (v == null || !isFinite(v)) return "–";
      var a = Math.abs(v), s = a >= 1e6 && dec === "short" ? (a / 1e6).toLocaleString("de-DE", { maximumFractionDigits: 2 }) + " Mio." :
        a.toLocaleString("de-DE", { maximumFractionDigits: typeof dec === "number" ? dec : 0, minimumFractionDigits: typeof dec === "number" ? dec : 0 });
      return withSym(v, cur, s);
    },
    short: function (v, cur) {
      cur = cur || BN.state.cur; if (v == null || !isFinite(v)) return "–";
      var a = Math.abs(v), s;
      if (a >= 1e9) s = (a / 1e9).toLocaleString("de-DE", { maximumFractionDigits: 1 }) + " Mrd.";
      else if (a >= 1e6) s = (a / 1e6).toLocaleString("de-DE", { maximumFractionDigits: 1 }) + " Mio.";
      else if (a >= 1e4) s = Math.round(a / 1e3).toLocaleString("de-DE") + "k";
      else s = Math.round(a).toLocaleString("de-DE");
      return withSym(v, cur, s);
    },
    num: function (v, d) { return v == null || !isFinite(v) ? "–" : v.toLocaleString("de-DE", { maximumFractionDigits: d == null ? 0 : d, minimumFractionDigits: d == null ? 0 : d }); },
    btc: function (v, d) { return BN.fmt.num(v, d == null ? 4 : d) + " BTC"; },
    pct: function (v, d) { return v == null || !isFinite(v) ? "∞" : (v * 100).toLocaleString("de-DE", { maximumFractionDigits: d == null ? 1 : d, minimumFractionDigits: d == null ? 1 : d }) + "\u00a0%"; },
    esc: function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); },
    sym: function (cur) { return SYM[cur || BN.state.cur]; }
  };

  // Speicher: Browser (localStorage) als Zwischenspeicher; im Home-Assistant-Add-on zusätzlich im Add-on-Ordner (BN.server)
  var mem = {}, PRE = "stackwise:";
  BN.store = {
    get: function (k, def) {
      try { var v = localStorage.getItem(PRE + k); if (v != null) return JSON.parse(v); } catch (e) { if (k in mem) return JSON.parse(mem[k]); }
      return k in mem ? JSON.parse(mem[k]) : def;
    },
    set: function (k, v) { var s = JSON.stringify(v); mem[k] = s; try { localStorage.setItem(PRE + k, s); } catch (e) { } if (BN.server && BN.server.on) BN.server.put(k, v); if (BN.haSensor && BN.haSensor.KEYS[k]) BN.haSensor.later(); },
    del: function (k) { delete mem[k]; try { localStorage.removeItem(PRE + k); } catch (e) { } if (BN.server && BN.server.on) BN.server.put(k, null); },
    // Browser-Zwischenspeicher leeren (nach dem Zurückspielen einer Sicherung im Add-on)
    clearLocal: function () { mem = {}; BN.server.forget(); try { localKeys().forEach(function (lk) { localStorage.removeItem(lk); }); } catch (e) { } }
  };
  // Eigene Daten (im Unterschied zu Ansichtseinstellungen); ändern sie sich auf einem anderen Gerät, wird die Seite neu gezeichnet
  var DATA = { purchases: 1, wallets: 1, plans: 1, taxRules: 1, vermoegen: 1, anlageplan: 1, notfall: 1, "plancheck:entries": 1, "shared:assumptions": 1, "pl:floor": 1, cur: 1 };
  BN.store.isData = function (k) { return !!DATA[k] || k.indexOf("in:") === 0; };
  function localKeys() { var out = []; for (var i = 0; i < localStorage.length; i++) { var lk = localStorage.key(i); if (lk && lk.indexOf(PRE) === 0) out.push(lk); } return out; }

  function localAll() { var o = {}; try { localKeys().forEach(function (lk) { o[lk.slice(PRE.length)] = JSON.parse(localStorage.getItem(lk)); }); } catch (e) { } Object.keys(mem).forEach(function (k) { o[k] = JSON.parse(mem[k]); }); return o; }

  function setLocal(k, v) { // nur Zwischenspeicher, ohne Meldung ans Add-on; undefined = löschen
    if (v === undefined) { delete mem[k]; try { localStorage.removeItem(PRE + k); } catch (e) { } return; }
    var s = JSON.stringify(v); mem[k] = s; try { localStorage.setItem(PRE + k, s); } catch (e) { }
  }
  // Kurzer Fingerabdruck eines Werts (FNV-1a), um Stände von Browser und Add-on zu vergleichen; "" = nicht vorhanden
  function mark(v) {
    if (v == null) return "";
    var s = JSON.stringify(v), x = 2166136261; for (var i = 0; i < s.length; i++) x = Math.imul(x ^ s.charCodeAt(i), 16777619);
    return s.length + ":" + (x >>> 0).toString(36);
  }
  /* Stand, auf dem eine Änderung aufbaut. Das Gesamtvermögen schreibt auch der Dienst im Hintergrund fort (Kurse, Sparplan, Monatsstand).
     Dafür trägt es eine Kennung der letzten Eingabe („edit“), die der Dienst nicht ändert: So gilt sein Lauf nicht als fremde Änderung. */
  function base(v) { return v && v.edit ? "e:" + v.edit : mark(v); }
  var PENDING = "stackwise-offen";   // Schlüssel, deren Änderung das Add-on noch nicht bestätigt hat

  /* Home-Assistant-Add-on: Dienst unter relativer Adresse api/… (Ingress). Ohne Add-on schlägt api/info fehl → normaler Modus. */
  BN.server = {
    on: false, info: null, timers: {}, busy: {}, known: {}, pending: {}, epoch: 0,
    req: function (method, url, body, last) {
      var o = { method: method, headers: { "Content-Type": "application/json" }, credentials: "same-origin" };
      if (body !== undefined) o.body = JSON.stringify(body);
      if (last && (o.body || "").length < 60000) o.keepalive = true;   // Browser erlauben dafür höchstens 64 KB
      return fetch(url, o).then(function (r) { if (!r.ok) return r.json().catch(function () { return {}; }).then(function (j) { var e = new Error(j && j.error ? j.error : "HTTP " + r.status); e.status = r.status; throw e; }); return r.json(); });
    },
    /* Änderungen gehen kurz gebündelt ans Add-on. Bis zur Bestätigung stehen sie in „pending“, auch über ein Schließen der
       Seite hinweg: pending[k] = Fingerabdrücke der Stände im Add-on, auf denen die Änderung aufbaut. */
    put: function (k) {
      var S = BN.server;
      if (!S.pending[k]) { S.pending[k] = [S.known[k] || ""]; S.keep(); }
      clearTimeout(S.timers[k]); S.timers[k] = setTimeout(function () { S.send(k); }, 300);
    },
    keep: function () { try { if (Object.keys(BN.server.pending).length) localStorage.setItem(PENDING, JSON.stringify(BN.server.pending)); else localStorage.removeItem(PENDING); } catch (e) { } },
    send: function (k, last) { // last: Seite wird gerade verlassen, die Anfrage soll das überleben
      var S = BN.server, epoch = S.epoch; clearTimeout(S.timers[k]); delete S.timers[k];
      if (!S.pending[k] || (S.busy[k] && !last)) return;   // läuft schon eine Anfrage, schickt sie danach den neuen Stand
      var v = BN.store.get(k, null), m = mark(v), b = base(v), url = "api/store/" + encodeURIComponent(k);
      if (S.pending[k].indexOf(b) < 0) { S.pending[k].push(b); S.keep(); }
      S.busy[k] = true;
      return (v === null ? S.req("DELETE", url, undefined, last) : S.req("PUT", url, v, last)).then(function (r) {
        if (epoch !== S.epoch) return;
        S.busy[k] = false; S.known[k] = b; S.failed = false;
        var same = mark(BN.store.get(k, null)) === m;
        if (same) delete S.pending[k]; else { S.pending[k] = [b]; if (!S.timers[k]) S.put(k); }
        S.keep();
        if (same && r && r.value !== undefined) { setLocal(k, r.value); if (S.onMerged) S.onMerged(); }   // der Dienst hat inzwischen etwas ergänzt
      }, function (e) {
        if (epoch !== S.epoch) return;
        S.busy[k] = false;
        var refused = e.status >= 400 && e.status < 500;   // z. B. Speicher voll: Wiederholen hilft nicht
        if (!S.failed || refused) BN.ui && BN.ui.toast && BN.ui.toast(refused ? "Speichern im Add-on abgelehnt: " + e.message : "Add-on nicht erreichbar. Die Änderung bleibt im Browser und wird nachgeholt.");
        S.failed = true;
        if (!refused && !S.timers[k]) S.timers[k] = setTimeout(function () { S.send(k); }, 15000);
      });
    },
    flush: function (last) { var S = BN.server; if (S.on) Object.keys(S.pending).forEach(function (k) { S.send(k, last); }); },
    forget: function () { var S = BN.server; S.epoch++; Object.keys(S.timers).forEach(function (k) { clearTimeout(S.timers[k]); }); S.timers = {}; S.busy = {}; S.pending = {}; S.known = {}; S.keep(); },
    /* Stand des Add-ons übernehmen. Offene Änderungen aus diesem Browser bleiben, wenn das Add-on seitdem nichts Neueres hat;
       hat ein anderes Gerät inzwischen gespeichert, gilt der Stand des Add-ons. Rückgabe: geänderte Schlüssel. */
    adopt: function (store) {
      var S = BN.server, changed = [], lost = [], seen = {};
      try { localKeys().forEach(function (lk) { seen[lk.slice(PRE.length)] = 1; }); } catch (e) { }
      Object.keys(mem).forEach(function (k) { seen[k] = 1; }); Object.keys(store).forEach(function (k) { seen[k] = 1; }); Object.keys(S.pending).forEach(function (k) { seen[k] = 1; });
      Object.keys(seen).forEach(function (k) {
        var v = Object.prototype.hasOwnProperty.call(store, k) ? store[k] : undefined, ms = mark(v), ml = mark(BN.store.get(k, null)), p = S.pending[k], b = base(v);
        S.known[k] = b;
        if (ms === ml) { delete S.pending[k]; return; }
        if (p && p.indexOf(b) >= 0) { S.put(k); return; }
        if (p) { delete S.pending[k]; lost.push(k); }
        setLocal(k, v == null ? undefined : v); changed.push(k);
      });
      S.keep();
      if (lost.some(function (k) { return DATA[k]; })) setTimeout(function () { BN.ui && BN.ui.toast && BN.ui.toast("Eine nicht gespeicherte Änderung wurde verworfen, weil ein anderes Gerät inzwischen gespeichert hat."); }, 0);
      return changed;
    },
    // Zurück in der App: Änderungen von anderen Geräten holen, damit ein alter Stand sie nicht überschreibt
    refresh: function () {
      var S = BN.server;
      if (!S.on || S.refreshing) return Promise.resolve([]);
      if (Object.keys(S.pending).length) { S.flush(); return Promise.resolve([]); }
      S.refreshing = true; var epoch = S.epoch;
      return S.req("GET", "api/store").then(function (store) {
        S.refreshing = false;
        return epoch !== S.epoch || Object.keys(S.pending).length ? [] : S.adopt(store || {});   // inzwischen hier geändert: nichts anfassen
      }, function () { S.refreshing = false; return []; });
    },
    /* Start: Add-on fragen. Im Home-Assistant-Panel (Ingress) wird geduldig gewartet, bis das Add-on antwortet –
       etwa während es nach einem Update neu startet –, statt mit leerem Browser-Speicher loszulegen. */
    init: function (done) {
      var S = BN.server, finished = false, end = function () { if (!finished) { finished = true; done(); } };
      if (typeof fetch !== "function" || location.protocol === "file:") return end();
      var ingress = /\/api\/hassio_ingress\//.test(location.pathname), tries = 0, t = ingress ? null : setTimeout(end, 2500);
      var msg = function (txt) { var m = document.getElementById("main"); if (m && !finished) m.innerHTML = '<div class="page"><p class="mut">' + txt + "</p></div>"; };
      function apply(res) {
        var store = res[0] || {}, keys = Object.keys(store);
        try { S.pending = JSON.parse(localStorage.getItem(PENDING)) || {}; } catch (e) { S.pending = {}; }
        if (keys.length) S.adopt(store);   // das Add-on ist maßgeblich, bis auf noch nicht bestätigte Änderungen
        else { try { localKeys().forEach(function (lk) { S.put(lk.slice(PRE.length)); }); } catch (e) { } }   // erstes Öffnen: vorhandene Browserdaten ins Add-on übernehmen
        if (res[1]) BN.applyMarket(res[1]);
      }
      function attempt() {
        tries++;
        S.req("GET", "api/info").then(function (info) {
          if (!info || !info.addon) throw new Error("kein Add-on");
          return Promise.all([S.req("GET", "api/store"), S.req("GET", "api/market").catch(function () { return null; })]).then(function (res) { S.info = info; apply(res); S.on = true; });
        }).then(function () {
          clearTimeout(t); var late = finished; end(); S.offline(false);
          if (late && BN.route) BN.route(true);   // Antwort kam nach dem Start ohne Add-on: mit den Daten des Add-ons neu zeichnen
        }, function () {
          S.on = false;
          if (ingress && tries < 45) { msg("Das Add-on startet gerade (zum Beispiel nach einem Update). Stackwise wartet darauf …"); setTimeout(attempt, 2000); return; }
          clearTimeout(t); end(); if (ingress) S.offline(true);
        });
      }
      attempt();
    },
    // Hinweis, wenn das Add-on im Panel nicht erreichbar ist: Daten fehlen dann, Eingaben bleiben nur im Browser
    offline: function (on) {
      var b = document.getElementById("offline-banner");
      if (!on) { if (b) b.remove(); return; }
      if (b) return;
      b = document.createElement("div"); b.id = "offline-banner"; b.setAttribute("role", "alert");
      b.innerHTML = "Das Add-on antwortet nicht. Deine gespeicherten Käufe und Pläne werden deshalb gerade nicht angezeigt; trag bitte nichts ein. <button type='button'>Neu laden</button>";
      b.querySelector("button").onclick = function () { location.reload(); };
      document.body.appendChild(b);
    }
  };
  BN.pushNote = function (what) { return what + " wird gespeichert."; };
  // „Live“ heißt höchstens zwei Stunden alt (das Add-on fragt je nach Einstellung bis zu stündlich ab)
  BN.checkLive = function () { var D = BN.model.D; D.live = D.spotAt != null && Date.now() - D.spotAt < 2 * 36e5; return D.live; };
  // Stand des Kurses: „live“ oder „Stand 22.12.2026, 14:05“; der eingebaute Kurs hat nur ein Datum
  BN.priceStand = function () {
    var D = BN.model.D; if (D.live) return "live";
    if (D.spotAt == null) return "Stand " + D.today.toLocaleDateString("de-DE");
    return "Stand " + new Date(D.spotAt).toLocaleString("de-DE", { day: "numeric", month: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" });
  };
  // Live-Marktdaten aus dem Add-on übernehmen
  BN.applyMarket = function (m) {
    var D = BN.model.D;
    if (m.spot && m.spot.USD) { D.spot = { USD: m.spot.USD, EUR: m.spot.EUR, CHF: m.spot.CHF }; D.spotAt = +m.spotTime > 0 ? m.spotTime * 1000 : Date.now(); BN.checkLive(); var n = new Date(); D.today = new Date(Date.UTC(n.getFullYear(), n.getMonth(), n.getDate())); }
    if (m.history && m.history.length > 100) D.history = m.history;
    var MK = root.BN_MARKET;
    if (MK) {
      if (m.weekly && m.weekly.length > 100) MK.weekly = m.weekly;
      if (m.fng && m.fng.length) MK.fng = m.fng;
      if (m.now) { MK.now = Object.assign({}, MK.now, m.now); if (BN.market) BN.market.now = MK.now; }
      MK.asOf = new Date().toISOString().slice(0, 10);
    }
  };

  // Gespeicherte Pläne (max. 20)
  BN.plans = {
    MAX: 20,
    all: function () {
      return BN.store.get("plans", []).map(function (p) {   // bis 1.38.0 war statt des Geburtsjahrs das Alter gespeichert
        if (p && p.inputs && (p.type === "fire" || p.type === "haushalt")) BN.model.birth(p.inputs, new Date(p.updated || p.created || "2026-12-31").getFullYear() || 2026);
        return p;
      });
    },
    list: function (type) { return BN.plans.all().filter(function (p) { return !type || p.type === type; }); },
    save: function (type, name, inputs, id) {
      var all = BN.plans.all(), now = new Date().toISOString();
      var ex = id && all.find(function (p) { return p.id === id; });
      if (ex) { ex.name = name; ex.inputs = inputs; ex.updated = now; }
      else {
        if (all.length >= BN.plans.MAX) return { error: "Maximal " + BN.plans.MAX + " Pläne. Lösche zuerst einen." };
        ex = { id: "p" + Date.now().toString(36), type: type, name: name, inputs: inputs, created: now, updated: now };
        all.push(ex);
      }
      BN.store.set("plans", all); return ex;
    },
    /* Id des Plans, der im Rechner gerade geöffnet ist, sonst null. Ein gelöschter Plan gilt nicht mehr als geöffnet,
       sonst bekäme der Rechner die gemeinsamen Annahmen nie wieder. */
    open: function (type) {
      var id = BN.store.get("plan:" + type, null);
      return id && BN.store.get("plans", []).some(function (p) { return p && p.id === id; }) ? id : null;
    },
    remove: function (id) {
      var all = BN.store.get("plans", []), p = all.find(function (x) { return x.id === id; }), g = BN.store.get("shared:assumptions", null);
      BN.store.set("plans", all.filter(function (x) { return x.id !== id; }));
      if (!p || BN.store.get("plan:" + p.type, null) !== id) return;
      BN.store.set("plan:" + p.type, null);
      if (g && g.own && g.own[p.type]) { g.own = Object.assign({}, g.own); delete g.own[p.type]; BN.store.set("shared:assumptions", g); }   // die abweichende Inflation gehörte zum Plan
    },
    exportAll: function () { return JSON.stringify({ app: "stackwise", version: 1, exported: new Date().toISOString(), plans: BN.plans.all(), purchases: BN.store.get("purchases", []), wallets: BN.store.get("wallets", []), taxRules: BN.store.get("taxRules", null), plancheckEntries: BN.store.get("plancheck:entries", []), vermoegen: BN.store.get("vermoegen", null), anlageplan: BN.store.get("anlageplan", null), notfall: BN.store.get("notfall", null) }, null, 2); },
    /* Vollständige Sicherung: zusätzlich der ganze Datenstand („store“: auch Eingaben der Rechner, gemeinsame Annahmen, Währung, Ansichten)
       und im Add-on das News-Archiv. Die einzelnen Listen bleiben dabei, damit „Ergänzen“ und ältere Versionen die Datei lesen können. */
    exportFull: function () {
      var S = BN.server, tries = 0;
      function saved() {   // erst offene Änderungen ins Add-on, sonst fehlten sie in der Datei
        if (!Object.keys(S.pending).length) return Promise.resolve();
        if (S.failed || tries++ > 40) return Promise.reject(new Error("Die letzten Änderungen sind noch nicht im Add-on gespeichert. Bitte gleich noch einmal versuchen."));
        S.flush(); return new Promise(function (r) { setTimeout(r, 250); }).then(saved);
      }
      var full = S.on && S.info && S.info.fullBackup ? saved().then(function () { return S.req("GET", "api/export"); }) : Promise.resolve({ store: localAll() });
      return full.then(function (f) {   // mit dem Schlüssel des Notfallordners, sonst wäre er auf einem neuen Gerät verloren
        return (BN.tresor && f.store && f.store.notfall ? BN.tresor.keysFor(f.store.notfall) : Promise.resolve(null)).then(function (k) { return JSON.stringify(Object.assign(JSON.parse(BN.plans.exportAll()), { version: 2 }, f, k ? { notfallKeys: k } : {})); });
      });
    },
    // „Ersetzen“: vollständige Sicherungen stellen alles wieder her (Rückgabe true: Seite neu laden), ältere Dateien wie bisher
    replaceAll: function (text) {
      var S = BN.server, j;
      try { j = JSON.parse(text); } catch (e) { return Promise.reject(new Error("Keine gültige Sicherungsdatei")); }
      if (!j || !j.store || typeof j.store !== "object" || Array.isArray(j.store)) return new Promise(function (r) { BN.plans.importAll(text, "replace"); r(false); });
      if (S.on) return S.req("POST", "api/import", { store: j.store, events: j.events, headlines: j.headlines, notfallKeys: j.notfallKeys }).then(function () { BN.store.clearLocal(); return true; });
      return (BN.tresor && j.notfallKeys ? BN.tresor.load(false, j.notfallKeys) : Promise.resolve()).then(function () {
        BN.store.clearLocal(); Object.keys(j.store).forEach(function (k) { setLocal(k, j.store[k]); }); return true;
      });
    },
    importAll: function (text, mode) {   // mode: 'merge' (Standard: Buchungen ergänzen) | 'replace'
      var j = JSON.parse(text);
      if (!j || (!Array.isArray(j.plans) && !Array.isArray(j.purchases) && !Array.isArray(j.txs))) throw new Error("Keine gültige Sicherungsdatei");
      if (!j.plans) j.plans = [];
      if (!j.purchases && Array.isArray(j.txs)) j.purchases = j.txs;
      // unvollständige Einträge auslassen, sie würden Listen und Auswertungen stören; fehlende IDs ergänzen (bei gleicher Datei gleich, damit nichts doppelt kommt)
      if (Array.isArray(j.purchases)) j.purchases = j.purchases.map(function (t, i) { return t && typeof t === "object" && !t.id ? Object.assign({}, t, { id: "imp" + i + "-" + mark(t) }) : t; }).filter(function (t) { return t && t.type && /^\d{4}-\d{2}-\d{2}$/.test(t.date); });
      j.plans = (Array.isArray(j.plans) ? j.plans : []).filter(function (p) { return p && p.id && p.type; });
      if (Array.isArray(j.wallets)) j.wallets = j.wallets.filter(function (w) { return w && w.id; });
      var used = {}; BN.store.get("purchases", []).forEach(function (t) { used[t.wallet] = 1; if (t.toWallet) used[t.toWallet] = 1; });   // vor dem Ergänzen
      var all = BN.plans.all(), ids = {}; all.forEach(function (p) { ids[p.id] = 1; });
      j.plans.forEach(function (p) { if (!ids[p.id] && all.length < BN.plans.MAX) all.push(p); });
      BN.store.set("plans", all);
      if (Array.isArray(j.purchases) && j.purchases.length) {
        if (mode === "replace") BN.store.set("purchases", j.purchases);
        else { var cur = BN.store.get("purchases", []), seen = {}; cur.forEach(function (t) { seen[t.id] = 1; }); BN.store.set("purchases", cur.concat(j.purchases.filter(function (t) { return !seen[t.id]; }))); }
      }
      if (Array.isArray(j.wallets) && j.wallets.length) {
        if (mode === "replace") BN.store.set("wallets", j.wallets);
        else { // eine noch unbenutzte Wallet mit gleicher ID ist die automatisch angelegte „Meine Wallet“: Name und Abgleiche aus der Sicherung nehmen
          var inFile = {}; j.wallets.forEach(function (w) { inFile[w.id] = 1; });
          var cw = BN.store.get("wallets", []).filter(function (w) { return used[w.id] || !inFile[w.id]; }), sw = {}; cw.forEach(function (w) { sw[w.id] = 1; }); BN.store.set("wallets", cw.concat(j.wallets.filter(function (w) { return !sw[w.id]; }))); }
      }
      if (j.taxRules && (mode === "replace" || !BN.store.get("taxRules", null))) BN.store.set("taxRules", j.taxRules);
      if (Array.isArray(j.plancheckEntries) && j.plancheckEntries.length) {
        var ce = mode === "replace" ? [] : BN.store.get("plancheck:entries", []), sm = {}; ce.forEach(function (e) { sm[e.month] = 1; });
        BN.store.set("plancheck:entries", ce.concat(j.plancheckEntries.filter(function (e) { return e && e.month && !sm[e.month]; })));
      }
      if (j.vermoegen && Array.isArray(j.vermoegen.items)) {
        var cv = BN.store.get("vermoegen", null);
        if (mode === "replace" || !cv || !Array.isArray(cv.items)) BN.store.set("vermoegen", j.vermoegen);
        else {
          var si = {}; cv.items.forEach(function (x) { si[x.id] = 1; });
          BN.store.set("vermoegen", Object.assign({}, j.vermoegen, cv, { items: cv.items.concat(j.vermoegen.items.filter(function (x) { return x && x.id && !si[x.id]; })), history: Object.assign({}, j.vermoegen.history, cv.history),
            target: cv.target != null ? cv.target : j.vermoegen.target, btcManual: +cv.btcManual || j.vermoegen.btcManual || 0 }));
        }
      }
      if (j.anlageplan && typeof j.anlageplan === "object") { var ap = BN.store.get("anlageplan", null); BN.store.set("anlageplan", mode === "replace" || !ap || !BN.anlageplan ? j.anlageplan : BN.anlageplan.merge(ap, j.anlageplan)); }
      // Notfallordner: verschlüsselt, lässt sich nicht zusammenführen. Erst den Schlüssel übernehmen, dann den Inhalt
      if (j.notfall && BN.tresor && BN.tresor.isBox(j.notfall) && (mode === "replace" || !BN.store.get("notfall", null))) BN.tresor.load(false, j.notfallKeys).then(function () { BN.store.set("notfall", j.notfall); }, function () { BN.ui.toast("Der Notfallordner konnte nicht übernommen werden."); });
      return all.length;
    }
  };

  BN.state = { cur: BN.store.get("cur", "EUR"), listeners: [] };
  BN.setCur = function (c) {
    BN.state.cur = c; BN.store.set("cur", c);
    // ganze Seite neu aufbauen, damit wirklich jede Anzeige die neue Währung nimmt; Scroll-Position bleibt
    if (BN.route) { var y = window.scrollY; BN.route(true); window.scrollTo(0, y); return; }
    BN.state.listeners.forEach(function (f) { f(); });
  };
  BN.onChange = function (f) { BN.state.listeners.push(f); };

  // Live-Kurse (nur wo fetch zu fremden Hosts erlaubt ist, z. B. auf dem Umbrel). Fehler werden still ignoriert.
  BN.live = function (done) {
    if (typeof fetch !== "function") return;
    var ctl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var t = setTimeout(function () { ctl && ctl.abort(); }, 6000);
    fetch("https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd,eur,chf", ctl ? { signal: ctl.signal } : {})
      .then(function (r) { return r.json(); })
      .then(function (j) {
        clearTimeout(t);
        var b = j && j.bitcoin; if (!b || !b.usd) return;
        var D = BN.model.D; D.spot = { USD: b.usd, EUR: b.eur, CHF: b.chf }; D.spotAt = Date.now(); D.live = true;
        var now = new Date(); D.today = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
        var d = Math.round(BN.model.todayDay()), h = D.history;
        if (h.length && h[h.length - 1][0] < d) h.push([d, b.usd]);
        done && done();
      }).catch(function () { clearTimeout(t); });
  };
})(typeof window !== "undefined" ? window : globalThis);
