"""Gesamtvermögen im Hintergrund: Sparplan-Käufe, Monatsstand und Werte für die Sensoren, ohne Netz und ohne Dateien.
Rechnet wie app/js/core/vermoegen.js; tests/test_vermoegen.py vergleicht beide. Tage und Monate sind wie dort in UTC."""
import calendar
import datetime as dt
import math

TYPES = ("konto", "etf", "immobilie", "sonstiges", "kredit")
WAIT_DAYS = 7  # so lange wartet ein Sparplan-Kauf auf einen Schlusskurs ab dem Kauftag (die Börse hat auch an manchen Werktagen zu)


def num(x):
    try:
        v = float(x or 0)
    except (TypeError, ValueError):
        return 0.0
    return v if math.isfinite(v) else 0.0


def js_round(x, digits=0):
    k = 10 ** digits
    v = math.floor(x * k + 0.5) / k
    return int(v) if digits == 0 else v


def ym(day):
    return day.isoformat()[:7]


def months_between(a, b):
    return (int(b[:4]) - int(a[:4])) * 12 + int(b[5:7]) - int(a[5:7])


def month_add(m, n):
    t = int(m[:4]) * 12 + int(m[5:7]) - 1 + n
    return "%04d-%02d" % (t // 12, t % 12 + 1)


def items_of(data):
    return [x for x in (data.get("items") or []) if isinstance(x, dict) and x.get("type") in TYPES]


# ---------------------------------------------------------------- Werte der Posten
def extra_in(it, m, upto):
    """Sondertilgungen im Monat m, höchstens bis zum Tag upto."""
    out = 0.0
    for x in it.get("extras") or []:
        d = x.get("date") or ""
        if len(d) != 10:
            continue
        hit = d[:7] == m or (x.get("yearly") and d[5:7] == m[5:7] and m > d[:7] and (not x.get("until") or m <= x["until"]))
        if hit and m + d[7:] <= upto:
            out += num(x.get("amount"))
    return out


def next_pay(bal, r, pay, r2):
    """Rate nach der Zinsbindung bei gleicher Restlaufzeit."""
    if not bal > 0:
        return pay
    if not pay > bal * r:
        return pay + bal * (r2 - r)
    n = -math.log(1 - bal * r / pay) / math.log(1 + r) if r > 0 else bal / pay
    return bal * r2 / (1 - (1 + r2) ** -n) if r2 > 0 else bal / n


def loan(it, today):
    m, now, upto = (it.get("date") or ym(today))[:7], ym(today), today.isoformat()
    bal, r, pay = num(it.get("balance")), num(it.get("rate")) / 100 / 12, num(it.get("payment"))
    fix = it.get("fixEnd")
    switch = bool(fix) and it.get("nextRate") not in (None, "") and fix > m
    while m < now and bal > 0:
        m = month_add(m, 1)
        if switch and m > fix:
            r2, switch = num(it.get("nextRate")) / 100 / 12, False
            r, pay = r2, next_pay(bal, r, pay, r2)
        bal = max(0.0, max(0.0, bal * (1 + r) - pay) - extra_in(it, m, upto))
    return bal


def day_start(d):
    """Beginn eines Datums, auch nur mit Jahr oder Monat („2015“, „2015-06“). None, wenn es nicht lesbar ist."""
    try:
        return dt.datetime.fromisoformat(d + {4: "-01-01", 7: "-01"}.get(len(d), "")).replace(tzinfo=dt.timezone.utc)
    except ValueError:
        return None


def property_value(it, now):
    own = num(it.get("value")) > 0
    v, g = num(it.get("value")) if own else num(it.get("buyPrice")), num(it.get("growth")) / 100
    d = (it.get("date") or it.get("buyDate")) if own else it.get("buyDate")
    if not g or not d:
        return v
    start = day_start(d)
    if not start:
        return v
    yrs = (now - start).total_seconds() / (365.25 * 86400)
    return v * (1 + g) ** yrs if yrs > 0 else v


def has_tx(it):
    return it.get("type") == "etf" and bool(it.get("txs"))


def stand_day(it, today):
    t, d = today.isoformat(), it.get("date") or today.isoformat()
    if len(d) == 7:
        d = "%s-%02d" % (d, calendar.monthrange(int(d[:4]), int(d[5:7]))[1])
    return min(d, t)


def booked(it, day):
    return sum((-1 if t.get("type") == "sell" else 1) * num(t.get("units")) for t in it.get("txs") or [] if t["date"] <= day)


def etf_price(it, m, today, fx):
    last = num(it.get("lastPrice"))
    if m >= ym(today) and last > 0:
        return last
    p = (it.get("hist") or {}).get("p") or {}
    if num(p.get(m)) > 0:
        return num(p[m])
    if p:
        return num(p[max((k for k in p if k < m), default=min(p))])
    if last > 0:
        return last
    ts = [t for t in sorted(it.get("txs") or [], key=lambda t: (t["date"], t.get("type") == "sell")) if num(t.get("units")) > 0 and num(t.get("fiat")) > 0]
    return num(ts[-1]["fiat"]) / num(ts[-1]["units"]) / fx if ts else 0.0


def etf_value(it, today, to_eur):
    fx = to_eur((it.get("lastCur") or "EUR") if num(it.get("lastPrice")) > 0 else "EUR")
    s = stand_day(it, today)
    ps = etf_price(it, s[:7], today, fx) * fx
    own = num(it.get("units")) if num(it.get("units")) > 0 else num(it.get("value")) / ps if num(it.get("value")) > 0 and ps > 0 else 0.0
    base = max(0.0, own - max(0.0, booked(it, s)))
    return max(0.0, base + booked(it, today.isoformat())) * etf_price(it, ym(today), today, fx) * fx


def savings(it, today):
    """Kontostand mit gutgeschriebenen Zinsen, taggenau ab dem Stand (wie savings in der App)."""
    bal, r = num(it.get("value")), num(it.get("rate")) / 100 * (1 - num(it.get("tax")) / 100)
    if not bal > 0 or not r > 0:
        return bal
    s, step = dt.date.fromisoformat(stand_day(it, today)), {"quarter": 3, "year": 12}.get(it.get("credit"), 1)
    y, m = s.year, -(-s.month // step) * step
    while True:
        if m > 12:
            y, m = y + 1, m - 12
        e = dt.date(y, m, calendar.monthrange(y, m)[1])
        if e > today:
            return bal
        bal += bal * r * (e - s).days / (366 if calendar.isleap(y) else 365)
        s, m = e, m + step


def value(it, now, to_eur):
    today = now.date()
    if has_tx(it):
        return etf_value(it, today, to_eur)
    if it["type"] == "kredit":
        return loan(it, today)
    if it["type"] == "konto":
        return savings(it, today)
    if it["type"] == "immobilie":
        return property_value(it, now)
    if it["type"] == "etf" and num(it.get("units")) > 0 and num(it.get("lastPrice")) > 0:
        return num(it["units"]) * num(it["lastPrice"]) * to_eur(it.get("lastCur") or "EUR")
    return num(it.get("value"))


def summary(data, btc_eur, now, to_eur):
    """assets ohne Bitcoin, debt, btc, net in EUR; None, wenn sich ein Posten nicht umrechnen lässt (fremde Währung)."""
    assets = debt = etf = 0.0
    for it in items_of(data):
        v = value(it, now, to_eur)
        if it["type"] == "kredit":
            debt += v
        else:
            assets += v
            etf += v if it["type"] == "etf" else 0
    net = assets + btc_eur - debt
    return {"assets": assets, "debt": debt, "btc": btc_eur, "net": net, "etf": etf} if math.isfinite(net) else None


def remember(data, s, today):
    """Monatsstand für den Verlauf; True, wenn sich etwas geändert hat."""
    h = data.get("history") or {}
    data["history"] = h
    n = {k: js_round(s[k]) for k in ("net", "btc", "assets", "debt", "etf")}
    n["ids"] = [x.get("id") for x in data.get("items") or [] if isinstance(x, dict)]
    if h.get(ym(today)) == n:
        return False
    h[ym(today)] = n
    return True


# ---------------------------------------------------------------- Frühere Kurse
def hist_fresh(it, today):
    h = it.get("hist") or {}
    return h.get("month") == ym(today) and bool(h.get("y"))


def apply_hist(it, h, today, to_eur):
    """Frühere Kurse an den Posten hängen, wie applyHist in der App: Monatsschlusskurse p, erster und letzter Kurs je Jahr y,
    Ausschüttungen je Stück d. early = {ref, to}: vor dem Tag to sind es Ersatzkurse des Fonds ref. Geschätzte Sparplan-Käufe rechnet es mit echten Kursen nach. Rückgabe: Anzahl nachgerechneter Käufe."""
    p, ks, years, n = h["prices"], sorted(h["prices"]), {}, 0
    for d in ks:
        years.setdefault(d[:4], {"d": d, "a": p[d]})["z"] = p[d]
    if ks or not (it.get("hist") or {}).get("y"):  # eine leere Antwort ersetzt keine vorhandenen Kurse
        it["hist"] = dict(it.get("hist") or {}, month=ym(today), ref=h.get("ref"), early=h.get("early"), p={d[:7]: p[d] for d in ks}, y=years, d=h.get("dividends") or {})
    fx, own = to_eur(h.get("cur") or "EUR"), (h.get("early") or {}).get("to") or ""
    if not ks or h.get("ref") or not fx > 0:
        return 0
    for t in it.get("txs") or []:
        if not t.get("est") or not t.get("plan") or t.get("type") == "sell" or not num(t.get("fiat")) > 0 or t["date"] < max(ks[0], own):
            continue
        day = next((d for d in ks if d >= t["date"]), ks[-1])
        t["units"], t["est"], n = js_round(num(t["fiat"]) / (p[day] * fx), 4), False, n + 1
    return n


# ---------------------------------------------------------------- Sparplan
def price_on(it, days, date, today, to_eur, own=None):
    """Kurs in EUR für einen Kauftag: Schlusskurs des Tages oder des nächsten Handelstags. days = [[datum, kurs], …].
    Vor dem Tag own sind es Ersatzkurse, der Kauf gilt dann als geschätzt.
    None heißt: noch warten. Der Kurs von heute zählt nicht, er kann sich bis Börsenschluss ändern."""
    fx = to_eur(it.get("lastCur") or "EUR")
    if not days:
        p = num(it.get("lastPrice")) * fx
        return {"price": p, "date": date, "est": date != today.isoformat()} if p > 0 else None
    if date < days[0][0]:
        return {"price": days[0][1] * fx, "date": date, "est": True}
    for d, p in days:
        if date <= d < today.isoformat():
            return {"price": p * fx, "date": d, "est": d < (own or "")}
    if (today - dt.date.fromisoformat(date)).days >= WAIT_DAYS:
        return {"price": days[-1][1] * fx, "date": max(date, days[-1][0]), "est": False}
    return None


def plan_rate(p, m):
    """Rate im Monat m; steps = spätere Raten der Reihe nach, 0 = Pause (wie planRate in der App)."""
    a = num(p.get("amount"))
    for s in p.get("steps") or []:
        if s["from"] <= m:
            a = num(s.get("amount"))
    return max(0.0, a)


def holiday(day):
    """Bundesweiter Feiertag?"""
    if (day.month, day.day) in ((1, 1), (5, 1), (10, 3), (12, 25), (12, 26)):
        return True
    y = day.year
    a, b, c = y % 19, y // 100, y % 100  # Ostersonntag nach Gauß/Butcher
    h = (19 * a + b - b // 4 - (b - (b + 8) // 25 + 1) // 3 + 15) % 30
    l = (32 + 2 * (b % 4) + 2 * (c // 4) - h - c % 4) % 7
    k = h + l - 7 * ((a + 11 * h + 22 * l) // 451) + 114
    return (day - dt.date(y, k // 31, k % 31 + 1)).days in (-2, 1, 39, 50)  # Karfreitag, Ostermontag, Himmelfahrt, Pfingstmontag


def plan_day(p, m):
    """Kauftag im Monat m: der eingestellte Tag, am Wochenende oder Feiertag der nächste Werktag (wie planDay in der App)."""
    d = dt.date(int(m[:4]), int(m[5:7]), max(1, min(28, int(num(p.get("day")) or 1))))
    while d.weekday() > 4 or holiday(d):
        d += dt.timedelta(days=1)
    return d.isoformat()


def plan_due(it, today, price):
    """Fällige Käufe wie planDue in der App, mit denselben IDs. price(datum) → {price, date, est} oder None.
    plan.last ist der letzte eingetragene Monat; davor wird nie wieder gebucht, auch wenn ein Kauf gelöscht wurde."""
    p, out = it.get("plan"), []
    if not isinstance(p, dict) or not (num(p.get("amount")) > 0 or p.get("steps")) or not p.get("start"):
        return out, None
    last = p.get("last") or None
    m = month_add(last, 1) if last and last >= p["start"] else p["start"]
    while m <= ym(today) and (not p.get("end") or m <= p["end"]):
        d = plan_day(p, m)
        if d > today.isoformat():
            break
        a = plan_rate(p, m)
        if not a > 0:
            last, m = m, month_add(m, 1)
            continue
        q = price(d)
        if not q or not q["price"] > 0:
            break
        out.append({"id": "sp%s-%s" % (p["id"], m), "date": q["date"], "type": "buy", "units": js_round(a / q["price"], 4),
                    "fiat": a, "est": bool(q["est"]), "plan": p["id"]})
        last, m = m, month_add(m, 1)
    return out, last


def book_plan(it, today, price):
    """Fällige Käufe eintragen; Rückgabe: Anzahl."""
    txs, last = plan_due(it, today, price)
    if txs:
        if len(it.get("date") or "") != 10:
            it["date"] = stand_day(it, today)  # Bestand gilt ab hier fest, sonst zählten neue Käufe als schon enthalten
        have = {t.get("id") for t in it.get("txs") or []}
        it["txs"] = (it.get("txs") or []) + [t for t in txs if t["id"] not in have]
        it["plan"]["last"] = last
    return len(txs)


# ---------------------------------------------------------------- Abgleich mit der App
def merge(old, new):
    """Die App speichert immer den ganzen Stand. War er schon geladen, bevor der Dienst etwas ergänzt hat, fehlt das darin.
    Hier kommt nur zurück, was die App nachweislich nicht kannte: Sparplan-Käufe aus Monaten nach ihrem plan.last,
    neuere Kurse und fehlende Monatsstände. Alles andere gilt so, wie die App es schickt. True = etwas ergänzt."""
    if not isinstance(old, dict) or not isinstance(new, dict):
        return False
    before = {x["id"]: x for x in items_of(old) if x.get("id")}
    changed = shared = False
    for it in items_of(new):
        o = before.get(it.get("id"))
        if not o:
            continue
        shared = True
        p, q = it.get("plan"), o.get("plan")
        if isinstance(p, dict) and isinstance(q, dict) and p.get("id") == q.get("id") and (q.get("last") or "") > (p.get("last") or ""):
            have = {t.get("id") for t in it.get("txs") or []}
            it["txs"] = (it.get("txs") or []) + [t for t in o.get("txs") or [] if t.get("plan") == q["id"] and str(t.get("id"))[-7:] > (p.get("last") or "") and t.get("id") not in have]
            p["last"] = q["last"]
            if len(it.get("date") or "") != 10:
                it["date"] = o.get("date")
            changed = True
        if it.get("type") == "etf" and it.get("isin") and it["isin"] == o.get("isin"):
            if (o.get("lastDate") or "") > (it.get("lastDate") or ""):
                it.update({k: o.get(k) for k in ("lastPrice", "lastCur", "lastDate", "symbol", "quoteError")})
                changed = True
            if ((o.get("hist") or {}).get("month") or "") > ((it.get("hist") or {}).get("month") or ""):
                it["hist"] = o["hist"]
                changed = True
    if shared:  # sonst ist es ein ganz anderer Datenstand, etwa aus einer Sicherungsdatei
        h = new.get("history") or {}
        miss = {m: v for m, v in (old.get("history") or {}).items() if m not in h}
        if miss:
            new["history"] = dict(h, **miss)
            changed = True
    return changed
