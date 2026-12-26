#!/usr/bin/env python3
"""Stackwise – Home-Assistant-Add-on-Dienst.

Liefert die App aus, speichert die Daten im Add-on-Ordner /data und holt Live-Marktdaten.
Nur Python-Standardbibliothek.
"""
import base64
import datetime as dt
import email.utils
import html
import http.server
import json
import math
import os
import re
import secrets
import socketserver
import threading
import time
import traceback
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET

try:
    from zoneinfo import ZoneInfo
except Exception:  # pragma: no cover
    ZoneInfo = None

import vermoegen as VM

VERSION = "1.46.0"


def env(name, default=""):
    return os.environ.get("STACKWISE_" + name) or default


APP_DIR = env("APP", "/app")
DATA_DIR = env("DATA", "/data")
PORT = int(env("PORT", "8099"))
def supervisor_token():
    """Unter s6-overlay sieht der Dienst die Container-Umgebung nicht immer; dann liegt das Token in /run/s6/container_environment."""
    t = os.environ.get("SUPERVISOR_TOKEN", "")
    if not t:
        for f in ("/run/s6/container_environment/SUPERVISOR_TOKEN", "/var/run/s6/container_environment/SUPERVISOR_TOKEN"):
            try:
                with open(f, "r", encoding="utf-8") as fh:
                    t = fh.read().strip()
                if t:
                    break
            except OSError:
                pass
    return t


SUP_TOKEN = supervisor_token()
INGRESS_IP = "172.30.32.2"
GENESIS = dt.date(2009, 1, 1)
UA = {"User-Agent": "Stackwise-HA-Addon/" + VERSION, "Accept": "application/json"}
KEY_RE = re.compile(r"^[A-Za-z0-9:_\-.]{1,80}$")
MAX_STORE = 8 * 1024 * 1024
BACKUP_DAYS = 14  # tägliche Sicherungen von store.json in /data/backups

LOCK = threading.RLock()


def log(*a):
    print(time.strftime("%Y-%m-%d %H:%M:%S"), *a, flush=True)


# ---------------------------------------------------------------- Dateien
def path(name):
    return os.path.join(DATA_DIR, name)


def load_json(name, default):
    try:
        with open(path(name), "r", encoding="utf-8") as f:
            return json.load(f)
    except FileNotFoundError:
        return default
    except Exception as e:
        log("Kann", name, "nicht lesen:", e)
        return default


def save_json(name, obj, sync=False):
    """Erst in eine Nebendatei, dann umbenennen. sync=True wartet, bis die Daten wirklich auf dem Datenträger liegen (Stromausfall)."""
    os.makedirs(DATA_DIR, exist_ok=True)
    tmp = path(name + ".tmp")
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
        if sync:
            f.flush()
            os.fsync(f.fileno())
    os.replace(tmp, path(name))


# KI-Anbieter für die Einordnung unter Live-News. Gemini und Groq über ihre OpenAI-kompatible Schnittstelle.
PROVIDERS = {
    "anthropic": {"name": "Claude (Anthropic)", "model": "claude-sonnet-5-5"},
    "gemini": {"name": "Gemini (Google)", "model": "gemini-flash-latest", "fallback": "gemini-flash-lite-latest",
               "url": "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions"},
    "groq": {"name": "Groq", "model": "openai/gpt-oss-120b",
             "url": "https://api.groq.com/openai/v1/chat/completions"},
}


def options():
    o = load_json("options.json", {})
    prov = (o.get("ai_provider") or "").strip().lower()
    key = (o.get("ai_api_key") or "").strip()
    if not prov and (o.get("anthropic_api_key") or "").strip():  # Einstellungen bis 1.0.4
        prov, key = "anthropic", o["anthropic_api_key"].strip()
    if prov not in PROVIDERS:
        prov = "keiner"
    model = (o.get("ai_model") or "").strip() or (PROVIDERS[prov]["model"] if prov in PROVIDERS else "")
    return {
        "ai_provider": prov,
        "ai_api_key": key,
        "ai_model": model,
        "check_minutes": max(1, int(o.get("check_minutes") or 5)),
        "allow_direct": bool(o.get("allow_direct", False)),
    }


def ai_ready(o=None):
    o = o or options()
    return o["ai_provider"] in PROVIDERS and bool(o["ai_api_key"])


# ---------------------------------------------------------------- HTTP-Helfer
def get_json(url, timeout=25):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))


def post_json(url, body, headers=None, timeout=60):
    h = {"Content-Type": "application/json"}
    h.update(UA)
    h.update(headers or {})
    req = urllib.request.Request(url, data=json.dumps(body).encode("utf-8"), headers=h, method="POST")
    with urllib.request.urlopen(req, timeout=timeout) as r:
        raw = r.read().decode("utf-8")
        return json.loads(raw) if raw else {}


def day_of(d):
    return (d - GENESIS).days


# ---------------------------------------------------------------- Marktdaten
MARKET = load_json("market.json", {"spot": None, "history": [], "weekly": [], "fng": [], "now": {}, "updated": {}})


def due(kind, hours):
    t = MARKET.get("updated", {}).get(kind)
    return not t or time.time() - t > hours * 3600


def mark(kind):
    MARKET.setdefault("updated", {})[kind] = time.time()


def refresh_spot():
    try:
        j = get_json("https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd,eur,chf")
        b = j["bitcoin"]
        spot = {"USD": b["usd"], "EUR": b["eur"], "CHF": b["chf"]}
    except Exception as e:
        log("CoinGecko nicht erreichbar:", e, "– versuche Binance")
        usd = float(get_json("https://api.binance.com/api/v3/ticker/price?symbol=BTCUSDT")["price"])
        eur = float(get_json("https://api.binance.com/api/v3/ticker/price?symbol=BTCEUR")["price"])
        old = MARKET.get("spot") or {}
        chf = usd * (old.get("CHF", 0) / old["USD"]) if old.get("USD") else usd * 0.87
        spot = {"USD": usd, "EUR": eur, "CHF": chf}
    with LOCK:
        MARKET["spot"] = spot
        MARKET["spotTime"] = time.time()
        mark("spot")


def refresh_history():
    j = get_json("https://api.blockchain.info/charts/market-price?timespan=all&format=json", timeout=40)
    hist = []
    for p in j.get("values", []):
        if p.get("y", 0) > 0:
            d = (dt.datetime.fromtimestamp(p["x"], dt.timezone.utc).date() - GENESIS).days
            hist.append([d, float("%.4g" % p["y"])])
    if len(hist) > 100:
        with LOCK:
            MARKET["history"] = hist
            mark("history")


def refresh_weekly():
    url = ("https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?assets=btc&metrics=CapMVRVCur,HashRate,PriceUSD"
           "&frequency=1d&start_time=2010-07-01&page_size=10000")
    rows = []
    while url:
        j = get_json(url, timeout=60)
        rows += [r for r in j.get("data", []) if r.get("PriceUSD")]
        url = j.get("next_page_url")
    out = []
    for i in list(range(0, len(rows), 7)) + ([len(rows) - 1] if rows and (len(rows) - 1) % 7 else []):
        r = rows[i]
        d = day_of(dt.date.fromisoformat(r["time"][:10]))
        out.append([d, float("%.4g" % float(r["PriceUSD"])), round(float(r["CapMVRVCur"]), 3) if r.get("CapMVRVCur") else None,
                    float("%.3g" % (float(r.get("HashRate") or 0) / 1e6))])
    out = [r for i, r in enumerate(out) if i == 0 or r[0] != out[i - 1][0]]
    if len(out) > 100:
        with LOCK:
            MARKET["weekly"] = out
            mark("weekly")


def refresh_fng():
    j = get_json("https://api.alternative.me/fng/?limit=0&format=json")
    d = list(reversed(j.get("data", [])))
    out = []
    for i in list(range(0, len(d), 7)) + ([len(d) - 1] if d and (len(d) - 1) % 7 else []):
        x = d[i]
        out.append([(dt.datetime.fromtimestamp(int(x["timestamp"]), dt.timezone.utc).date() - GENESIS).days, int(x["value"])])
    out = [r for i, r in enumerate(out) if i == 0 or r[0] != out[i - 1][0]]
    if out:
        with LOCK:
            MARKET["fng"] = out
            mark("fng")


def refresh_funding():
    # Netzabfragen außerhalb der Sperre, damit die App währenddessen nicht wartet
    j = get_json("https://fapi.binance.com/fapi/v1/premiumIndex?symbol=BTCUSDT")
    hist = get_json("https://fapi.binance.com/fapi/v1/fundingRate?symbol=BTCUSDT&limit=21")
    rates = [float(x["fundingRate"]) * 100 for x in hist]
    with LOCK:
        MARKET.setdefault("now", {})["fundingLast"] = round(float(j["lastFundingRate"]) * 100, 5)
        if rates:
            MARKET["now"]["funding"] = round(sum(rates) / len(rates), 5)
        mark("funding")


# Netzwerk: Gebühren, Blockhöhe, Mempool, Difficulty, Halving (mempool.space, Ersatz: blockstream.info)
HALVING_EVERY = 210000


