"""Tests für das Gesamtvermögen im Hintergrund, ohne Netz: gleiche Ergebnisse wie die App (braucht node), Sparplan, Abgleich mit der App."""
import copy, datetime as dt, json, os, random, subprocess, sys, tempfile, time
D = tempfile.mkdtemp(); os.environ["STACKWISE_DATA"] = D
here = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(here, "..", "server"))
import stackwise as S, vermoegen as VM
fails = []
def ok(c, m, v=""):
    if not c: fails.append(m); print("✗", m, v)
UTC = dt.timezone.utc
def at(s): return dt.datetime.fromisoformat(s).replace(tzinfo=UTC)

# ---------------- gleiche Ergebnisse wie app/js/core/vermoegen.js, mit zufälligen Beständen
R = random.Random(7)
def month(a=2019, b=2027): return "%d-%02d" % (R.randint(a, b - 1), R.randint(1, 12))
def day(): return "%s-%02d" % (month(), R.randint(1, 28))
def maybe(v, p=0.7): return v if R.random() < p else None
def item(i):
    t = R.choice(VM.TYPES); it = {"id": "i%d" % i, "type": t, "value": maybe(round(R.uniform(0, 5e5), 2)), "date": R.choice([month(), day(), None, ""])}
    if t == "konto" and R.random() < 0.7: it.update(rate=R.choice([None, 0, 1.75, 3.1]), credit=R.choice(["month", "quarter", "year", None]), tax=R.choice(["", None, "26.375"]))
    if t == "kredit": it.update(balance=R.uniform(0, 4e5), rate=R.choice([0, 1.2, 4, None]), payment=R.choice([0, 300, 1500, 9000]))
    if t == "kredit" and R.random() < 0.6: it.update(fixEnd=maybe(month()), nextRate=R.choice([None, 0, 3.5, 6]), extras=[{"id": str(k), "date": day(), "amount": R.choice([500, 7000.5]), "yearly": R.random() < 0.5, "until": maybe(month(), 0.3)} for k in range(R.randint(0, 3))])
    if t == "immobilie": it.update(buyPrice=maybe(3e5), buyDate=maybe(month()), growth=R.choice([None, 0, 2, -1.5]))
    if t == "etf":
        it.update(units=maybe(round(R.uniform(1, 900), 4), 0.5), lastPrice=maybe(R.uniform(5, 300)), lastCur=R.choice(["EUR", "USD", None]))
        if R.random() < 0.7: it["txs"] = [{"id": str(k), "date": day(), "type": R.choice(["buy", "buy", "sell"]), "units": round(R.uniform(1, 50), 4), "fiat": round(R.uniform(50, 5000), 2)} for k in range(R.randint(0, 9))]
        if R.random() < 0.6: it["hist"] = {"p": {month(): R.uniform(5, 300) for _ in range(R.randint(0, 20))}}
        if R.random() < 0.6: it["plan"] = {"id": "p%d" % i, "amount": R.choice([0, 50, 333.33]), "day": R.choice([1, 15, 28, 40]), "start": month(), "end": maybe(month(), 0.3), "last": maybe(month(), 0.3)}
        if it.get("plan") and R.random() < 0.5: it["plan"]["steps"] = [{"from": m, "amount": R.choice([0, 75, 1000])} for m in sorted({month() for _ in range(R.randint(0, 3))})]
    return it
cases = [{"data": {"items": [item(i) for i in range(R.randint(1, 8))], "history": {}}, "now": R.choice(["2026-12-21T09:30:00", "2026-02-28T23:59:00", "2025-01-01T00:10:00"]), "btc": R.uniform(0, 2e5)} for _ in range(600)]
JS = r'''
const vm = require("vm"), fs = require("fs"), c = { console, Math, Date, JSON, Object }; c.window = c; vm.createContext(c);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), c); const V = c.BN.vermoegen, fx = x => x === "USD" ? 0.9 : 1;
console.log(JSON.stringify(JSON.parse(fs.readFileSync(0, "utf8")).map(x => { const T = new Date(x.now + "Z"), d = x.data, s = V.summary(d, x.btc, T, fx), changed = V.remember(d, s, T);
  return { net: s.net, assets: s.assets, debt: s.debt, changed, history: d.history, due: d.items.map(it => V.planDue(it, T, day => ({ price: 7.77 + +day.slice(5, 7), date: day, est: true }))) }; })));'''
