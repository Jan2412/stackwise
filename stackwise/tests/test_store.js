/* Tests für den Speicher der App: Abgleich zwischen Browser und Add-on, Sicherungsdatei (mit nachgebildetem Browser, ohne Netz).
   Aufruf: node stackwise/tests/test_store.js */
"use strict";
const vm = require("vm"), fs = require("fs"), path = require("path");
const CODE = fs.readFileSync(path.join(__dirname, "..", "app", "js", "core", "util.js"), "utf8");

let fails = 0, count = 0;
function ok(cond, msg, val) { count++; if (!cond) { fails++; console.log("✗", msg, val === undefined ? "" : "→ " + JSON.stringify(val)); } }
const wait = ms => new Promise(r => setTimeout(r, ms));
const clone = v => JSON.parse(JSON.stringify(v));

function addon(store) { return { store: store || {}, down: false, refuse: false, puts: 0 }; }
function ring(srv, b) {   // wie notfall_keys() im Dienst
  const r = srv.ring || { current: null, keys: {} }; r.keys = Object.assign({}, b.keys, r.keys);
  if (b.create && !r.current && !Object.keys(r.keys).length) r.keys.neu1 = Buffer.alloc(32, 7).toString("base64");
  r.current = r.current || Object.keys(r.keys)[0] || null; if (r.current) srv.ring = r; return r;
}
// Ein Gerät: eigener localStorage („disk“ überlebt das Neuladen), gemeinsames Add-on
async function open(srv, disk) {
  const toasts = [];
  const localStorage = {
    getItem: k => k in disk ? disk[k] : null, setItem: (k, v) => { disk[k] = String(v); }, removeItem: k => { delete disk[k]; },
    key: i => Object.keys(disk)[i], get length() { return Object.keys(disk).length; }
  };
  const ctx = { console, Math, Date, JSON, Object, Promise, setTimeout, clearTimeout, localStorage, location: { pathname: "/", search: "", hash: "" }, document: { getElementById: () => null } };
  ctx.window = ctx; ctx.self = ctx;
  let closed = false;
  ctx.fetch = async (url, o) => {
    if (closed || srv.down) throw new Error("Netz weg");
    const method = (o && o.method) || "GET", answer = (j, status) => ({ ok: !status, status: status || 200, json: async () => (j === null ? null : clone(j)) });
    const key = (url.match(/api\/store\/(.+)$/) || [])[1];
    if (/api\/info/.test(url)) return answer({ addon: true, fullBackup: true });
    if (/api\/export/.test(url)) return answer({ store: srv.store, events: srv.events || [], headlines: [] });
    if (/api\/import/.test(url)) { const b = JSON.parse(o.body); srv.store = b.store; srv.events = b.events; if (b.notfallKeys) ring(srv, { keys: b.notfallKeys }); return answer({ ok: true }); }
    if (/api\/notfall-key/.test(url)) return answer(ring(srv, JSON.parse(o.body)));
    if (/api\/market/.test(url)) return answer(null);
    if (key) {
      if (srv.refuse) return answer({ error: "voll" }, 400);
      srv.puts++;
      if (method === "DELETE") delete srv.store[decodeURIComponent(key)]; else srv.store[decodeURIComponent(key)] = JSON.parse(o.body);
      if (srv.merge && method === "PUT") return answer({ ok: true, value: srv.store[decodeURIComponent(key)] = srv.merge(JSON.parse(o.body)) });
      return answer({ ok: true });
    }
    if (/api\/store/.test(url)) return answer(srv.store);
    throw new Error("unerwartet " + url);
  };
  vm.createContext(ctx); vm.runInContext(CODE, ctx, { filename: "util.js" });
  ctx.BN.ui = { toast: t => toasts.push(t) };
  await new Promise(r => ctx.BN.server.init(r));
  return { BN: ctx.BN, ctx, toasts, close: () => { closed = true; } };
}
const ids = l => (l || []).map(x => x.id).join();