def halving_info(height, avg_sec=600, now=None):
    nxt = (height // HALVING_EVERY + 1) * HALVING_EVERY
    left = nxt - height
    now = time.time() if now is None else now
    return {"height": nxt, "blocks": left, "eta": int(now + left * avg_sec), "subsidy": 50 / 2 ** (height // HALVING_EVERY),
            "progress": round((height % HALVING_EVERY) / HALVING_EVERY * 100, 2)}


def refresh_network():
    net = {"t": time.time()}
    try:
        f = get_json("https://mempool.space/api/v1/fees/recommended", timeout=15)
        net["fees"] = {"fast": f["fastestFee"], "half": f["halfHourFee"], "hour": f["hourFee"], "eco": f["economyFee"], "min": f["minimumFee"]}
        net["height"] = int(get_json("https://mempool.space/api/blocks/tip/height", timeout=15))
        try:
            m = get_json("https://mempool.space/api/mempool", timeout=15)
            net["mempool"] = {"count": m.get("count"), "vsize": m.get("vsize")}
        except Exception:
            pass
        try:
            d = get_json("https://mempool.space/api/v1/difficulty-adjustment", timeout=15)
            net["diff"] = {"progress": d.get("progressPercent"), "change": d.get("difficultyChange"), "remaining": d.get("remainingBlocks"),
                           "date": int(d["estimatedRetargetDate"] / 1000) if d.get("estimatedRetargetDate") else None}
            if d.get("timeAvg"):
                net["avgBlock"] = d["timeAvg"] / 1000
        except Exception:
            pass
        net["source"] = "mempool.space"
    except Exception as e:
        log("mempool.space nicht erreichbar:", e, "– versuche blockstream.info")
        f = get_json("https://blockstream.info/api/fee-estimates", timeout=15)
        pick = lambda k: max(1, round(float(f.get(k) or f.get("144") or 1)))
        net["fees"] = {"fast": pick("1"), "half": pick("3"), "hour": pick("6"), "eco": pick("144"), "min": 1}
        net["height"] = int(get_json("https://blockstream.info/api/blocks/tip/height", timeout=15))
        net["source"] = "blockstream.info"
    net["halving"] = halving_info(net["height"], net.get("avgBlock") or 600)
    with LOCK:
        MARKET["net"] = net
        mark("net")


def refresh_market(force=False):
    jobs = [("spot", 0.05, refresh_spot), ("history", 12, refresh_history), ("weekly", 12, refresh_weekly),
            ("fng", 6, refresh_fng), ("funding", 1, refresh_funding), ("net", 0.08, refresh_network)]
    changed = False
    for kind, hours, fn in jobs:
        if force or due(kind, hours):
            try:
                fn()
                changed = True
            except Exception as e:
                log("Marktdaten", kind, "fehlgeschlagen:", e)
    if changed:
        with LOCK:
            save_json("market.json", MARKET)


def market_payload():
    with LOCK:
        m = dict(MARKET)
        hist = list(m.get("history") or [])
        spot = m.get("spot")
        if spot and hist:
            today = day_of(dt.date.today())
            if hist[-1][0] < today:
                hist.append([today, spot["USD"]])
        return {"spot": spot, "spotTime": m.get("spotTime"), "history": hist, "weekly": m.get("weekly") or [],
                "fng": m.get("fng") or [], "now": m.get("now") or {}, "net": m.get("net"), "updated": m.get("updated") or {}}


# ---------------------------------------------------------------- Indikatoren (wie js/core/indicators.js)
STAGES = {
    "w200": ("lt", [1, 1.5, 2.5, 4]), "d200": ("lt", [0.85, 1, 1.25, 1.6]), "mvrv": ("lt", [1, 2, 2.8, 3.6]),
    "fng": ("le", [24, 44, 55, 74]), "rsi": ("lt", [35, 45, 60, 75]), "miner": ("lt", [0.7, 0.85, 1.2, 2]),
}
LEVELS = [(4.5, "Kaufzone"), (3.5, "Bullisch"), (2.5, "Neutral"), (1.5, "Vorsicht"), (-1, "Überhitzt")]


def sma(a, n):
    out, s = [], 0.0
    for i, v in enumerate(a):
        s += v
        if i >= n:
            s -= a[i - n]
        out.append(s / n if i >= n - 1 else None)
    return out


def rsi(a, n=14):
    out, g, l = [], 0.0, 0.0
    for i in range(len(a)):
        if i == 0:
            out.append(None)
            continue
        d = a[i] - a[i - 1]
        up, dn = max(0, d), max(0, -d)
        if i <= n:
            g += up
            l += dn
            if i == n:
                out.append(100 if l == 0 else 100 - 100 / (1 + g / l))
                g /= n
                l /= n
            else:
                out.append(None)
            continue
        g = (g * (n - 1) + up) / n
        l = (l * (n - 1) + dn) / n
        out.append(100 if l == 0 else 100 - 100 / (1 + g / l))
    return out


def stage_points(kind, v):
    if v is None or not math.isfinite(v):
        return None
    op, b = STAGES[kind]
    for i in range(4):
        if (v < b[i]) if op == "lt" else (v <= b[i]):
            return 5 - i
    return 1


def indicator_level():
    m = market_payload()
    w = m["weekly"]
    if len(w) < 210 or not m["spot"]:
        return None
    w = [list(r) for r in w]
    w[-1][1] = m["spot"]["USD"]
    p = [r[1] for r in w]
    hs = [r[3] or 0 for r in w]
    i = len(w) - 1
    ma200, ma29, ma52, r14, h4, h9 = sma(p, 200)[i], sma(p, 29)[i], sma(p, 52)[i], rsi(p, 14)[i], sma(hs, 4)[i], sma(hs, 9)[i]
    fng = m["fng"][-1][1] if m["fng"] else None
    vals = {"w200": p[i] / ma200, "d200": p[i] / ma29, "mvrv": w[i][2], "fng": fng, "rsi": r14, "miner": p[i] / ma52}
    pts = {k: stage_points(k, v) for k, v in vals.items()}
    trend = (h4 / h9 - 1) if h4 and h9 else None
    if pts["miner"] and pts["miner"] >= 4 and trend is not None and trend < 0:
        pts["miner"] -= 1
    got = [v for v in pts.values() if v is not None]
    if len(got) < 4:
        return None
    total = sum(got) / len(got)
    label = next(l for mn, l in LEVELS if total >= mn)
    return {"total": round(total, 2), "label": label, "points": pts}


# ---------------------------------------------------------------- Speicher der App
def store_all():
    """Datenstand der App. Eine beschädigte Datei wird beiseitegelegt und durch die neueste lesbare Sicherung ersetzt,
    statt mit einem leeren Stand weiterzumachen. Lesefehler des Datenträgers werden gemeldet, nicht als „leer“ gewertet."""
    with LOCK:
        try:
            with open(path("store.json"), "r", encoding="utf-8") as f:
                s = json.load(f)
            if isinstance(s, dict):
                return s
            err = "kein gültiger Datenstand"
        except FileNotFoundError:
            return {}
        except ValueError as e:  # kaputtes JSON oder kaputte Zeichen
            err = e
        bad = "store-defekt-%s.json" % dt.datetime.now().strftime("%Y-%m-%dT%H%M%S")
        os.replace(path("store.json"), path(bad))
        log("store.json ist beschädigt (%s), aufgehoben als %s" % (err, bad))
        for b in sorted(backups_list(), key=lambda x: x["time"], reverse=True):
            with open(os.path.join(path("backups"), b["name"]), "r", encoding="utf-8") as f:
                s = json.load(f)
            save_json("store.json", s, sync=True)
            log("Datenstand aus der Sicherung", b["name"], "wiederhergestellt")
            return s
        log("Keine lesbare Sicherung gefunden, Stackwise beginnt mit einem leeren Datenstand")
        return {}


def prune_backups():
    """Tagessicherungen und Stände „vor dem Zurückspielen“ getrennt zählen, damit das eine das andere nicht verdrängt."""
    bdir = path("backups")
    names = sorted(n for n in os.listdir(bdir) if n.startswith("store-") and n.endswith(".json"))
    for group in ([n for n in names if "vorher" not in n], [n for n in names if "vorher" in n]):
        for n in group[:-BACKUP_DAYS]:
            os.remove(os.path.join(bdir, n))


def backup_store():
    """Einmal pro Tag den bisherigen Stand sichern, bevor er überschrieben wird; ältere als BACKUP_DAYS löschen."""
    src = path("store.json")
    if not os.path.exists(src):
        return
    bdir = path("backups")
    dst = os.path.join(bdir, "store-%s.json" % dt.date.today().isoformat())
    if os.path.exists(dst):
        return
    try:
        os.makedirs(bdir, exist_ok=True)
        with open(src, "rb") as f, open(dst + ".tmp", "wb") as g:
            g.write(f.read())
        os.replace(dst + ".tmp", dst)
        prune_backups()
    except Exception as e:
        log("Sicherung von store.json fehlgeschlagen:", e)


BACKUP_RE = re.compile(r"^store-[0-9]{4}-[0-9]{2}-[0-9]{2}[A-Za-z0-9\-]*\.json$")


def backups_list():
    bdir = path("backups")
    out = []
    try:
        names = sorted((n for n in os.listdir(bdir) if BACKUP_RE.match(n)), reverse=True)
    except FileNotFoundError:
        return out
    for n in names:
        f = os.path.join(bdir, n)
        try:
            with open(f, "r", encoding="utf-8") as fh:
                d = json.load(fh)
        except Exception:
            continue
        if not isinstance(d, dict):
            continue
        cnt = lambda k: len(d.get(k) or []) if isinstance(d.get(k), list) else 0
        out.append({"name": n, "date": n[6:16], "time": int(os.path.getmtime(f)), "size": os.path.getsize(f),
                    "purchases": cnt("purchases"), "wallets": cnt("wallets"), "plans": cnt("plans"),
                    "before_restore": "vorher" in n})
    return out


def keep_current():
    """Aktuellen Stand als eigene Sicherung ablegen, bevor er ganz ersetzt wird (unter LOCK aufrufen)."""
    cur = path("store.json")
    if not os.path.exists(cur):
        return
    os.makedirs(path("backups"), exist_ok=True)
    stamp = dt.datetime.now().strftime("%Y-%m-%dT%H%M%S")
    with open(cur, "rb") as f, open(os.path.join(path("backups"), "store-%s-vorher.json" % stamp), "wb") as g:
        g.write(f.read())
    prune_backups()


def backup_restore(name):
    """Sicherung zurückspielen. Der aktuelle Stand wird vorher als eigene Sicherung abgelegt."""
    if not BACKUP_RE.match(name or ""):
        raise ValueError("Ungültige Sicherung")
    src = os.path.join(path("backups"), name)
    if not os.path.exists(src):
        raise ValueError("Sicherung nicht gefunden")
    with open(src, "r", encoding="utf-8") as fh:
        data = json.load(fh)
    if not isinstance(data, dict):
        raise ValueError("Sicherung ist beschädigt")
    with LOCK:
        keep_current()
        save_json("store.json", data, sync=True)
    return {"ok": True, "keys": len(data)}


# Vollständige Sicherung: der ganze Datenstand und das News-Archiv, das sich nicht neu laden lässt.
# Kurse und Marktdaten holt das Add-on selbst wieder.
def event_key(e):
    return (e["time"][:10], re.sub(r"\W+", "", e["title"].lower()))


ARCHIVE = {"events": ("live_events.json", 5000, "time", event_key),
           "headlines": ("live_headlines.json", 3000, "date", lambda h: h["link"])}


# Schlüssel des Notfallordners. Die App verschlüsselt ihn, hier liegt nur der Schlüssel: getrennt vom Datenstand und seinen Tagessicherungen,
# aber im selben Ordner, damit eine Home-Assistant-Sicherung vollständig bleibt. Schlüssel werden nie überschrieben oder gelöscht.
NOTFALL_KEYS = "notfall-schluessel.json"
KID_RE = re.compile(r"^[A-Za-z0-9]{4,32}$")


def notfall_ring():
    """Eine beschädigte Datei ist ein Fehler und kein leerer Schlüsselbund, sonst würde ein neuer Schlüssel sie ersetzen."""
    try:
        with open(path(NOTFALL_KEYS), "r", encoding="utf-8") as f:
            r = json.load(f)
        if r["keys"][r["current"]]:
            return r
    except FileNotFoundError:
        return {"current": None, "keys": {}}
    except (ValueError, KeyError, TypeError):
        pass
    raise ValueError("Schlüsseldatei beschädigt")


def notfall_keys(add=None, create=False):
    add = add or {}
    if not isinstance(add, dict):
        raise ValueError("Ungültiger Schlüssel")
    for kid, k in add.items():
        try:
            good = bool(KID_RE.match(kid)) and len(base64.b64decode(k, validate=True)) == 32
        except (TypeError, ValueError):
            good = False
        if not good:
            raise ValueError("Ungültiger Schlüssel")
    with LOCK:
        r = notfall_ring()
        new = {kid: k for kid, k in add.items() if kid not in r["keys"]}
        if create and not r["current"] and not new:
            new = {secrets.token_hex(6): base64.b64encode(secrets.token_bytes(32)).decode()}
        if new:
            r["keys"].update(new)
            r["current"] = r["current"] or next(iter(new))
            save_json(NOTFALL_KEYS, r, sync=True)
            os.chmod(path(NOTFALL_KEYS), 0o600)
        return r


def full_export():
    with LOCK:
        return dict({k: load_json(a[0], []) for k, a in ARCHIVE.items()}, store=store_all())


def full_import(data):
    """Ersetzt den Datenstand durch den aus der Datei, der bisherige bleibt als Sicherung. Das Archiv wird ergänzt."""
    store = data.get("store") if isinstance(data, dict) else None
    if not isinstance(store, dict) or not store:
        raise ValueError("Die Datei enthält keinen vollständigen Datenstand")
    if any(not KEY_RE.match(k) for k in store):
        raise ValueError("Die Datei enthält ungültige Einträge")
    if len(json.dumps(store)) > MAX_STORE:
        raise ValueError("Speicher voll (max. 8 MB)")
    new = {}
    for k, (name, limit, when, key) in ARCHIVE.items():
        try:
            merged = {key(x): x for x in list(data.get(k) or []) + load_json(name, [])}
            new[name] = sorted(merged.values(), key=lambda x: x.get(when) or "")[-limit:]
        except (TypeError, KeyError, AttributeError):
            raise ValueError("Das News-Archiv in der Datei ist beschädigt")
    with LOCK:
        if data.get("notfallKeys"):
            notfall_keys(data["notfallKeys"])
        keep_current()
        save_json("store.json", store, sync=True)
    for name, rows in new.items():
        save_json(name, rows, sync=True)
    return {"ok": True, "keys": len(store)}


def store_put(key, value):
    """Rückgabe: True, wenn der Dienst dem Stand der App etwas hinzugefügt hat (value ist dann ergänzt)."""
    with LOCK:
        s = store_all()
        backup_store()
        merged = key == "vermoegen" and VM.merge(s.get(key), value)
        if value is None:
            s.pop(key, None)
        else:
            s[key] = value
        if len(json.dumps(s)) > MAX_STORE:
            raise ValueError("Speicher voll (max. 8 MB)")
        save_json("store.json", s, sync=True)
        return merged


# ---------------------------------------------------------------- Kurse für ETFs und Aktien (Gesamtvermögen)
# Ohne Schlüssel über die öffentlichen Yahoo-Finance-Abfragen. ISIN → Börsenkürzel (bevorzugt Xetra), dann Kurs.
QUOTES = {}
ISIN_RE = re.compile(r"^[A-Z]{2}[A-Z0-9]{9}[0-9]$")
SYM_RE = re.compile(r"^[A-Za-z0-9.\-^=]{1,20}$")
YH = {"User-Agent": "Mozilla/5.0", "Accept": "application/json"}


def yahoo(url):
    req = urllib.request.Request(url, headers=YH)
    with urllib.request.urlopen(req, timeout=15) as r:
        return json.loads(r.read().decode("utf-8"))


EUR_SUFFIX = (".DE", ".F", ".MU", ".SG", ".DU", ".HM", ".BE", ".AS", ".PA", ".MI", ".VI", ".BR", ".MC")


# Fonds, deren ISIN Yahoo nur mit einer Notierung ohne Verlauf verbindet: hier das Kürzel mit Kursen und Ausschüttungen
ALIAS = {"IE000CNSFAR2": "MWOE.DE",   # Amundi Core MSCI World UCITS ETF Dist
         "LU2573966905": "AE5A.DE",   # Amundi Core MSCI Emerging Markets Swap UCITS ETF Dist
         "LU2572257124": "AHYQ.DE",   # Amundi Core MSCI World Swap UCITS ETF Dist
         "LU1861138961": "EMSRI.PA",   # Amundi MSCI Emerging Markets SRI Climate Paris Aligned (Acc)
         "IE000Y77LGG9": "XAMB.DE",   # Amundi MSCI World SRI Climate Net Zero Ambition PAB (Acc)
         "IE000QIF5N15": "MWOL.DE",   # Amundi Prime Global UCITS ETF Dist
         "BTC-EUR": "BTC-EUR"}   # Bitcoin in Euro, für Verlauf und Rendite mit damaligem Wechselkurs


# Fonds, die 2023 einen älteren Fonds auf denselben Index übernommen haben. Dessen Kurse kennt Yahoo nicht mehr. Für die Zeit davor
# dient ein ausschüttender Fonds auf denselben Index, umgerechnet auf den ersten eigenen Kurs.
EARLIER = {"LU2572257124": "WLD.PA",   # Amundi MSCI World Swap II UCITS ETF Dist, seit 2008
           "LU2573966905": "AEMD.DE"}   # Amundi Core MSCI Emerging Markets UCITS ETF Dist, seit 2018


def pick_symbol(quotes):
    qs = [q for q in quotes if q.get("symbol")]
    # Kürzel aus ISIN und .SG (Stuttgart) haben bei Yahoo keinen Verlauf, sie kommen erst nach den übrigen Notierungen in Euro dran
    bare = [q for q in qs if ISIN_RE.match(q["symbol"].split(".")[0])]
    for some, sufs in (([q for q in qs if q not in bare], EUR_SUFFIX), (bare, EUR_SUFFIX), (qs, (".SW", ".L"))):
        for suf in sufs:
            for q in some:
                if q["symbol"].endswith(suf):
                    return q
    return qs[0] if qs else None


def search_symbol(q):
    return yahoo("https://query2.finance.yahoo.com/v1/finance/search?" + urllib.parse.urlencode({"q": q, "quotesCount": 20, "newsCount": 0})).get("quotes") or []


def quote(q):
    q = (q or "").strip().upper()
    if not (ISIN_RE.match(q) or SYM_RE.match(q)):
        raise ValueError("Bitte ISIN (z. B. IE00B4L5Y983) oder Börsenkürzel angeben")
    hit = QUOTES.get(q)
    if hit and time.time() - hit[0] < 3600:
        return hit[1]
    sym, name = ALIAS.get(q, q), None
    if q not in ALIAS and (ISIN_RE.match(q) or "." not in q):
        try:
            found = pick_symbol(search_symbol(q))
        except Exception as e:
            log("Kurssuche für", q, "fehlgeschlagen:", e)
            found = None
        if not found and ISIN_RE.match(q):
            # manche Fonds kennt Yahoo nur unter ISIN.Börse (etwa Stuttgart)
            for suf in (".SG", ".F", ".DE", ".MU", ".DU"):
                try:
                    yahoo("https://query1.finance.yahoo.com/v8/finance/chart/" + q + suf + "?range=5d&interval=1d")["chart"]["result"][0]["meta"]
                    found = {"symbol": q + suf}
                    break
                except Exception:
                    continue
        if not found and ISIN_RE.match(q):
            raise ValueError("Zu dieser ISIN wurde kein Kurs gefunden")
        if found:
            sym, name = found["symbol"], found.get("longname") or found.get("shortname")
            # Die ISIN-Suche kennt oft nur London oder Amsterdam. Über den Fondsnamen findet sich meist die Xetra-Notierung in Euro.
            if not sym.endswith(EUR_SUFFIX) and found.get("longname"):
                try:
                    same = [x for x in search_symbol(found["longname"]) if x.get("longname") == found["longname"]]
                    alt = pick_symbol(same)
                    if alt and alt["symbol"].endswith(EUR_SUFFIX):
                        sym = alt["symbol"]
                except Exception:
                    pass
    try:
        meta = yahoo("https://query1.finance.yahoo.com/v8/finance/chart/" + urllib.parse.quote(sym) + "?range=5d&interval=1d")["chart"]["result"][0]["meta"]
    except urllib.error.HTTPError as e:
        if e.code == 404:
            raise ValueError("Kein Kurs gefunden, bitte die ISIN angeben")
        raise
    price, cur = float(meta["regularMarketPrice"]), meta.get("currency") or "EUR"
    if cur in ("GBp", "GBX"):
        price, cur = price / 100, "GBP"
    out = {"q": q, "symbol": sym, "name": name or meta.get("longName") or meta.get("shortName") or sym, "price": price, "cur": cur,
           "time": int(meta.get("regularMarketTime") or time.time())}
    QUOTES[q] = (time.time(), out)
    return out


# Frühere Tageskurse für ETF-Buchungen, Sparpläne und den Verlauf. Kennt Yahoo zu einem Fonds nur den aktuellen Kurs, dient bei Fonds
# auf den MSCI World ein lange notierter Fonds auf denselben Index als Ersatz, umgerechnet auf den heutigen Kurs.
QHIST = {}
WORLD_RE = re.compile(r"MSCI World(?=$|\s+(UCITS|ETF|II|Swap|Acc|Dist)\b)", re.I)
WORLD_REF = "EUNL.DE"


def daily_closes(sym):
    """Tageskurse und Ausschüttungen je Stück: ({datum: kurs}, {datum: betrag})"""
    url = "https://query1.finance.yahoo.com/v8/finance/chart/" + urllib.parse.quote(sym) + "?period1=946684800&period2=%d&interval=1d&events=div" % time.time()
    r = yahoo(url)["chart"]["result"][0]
    ts, off = r.get("timestamp") or [], (r.get("meta") or {}).get("gmtoffset") or 0
    closes = (((r.get("indicators") or {}).get("quote") or [{}])[0] or {}).get("close") or []
    div = 100 if (r.get("meta") or {}).get("currency") in ("GBp", "GBX") else 1
    day = lambda t: time.strftime("%Y-%m-%d", time.gmtime(t + off))
    divs = ((r.get("events") or {}).get("dividends") or {}).values()
    return {day(t): round(c / div, 4) for t, c in zip(ts, closes) if c}, {day(d["date"]): round(d["amount"] / div, 6) for d in divs if d.get("amount") and d.get("date")}


def quote_history(q):
    now = quote(q)
    hit = QHIST.get(now["q"])
    if hit and time.time() - hit[0] < 6 * 3600:
        return hit[1]
    (p, d), ref = daily_closes(now["symbol"]), None
    if len(p) < 2 and now["cur"] == "EUR" and WORLD_RE.search(now["name"]) and "hedged" not in now["name"].lower():
        w = daily_closes(WORLD_REF)[0]   # dessen Ausschüttungen gehören nicht zu diesem Fonds
        if w:
            k = now["price"] / w[max(w)]
            p, ref = {m: round(v * k, 4) for m, v in w.items()}, WORLD_REF
    early, sym = None, EARLIER.get(now["q"])
    if sym and len(p) > 1 and not ref:
        first = min(p)
        try:
            w = daily_closes(sym)[0]
        except Exception as e:  # die eigenen Kurse gelten trotzdem
            log("Ersatzkurse", sym, "nicht abrufbar:", e)
            w = {}
        at = max((m for m in w if m <= first), default=None)
        if at:
            k = p[first] / w[at]
            p = dict({m: round(v * k, 4) for m, v in w.items() if m < first}, **p)
            early = {"ref": sym, "to": first}
    out = {"symbol": now["symbol"], "cur": now["cur"], "ref": ref, "early": early, "prices": p if len(p) > 1 else {}, "dividends": d}
    QHIST[now["q"]] = (time.time(), out)
    return out


# ---------------------------------------------------------------- Gesamtvermögen im Hintergrund
# Holt alle paar Stunden die ETF-Kurse, trägt fällige Sparplan-Käufe ein und merkt sich den Monatsstand. Nur der Dienst schreibt
# Sparpläne fort (die App nur beim Anlegen), und plan.last verhindert, dass ein Monat zweimal oder nach dem Löschen wieder gebucht wird.
WEALTH = {"next": 0}
WEALTH_HOURS, WEALTH_RETRY_HOURS = 6, 1


def eur_factor():
    with LOCK:
        spot = dict(MARKET.get("spot") or {})
    return lambda cur: 1.0 if cur == "EUR" else spot["EUR"] / spot[cur] if cur in ("USD", "CHF") and spot.get("EUR") and spot.get(cur) else math.nan


def btc_held(store):
    """Bitcoin-Bestand: aus „Bitcoin-Käufe“ (Zusammenfassung der App), sonst von Hand. None, wenn er noch nicht feststeht."""
    snap, vm = store.get("ha:snapshot"), store.get("vermoegen")
    if isinstance(snap, dict) and isinstance(snap.get("btc"), (int, float)):
        return float(snap["btc"])
    return None if store.get("purchases") else VM.num((vm if isinstance(vm, dict) else {}).get("btcManual"))


def refresh_wealth(now=None):
    """Rückgabe: False, wenn Kurse fehlten und der Lauf bald wiederholt werden soll."""
    now = now or dt.datetime.now(dt.timezone.utc)
    today, ok, got = now.date(), True, {}
    data = store_all().get("vermoegen")
    if not isinstance(data, dict) or not VM.items_of(data):
        return True
    # Erst die Kurse holen, das kann dauern. Gerechnet und gespeichert wird danach mit dem dann aktuellen Stand.
    for it in VM.items_of(data):
        isin = it.get("isin")
        if it["type"] != "etf" or not isin or isin in got:
            continue
        got[isin] = {}
        try:
            got[isin]["quote"] = quote(isin)
            due_now = VM.plan_due(it, today, lambda d: {"price": 1, "date": d, "est": True})[0]
            if due_now or ((VM.has_tx(it) or VM.num(it.get("units")) > 0) and not VM.hist_fresh(it, today)):  # Kurse und Ausschüttungen auch für die ETF-Steuer
                got[isin]["hist"] = quote_history(isin)
        except Exception as e:
            ok = False
            log("Kurs für", isin, "im Hintergrund nicht abrufbar:", e)
    to_eur, booked = eur_factor(), 0
    with LOCK:
        store = store_all()
        data = store.get("vermoegen")
        if not isinstance(data, dict):
            return ok
        before = json.dumps(data, sort_keys=True)
        for it in VM.items_of(data):
            if it["type"] != "etf":
                continue
            g = got.get(it.get("isin")) or {}
            q, h = g.get("quote"), g.get("hist")
            if q:
                day = dt.datetime.fromtimestamp(q["time"], dt.timezone.utc).date().isoformat()
                if day >= (it.get("lastDate") or ""):
                    it.update(lastPrice=q["price"], lastCur=q["cur"], lastDate=day, symbol=q["symbol"], quoteError=None)
            if h:
                VM.apply_hist(it, h, today, to_eur)
            if h or not it.get("isin"):  # ohne Kurse nicht buchen, sondern später nachholen
                days = [[d, h["prices"][d]] for d in sorted(h["prices"])] if h else []
                booked += VM.book_plan(it, today, lambda d: VM.price_on(it, days, d, today, to_eur, ((h or {}).get("early") or {}).get("to")))
        spot = (MARKET.get("spot") or {}).get("EUR") if time.time() - (MARKET.get("spotTime") or 0) < 86400 else None  # keinen alten Kurs festhalten
        btc = btc_held(store)
        s = VM.summary(data, btc * spot, now, to_eur) if spot and btc is not None else None
        if s:
            VM.remember(data, s, today)
        else:
            ok = False
        if json.dumps(data, sort_keys=True) != before:
            data.setdefault("edit", "start")  # Kennung der letzten Eingabe in der App, siehe base() in util.js
            save_json("store.json", store, sync=True)  # ohne Tagessicherung, damit 14 Tage mit deinen eigenen Änderungen erhalten bleiben
    if booked:
        log("Sparplan:", booked, "Kauf eingetragen" if booked == 1 else "Käufe eingetragen")
    return ok


def wealth_job():
    if time.time() < WEALTH["next"]:
        return
    WEALTH["next"] = time.time() + WEALTH_RETRY_HOURS * 3600  # gilt auch, wenn der Lauf abbricht
    if refresh_wealth():
        WEALTH["next"] = time.time() + WEALTH_HOURS * 3600


def wealth_now(store, today):
    """Vermögen ohne Bitcoin und Schulden von heute für die Sensoren. Bis 1.19 legte die App dafür „ha:vermoegen“ ab."""
    data = store.get("vermoegen")
    if isinstance(data, dict) and VM.items_of(data):
        now = dt.datetime.combine(today, dt.datetime.now(dt.timezone.utc).timetz())
        s, btc = VM.summary(data, 0.0, now, eur_factor()), btc_held(store)
        return {"assets": s["assets"], "debt": s["debt"], "btc": btc, "target": data.get("target"), "updated": today.isoformat()} if s and btc is not None else None
    vm, snap = store.get("ha:vermoegen"), store.get("ha:snapshot")
    if isinstance(vm, dict) and isinstance(vm.get("assets"), (int, float)):
        return dict(vm, btc=float(snap["btc"]) if isinstance(snap, dict) and isinstance(snap.get("btc"), (int, float)) else float(vm.get("btcManual") or 0))
    return None


# ---------------------------------------------------------------- Sensoren in Home Assistant
# Die App legt bei jeder Änderung an „Bitcoin-Käufe“ eine kleine Zusammenfassung unter „ha:snapshot“ ab
# (Bestand, Einstand, Steuerfrei-Termine). Der Dienst verbindet sie mit dem Live-Kurs und meldet sie an Home Assistant.
PL_A, PL_B, PL_FLOOR = -16.180, 5.592, 0.3
PHASES = ["Bull", "Peak", "Korrektur", "Erholung"]
HA = {"last": None, "error": None, "entities": []}
HA_URL = "http://supervisor/core/api/states/"


def fair_usd(day):
    return 10 ** (PL_A + PL_B * math.log10(day))


def ha_states(store=None, today=None):
    """Liste (entity_id, state, attributes). Ohne Kurs: leer."""
    with LOCK:
        spot = dict(MARKET.get("spot") or {})
    if not spot.get("USD") or not spot.get("EUR"):
        return []
    store = store_all() if store is None else store
    today = today or dt.date.today()
    eur_usd = spot["EUR"] / spot["USD"]
    fair = fair_usd(day_of(today)) * eur_usd
    try:
        floor = float(store.get("pl:floor") or PL_FLOOR)
    except (TypeError, ValueError):
        floor = PL_FLOOR
    factor = spot["EUR"] / fair
    lage = "über dem Fair Value" if factor >= 1 else "über dem unteren Band" if factor >= floor else "unter dem unteren Band"
    eur = {"unit_of_measurement": "€", "device_class": "monetary", "state_class": "measurement"}
    out = [
        ("sensor.stackwise_kurs", round(spot["EUR"], 2), dict(eur, friendly_name="Bitcoin-Kurs", icon="mdi:bitcoin", usd=round(spot["USD"], 2))),
        ("sensor.stackwise_fair_value", round(fair, 2), dict(eur, friendly_name="Bitcoin Fair Value (Power Law)", icon="mdi:chart-bell-curve-cumulative",
                                                            unteres_band=round(fair * floor, 2), unteres_band_faktor=floor)),
        ("sensor.stackwise_kurs_zu_fair_value", round(factor, 3), {"friendly_name": "Kurs zum Fair Value", "unit_of_measurement": "×", "state_class": "measurement",
                                                                  "icon": "mdi:scale-balance", "lage": lage}),
        ("sensor.stackwise_zyklusphase", PHASES[(today.year - 2028) % 4], {"friendly_name": "Zyklusphase", "icon": "mdi:sine-wave",
                                                                            "naechstes_jahr": PHASES[(today.year + 1 - 2028) % 4]}),
    ]
    lv = None
    try:
        lv = indicator_level()
    except Exception:
        pass
    if lv:
        out.append(("sensor.stackwise_marktlage", lv["label"], {"friendly_name": "Marktlage (Indikatoren)", "icon": "mdi:gauge", "punkte": lv["total"]}))
    with LOCK:
        net = MARKET.get("net")
    if net and net.get("fees"):
        fee = {"unit_of_measurement": "sat/vB", "state_class": "measurement", "icon": "mdi:speedometer"}
        hv = net.get("halving") or {}
        out += [
            ("sensor.stackwise_gebuehr_schnell", net["fees"]["fast"], dict(fee, friendly_name="Bitcoin-Gebühr schnell (nächster Block)")),
            ("sensor.stackwise_gebuehr_stunde", net["fees"]["hour"], dict(fee, friendly_name="Bitcoin-Gebühr in etwa 1 Stunde")),
            ("sensor.stackwise_gebuehr_sparsam", net["fees"]["eco"], dict(fee, friendly_name="Bitcoin-Gebühr sparsam", icon="mdi:speedometer-slow")),
            ("sensor.stackwise_blockhoehe", net["height"], {"friendly_name": "Blockhöhe", "icon": "mdi:cube-outline", "state_class": "measurement", "quelle": net.get("source")}),
        ]
        if hv:
            out.append(("sensor.stackwise_halving_bloecke", hv["blocks"], {"friendly_name": "Blöcke bis zum Halving", "icon": "mdi:timer-sand", "state_class": "measurement",
                                                                         "halving_block": hv["height"], "belohnung_jetzt": hv["subsidy"]}))
            out.append(("sensor.stackwise_halving_datum", dt.datetime.fromtimestamp(hv["eta"], dt.timezone.utc).date().isoformat(),
                        {"friendly_name": "Nächstes Halving (geschätzt)", "device_class": "date", "icon": "mdi:calendar-star"}))
        if (net.get("mempool") or {}).get("count") is not None:
            out.append(("sensor.stackwise_mempool", net["mempool"]["count"], {"friendly_name": "Unbestätigte Transaktionen", "icon": "mdi:tray-full",
                                                                            "state_class": "measurement", "unit_of_measurement": "Tx"}))
    snap = store.get("ha:snapshot")
    try:
        vm = wealth_now(store, today)
    except Exception as e:  # ein unvollständiger Posten soll die übrigen Sensoren nicht aufhalten
        log("Vermögenssensoren nicht berechenbar:", e)
        vm = None
    if vm:
        bval = vm["btc"] * spot["EUR"]
        gross = float(vm["assets"]) + bval
        net = gross - float(vm.get("debt") or 0)
        out.append(("sensor.stackwise_nettovermoegen", round(net, 2), dict(eur, friendly_name="Nettovermögen", icon="mdi:bank",
                                                                        vermoegen=round(gross, 2), schulden=round(float(vm.get("debt") or 0), 2), stand=vm.get("updated"))))
        if gross > 0:
            out.append(("sensor.stackwise_bitcoin_anteil", round(bval / gross * 100, 1), {"friendly_name": "Bitcoin-Anteil am Vermögen", "unit_of_measurement": "%",
                                                                                        "state_class": "measurement", "icon": "mdi:chart-pie", "ziel": vm.get("target")}))
    if isinstance(snap, dict) and isinstance(snap.get("btc"), (int, float)):
        btc, cost = float(snap["btc"]), float(snap.get("cost") or 0)
        value = btc * spot["EUR"]
        iso = today.isoformat()
        free, nxt = 0.0, {}
        for row in snap.get("free") or []:
            try:
                d, b = row[0], float(row[1])
            except (TypeError, ValueError, IndexError):
                continue
            if d is None:
                continue
            if d < iso:  # Haltefrist „mehr als ein Jahr“: frei am Tag nach dem Stichtag
                free += b
            else:
                nxt[d] = nxt.get(d, 0) + b
        btc_attr = {"unit_of_measurement": "BTC", "state_class": "measurement", "icon": "mdi:bitcoin"}
        out += [
            ("sensor.stackwise_bestand", round(btc, 8), dict(btc_attr, friendly_name="Bitcoin-Bestand", stand=snap.get("updated"))),
            ("sensor.stackwise_wert", round(value, 2), dict(eur, friendly_name="Wert meiner Bitcoin", icon="mdi:wallet")),
            ("sensor.stackwise_einstand", round(cost, 2), dict(eur, friendly_name="Einstand meiner Bitcoin", icon="mdi:cash",
                                                             durchschnittskurs=round(cost / btc, 2) if btc > 0 else None)),
            ("sensor.stackwise_gewinn", round(value - cost, 2), dict(eur, friendly_name="Unrealisierter Gewinn", icon="mdi:trending-up",
                                                                   prozent=round((value / cost - 1) * 100, 1) if cost > 0 else None)),
            ("sensor.stackwise_steuerfrei", round(free, 8), dict(btc_attr, friendly_name="Steuerfreie Bitcoin", icon="mdi:shield-check",
                                                               anteil_prozent=round(free / btc * 100, 1) if btc > 0 else None,
                                                               wert=round(free * spot["EUR"], 2))),
        ]
        if nxt:
            d = min(nxt)
            nd = dt.date.fromisoformat(d) + dt.timedelta(days=1)
            out.append(("sensor.stackwise_naechste_steuerfrei", nd.isoformat(), {"friendly_name": "Nächste steuerfreie Bitcoin", "device_class": "date",
                                                                               "icon": "mdi:calendar-check", "menge_btc": round(nxt[d], 8),
                                                                               "in_tagen": (nd - today).days}))
    return out


def ha_publish():
    """Meldet die Sensoren an Home Assistant (nur als Add-on mit Supervisor-Zugang)."""
    if not SUP_TOKEN:
        if not HA.get("warned"):
            HA["warned"] = True
            log("Sensoren: kein Supervisor-Token gefunden, Home Assistant bekommt keine Werte")
        return False
    try:
        states = ha_states()
        if not states and not HA.get("warned"):
            HA["warned"] = True
            log("Sensoren: noch kein Kurs, nichts zu melden")
        for eid, state, attr in states:
            post_json(HA_URL + eid, {"state": state, "attributes": attr}, {"Authorization": "Bearer " + SUP_TOKEN}, timeout=15)
        if states and HA["last"] is None:
            log("Sensoren:", len(states), "Werte an Home Assistant gemeldet")
        if states:
            HA.update(last=time.time(), error=None, entities=[e[0] for e in states])
        return True
    except Exception as e:
        HA.update(error=str(e)[:200])
        log("Sensoren an Home Assistant fehlgeschlagen:", e)
        return False


def worker():
    while True:
        try:
            refresh_market()
            try:
                wealth_job()
            except Exception:
                log("Fehler beim Gesamtvermögen:\n" + traceback.format_exc())
            ha_publish()
        except Exception:
            log("Fehler im Hintergrund:\n" + traceback.format_exc())
        time.sleep(options()["check_minutes"] * 60)


# ---------------------------------------------------------------- Schlagzeilen (RSS, ohne Schlüssel)
# (Quelle, Feed-Adresse, nur Bitcoin-Meldungen herausfiltern?)
FEEDS = [
    ("Bitcoin Magazine", "https://bitcoinmagazine.com/feed", False),
    ("Cointelegraph", "https://cointelegraph.com/rss/tag/bitcoin", False),
    ("BTC-ECHO", "https://www.btc-echo.de/feed/", True),
    ("Decrypt", "https://decrypt.co/feed", True),
    ("CoinDesk", "https://www.coindesk.com/arc/outboundfeeds/rss/", True),
    ("The Block", "https://www.theblock.co/rss.xml", True),
    ("Blockworks", "https://blockworks.co/feed", True),
    ("CryptoSlate", "https://cryptoslate.com/feed/", True),
    ("Bitcoinist", "https://bitcoinist.com/feed/", True),
]
BTC_RE = re.compile(r"\b(bitcoin|btc|sats?|satoshi|lightning|halving)\b", re.I)
TAG_RE = re.compile(r"<[^>]+>")
HEAD = {"t": 0, "items": [], "errors": []}
HEAD_LOCK = threading.Lock()
HEAD_TTL = 15 * 60
MAX_FEED = 3 * 1024 * 1024


def clean(t):
    return re.sub(r"\s+", " ", html.unescape(TAG_RE.sub("", t or ""))).strip()


def parse_date(t):
    t = (t or "").strip()
    if not t:
        return None
    try:
        d = email.utils.parsedate_to_datetime(t)
    except Exception:
        try:
            d = dt.datetime.fromisoformat(t.replace("Z", "+00:00"))
        except Exception:
            return None
    if d.tzinfo is None:
        d = d.replace(tzinfo=dt.timezone.utc)
    return d.astimezone(dt.timezone.utc)


def local(el):
    return el.tag.rsplit("}", 1)[-1].lower()


IMG_RE = re.compile(r"""<img[^>]+src=["'](https://[^"']+)["']""", re.I)


def parse_feed(raw, source, only_btc):
    """RSS 2.0 und Atom. Gibt [{title, link, source, date}] zurück."""
    root = ET.fromstring(raw)
    out = []
    for it in root.iter():
        if local(it) not in ("item", "entry"):
            continue
        f = {}
        for c in it:
            n = local(c)
            if n == "title":
                f["title"] = clean("".join(c.itertext()))
            elif n == "link":
                href = c.get("href")
                if href and c.get("rel", "alternate") == "alternate":
                    f.setdefault("link", href.strip())
                elif c.text and c.text.strip():
                    f.setdefault("link", c.text.strip())
            elif n in ("pubdate", "published", "updated", "date"):
                f.setdefault("date", c.text)
            elif n in ("description", "summary"):
                txt = "".join(c.itertext())
                f.setdefault("desc", clean(txt))
                m = IMG_RE.search(txt)
                if m:
                    f.setdefault("img", m.group(1))
            elif n in ("content", "thumbnail", "enclosure") and c.get("url"):
                typ, med = c.get("type") or "", c.get("medium") or ""
                if n == "thumbnail" or med == "image" or typ.startswith("image/") or (not typ and not med and n == "content"):
                    f.setdefault("img", c.get("url").strip())
            elif n in ("encoded",):
                m = IMG_RE.search("".join(c.itertext()))
                if m:
                    f.setdefault("img", m.group(1))
        title, link = f.get("title"), f.get("link", "")
        if not title or not link.startswith(("https://", "http://")):
            continue
        if only_btc and not BTC_RE.search(title + " " + f.get("desc", "")[:400]):
            continue
        d = parse_date(f.get("date"))
        img = f.get("img", "")
        out.append({"title": title[:300], "link": link[:600], "source": source,
                    "date": d.strftime("%Y-%m-%dT%H:%M:%SZ") if d else None, "desc": f.get("desc", "")[:400],
                    "img": img[:600] if img.startswith("https://") else ""})
    return out


def fetch_feed(feed, sink, errors):
    source, url, only_btc = feed
    try:
        req = urllib.request.Request(url, headers={"User-Agent": UA["User-Agent"],
                                                   "Accept": "application/rss+xml, application/atom+xml, application/xml, text/xml"})
        with urllib.request.urlopen(req, timeout=15) as r:
            raw = r.read(MAX_FEED + 1)
        if len(raw) > MAX_FEED:
            raise ValueError("Feed zu groß")
        sink.extend(parse_feed(raw, source, only_btc))
    except Exception as e:
        errors.append(source)
        log("Feed", source, "nicht lesbar:", e)


def headlines(force=False):
    with HEAD_LOCK:
        if not force and HEAD["items"] and time.time() - HEAD["t"] < HEAD_TTL:
            return HEAD
        items, errors = [], []
        ts = [threading.Thread(target=fetch_feed, args=(f, items, errors), daemon=True) for f in FEEDS]
        for t in ts:
            t.start()
        for t in ts:
            t.join(20)
        seen, uniq = set(), []
        for x in sorted(items, key=lambda x: x["date"] or "", reverse=True):
            k = re.sub(r"\W+", "", x["title"].lower())
            if k in seen:
                continue
            seen.add(k)
            uniq.append(x)
        HEAD.update({"t": time.time(), "items": uniq[:60], "errors": sorted(errors),
                     "fetched": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")})
        archive_headlines(uniq)
        return HEAD


# ---------------------------------------------------------------- KI-Einordnung
def openai_compat(url, key, model, prompt, timeout=90, max_tokens=2000):
    body = {"model": model, "max_tokens": max_tokens, "reasoning_effort": "low",
            "messages": [{"role": "user", "content": prompt}]}
    hdr = {"Authorization": "Bearer " + key}
    try:
        r = post_json(url, body, hdr, timeout=timeout)
    except urllib.error.HTTPError as e:
        if e.code != 400:
            raise
        body.pop("reasoning_effort")  # Modell kennt den Parameter nicht
        r = post_json(url, body, hdr, timeout=timeout)
    ch = (r.get("choices") or [{}])[0]
    msg = ch.get("message") or {}
    text = msg.get("content") or ""
    if isinstance(text, list):
        text = "".join(p.get("text", "") for p in text if isinstance(p, dict))
    return {"text": text.strip(), "truncated": ch.get("finish_reason") == "length"}


def news(prompt, max_tokens=2000, limit=30000):
    o = options()
    if not ai_ready(o):
        return {"error": "Kein KI-Anbieter mit Schlüssel in den Add-on-Einstellungen hinterlegt."}
    if not prompt or len(prompt) > limit:
        return {"error": "Ungültige Anfrage."}
    prov = o["ai_provider"]
    name = PROVIDERS[prov]["name"]
    try:
        if prov == "anthropic":
            r = post_json("https://api.anthropic.com/v1/messages",
                          {"model": o["ai_model"], "max_tokens": max(900, max_tokens), "messages": [{"role": "user", "content": prompt}]},
                          {"x-api-key": o["ai_api_key"], "anthropic-version": "2023-06-01"}, timeout=90)
            text = "".join(c.get("text", "") for c in r.get("content", []) if c.get("type") == "text")
            return {"text": text.strip(), "truncated": r.get("stop_reason") == "max_tokens"}
        fb = PROVIDERS[prov].get("fallback")
        fb = fb if fb and fb != o["ai_model"] else None
        try:
            return openai_compat(PROVIDERS[prov]["url"], o["ai_api_key"], o["ai_model"], prompt, timeout=40 if fb else 90, max_tokens=max_tokens)
        except (urllib.error.HTTPError, TimeoutError, OSError) as e:
            code = getattr(e, "code", None)
            if not fb or (code is not None and code not in (500, 503)) or (code is None and isinstance(e, urllib.error.URLError) and not isinstance(getattr(e, "reason", None), TimeoutError)):
                raise
            log(name, "überlastet oder zu langsam (%s), weiter mit %s" % (code or "Zeitüberschreitung", fb))  # Spitzenlast beim Standardmodell: kleineres Modell versuchen
            r = openai_compat(PROVIDERS[prov]["url"], o["ai_api_key"], fb, prompt, max_tokens=max_tokens)
            r["model"] = fb
            return r
    except urllib.error.HTTPError as e:
        body = e.read().decode("utf-8", "replace")[:300]
        log(name, "meldet Fehler", e.code, body)
        hint = {400: " – Schlüssel ungültig oder Anfrage abgelehnt", 401: " – Schlüssel ungültig?", 403: " – kein Zugriff mit diesem Schlüssel", 404: " – Modellname prüfen",
                429: " – Gratis-Kontingent erschöpft, später noch einmal", 503: " – gerade überlastet, in ein paar Minuten noch einmal"}.get(e.code, "")
        return {"error": "%s meldet Fehler %s%s" % (name, e.code, hint), "code": "rate_limited" if e.code == 429 else None}
    except Exception as e:
        return {"error": "%s nicht erreichbar (%s)" % (name, e)}


# ---------------------------------------------------------------- Webserver
# ---------------------------------------------------------------- Live-Analyse
# Schlagzeilen werden archiviert (45 Tage), die KI bündelt sie zu Ereignissen mit Richtung und Einfluss.
# Ereignisse bleiben dauerhaft im Archiv (live_events.json), damit Stackwise ab Installation eine eigene Chronik aufbaut.
LIVE_LOCK = threading.Lock()
LIVE_STATE = {"running": False, "error": None, "failed": 0}   # failed = Zeit des letzten Fehlers
LIVE_TTL = 60 * 60
LIVE_RETRY = 30 * 60   # nach einem Fehler so lange nicht von selbst neu versuchen, jeder Versuch kostet eine KI-Anfrage
PRICE_CACHE = {}
RANGES = {"24h": (900, 96, "15m"), "7d": (3600, 168, "1h"), "30d": (4 * 3600, 180, "4h")}
LIVE_LEVELS = ("Deutlich schwächer", "Leicht schwächer", "Seitwärts", "Leicht fester", "Deutlich fester")


def now_iso():
    return dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def archive_headlines(items):
    try:
        arc = load_json("live_headlines.json", [])
        seen = {re.sub(r"\W+", "", x["title"].lower()): x for x in arc}
        for x in items:
            k = re.sub(r"\W+", "", x["title"].lower())
            if k in seen and x.get("img") and not seen[k].get("img"):
                seen[k]["img"] = x["img"]  # Bild nachtragen (ältere Einträge hatten keins)
            elif k not in seen and x.get("date"):
                seen[k] = {k2: x.get(k2) for k2 in ("title", "link", "source", "date", "desc", "img")}
                arc.append(seen[k])
        cut = (dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=45)).strftime("%Y-%m-%dT%H:%M:%SZ")
        arc = sorted([x for x in arc if (x.get("date") or "") >= cut], key=lambda x: x["date"])
        save_json("live_headlines.json", arc[-3000:])
    except Exception as e:
        log("Schlagzeilen-Archiv:", e)


def prices(rng):
    """Kursverlauf in EUR: [[ms, kurs], ...] (Binance, sonst CoinGecko)."""
    step, n, iv = RANGES.get(rng, RANGES["7d"])
    c = PRICE_CACHE.get(rng)
    if c and time.time() - c[0] < 300:
        return c[1]
    pts = []
    try:
        k = get_json("https://api.binance.com/api/v3/klines?symbol=BTCEUR&interval=%s&limit=%d" % (iv, n), timeout=15)
        pts = [[int(r[0]) + step * 1000, float(r[4])] for r in k]
    except Exception as e:
        log("Kursverlauf Binance:", e)
        try:
            days = {"24h": 1, "7d": 7, "30d": 30}.get(rng, 7)
            j = get_json("https://api.coingecko.com/api/v3/coins/bitcoin/market_chart?vs_currency=eur&days=%d" % days, timeout=15)
            pts = [[int(t), float(v)] for t, v in j.get("prices", [])]
        except Exception as e2:
            log("Kursverlauf CoinGecko:", e2)
    if pts:
        PRICE_CACHE[rng] = (time.time(), pts)
    return pts


def ms_of(iso):
    try:
        return int(dt.datetime.fromisoformat(iso.replace("Z", "+00:00")).timestamp() * 1000)
    except Exception:
        return None


def price_at(pts, ms):
    """Kurs zum Zeitpunkt ms (letzter Punkt davor oder erster danach)."""
    if not pts or ms is None:
        return None
    best = None
    for t, v in pts:
        if t <= ms:
            best = v
        else:
            return best if best is not None else v
    return best


def reaction(pts, iso, hours=12):
    t = ms_of(iso)
    if t is None or not pts or t < pts[0][0] - 3600 * 1000:
        return None
    a, end = price_at(pts, t), t + hours * 3600 * 1000
    if not a:
        return None
    last = pts[-1][0]
    b = price_at(pts, min(end, last))
    h = round((min(end, last) - t) / 3600000)
    if b is None or h < 1:
        return None
    return {"pct": b / a - 1, "hours": h}


def extract_json(text):
    text = (text or "").strip()
    m = re.search(r"\{.*\}", text, re.S)
    if not m:
        return None
    try:
        return json.loads(m.group(0))
    except Exception:
        return None


def live_prompt(heads, pts):
    lines = []
    for i, x in enumerate(heads, 1):
        lines.append("%d | %s | %s | %s%s" % (i, x["date"][:16].replace("T", " "), x["source"], x["title"],
                                             (" – " + x["desc"][:220]) if x.get("desc") else ""))
    daily = {}
    for t, v in pts:
        daily[dt.datetime.fromtimestamp(t / 1000, dt.timezone.utc).strftime("%Y-%m-%d %H:00")] = v
    keys = sorted(daily)[::6]
    curve = ", ".join("%s: %.0f €" % (k[5:], daily[k]) for k in keys)
    return ("Du bist ein nüchterner Marktanalyst für Bitcoin. Unten stehen Meldungen der letzten Tage aus Nachrichtenseiten "
            "(Nr | Zeit UTC | Quelle | Überschrift – Anriss) und der Bitcoin-Kurs in Euro (alle 6 Stunden, UTC).\n\n"
            "Aufgabe: Fasse die Meldungen zu Ereignissen zusammen, die den Bitcoin-Kurs bewegt haben oder bewegen können. "
            "Mehrere Meldungen zum selben Thema werden ein Ereignis. Unwichtiges und Werbung lässt du weg. Kleinere, aber relevante Themen "
            "sind Randnotizen. Schreib auf Deutsch, sachlich, ohne Prognose und ohne Empfehlung, und nur mit dem, was in den Meldungen steht.\n\n"
            "Antworte ausschließlich mit JSON in genau dieser Form:\n"
            '{"lage": "eins von: ' + " | ".join(LIVE_LEVELS) + '", "titel": "Überschrift der Woche, höchstens 70 Zeichen", '
            '"zusammenfassung": "2 bis 3 Sätze, was den Kurs zuletzt bewegt hat", '
            '"ereignisse": [{"zeit": "YYYY-MM-DDTHH:MMZ (Zeit der ersten Meldung dazu)", "titel": "höchstens 80 Zeichen", '
            '"text": "2 bis 4 Sätze", "richtung": "belastend | stützend | neutral", "einfluss": "hoch | mittel | niedrig", '
            '"art": "ereignis | randnotiz", "thema": "Geldpolitik | ETF | Regulierung | Markt | Unternehmen | Technik | Makro | Sonstiges", '
            '"quellen": [Nummern der Meldungen]}]}\n'
            "Höchstens 18 Ereignisse, neueste zuerst.\n\nKurs: " + curve + "\n\nMeldungen:\n" + "\n".join(lines))


def run_live_analysis():
    try:
        headlines(force=True)
        arc = load_json("live_headlines.json", [])
        cut = (dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=7)).strftime("%Y-%m-%dT%H:%M:%SZ")
        heads = [x for x in arc if x["date"] >= cut][-140:][::-1]
        if not heads:
            raise RuntimeError("Keine aktuellen Meldungen abrufbar.")
        pts = prices("7d")
        r = news(live_prompt(heads, pts), max_tokens=7000, limit=60000)
        if r.get("error"):
            raise RuntimeError(r["error"])
        j = extract_json(r.get("text"))
        if not j or not isinstance(j.get("ereignisse"), list):
            raise RuntimeError("Die KI hat kein lesbares Ergebnis geliefert.")
        events = []
        for e in j["ereignisse"][:25]:
            if not isinstance(e, dict) or not e.get("titel"):
                continue
            srcs = []
            for n in e.get("quellen") or []:
                try:
                    x = heads[int(n) - 1]
                    srcs.append({"source": x["source"], "link": x["link"], "title": x["title"], "img": x.get("img") or "",
                                 "desc": (x.get("desc") or "")[:220]})
                except Exception:
                    pass
            t = str(e.get("zeit") or "")
            if not re.match(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}", t):
                t = min((s_["date"] for s_ in heads if s_["link"] in [z["link"] for z in srcs]), default=now_iso())
            t = t[:16] + ":00Z"
            pick = lambda v, opts, d: v if v in opts else d
            events.append({"time": t, "title": str(e["titel"])[:120], "text": str(e.get("text") or "")[:900],
                           "dir": pick(e.get("richtung"), ("belastend", "stützend", "neutral"), "neutral"),
                           "impact": pick(e.get("einfluss"), ("hoch", "mittel", "niedrig"), "niedrig"),
                           "kind": pick(e.get("art"), ("ereignis", "randnotiz"), "ereignis"),
                           "topic": str(e.get("thema") or "Sonstiges")[:30], "sources": srcs[:6]})
        events.sort(key=lambda e: e["time"], reverse=True)
        res = {"time": now_iso(), "lage": j.get("lage") if j.get("lage") in LIVE_LEVELS else "Seitwärts",
               "title": str(j.get("titel") or "")[:120], "summary": str(j.get("zusammenfassung") or "")[:900],
               "events": events, "read": len(heads), "sources": len({x["source"] for x in heads}), "model": r.get("model")}
        save_json("live.json", res)
        # Archiv: neue Ereignisse anhängen (gleicher Titel am selben Tag = schon da)
        arc_e = load_json("live_events.json", [])
        keys = {event_key(x) for x in arc_e}
        for e in events:
            k = event_key(e)
            if k not in keys:
                keys.add(k)
                arc_e.append(e)
        arc_e.sort(key=lambda e: e["time"])
        save_json("live_events.json", arc_e[-5000:])
        LIVE_STATE["error"], LIVE_STATE["failed"] = None, 0
    except Exception as e:
        LIVE_STATE["error"], LIVE_STATE["failed"] = str(e), time.time()
        log("Live-Analyse:", e)
    finally:
        LIVE_STATE["running"] = False


def live_payload(rng, force=False):
    rng = rng if rng in RANGES else "7d"
    cur = load_json("live.json", None)
    stale = not cur or time.time() - (ms_of(cur.get("time", "")) or 0) / 1000 > LIVE_TTL
    with LIVE_LOCK:
        wait = time.time() - LIVE_STATE["failed"] < LIVE_RETRY
        if ai_ready() and (force or (stale and not wait)) and not LIVE_STATE["running"]:
            LIVE_STATE["running"] = True
            threading.Thread(target=run_live_analysis, daemon=True).start()
    pts = prices(rng)
    since = pts[0][0] if pts else 0
    evs = [dict(e) for e in load_json("live_events.json", []) if (ms_of(e["time"]) or 0) >= since]
    if cur:  # die aktuelle Analyse hat Vorrang vor älteren Fassungen desselben Ereignisses
        known = {(e["time"][:10], re.sub(r"\W+", "", e["title"].lower())) for e in evs}
        evs += [dict(e) for e in cur.get("events", []) if (ms_of(e["time"]) or 0) >= since
                and (e["time"][:10], re.sub(r"\W+", "", e["title"].lower())) not in known]
    p7 = prices("7d") if rng != "30d" else pts
    for e in evs:
        e["reaction"] = reaction(p7 if (ms_of(e["time"]) or 0) >= (p7[0][0] if p7 else 0) else pts, e["time"])
    evs.sort(key=lambda e: e["time"], reverse=True)
    return {"range": rng, "prices": pts, "analysis": cur, "events": evs, "running": LIVE_STATE["running"],
            "error": LIVE_STATE["error"], "ai": ai_ready(), "archive": len(load_json("live_events.json", []))}


def ask_chart(q, rng):
    q = q.strip()[:500]
    if not q:
        return {"error": "Bitte eine Frage eingeben."}
    d = live_payload(rng)
    pts = d["prices"]
    if pts:
        hi, lo = max(pts, key=lambda x: x[1]), min(pts, key=lambda x: x[1])
        fmt = lambda t: dt.datetime.fromtimestamp(t / 1000, dt.timezone.utc).strftime("%d.%m. %H:%M UTC")
        curve = ("Kurs in Euro im Zeitraum %s: Start %.0f, jetzt %.0f (%+.1f %%), Hoch %.0f am %s, Tief %.0f am %s." %
                 (rng, pts[0][1], pts[-1][1], (pts[-1][1] / pts[0][1] - 1) * 100, hi[1], fmt(hi[0]), lo[1], fmt(lo[0])))
    else:
        curve = "Kursverlauf gerade nicht verfügbar."
    ev = "\n".join("- %s | %s | %s, Einfluss %s | %s" % (e["time"][:16].replace("T", " "), e["title"], e["dir"], e["impact"], e["text"][:300])
                   for e in d["events"][:30])
    a = d["analysis"] or {}
    prompt = ("Beantworte die Frage zum Bitcoin-Kursverlauf kurz (höchstens 6 Sätze), sachlich und auf Deutsch. Nutze nur die Angaben unten. "
              "Wenn sie für eine Antwort nicht reichen, sag das. Keine Prognose, keine Anlageberatung.\n\n" + curve +
              "\nLage: %s – %s\n%s\n\nEreignisse (neueste zuerst):\n%s\n\nFrage: %s" % (a.get("lage", "–"), a.get("title", ""), a.get("summary", ""), ev or "keine", q))
    return news(prompt, max_tokens=1200, limit=40000)

def ask_history(q, ctx, day=None):
    """Frag den Chart auf der Chart-Seite: Kursdaten und Ereignisse liefert die App, das Add-on ergänzt
    gesammelte Ereignisse und Schlagzeilen rund um einen Tag (Rechtsklick „Was war an diesem Tag los?“)."""
    q = str(q or "").strip()[:500]
    if not q:
        return {"error": "Bitte eine Frage eingeben."}
    extra = ""
    if day and re.match(r"^\d{4}-\d{2}-\d{2}$", day):
        d0 = dt.date.fromisoformat(day)
        lo, hi = (d0 - dt.timedelta(days=7)).isoformat(), (d0 + dt.timedelta(days=7)).isoformat() + "T23:59"
        evs = [e for e in load_json("live_events.json", []) if lo <= e.get("time", "") <= hi]
        lo2, hi2 = (d0 - dt.timedelta(days=1)).isoformat(), (d0 + dt.timedelta(days=1)).isoformat() + "T23:59"
        hs = [x for x in load_json("live_headlines.json", []) if lo2 <= (x.get("date") or "") <= hi2][-60:]
        if evs:
            extra += "\n\nVom Add-on gesammelte Ereignisse rund um den Tag:\n" + "\n".join(
                "- %s | %s | %s | %s" % (e["time"][:16].replace("T", " "), e["title"], e["dir"], e.get("text", "")[:300]) for e in evs[:30])
        if hs:
            extra += "\n\nSchlagzeilen rund um den Tag:\n" + "\n".join(
                "- %s | %s | %s" % ((x.get("date") or "")[:16].replace("T", " "), x["source"], x["title"]) for x in hs)
    prompt = ("Beantworte die Frage zum Bitcoin-Kursverlauf kurz (höchstens 6 Sätze), sachlich und auf Deutsch. "
              "Stütze dich auf die Angaben unten und auf allgemein bekannte, gesicherte Ereignisse. Wenn du etwas nicht sicher weißt, sag das. "
              "Keine Prognose, keine Anlageberatung. Heute ist der " + dt.date.today().strftime("%d.%m.%Y") +
              "; alle Daten bis heute sind echte Kursdaten.\n\n" + str(ctx or "")[:14000] + extra + "\n\nFrage: " + q)
    return news(prompt, max_tokens=1200, limit=40000)


class Handler(http.server.SimpleHTTPRequestHandler):
    server_version = "Stackwise/" + VERSION

    def __init__(self, *a, **kw):
        super().__init__(*a, directory=APP_DIR, **kw)

    def log_message(self, fmt, *args):
        if env("DEBUG"):
            log(self.address_string(), fmt % args)

    def allowed(self):
        if self.client_address[0] == INGRESS_IP or options()["allow_direct"]:
            return True
        # Lokaler Test ohne Home Assistant. Als Add-on gibt es immer eine options.json; dann bleibt der Dienst auch
        # ohne Supervisor-Token für andere Add-ons im selben Netz zu.
        return not SUP_TOKEN and not os.path.exists(path("options.json"))

    def send_json(self, obj, code=200):
        raw = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def body(self, limit=MAX_STORE):
        n = int(self.headers.get("Content-Length") or 0)
        if n > limit:
            raise ValueError("zu groß")
        return json.loads(self.rfile.read(n).decode("utf-8") or "null") if n else None

    def end_headers(self):
        if not self.path.startswith("/api/") and (self.path in ("/", "/index.html") or self.path.endswith(".js") or self.path.endswith(".css")):
            self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def route(self, method):
        if not self.allowed():
            return self.send_json({"error": "Nur über Home Assistant (Ingress) erreichbar."}, 403)
        p = self.path.split("?")[0]
        if not p.startswith("/api/"):
            if method != "GET":
                return self.send_json({"error": "nicht erlaubt"}, 405)
            return super().do_GET()
        try:
            if p == "/api/info" and method == "GET":
                o = options()
                ready = ai_ready(o)
                return self.send_json({"addon": True, "version": VERSION, "ha": bool(SUP_TOKEN), "headlines": True, "live": True, "chartAsk": True,
                                       "news": ready, "backups": True, "fullBackup": True, "archive": len(load_json("live_events.json", [])), "haSensors": bool(SUP_TOKEN), "ai_name": PROVIDERS[o["ai_provider"]]["name"] if ready else None,
                                       "ai_model": o["ai_model"] if ready else None, "updated": MARKET.get("updated", {})})
            if p == "/api/market" and method == "GET":
                return self.send_json(market_payload())
            if p == "/api/store" and method == "GET":
                return self.send_json(store_all())
            if p.startswith("/api/store/"):
                key = urllib.request.unquote(p[len("/api/store/"):])
                if not KEY_RE.match(key):
                    return self.send_json({"error": "Ungültiger Schlüssel"}, 400)
                if method == "PUT":
                    value = self.body()
                    merged = store_put(key, value)
                    if key in ("ha:snapshot", "vermoegen", "pl:floor"):
                        threading.Thread(target=ha_publish, daemon=True).start()
                    return self.send_json({"ok": True, "value": value} if merged else {"ok": True})
                if method == "DELETE":
                    store_put(key, None)
                    return self.send_json({"ok": True})
            if p == "/api/backups" and method == "GET":
                return self.send_json(backups_list())
            if p == "/api/backups/restore" and method == "POST":
                b = self.body() or {}
                r = backup_restore(str(b.get("name", "")))
                threading.Thread(target=ha_publish, daemon=True).start()
                return self.send_json(r)
            if p == "/api/notfall-key" and method == "POST":
                b = self.body(65536) or {}
                return self.send_json(notfall_keys(b.get("keys"), b.get("create") is True))
            if p == "/api/export" and method == "GET":
                return self.send_json(full_export())
            if p == "/api/import" and method == "POST":
                r = full_import(self.body(3 * MAX_STORE))
                threading.Thread(target=ha_publish, daemon=True).start()
                return self.send_json(r)
            if p == "/api/news" and method == "POST":
                b = self.body() or {}
                return self.send_json(news(str(b.get("prompt", ""))))
            if p == "/api/live" and method == "GET":
                q = urllib.parse.parse_qs(self.path.split("?", 1)[1] if "?" in self.path else "")
                return self.send_json(live_payload((q.get("range") or ["7d"])[0], "force=1" in self.path))
            if p == "/api/ask" and method == "POST":
                b = self.body() or {}
                return self.send_json(ask_chart(str(b.get("q", "")), str(b.get("range", "7d"))))
            if p == "/api/chart/ask" and method == "POST":
                b = self.body() or {}
                return self.send_json(ask_history(b.get("q"), b.get("ctx"), str(b.get("day") or "") or None))
            if p == "/api/prices" and method == "GET":
                q = urllib.parse.parse_qs(self.path.split("?", 1)[1] if "?" in self.path else "")
                rng = (q.get("range") or ["7d"])[0]
                return self.send_json({"prices": prices(rng if rng in RANGES else "7d")})
            if p == "/api/live/archive" and method == "GET":
                return self.send_json({"events": load_json("live_events.json", [])[-1500:]})
            if p == "/api/headlines" and method == "GET":
                return self.send_json(headlines("force=1" in self.path))
            if p in ("/api/quote", "/api/quote-history") and method == "GET":
                q = urllib.parse.parse_qs(self.path.split("?", 1)[1] if "?" in self.path else "")
                try:
                    return self.send_json((quote if p == "/api/quote" else quote_history)((q.get("q") or [""])[0]))
                except ValueError as e:
                    log("Kurs für", (q.get("q") or [""])[0][:20], "nicht gefunden:", e)
                    raise
                except Exception as e:
                    log("Kurs nicht abrufbar:", e)
                    return self.send_json({"error": "Kurs gerade nicht abrufbar"}, 502)
            if p == "/api/ha" and method == "GET":
                return self.send_json({"on": bool(SUP_TOKEN), "last": HA["last"], "error": HA["error"],
                                       "states": [{"id": e, "state": st, "name": a.get("friendly_name"), "unit": a.get("unit_of_measurement")} for e, st, a in ha_states()]})
            if p == "/api/indicators" and method == "GET":
                return self.send_json(indicator_level() or {})
            return self.send_json({"error": "unbekannt"}, 404)
        except ValueError as e:
            return self.send_json({"error": str(e)}, 400)
        except Exception as e:
            log("API-Fehler:\n" + traceback.format_exc())
            return self.send_json({"error": str(e)}, 500)

    def do_GET(self):
        self.route("GET")

    def do_HEAD(self):
        if not self.allowed():
            return self.send_error(403)
        super().do_HEAD()

    def do_PUT(self):
        self.route("PUT")

    def do_POST(self):
        self.route("POST")

    def do_DELETE(self):
        self.route("DELETE")


class Server(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def main():
    os.makedirs(DATA_DIR, exist_ok=True)
    log("Stackwise", VERSION, "startet – Daten in", DATA_DIR, "– Port", PORT)
    threading.Thread(target=worker, daemon=True).start()
    Server(("0.0.0.0", PORT), Handler).serve_forever()


if __name__ == "__main__":
    main()