out = subprocess.run(["node", "-e", JS, os.path.join(here, "..", "app", "js", "core", "vermoegen.js")], input=json.dumps(cases), capture_output=True, text=True)
ok(out.returncode == 0, "Vergleich: App-Rechnung läuft", out.stderr[-500:])
bad = []
for x, j in zip(copy.deepcopy(cases), json.loads(out.stdout or "[]")):
    n, d = at(x["now"]), x["data"]
    s = VM.summary(d, x["btc"], n, lambda c: 0.9 if c == "USD" else 1.0)
    same = all(abs(s[k] - j[k]) < 1e-6 * max(1, abs(j[k])) for k in ("net", "assets", "debt"))
    same = same and VM.remember(d, s, n.date()) == j["changed"] and d["history"] == j["history"]
    due = [VM.plan_due(it, n.date(), lambda q: {"price": 7.77 + int(q[5:7]), "date": q, "est": True}) for it in d["items"]]
    if not same or [{"txs": t, "last": l} for t, l in due] != j["due"]: bad.append((x, s, j))
ok(len(cases) == 600 and not bad, "Vergleich: Werte, Monatsstand und Sparplan wie in der App", (len(bad), bad[:1]))

# ---------------- frühere Kurse und nachgerechnete Käufe wie in der App
HQ = {"cur": "USD", "ref": None, "prices": {"2025-12-30": 8.0, "2026-01-02": 9.5, "2026-02-03": 12.5, "2026-12-21": 15.0}, "dividends": {"2026-02-10": 0.2}}
HI = [{"type": "etf", "hist": {"x": 1}, "txs": [{"id": str(k), "date": d, "type": y, "units": 9, "fiat": 100, "est": e, "plan": p} for k, (d, y, e, p) in enumerate([("2025-01-02", "buy", True, "p"), ("2026-02-02", "buy", True, "p"),
    ("2026-02-02", "buy", True, None), ("2026-02-02", "buy", False, "p"), ("2026-12-22", "buy", True, "p"), ("2026-03-02", "sell", True, "p")])]}, {"type": "etf"}]
JH = r'''
const vm = require("vm"), fs = require("fs"), c = { console, Math, Date, JSON, Object }; c.window = c; vm.createContext(c);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), c); const x = JSON.parse(fs.readFileSync(0, "utf8")), T = new Date("2026-12-22T10:00:00Z");
console.log(JSON.stringify(x.qs.map(q => { const its = JSON.parse(JSON.stringify(x.items)); return [its.map(i => c.BN.vermoegen.applyHist(i, q, T, k => k === "USD" ? 0.9 : 1).changed), its]; })));'''
QS = [HQ, dict(HQ, ref="EUNL.DE"), dict(HQ, prices={}), dict(HQ, early={"ref": "WLD.PA", "to": "2026-02-03"})]
out = subprocess.run(["node", "-e", JH, os.path.join(here, "..", "app", "js", "core", "vermoegen.js")], input=json.dumps({"qs": QS, "items": HI}), capture_output=True, text=True)
mine = []
for q in QS:
    its = copy.deepcopy(HI); mine.append([[VM.apply_hist(i, q, dt.date(2026, 12, 22), lambda c: 0.9 if c == "USD" else 1.0) for i in its], its])
ok(out.returncode == 0 and json.loads(out.stdout) == mine and mine[0][0] == [2, 0] and mine[3][0] == [1, 0], "Vergleich: frühere Kurse wie in der App", (out.stderr[-300:], out.stdout[:900], mine[0]))

DAYS = [["2023-01-02", 60.0], ["2023-04-21", 80.0]]
ok([VM.price_on({}, DAYS, d, dt.date(2026, 12, 22), lambda c: 1.0, "2023-04-21")["est"] for d in ("2023-01-02", "2023-04-21")] == [True, False], "Sparplan: Kauf zu Ersatzkursen gilt als geschätzt")