(async function () {
  // Normales Speichern und Löschen
  let srv = addon({ purchases: [{ id: "a" }] }), disk = { "stackwise:alt": "1" }, p = await open(srv, disk);
  ok(p.BN.server.on, "Add-on erkannt");
  ok(ids(p.BN.store.get("purchases", [])) === "a" && !("stackwise:alt" in disk), "Stand des Add-ons übernommen, Altes entfernt", disk);
  p.BN.store.set("purchases", [{ id: "a" }, { id: "b" }]); p.BN.store.set("cur", "CHF"); await wait(350);
  ok(ids(srv.store.purchases) === "a,b" && srv.store.cur === "CHF" && !("stackwise-offen" in disk), "gespeichert und bestätigt", srv.store);
  p.BN.store.del("cur"); await wait(350); ok(!("cur" in srv.store), "gelöscht");

  // Alter Kurs ist nicht „live“, ältere Pläne bekommen ein Geburtsjahr
  {
    const q = (await open(addon({ plans: [{ id: "p", type: "fire", inputs: { age: 40 }, updated: "2026-12-10T10:00:00Z" }, { id: "d", type: "dca", inputs: { rate: 1 } }] }), {})).BN, spot = { USD: 1, EUR: 1, CHF: 1 }, D = { today: new Date() }, h = n => Date.now() / 1000 - n * 3600;
    q.model = { D, birth: (I, y) => { I.birthYear = y - I.age; } };
    q.applyMarket({ spot, spotTime: h(0.5) }); ok(D.live && q.priceStand() === "live", "Kurs: halbe Stunde alt ist live");
    q.applyMarket({ spot, spotTime: h(72) }); ok(!D.live && /^Stand \d+\.\d+\.\d{4}, \d\d:\d\d$/.test(q.priceStand()), "Kurs: drei Tage alt zeigt den Stand", q.priceStand());
    q.applyMarket({ spot }); ok(D.live, "Kurs: ohne Zeitangabe wie bisher live"); D.spotAt = Date.now() - 3 * 36e5; ok(!q.checkLive(), "Kurs: veraltet auch ohne neue Antwort");
    ok(q.plans.list("fire")[0].inputs.birthYear === 1986 && !("birthYear" in q.plans.list("dca")[0].inputs), "Pläne: Geburtsjahr aus dem Alter von damals");
  }

  // Seite geschlossen, bevor das Add-on die Änderung hatte
  p.BN.store.set("purchases", [{ id: "a" }, { id: "b" }, { id: "c" }]); p.close(); await wait(350);
  ok(ids(srv.store.purchases) === "a,b", "Änderung kam nicht an");
  p = await open(srv, disk); ok(ids(p.BN.store.get("purchases")) === "a,b,c", "nach dem Neuladen noch da");
  await wait(350); ok(ids(srv.store.purchases) === "a,b,c", "und nachgeholt", srv.store);

  // Ebenso, wenn inzwischen ein anderes Gerät gespeichert hat: dann gilt dessen Stand
  p.BN.store.set("purchases", [{ id: "x" }]); p.close(); await wait(350);
  srv.store.purchases = [{ id: "pc" }];
  p = await open(srv, disk); await wait(350);
  ok(ids(p.BN.store.get("purchases")) === "pc" && ids(srv.store.purchases) === "pc" && p.toasts.length === 1, "neuerer Stand gewinnt, mit Hinweis", p.toasts);

  // Verlassen der Seite schickt sofort
  p.BN.store.set("purchases", [{ id: "y" }]); p.BN.server.flush(true); await wait(20);
  ok(ids(srv.store.purchases) === "y", "beim Verlassen sofort geschickt");
  await wait(350);

  // Zwei Geräte im Wechsel
  const phone = await open(srv, {});
  phone.BN.store.set("purchases", [{ id: "y" }, { id: "handy" }]); await wait(350);
  const keys = await p.BN.server.refresh();
  ok(keys.join() === "purchases" && ids(p.BN.store.get("purchases")) === "y,handy", "Änderung vom Handy geholt", keys);
  ok((await p.BN.server.refresh()).length === 0, "ohne Änderung nichts zu tun");

  // Add-on weg: bleibt offen, ein Hinweis; danach nachgeholt
  srv.down = true; p.BN.store.set("purchases", [{ id: "z" }]); p.BN.store.set("wallets", [{ id: "w" }]); await wait(350);
  ok(p.toasts.length === 2 && ids(srv.store.purchases) === "y,handy", "Ausfall: genau ein weiterer Hinweis", p.toasts);
  srv.down = false; await p.BN.server.refresh(); await wait(50);
  ok(ids(srv.store.purchases) === "z" && ids(srv.store.wallets) === "w" && !("stackwise-offen" in disk), "nach dem Ausfall nachgeholt", srv.store);

  // Abgelehnt: nicht endlos wiederholen
  srv.refuse = true; p.BN.store.set("wallets", []); await wait(350);
  ok(/voll/.test(p.toasts[2]) && !Object.keys(p.BN.server.timers).length, "Ablehnung im Klartext, keine Wiederholung", p.toasts);
  srv.refuse = false;

  // Zurückspielen einer Sicherung: offene Änderungen dürfen sie nicht überschreiben
  p.BN.store.set("purchases", [{ id: "falsch" }]); srv.store = { purchases: [{ id: "sicherung" }] }; p.BN.store.clearLocal(); await wait(350);
  ok(ids(srv.store.purchases) === "sicherung" && !("stackwise-offen" in disk), "zurückgespielter Stand bleibt", srv.store);
  p.close(); p = await open(srv, disk); ok(ids(p.BN.store.get("purchases")) === "sicherung", "und wird geladen");
  p.close();

  // Gesamtvermögen: der Dienst schreibt im Hintergrund mit, seine Läufe sind keine fremde Änderung
  srv = addon({ vermoegen: { edit: "a", items: [], n: 1 } }); disk = {}; p = await open(srv, disk);
  p.BN.store.set("vermoegen", { edit: "b", items: ["neu"], n: 1 }); p.close(); await wait(350);
  srv.store.vermoegen = { edit: "a", items: [], n: 2 };
  p = await open(srv, disk); await wait(350);
  ok(srv.store.vermoegen.edit === "b" && p.toasts.length === 0, "offene Eingabe überlebt einen Lauf des Dienstes", srv.store);
  srv.store.vermoegen = { edit: "b", items: ["neu"], n: 3 };
  ok((await p.BN.server.refresh()).join() === "vermoegen" && p.BN.store.get("vermoegen").n === 3, "Lauf des Dienstes wird geholt");
  let merged = 0; p.BN.server.onMerged = () => merged++; srv.merge = v => Object.assign({}, v, { n: 4 });
  p.BN.store.set("vermoegen", { edit: "c", items: [], n: 1 }); await wait(350);
  ok(p.BN.store.get("vermoegen").n === 4 && p.BN.store.get("vermoegen").edit === "c" && merged === 1 && !("stackwise-offen" in disk), "Ergänzung des Dienstes beim Speichern übernommen", p.BN.store.get("vermoegen"));
  srv.merge = null; p.BN.store.set("vermoegen", { edit: "d", items: [] }); p.close(); await wait(350); srv.store.vermoegen = { edit: "handy", items: [] };
  p = await open(srv, disk); await wait(350); ok(p.BN.store.get("vermoegen").edit === "handy" && p.toasts.length === 1, "Eingabe auf einem anderen Gerät gilt weiterhin", p.toasts); p.close();

  // Erstes Öffnen: Browserdaten ins leere Add-on
  srv = addon(); p = await open(srv, { "stackwise:purchases": '[{"id":"alt"}]' }); await wait(350);
  ok(ids(srv.store.purchases) === "alt", "Browserdaten übernommen", srv.store); p.close();

  // Sicherungsdatei
  const T = (id, wallet) => ({ id, type: "buy", date: "2024-01-01", btc: 0.01, wallet });
  const full = { purchases: [T("k1", "w1")], wallets: [{ id: "w1", name: "Tresor" }], taxRules: { country: "AT" }, "plancheck:entries": [{ month: "2026-01", btc: 1 }],
    vermoegen: { items: [{ id: "h", type: "konto", value: 5 }], history: { "2026-01": { net: 5 } }, target: 20 }, anlageplan: { budget: [], pots: [{ id: "topf" }], tasks: [], notes: [] } };
  const text = (await open(addon(clone(full)), {})).BN.plans.exportAll();
  let q = (await open(addon({ wallets: [{ id: "w1", name: "Meine Wallet" }] }), {})).BN; q.plans.importAll(text, "merge");
  ok(Object.keys(full).every(k => JSON.stringify(q.store.get(k)) === JSON.stringify(full[k])), "Sicherung: vollständig zurück", Object.keys(full).map(k => q.store.get(k)));
  q = (await open(addon({ purchases: [T("k0", "w1")], wallets: [{ id: "w1", name: "Eigene" }], taxRules: { country: "DE" }, "plancheck:entries": [{ month: "2026-01", btc: 9 }], vermoegen: { items: [{ id: "g" }], history: {}, target: 30 } }), {})).BN;
  q.plans.importAll(text, "merge");
  ok(ids(q.store.get("purchases")) === "k0,k1" && q.store.get("wallets")[0].name === "Eigene" && q.store.get("taxRules").country === "DE" && q.store.get("plancheck:entries")[0].btc === 9, "Ergänzen behält Vorhandenes");
  ok(ids(q.store.get("vermoegen").items) === "g,h" && q.store.get("vermoegen").target === 30 && q.store.get("vermoegen").history["2026-01"].net === 5, "Ergänzen: Gesamtvermögen", q.store.get("vermoegen"));
  q.plans.importAll(text, "replace");
  ok(ids(q.store.get("purchases")) === "k1" && q.store.get("taxRules").country === "AT" && ids(q.store.get("vermoegen").items) === "h", "Ersetzen überschreibt");

  // Beträge: Minus vor dem Währungszeichen, kein normales Leerzeichen (sonst trennt der Browser „€“ vom Betrag)
  const plain = (x) => x.replace(/\u2060/g, "").replace(/\u00a0/g, "_");
  ok(plain(q.fmt.money(-1213, "EUR")) === "−€_1.213" && plain(q.fmt.money(1213.5, "CHF", 2)) === "CHF_1.213,50", "Geldformat", q.fmt.money(-1213, "EUR"));
  ok(plain(q.fmt.money(-0.2, "EUR")) === "€_0" && plain(q.fmt.short(-25000, "USD")) === "−$_25k", "Geldformat: gerundete Null und Kurzform", q.fmt.short(-25000, "USD"));
  const odd = JSON.stringify({ purchases: [null, { type: "buy", date: "gestern" }, { type: "buy", date: "2024-02-02", btc: 1 }] });
  q.plans.importAll(odd, "merge"); q.plans.importAll(odd, "merge");
  ok(q.store.get("purchases").length === 2 && q.store.get("purchases")[1].id, "ungültige Einträge ausgelassen, fehlende ID ergänzt, nichts doppelt", q.store.get("purchases"));

  // Gemeinsame Annahmen und eigener Bestand in den Rechnern
  const c = { console, Math, Date, JSON, Object, localStorage: { getItem: () => null, setItem: () => { throw new Error("voll"); }, removeItem: () => {} }, setTimeout, clearTimeout };
  c.window = c; vm.createContext(c); vm.runInContext(CODE, c);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "app", "js", "core", "rente.js"), "utf8"), c);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "app", "js", "core", "calcpage.js"), "utf8"), c);
  const B = c.BN; let mine = 0.4;
  B.ui = { myBtc: () => mine };
  B.calc = { fire: { DEFAULTS: { btc: 0, inflation: 3 } }, haushalt: { DEFAULTS: { btc: 0.03, inflation: 2 } }, bbd: { DEFAULTS: { btc: 2, inflation: 0 } }, entnahme: { DEFAULTS: { btc: 1, inflation: 2 } } };
  const start = id => { const D = B.calc[id].DEFAULTS, I = Object.assign({}, D, B.store.get("in:" + id, {})); return B.holding.apply(id, B.shared.apply(id, I), D.btc); };
  ok(["fire", "haushalt", "bbd", "entnahme"].every(id => start(id).inflation === 2 && start(id).btc === 0.4), "gleiche Inflation und eigener Bestand in allen Rechnern", start("fire"));
  B.store.set("in:haushalt", { inflation: 4 });
  ok(start("fire").inflation === 4, "früher eingetragene Inflation gilt für alle", start("fire"));
  B.store.set("in:fire", { btc: 0 }); B.holding.mark("fire", { btc: 0 });
  ok(start("fire").btc === 0, "selbst eingetragene 0 bleibt", start("fire"));
  B.holding.mark("fire", { btc: 0.4 }); mine = 0.5;
  ok(start("fire").btc === 0.5, "übernommener Bestand wächst mit", start("fire"));
  B.holding.reset("entnahme"); B.store.set("in:entnahme", { btc: 1.5 });
  ok(start("entnahme").btc === 1.5, "älterer eigener Wert ohne Vermerk bleibt", start("entnahme"));
  B.holding.reset("bbd"); B.store.set("in:bbd", Object.assign(start("bbd"), { income: 1 })); mine = 0.6;   // andere Angabe geändert, dabei wird der Bestand mitgespeichert
  ok(start("bbd").btc === 0.6, "Bestand wächst auch nach einer anderen Änderung mit", start("bbd"));
  B.store.set("plans", [["p1", "bbd"], ["p", "haushalt"], ["b", "haushalt"], ["a", "fire"], ["p2", "fire"], ["p3", "fire"]].map(([id, type]) => ({ id, type, name: id, inputs: {} })));
  B.store.set("in:bbd", { btc: 2, inflation: 0 }); B.store.set("plan:bbd", "p1");
  ok(start("bbd").btc === 2 && start("bbd").inflation === 0, "geöffneter Plan bleibt unverändert", start("bbd"));

  // Abweichungen von den gemeinsamen Annahmen: sichtbar, nie still umgerechnet
  {
    const SH = B.shared, D0 = B.calc, sa = B.store.get("shared:assumptions", null), keep = {}; ["dca", "fire", "bbd", "entnahme", "haushalt"].forEach(id => { keep[id] = [B.store.get("in:" + id, null), B.store.get("plan:" + id, null)]; B.store.del("in:" + id); B.store.del("plan:" + id); });
    B.calc = { fire: { DEFAULTS: { inflation: 3, model: "cycle", tax: "DE", taxRate: 26 } }, haushalt: { DEFAULTS: { inflation: 2, model: "cycle" } }, entnahme: { DEFAULTS: { inflationOn: true, inflation: 2, model: "cycle", country: "DE", taxRate: 26 } }, bbd: { DEFAULTS: { inflation: 0, model: "cycle" } } };
    const load = id => (SH.migrate(), SH.apply(id, Object.assign({}, B.calc[id].DEFAULTS, B.store.get("in:" + id, {})))), old = v => B.store.set("shared:assumptions", { on: true, v });
    // Haushaltsplan: geöffneter Plan mit 3 %, nichts festgelegt
    old({}); B.store.set("in:haushalt", { inflation: 3, model: "cycle" }); B.store.set("plan:haushalt", "p");
    ok(load("haushalt").inflation === 3 && load("fire").inflation === 2, "geöffneter Plan rechnet mit seiner Inflation, die anderen mit 2 %");
    ok(SH.differs("haushalt", load("haushalt")).join() === "inflation" && SH.others().map(x => x.id + x.I.inflation + x.plan).join() === "haushalt3true", "Abweichung des Plans gemeldet", SH.others());
    SH.set({ inflation: 2.5, model: "floor" });
    ok(load("haushalt").inflation === 3 && load("haushalt").model === "cycle" && load("fire").inflation === 2.5 && load("fire").model === "floor", "neue gemeinsame Werte rechnen den geöffneten Plan nicht still um", load("haushalt"));
    ok(SH.differs("haushalt", load("haushalt")).join() === "model,inflation", "beide Abweichungen gemeldet");
    ok(SH.apply("haushalt", load("haushalt"), true).inflation === 2.5, "Zurücksetzen und neuer Plan nehmen die gemeinsamen Werte");
    SH.everywhere(); ok(!SH.others().length && load("haushalt").inflation === 2.5 && load("haushalt").model === "floor", "überall übernehmen", load("haushalt"));
    // eigener Wert in einem Rechner ohne Plan
    const f = load("fire"); f.inflation = 4; SH.push("fire", "inflation", f); B.store.set("in:fire", f);
    ok(load("fire").inflation === 4 && load("bbd").inflation === 4 && SH.values().inflation === 4 && !SH.others().some(x => x.id !== "haushalt"), "andere Inflation gilt überall", SH.others());
    f.inflation = 2.5; SH.push("fire", "inflation", f); B.store.set("in:fire", f); SH.set({ inflation: 2 }); ok(load("fire").inflation === 2, "gleicher Wert folgt wieder", load("fire"));
    f.inflation = 4; SH.push("fire", "inflation", f); B.store.set("in:fire", f); SH.set({ need: 4321 }); SH.reset(); ok(load("fire").inflation === 2 && SH.values().need === 4321 && SH.values().model === "cycle", "Zurücksetzen: Standard gilt, der Bedarf bleibt"); { const g = SH.get(); delete g.v.need; SH.put(g); }
    f.tax = "AT"; f.taxRate = 27.5; SH.push("fire", "tax", f); ok(load("entnahme").country === "AT" && load("entnahme").taxRate === 27.5, "Steuer-Land gilt weiter gemeinsam", load("entnahme"));
    ok(!SH.differs("entnahme", Object.assign(load("entnahme"), { inflationOn: false, inflation: 9 })).length, "ausgeschaltete Inflation ist keine Abweichung");
    // Umstieg: Bis 1.41 festgelegte Werte wirkten auch in geöffneten Plänen, das Ergebnis bleibt gleich
    old({ model: "floor" }); B.store.set("in:haushalt", { inflation: 3, model: "cycle" });
    ok(load("haushalt").model === "floor" && load("haushalt").inflation === 3, "Umstieg ändert kein Ergebnis", load("haushalt"));
    SH.set({ model: "median" }); ok(load("haushalt").model === "floor", "danach behält der Plan seinen Wert");
    // Ausblick und Altersvorsorge-Vergleich
    SH.set({ inflation: 3 }); ok(SH.inflation(null) === 3 && SH.inflation(1) === 1 && SH.ownVergleich({ inflation: 2 }) === null && SH.ownVergleich({ inflation: 2, inflOwn: true }) === 2 && SH.ownVergleich({ inflation: 4 }) === 4, "Ausblick und Vergleich folgen, eigener Wert bleibt");
    // ETF-Steuer, Planungsalter und Bedarf: verschiedene Pläne bleiben verschieden, bis etwas festgelegt ist
    B.calc = { fire: { TAX: { DE: { rate: 26 }, AT: { rate: 27.5 } }, DEFAULTS: { inflation: 3, model: "cycle", needMonthly: 3000, needBase: "today", endAge: 80, etf: 1, etfReturn: 5, tax: "DE", taxRate: 26, taxEtf: null }, etfRate: I => (I.taxEtf != null ? I.taxEtf : ({ DE: 18.4625, AT: 27.5 })[I.tax]) / 100 }, haushalt: { DEFAULTS: { inflation: 2, model: "cycle", need: 5000, planAge: 92, etf: 1, etfReturn: 5, taxEtf: 0 } }, entnahme: { DEFAULTS: { inflationOn: true, inflation: 2, model: "cycle", need: 40000, needBase: "today", country: "DE", taxRate: 26 } } };
    for (const id of ["fire", "haushalt", "entnahme"]) { B.store.del("in:" + id); B.store.del("plan:" + id); } old({});
    B.store.set("in:fire", { needMonthly: 4000, inflation: 2 }); B.store.set("plan:fire", "a"); B.store.set("in:haushalt", { need: 5000, taxEtf: 0 }); B.store.set("plan:haushalt", "b");
    ok(load("fire").needMonthly === 4000 && load("haushalt").need === 5000 && SH.choices("need").map(e => e.x).join() === "4000,5000" && SH.get().open.need && !("need" in SH.values()), "Bedarf 4.000 und 5.000 bleiben beim Update stehen", SH.choices("need"));
    const start0 = SH.withTax("haushalt", B.store.get("in:haushalt")); ok(SH.differs("haushalt", start0).join() === "" && start0.taxEtf === 18.4625 && start0.etfTaxNew && !SH.differs("fire", load("fire")).includes("need"), "ohne ETF-Steuer gespeicherter Plan bekommt sie mit Hinweis, der Bedarf bleibt", SH.differs("haushalt", load("haushalt")));
    ok(SH.withTax("haushalt", { taxEtf: 0, etfTaxSeen: true }).taxEtf === 0 && SH.withTax("haushalt", { taxEtf: 10 }).taxEtf === 10 && !SH.withTax("dca", {}).etfTaxNew && SH.withTax("dca", { etf: 1 }).taxEtf === 18.4625, "bewusst eingetragene 0 % und eigene Sätze bleiben");
    ok(SH.etfTax() === 18.4625 && SH.etfTax("AT") === 27.5, "ETF-Steuer für Ausblick und Vergleich");
    B.store.set("in:haushalt", start0); SH.set({ need: 4500 }); ok(load("fire").needMonthly === 4000 && load("haushalt").need === 5000 && SH.differs("fire", load("fire")).join() === "need" && load("entnahme").need === 54000, "gemeinsamer Bedarf: Pläne bleiben und melden sich, Entnahmeplan rechnet pro Jahr", load("entnahme"));
    B.store.del("plan:haushalt"); ok(load("haushalt").need === 4500 && load("haushalt").taxEtf === 18.4625, "ohne Plan gelten die gemeinsamen Werte", load("haushalt"));
    B.store.set("in:entnahme", { need: 1, needBase: "start" }); const en = load("entnahme"); SH.push("entnahme", "need", en); ok(en.need === 1 && SH.values().need === 4500 && !SH.differs("entnahme", en).includes("need"), "Bedarf in späterer Kaufkraft bleibt außen vor", en);
    SH.push("entnahme", "country", { country: "AT", taxRate: 27.5 }); ok(SH.values().etfTax === 27.5, "Land setzt die ETF-Steuer mit");
    B.store.set("plan:haushalt", "b"); SH.setOn(false); ok(!SH.differs("haushalt", load("haushalt")).length && !SH.others().length, "ausgeschaltet: keine Hinweise");
    // Alles gilt überall: gleiche Werte werden gemeinsam, verschiedene bleiben bis zur Wahl stehen
    for (const id of ["fire", "haushalt", "entnahme"]) { B.store.del("in:" + id); B.store.del("plan:" + id); } old({});
    let w = SH.values(); ok(w.taxCountry === "DE" && w.taxRate === 26 && w.etfReturn === 5 && w.model === "cycle" && !("need" in w) && !Object.keys(SH.get().v).length, "nichts eingetragen: überall der Standard", w);
    old({}); B.store.set("in:fire", { tax: "AT", taxRate: 27.5, etfReturn: 6 }); w = SH.values(); ok(w.taxCountry === "AT" && w.taxRate === 27.5 && w.etfTax === 27.5 && w.etfReturn === 6 && load("entnahme").country === "AT", "einziger Wert gilt für alle", w);
    old({}); B.store.set("in:entnahme", { country: "DE", taxRate: 26, needBase: "today" }); w = SH.values(); ok(!("taxCountry" in w) && !("taxRate" in w) && load("fire").tax === "AT" && load("entnahme").country === "DE", "verschiedene Länder: keines wird überschrieben", w);
    SH.set(SH.country("DE")); ok(load("fire").tax === "DE" && load("fire").taxRate === 26 && SH.values().etfTax === 18.4625, "nach der Wahl gilt es überall", load("fire"));
    B.store.set("vergleich:in", { model: "floor", country: "DE" }); old({ model: "median" }); w = SH.takeV({ model: "floor", country: "DE" }); ok(w.model === "floor" && SH.others().some(x => x.id === "vergleich" && x.keys.join() === "model"), "Vergleich behält ein anderes Kursmodell und meldet es", SH.others());
    SH.everywhere(); ok(SH.takeV({ model: "floor" }).model === "median" && !SH.others().length && B.store.get("vergleich:in").model === "median", "überall übernehmen gilt auch dort");
    SH.pushV("country", { country: "AT" }); ok(load("entnahme").country === "AT" && load("fire").taxRate === 27.5, "Land im Vergleich gilt für alle"); B.store.del("vergleich:in");
    // ETF-Steuer als Steuersatz mit Teilfreistellung
    const ft = o => { const x = SH.fillTax(o); return [x.taxEtf, x.etfGross, x.etfTf].join(); };
    ok(ft({ taxEtf: 18.5 }) === "18.4625,26.375,true" && ft({ taxEtf: null, tax: "DE" }) === "18.4625,26.375,true", "Standard: 26,375 % mit Teilfreistellung");
    ok(ft({ taxEtf: 10 }) === "10,10,false" && ft({ taxEtf: 0 }) === "0,0,false" && ft({ taxEtf: 27.5, tax: "AT", etfTf: true }) === "27.5,27.5,false" && ft({ taxEtf: 18.5, etfTf: false }) === "18.5,18.5,false", "eigene Sätze und andere Länder rechnen wie bisher");
    const ti = { etfGross: 26.375, etfTf: false, taxEtf: 18.4625 }; ok(SH.etfInput(ti, "etfTf") === "taxEtf" && ti.taxEtf === 26.375, "Häkchen weg: voller Satz", ti);
    SH.push("dca", "taxEtf", Object.assign(ti, { etf: 1 })); B.calc.dca = { DEFAULTS: { etf: 1, taxEtf: null } }; const td = SH.apply("dca", { etf: 1, taxEtf: 5 }); ok(SH.values().etfTf === false && td.taxEtf === 26.375 && td.etfTf === false, "gilt samt Häkchen für alle", td);
    SH.set(SH.country("DE")); ok(SH.values().etfTf && SH.values().etfGross === 26.375, "Land setzt beides zurück", SH.values());
    // Haltefrist: Standard gilt, ausgeschaltet wirkt sie überall, aber nur mit deutschen Regeln
    for (const id of ["fire", "haushalt"]) { B.store.del("in:" + id); B.store.del("plan:" + id); B.calc[id].DEFAULTS.hold = true; }
    ok(SH.values().hold === true && SH.hold() && load("fire").hold === true, "Haltefrist gilt als Standard"); SH.push("fire", "hold", { hold: false, tax: "DE" });
    ok(!SH.hold() && !SH.hold("DE") && SH.hold("AT") && load("haushalt").hold === false, "Haltefrist aus: gilt für alle, nicht für Österreich");
    B.store.set("in:fire", { hold: true }); B.store.set("plan:fire", "a"); ok(SH.differs("fire", load("fire")).includes("hold"), "Plan mit Haltefrist wird gemeldet"); SH.set({ hold: true });
    // Seit 1.45 gemeinsam: Renten und Krankenversicherung kommen einmalig aus dem Haushaltsplan in den FIRE-Rechner, geöffnete Pläne bleiben
    {
      const pf = { pension1: 0, pensionAge1: 67, kv1: 0, partner: false, partnerBirthYear: null, pension2: 0, pensionAge2: 67, kv2: 0, taxIncome: 0, pensionIndex: true };
      Object.assign(B.calc.fire.DEFAULTS, pf); Object.assign(B.calc.haushalt.DEFAULTS, pf, { pension1: 1400 });
      const hh = { pension1: 1500, pensionAge1: 67, partner: true, partnerBirthYear: 1981, pension2: 1000, pensionAge2: 66, taxIncome: 0, pensionIndex: true }, seen = { on: true, v: { model: "floor" }, keeps: true, all: true, open: { need: 1 }, ownV: {} };
      const fresh = () => { ["fire", "haushalt"].forEach(id => { B.store.del("in:" + id); B.store.del("plan:" + id); }); B.store.set("shared:assumptions", clone(seen)); };
      fresh(); B.store.set("in:haushalt", clone(hh)); B.store.set("in:fire", { model: "floor" }); let F = load("fire");
      ok(F.pension1 === 1500 && F.partner === true && F.partnerBirthYear === 1981 && F.pension2 === 1000 && F.pensionAge2 === 66 && F.kv1 === 0, "Renten aus dem Haushaltsplan gelten im FIRE-Rechner", F);
      ok(SH.get().open.need === 1 && SH.values().model === "floor", "übrige Annahmen bleiben beim Nachtragen", SH.get());
      fresh(); B.store.set("in:haushalt", clone(hh)); B.store.set("in:fire", { model: "floor" }); B.store.set("plan:fire", "a"); F = load("fire");
      ok(F.pension1 === 0 && !F.partner, "geöffneter FIRE-Plan rechnet weiter ohne Renten", F);
      ok(["pension1", "partner"].every(k => SH.differs("fire", F).includes(k)) && SH.others().some(x => x.id === "fire" && x.keys.includes("pension1")), "Abweichung wird gemeldet", SH.differs("fire", F));
      F = SH.take("fire", F, SH.differs("fire", F)); ok(F.pension2 === 1000 && F.pensionAge2 === 66 && F.partnerBirthYear === 1981 && !SH.differs("fire", F).some(k => SH.RENTE.includes(k)), "Übernehmen nimmt alle Angaben zum Partner mit", F);
      fresh(); F = load("fire"); ok(F.pension1 === 0 && !("pension1" in SH.values()), "ohne Haushaltsplan keine Beispielrente im FIRE-Rechner", F);
      F.kv1 = 282; SH.push("fire", "kv1", F); ok(load("haushalt").kv1 === 282, "Krankenversicherung gilt in beiden Rechnern"); SH.reset(); ok(SH.values().kv1 === 282, "Zurücksetzen behält persönliche Angaben");
      // Kürzung bei frühem Ruhestand (1.47): gilt für laufende Eingaben, geöffnete Pläne melden sie nur
      B.calc.fire.DEFAULTS.pensionCut = B.calc.haushalt.DEFAULTS.pensionCut = false; ["fire", "haushalt"].forEach(id => Object.assign(B.calc[id].DEFAULTS, { pensionHave1: 0, pensionHave2: 0 }));
      Object.assign(B.calc.haushalt.DEFAULTS, { age: 41, retireAge: 51 }); B.calc.fire.DEFAULTS.needMonthly = 3000;
      fresh(); B.store.set("in:haushalt", clone(hh)); ok(load("haushalt").pensionCut === true && load("fire").pensionCut === true, "Kürzung gilt ohne geöffneten Plan");
      B.store.set("plan:haushalt", "b"); F = load("haushalt"); ok(F.pensionCut === false && SH.differs("haushalt", F).includes("pensionCut"), "geöffneter Plan bleibt ungekürzt und meldet es", SH.differs("haushalt", F));
      ok(!SH.differs("haushalt", Object.assign({}, F, { retireAge: 67, partnerAge: 41 })).includes("pensionCut"), "Ruhestand im Rentenalter: nichts zu melden");
      SH.set({ pensionHave1: 700 }); F = SH.take("haushalt", F, ["pensionCut"]); ok(F.pensionCut === true && F.pensionHave1 === 700, "Übernehmen bringt den erreichten Anspruch mit", F);
    }
    // Steigerung und Rentenbeginn (1.49): haben einen neutralen Standard, gelten in beiden Rechnern
    {
      ["fire", "haushalt"].forEach(id => Object.assign(B.calc[id].DEFAULTS, { pension1: 1500, pensionIndex: true, pensionRise: 0, pensionStart1: null, pensionStart2: null })); ["fire", "haushalt"].forEach(id => { B.store.del("in:" + id); B.store.del("plan:" + id); });
      let F = load("fire"); ok(F.pensionRise === 0 && F.pensionStart1 === null && !SH.differs("fire", F).some(k => /pensionRise|pensionStart/.test(k)), "Rentenbeginn: ohne Eintrag alles wie bisher", F);
      F.pensionStart1 = "2053-01"; SH.push("fire", "pensionStart1", F); ok(load("haushalt").pensionStart1 === "2053-01" && SH.show("pensionStart1", "2053-01") === "01/2053", "Rentenbeginn gilt in beiden Rechnern");
      const alt = Object.assign({}, load("fire"), { pensionStart1: null }); ok(SH.differs("fire", alt).includes("pensionStart1"), "Plan ohne Rentenbeginn meldet die Abweichung");
      ok(SH.take("fire", alt, ["pension1"]).pensionStart1 === "2053-01", "Übernehmen bringt den Rentenbeginn mit");
      ok(!SH.differs("fire", Object.assign({}, load("fire"), { pensionRise: 1 })).includes("pensionRise") && SH.differs("fire", Object.assign({}, load("fire"), { pensionIndex: false, pensionRise: 1 })).includes("pensionRise"), "Eigene Steigerung zählt nur ohne Inflationsausgleich");
      // Geburtsmonat (1.55)
      ["fire", "haushalt"].forEach(id => { Object.assign(B.calc[id].DEFAULTS, { birthMonth: "", birthFirst: false, partnerBirthMonth: "", partnerBirthFirst: false }); B.store.del("in:" + id); }); SH.set({ pensionStart1: null });
      F = load("fire"); F.birthMonth = "12"; SH.push("fire", "birthMonth", F); ok(load("haushalt").birthMonth === "12" && SH.show("birthMonth", "12") === "Dezember" && SH.show("birthMonth", "") === "nicht eingetragen", "Geburtsmonat gilt in beiden Rechnern");
      const old = Object.assign({}, load("fire"), { birthMonth: "" }); ok(SH.differs("fire", old).includes("birthMonth") && !SH.differs("fire", old).includes("birthFirst") && SH.take("fire", old, ["pension1"]).birthMonth === "12", "Plan ohne Geburtsmonat meldet es, Übernehmen bringt ihn mit");
      ok(!SH.differs("fire", Object.assign({}, old, { pensionStart1: "2053-01" })).includes("birthMonth"), "Mit Monat laut Bescheid zählt der Geburtsmonat nicht"); SH.reset(); ok(SH.values().birthMonth === "12", "Zurücksetzen behält den Geburtsmonat");
    }
    B.calc = D0; if (sa) B.store.set("shared:assumptions", sa); else B.store.del("shared:assumptions");
    for (const id in keep) [["in:", 0], ["plan:", 1]].forEach(([p, i]) => keep[id][i] != null ? B.store.set(p + id, keep[id][i]) : B.store.del(p + id));
  }

  // Notfallordner: verschlüsselte Ablage, Schlüssel getrennt
  {
    const load = p => { Object.assign(p.ctx, { Uint8Array, TextEncoder, TextDecoder, btoa, atob, crypto: require("crypto").webcrypto }); for (const f of ["vendor/noble.js", "js/core/tresor.js"]) vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "app", f), "utf8"), p.ctx); return p; };
    const data = { person: { name: "Erika Müller" } }, srv = addon({}), dk = {}, p = load(await open(srv, dk)), T = p.BN.tresor;
    await T.load(true); const box = clone(T.seal(data)); p.BN.store.set("notfall", box); await wait(350);
    ok(!JSON.stringify([srv.store, dk]).includes("Erika") && !JSON.stringify([srv.store, dk]).includes(Object.values(srv.ring.keys)[0]), "Datenstand und Browser ohne Klartext und Schlüssel", dk);
    const p2 = load(await open(srv, {})); ok(p2.BN.tresor.read(box) === null, "ohne Schlüssel nicht lesbar"); await p2.BN.tresor.load(false);
    ok(JSON.stringify(p2.BN.tresor.read(p2.BN.store.get("notfall"))) === JSON.stringify(data), "zweites Gerät liest den Ordner");
    const bad = clone(box); bad.ct = (bad.ct[0] === "A" ? "B" : "A") + bad.ct.slice(1);
    ok(T.read(bad) === null && T.seal(data).nonce !== box.nonce, "Veränderung erkannt, jede Speicherung mit neuem Einmalwert");
    const file = await p.BN.plans.exportFull(), fresh = addon({ cur: "EUR" }), p3 = load(await open(fresh, {}));
    await p3.BN.plans.replaceAll(file); const p4 = load(await open(fresh, {})); await p4.BN.tresor.load(false);
    ok(JSON.stringify(p4.BN.tresor.read(p4.BN.store.get("notfall"))) === JSON.stringify(data), "Sicherungsdatei auf neuem Gerät lesbar");
    const own = addon({}), p5 = load(await open(own, {})); p5.BN.plans.importAll(file, "merge"); await wait(400);
    ok(JSON.stringify(p5.BN.tresor.read(p5.BN.store.get("notfall"))) === JSON.stringify(data), "Ergänzen übernimmt Ordner und Schlüssel");
    p5.BN.store.set("notfall", p5.BN.tresor.seal({ eigen: 1 })); p5.BN.plans.importAll(file, "merge"); await wait(50);
    ok(p5.BN.tresor.read(p5.BN.store.get("notfall")).eigen === 1, "Ergänzen lässt den eigenen Ordner stehen");
    const off = addon({}), ld = {}; off.down = true; const p6 = load(await open(off, ld)); await p6.BN.tresor.load(true); p6.BN.store.set("notfall", p6.BN.tresor.seal(data));
    off.down = false; const p7 = load(await open(off, ld)); await p7.BN.tresor.load(false);
    ok(p7.BN.tresor.read(p7.BN.store.get("notfall")) && !("stackwise-notfall-schluessel" in ld) && off.ring, "im Browser begonnen: Schlüssel zieht ins Add-on um", ld);
  }

  // Vollständige Sicherung: jeder Schlüssel kommt an, auch solche, die die einzelnen Listen nicht kennen
  {
    const all = { purchases: [{ id: "a", type: "buy", date: "2026-01-02" }], wallets: [{ id: "w" }], plans: [{ id: "p", type: "dca" }], vermoegen: { items: [{ id: "e", txs: [1] }], history: { "2026-01": 5 } }, "in:fire": { btc: 1 }, "shared:assumptions": { on: true }, "breakeven:positions": [2], "pl:floor": 0.35, cur: "CHF" };
    const from = addon(clone(all)); from.events = [{ title: "E" }]; const o1 = await open(from, {});
    o1.BN.store.set("in:bbd", { btc: 2 }); const t = await o1.BN.plans.exportFull();   // die noch offene Änderung muss mit
    all["in:bbd"] = { btc: 2 };
    const to = addon({ purchases: [{ id: "weg" }], alt: 1 }), dk = {}, o2 = await open(to, dk);
    ok(await o2.BN.plans.replaceAll(t) === true && JSON.stringify(Object.entries(to.store).sort()) === JSON.stringify(Object.entries(all).sort()) && to.events.length === 1, "Vollsicherung: alles übernommen", to.store);
    ok(!Object.keys(dk).length && ids((await open(to, dk)).BN.store.get("purchases")) === "a", "Vollsicherung: Browser-Zwischenspeicher frisch", dk);
    from.down = true; o1.BN.store.set("cur", "EUR"); let err = null; try { await o1.BN.plans.exportFull(); } catch (e) { err = e; }
    ok(err, "Vollsicherung: keine Datei, solange Änderungen fehlen");
    const o3 = await open(addon(), {}); ok(await o3.BN.plans.replaceAll(o1.BN.plans.exportAll()) === false && ids(o3.BN.store.get("purchases")) === "a", "ältere Sicherung weiter lesbar");
  }

  // Werte aus dem Gesamtvermögen
  let w = { etf: 84000.4, etfSave: 250, rent: null, konto: 9000 }; const X = { EUR: 1, USD: 1.2 };
  B.model = { fx: k => X[k] }; B.state.cur = "EUR";
  B.vermoegen = { data: () => ({}), toEur: () => 1, forCalc: () => w };
  const HD = { btc: 0.03, etf: 120000, etfSave: 300, rent: 650, other: 0, inflation: 2 };
  B.calc.haushalt.DEFAULTS = HD; B.calc.fire.DEFAULTS = { btc: 0, etf: 0, etfSave: 0, rent: 0, inflation: 3 };
  B.store.set("in:haushalt", {}); B.store.set("in:fire", {}); B.holding.reset("haushalt"); B.holding.reset("fire");
  let H = start("haushalt");
  ok(H.etf === 84000 && H.etfSave === 250 && H.rent === 0 && H.other === 0, "Vermögen: Depot und Sparrate übernommen, ohne Immobilie zählt die Beispielmiete nicht, Konten nur angeboten", H);
  ok(start("fire").etf === 84000 && start("fire").rent === 0, "Vermögen: auch im FIRE-Rechner", start("fire"));
  H.etfSave = 400; B.holding.mark("haushalt", H, "etfSave"); B.store.set("in:haushalt", H); w = { etf: 90000, etfSave: 260, rent: 700, konto: 9000 };
  H = start("haushalt"); ok(H.etf === 90000 && H.etfSave === 400 && H.rent === 700, "Vermögen: eigene Eingabe bleibt, der Rest folgt", H);
  B.state.cur = "USD"; ok(start("haushalt").etf === 108000 && start("haushalt").etfSave === 400, "Vermögen: in der angezeigten Währung", start("haushalt")); B.state.cur = "EUR";
  H.other = 9000; B.holding.mark("haushalt", H, "other"); w = { etf: null, etfSave: 260, rent: 700, konto: 9500 };
  H = start("haushalt"); ok(H.etf === 0 && H.other === 9500, "Vermögen: entferntes Depot zählt nicht weiter, übernommene Konten folgen", H);
  w = { etf: 90000, etfSave: null, rent: null, konto: null };
  const old = { btc: 0.6, inflation: 3 }; B.holding.mark("fire", old); B.store.set("in:fire", old); B.store.set("plan:fire", "p2");
  ok(start("fire").etf === 0, "Vermögen: älterer gespeicherter Plan rechnet weiter ohne ETF", start("fire"));
  B.store.set("plan:fire", null); ok(start("fire").etf === 0, "Vermögen: auch nach dem Lösen vom Plan", start("fire"));

  w = { etf: null, etfSave: null, rent: 0, konto: null }; B.store.set("in:haushalt", {}); B.holding.reset("haushalt");
  ok(start("haushalt").rent === 0, "Vermögen: selbst bewohntes Haus, die Beispielmiete zählt nicht", start("haushalt"));

  // Eigene Daten ohne ETF: kein Beispieldepot
  w = { etf: null, etfSave: null, rent: null, konto: 5 }; mine = 0; B.vermoegen.data = () => ({ items: [{ type: "konto" }] }); B.store.set("in:haushalt", {}); B.holding.reset("haushalt");
  H = start("haushalt"); ok(H.etf === 0 && H.etfSave === 0 && H.rent === 0, "Beispieldepot und Beispielmiete zählen nicht, sobald eigene Daten da sind", H);
  B.vermoegen.data = () => ({}); B.holding.reset("haushalt"); H = start("haushalt"); ok(H.etf === 120000 && H.etfSave === 300 && H.rent === 650, "ganz ohne eigene Daten bleibt das Beispiel", H);
  B.vermoegen.data = () => ({ items: [], btcManual: 0.7 }); B.holding.reset("haushalt"); H = start("haushalt"); ok(H.btc === 0.7 && H.etf === 0, "Bestand von Hand aus dem Gesamtvermögen gilt statt des Beispielbestands", H);
  B.vermoegen.data = () => ({});
  // Wallets des Partners zählen beim Partner, nicht doppelt
  HD.partner = false; HD.partnerBtc = 0; mine = 0.5; B.ui.btcByOwner = () => ({ a: 0.3, b: 0.2 }); B.holding.reset("haushalt");
  H = start("haushalt"); ok(H.btc === 0.5 && H.partnerBtc === 0, "ohne Partner gilt der ganze Bestand", H);
  B.store.set("in:haushalt", { partner: true }); H = start("haushalt"); ok(H.btc === 0.3 && H.partnerBtc === 0.2, "mit Partner nach Eigentümer der Wallets geteilt", H);
  B.store.set("in:haushalt", { partner: true, btc: 0.5, partnerBtc: 0.2 }); B.holding.reset("haushalt"); B.store.set("btcsrc:haushalt", "mine"); H = start("haushalt");
  ok(H.btc === 0.3 && H.partnerBtc === 0.2, "bisher doppelt gezählter Bestand wird bereinigt", H);
  delete B.ui.btcByOwner; mine = 0.5; B.store.set("in:haushalt", {}); B.holding.reset("haushalt");

  // Kredite aus dem Gesamtvermögen
  let ks = [{ id: "k", balance: 1000 }]; w = { etf: null, etfSave: null, rent: null, konto: null };
  B.kredit = { forCalc: () => clone(ks) }; HD.loans = []; B.calc.fire.DEFAULTS.loans = []; B.store.set("in:haushalt", {}); B.holding.reset("haushalt");
  H = start("haushalt"); B.store.set("in:haushalt", H); ks[0].balance = 900;
  ok(H.loans[0].balance === 1000 && start("haushalt").loans[0].balance === 900, "Kredite: übernommen und mit dem Gesamtvermögen aktuell", start("haushalt").loans);
  ks = []; ok(start("haushalt").loans.length === 0, "Kredite: abbezahlter Kredit fällt weg", start("haushalt").loans);
  ks = [{ id: "k", balance: 900 }]; const op = { btc: 0.6 }; B.holding.mark("fire", op); B.store.set("in:fire", op); B.store.set("plan:fire", "p3");
  ok(!start("fire").loans.length, "Kredite: älterer gespeicherter Plan rechnet weiter ohne", start("fire").loans);

  // Gelöschter Plan: Der Rechner folgt wieder den gemeinsamen Annahmen, auch wenn der Verweis noch gespeichert ist
  {
    const SH = B.shared, keep = B.store.get("plans"); SH.set({ inflation: 2.5 });
    B.store.set("in:bbd", { btc: 2, inflation: 0 }); B.store.set("plan:bbd", "p1"); SH.mark("bbd", { inflation: 0 }); B.store.set("plan:fire", "p3");
    ok(B.plans.open("bbd") === "p1" && start("bbd").inflation === 0 && SH.get().own.bbd === 1, "geöffneter Plan rechnet mit seinen Werten");
    B.plans.remove("p2"); ok(B.plans.open("bbd") === "p1" && B.plans.open("fire") === "p3", "anderen Plan löschen: geöffnete Pläne bleiben offen");
    B.plans.remove("p1"); ok(B.store.get("plan:bbd", null) === null && start("bbd").inflation === 2.5 && !SH.others().some(x => x.id === "bbd"), "geöffneten Plan löschen: gemeinsame Werte gelten wieder", start("bbd"));
    B.store.set("in:bbd", { btc: 2, inflation: 0 }); B.store.set("plan:bbd", "weg"); ok(B.plans.open("bbd") === null && start("bbd").inflation === 2.5, "Verweis auf einen gelöschten Plan zählt nicht", start("bbd"));
    B.store.set("plans", keep);
  }

  console.log(fails ? fails + " von " + count + " Prüfungen fehlgeschlagen" : count + " Prüfungen, 0 Fehler");
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