ok(all(VM.plan_due({"plan": {"id": "p", "amount": 1, "day": 1, "start": "2027-01", "last": l}}, dt.date(2027, 1, d), lambda q: {"price": 1, "date": q, "est": False})[0] == [] for l, d in ((None, 1), (None, 3), ("2027-01", 4))), "Sparplan: nicht an Neujahr, und eine schon gebuchte Rate nicht noch einmal")

# ---------------- Lauf im Hintergrund
prices = {"2026-10-14": 9.0, "2026-10-15": 10.0, "2026-11-13": 19.0, "2026-11-16": 20.0, "2026-12-14": 24.0}
asked, down = [], [False]
def quote(q):
    asked.append(q)
    if down[0]: raise OSError("offline")
    return {"q": q, "symbol": "X.DE", "name": "X", "price": 30.0, "cur": "EUR", "time": at("2026-12-15T10:00").timestamp()}
S.quote = quote
S.quote_history = lambda q: {"symbol": "X.DE", "cur": "EUR", "ref": None, "prices": dict(prices)}
S.MARKET["spot"] = {"USD": 100000, "EUR": 90000, "CHF": 80000}; S.MARKET["spotTime"] = time.time()
def fresh(**plan):
    p = dict({"id": "p", "amount": 200, "day": 15, "start": "2026-10", "end": None, "last": None}, **plan)
    return {"items": [{"id": "k", "type": "konto", "value": 1000}, {"id": "e", "type": "etf", "isin": "IE00B4L5Y983", "units": 5, "date": "2026-10", "txs": [], "plan": p}], "history": {}, "btcManual": 0.5, "edit": "a"}
def put(v): v = copy.deepcopy(v); m = S.store_put("vermoegen", v); return v if m else None
def reset(v): S.store_put("vermoegen", None); put(v)
def get(): return S.store_all()["vermoegen"]
def etf(v=None): return (v or get())["items"][1]
def ids(v=None): return [t["id"] for t in etf(v)["txs"]]

reset(fresh())
ok(S.refresh_wealth(at("2026-12-15T12:00")), "Lauf: vollständig")
e = etf()
ok(ids() == ["spp-2026-10", "spp-2026-11"] and [t["date"] for t in e["txs"]] == ["2026-10-15", "2026-11-16"] and e["txs"][1]["units"] == 10 and e["plan"]["last"] == "2026-11", "Lauf: Käufe zum Kurs des Tages oder des nächsten Handelstags", e)
ok(e["date"] == "2026-10-31" and e["lastPrice"] == 30 and e["lastDate"] == "2026-12-15" and e["hist"]["p"]["2026-11"] == 20 and get()["edit"] == "a", "Lauf: Bestand festgehalten, Kurs und Monatskurse aktuell", e)
ok(get()["history"]["2026-12"]["net"] == 45000 + 1000 + 30 * 30, "Lauf: Monatsstand gemerkt", get()["history"])
v1 = get(); S.refresh_wealth(at("2026-12-15T18:00")); ok(get() == v1, "Lauf: zweiter Lauf ändert nichts")
prices["2026-12-15"] = 25.0; S.refresh_wealth(at("2026-12-15T20:00")); ok(ids() == ids(v1), "Lauf: Kauftag erst nach Börsenschluss buchen")
S.refresh_wealth(at("2026-12-16T00:30")); ok(ids()[-1] == "spp-2026-12" and etf()["txs"][-1]["units"] == 8, "Lauf: am Tag danach zum Schlusskurs", etf()["txs"])
S.refresh_wealth(at("2027-01-02T08:00")); ok(sorted(get()["history"]) == ["2026-12", "2027-01"] and get()["history"]["2026-12"]["ids"] == ["k", "e"], "Lauf: neuer Monat, alter Stand bleibt", get()["history"])
v2 = get()

# Gelöscht oder geändert: bleibt so
x = get(); etf(x)["txs"] = [dict(t, units=7.5) for t in etf(x)["txs"] if t["id"] != "spp-2026-11"]; x["edit"] = "b"
ok(put(x) is None, "App: aktueller Stand wird unverändert übernommen")
S.refresh_wealth(at("2027-01-02T09:00"))
ok(ids() == ["spp-2026-10", "spp-2026-12"] and all(t["units"] == 7.5 for t in etf()["txs"]), "Lauf: gelöschter und geänderter Kauf bleiben so", etf()["txs"])

# App war schon offen, bevor der Dienst gebucht hat, und speichert danach ihren alten Stand
reset(v2); old = copy.deepcopy(v1); old["items"][0]["value"] = 2222; old["edit"] = "c"
r = put(old)
ok(r and get() == r and r["items"][0]["value"] == 2222 and ids(r) == ["spp-2026-10", "spp-2026-11", "spp-2026-12"] and sorted(r["history"]) == ["2026-12", "2027-01"], "App mit altem Stand: Eingabe gilt, Kauf und Monatsstand des Dienstes bleiben", r)
ok(put(old) and ids() == ["spp-2026-10", "spp-2026-11", "spp-2026-12"], "App mit altem Stand: mehrfach speichern verdoppelt nichts")
x = get(); etf(x)["txs"].pop(); put(x); put(old)
ok(ids() == ["spp-2026-10", "spp-2026-11"] and etf()["plan"]["last"] == "2026-12", "App mit altem Stand: auf anderem Gerät gelöschter Kauf kommt nicht zurück", etf())
S.refresh_wealth(at("2027-01-02T09:00")); ok(ids() == ["spp-2026-10", "spp-2026-11"], "… auch nicht beim nächsten Lauf")
x = copy.deepcopy(old); etf(x)["txs"] = []; etf(x)["plan"] = None
reset(v2); put(x); ok(ids() == [] and etf()["plan"] is None, "App: gelöschter Sparplan bleibt gelöscht")
x = copy.deepcopy(old); del x["items"][1]; reset(v2); put(x); ok(len(get()["items"]) == 1, "App: gelöschter Posten bleibt gelöscht")
reset(v2); ok(put({"items": [{"id": "neu", "type": "konto", "value": 1}], "history": {}}) is None, "App: fremde Sicherungsdatei wird nicht vermischt")

# Eingabe, während der Dienst Kurse holt
reset(fresh())
def slow(q):
    y = get(); y["items"][0]["value"] = 777; etf(y)["txs"].append({"id": "von-hand", "date": "2026-12-01", "type": "buy", "units": 1, "fiat": 20}); put(y)
    return quote(q)
S.quote = slow; S.refresh_wealth(at("2026-12-16T00:30")); S.quote = quote
ok(get()["items"][0]["value"] == 777 and ids() == ["von-hand", "spp-2026-10", "spp-2026-11", "spp-2026-12"], "Lauf: Eingabe während des Abrufs bleibt", get())

# Immobilie mit unvollständigem oder unlesbarem Kaufdatum hält den Lauf nicht auf
haus = {"id": "h", "type": "immobilie", "buyPrice": 100000, "buyDate": "2015", "growth": 2}
ok(abs(VM.property_value(haus, at("2025-01-01")) - 100000 * 1.02 ** 10) < 20 and VM.property_value(dict(haus, buyDate="Juni"), at("2025-01-01")) == 100000, "Immobilie: Kaufdatum nur mit Jahr")
d0 = fresh(); d0["items"].append(dict(haus)); reset(d0)
ok(S.refresh_wealth(at("2026-12-16T00:30")) and get()["history"].get("2026-12") and ids() == ["spp-2026-10", "spp-2026-11", "spp-2026-12"], "Lauf: Kaufdatum nur mit Jahr stört nicht", get())

# Leere Antwort der Kursquelle: vorhandene Kurse bleiben, ohne Kurse wird es wieder versucht
e1, D1 = {"type": "etf"}, dt.date(2026, 12, 22)
VM.apply_hist(e1, {"prices": {}}, D1, lambda c: 1.0); ok(not VM.hist_fresh(e1, D1), "Kurse: leere Antwort gilt nicht als geholt")
VM.apply_hist(e1, {"prices": {"2026-01-02": 10, "2026-12-21": 15}}, D1, lambda c: 1.0); VM.apply_hist(e1, {"prices": {}}, D1, lambda c: 1.0)
ok(e1["hist"]["y"]["2026"]["a"] == 10 and VM.hist_fresh(e1, D1), "Kurse: leere Antwort löscht nichts", e1)

# Ausfälle
reset(fresh()); down[0] = True
ok(not S.refresh_wealth(at("2026-12-16T00:30")) and ids() == [], "Ohne Kurse: nicht buchen, bald wiederholen")
S.WEALTH["next"] = 0; S.wealth_job(); ok(S.WEALTH["next"] - time.time() < 3700, "Wiederholung nach einer Stunde"); n = len(asked); S.wealth_job(); ok(len(asked) == n, "dazwischen Ruhe")
down[0] = False; S.WEALTH["next"] = 0; S.wealth_job(); ok(S.WEALTH["next"] - time.time() > 5 * 3600, "nach Erfolg alle sechs Stunden")
reset(fresh(start="2026-12")); del prices["2026-12-15"]
S.refresh_wealth(at("2026-12-18T12:00")); ok(ids() == [], "Kein Schlusskurs seit dem Kauftag: warten")
S.refresh_wealth(at("2026-12-22T12:00")); ok(ids() == ["spp-2026-12"], "nach einer Woche mit dem letzten Kurs", etf())
S.MARKET["spotTime"] = 0; reset(dict(fresh(), history={})); S.refresh_wealth(at("2026-12-16T00:30")); ok(get()["history"] == {}, "Veralteter Bitcoin-Kurs: kein Monatsstand"); S.MARKET["spotTime"] = time.time()
S.store_put("purchases", [{"id": "b"}]); reset(fresh()); S.refresh_wealth(at("2026-12-16T00:30")); ok(get()["history"] == {}, "Bitcoin-Bestand unbekannt: kein Monatsstand mit 0 Bitcoin"); S.store_put("purchases", None)

# Sensoren rechnen mit dem heutigen Stand
data = {"items": [{"id": "h", "type": "immobilie", "value": 200000}, {"id": "l", "type": "kredit", "balance": 100000, "rate": 0, "payment": 1000, "date": "2026-10"}, {"id": "u", "type": "etf", "units": 10, "lastPrice": 100, "lastCur": "USD"}], "target": 30, "btcManual": 9}
def sensors(store, d): return {e: (s, a) for e, s, a in S.ha_states(store, d)}
st = {"vermoegen": data, "ha:snapshot": {"btc": 1.0, "cost": 1}, "ha:vermoegen": {"assets": 5, "debt": 5}}
a, b = sensors(st, dt.date(2026, 10, 5))["sensor.stackwise_nettovermoegen"], sensors(st, dt.date(2027, 1, 5))["sensor.stackwise_nettovermoegen"]
ok(a[0] == 90000 + 200000 + 900 - 100000 and b[0] == a[0] + 3000 and b[1]["schulden"] == 97000 and b[1]["stand"] == "2027-01-05", "Sensoren: Tilgung läuft ohne die App weiter", (a, b))
ok(sensors({"vermoegen": {"items": [{"id": "x", "type": "etf", "units": 1, "lastPrice": 1, "lastCur": "GBP"}]}}, dt.date(2027, 1, 5)).keys() & {"sensor.stackwise_nettovermoegen", "sensor.stackwise_kurs"} == {"sensor.stackwise_kurs"}, "Sensoren: nicht umrechenbare Währung ergibt keinen falschen Wert")
ok("sensor.stackwise_kurs" in sensors({"vermoegen": {"items": [{"id": "x", "type": "etf", "txs": [{"kaputt": 1}]}]}}, dt.date(2027, 1, 5)), "Sensoren: kaputter Posten hält die übrigen nicht auf")
print("%d Fehler" % len(fails)); sys.exit(1 if fails else 0)
