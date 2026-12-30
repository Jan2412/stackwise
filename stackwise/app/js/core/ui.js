/* UI-Bausteine: Elemente, Eingaben, Tabellen, Diagramme, Modal */
(function (root) {
  var BN = root.BN = root.BN || {};
  var f = function () { return BN.fmt; };

  function h(tag, attrs, kids) {
    var e = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k]; if (v == null || v === false) return;
      if (k === "class") e.className = v; else if (k === "text") e.textContent = v; else if (k === "html") e.innerHTML = v;
      else if (k === "onchange") onEdit(e, v);  // Fokus und Aufklappzustand überleben das Neuzeichnen
      else if (k.slice(0, 2) === "on") e.addEventListener(k.slice(2), v); else e.setAttribute(k, v === true ? "" : v);
    });
    (kids || []).forEach(function (c) { if (c == null) return; e.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    if (tag === "details") keepOpen(e);
    return e;
  }

  /* Auf- und zugeklappte Bereiche bleiben so, wie du sie gelassen hast, auch wenn die Seite nach einer Eingabe neu zeichnet.
     Schlüssel: Seite + data-k oder der feste Teil der Überschrift (erstes Element in <summary>). */
  var OPEN = {};
  function detailsKey(e) {
    var s = e.querySelector("summary"); if (!s) return null;
    var k = e.getAttribute("data-k") || (s.firstElementChild ? s.firstElementChild.textContent : s.textContent);
    return (root.location ? root.location.hash.split("?")[0] : "") + "|" + String(k || "").trim().slice(0, 60);
  }
  function keepOpen(e) {
    var k = detailsKey(e); if (!k) return;
    if (OPEN.hasOwnProperty(k)) { if (OPEN[k]) e.setAttribute("open", ""); else e.removeAttribute("open"); }
    e.addEventListener("toggle", function () { OPEN[k] = e.open; });
  }
  /* Eingaben: Neu rechnen erst, nachdem der Fokus (Tab, Klick) weitergewandert ist. Danach steht das Feld, in dem du gerade bist, wieder an
     derselben Stelle im Fenster, auch wenn darüber Zeilen dazugekommen oder weggefallen sind. */
  var FOCUS = "input,select,textarea,button,summary,a[href],[tabindex]";
  function area(e) { return e && e.closest && e.closest(".modal") || document.getElementById("main") || document.querySelector("main") || document.body; }
  function reachable(m) { return Array.prototype.filter.call(m.querySelectorAll(FOCUS), function (e) { return !e.disabled && e.tabIndex >= 0 && e.offsetParent !== null; }); }
  // Dasselbe Element nach dem Neuzeichnen wiederfinden: über id oder Beschriftung, bei mehreren gleichen zählt die Reihenfolge
  function nameOf(e) {
    if (e.id) return "#" + e.id;
    var g = e.closest("[role=group],[role=tablist]"), l = e.closest("label"), s = e.tagName === "SUMMARY" && e.firstElementChild;
    return [e.tagName, g && g.getAttribute("aria-label"), e.getAttribute("aria-label") || (s || l || e).textContent.trim().slice(0, 60)].join("|");
  }
  function same(m, name) { return Array.prototype.filter.call(m.querySelectorAll(FOCUS), function (e) { return nameOf(e) === name; }); }
  function place(e) { if (!e || !e.isConnected) return null; var m = area(e), n = nameOf(e); return { el: e, m: m, name: n, nr: same(m, n).indexOf(e), top: e.getBoundingClientRect().top }; }
  function again(p) { return !p ? null : p.el.isConnected ? p.el : same(p.m.isConnected ? p.m : area(), p.name)[p.nr] || null; }
  function focusTo(n, sel) {
    try { n.focus({ preventScroll: true }); if (sel && n.setSelectionRange && n.value != null) n.setSelectionRange(sel[0], sel[1]); } catch (e) { }
  }
  function step(e, back) { var l = reachable(area(e)), i = l.indexOf(e); return i < 0 ? null : l[i + (back ? -1 : 1)] || null; }

  // Alles, was vor e per Tab erreichbar ist, das nächste zuerst: Daran geht es weiter, falls e beim Neuzeichnen wegfällt
  function before(e) {
    var m = area(e), n = {}, l = reachable(m), end = l.indexOf(e), out = [];
    Array.prototype.forEach.call(m.querySelectorAll(FOCUS), function (x) { var k = nameOf(x), nr = n[k] = (k in n ? n[k] + 1 : 0), i = l.indexOf(x); if (i >= 0 && i < end) out.unshift({ el: x, m: m, name: k, nr: nr, top: x.getBoundingClientRect().top }); });
    return out;
  }

  var keeping = false, tabbed = null, resume = null, pressed = null;
  // fn zeichnet neu, Fokus und Lage bleiben. src = das geänderte Feld
  function keep(fn, src) {
    if (keeping) return fn();
    var a = document.activeElement, y = root.scrollY, has = a && a !== document.body && a.id !== "main";
    var pa = has ? place(a) : null, ps = place(src || pressed), sel = has && typeof a.selectionStart === "number" ? [a.selectionStart, a.selectionEnd] : null;
    var tab = src && has && a !== src && tabbed && tabbed.el === src ? tabbed : null; tabbed = null;
    var old = pa ? before(tab ? src : a) : [];
    keeping = true; try { fn(); } finally { keeping = false; }
    fitNew();
    var na = again(pa), ns = again(ps), stay = null, next = null;
    for (var i = 0; i < old.length && !stay && !(na && ns); i++) if (again(old[i])) stay = old[i];
    if (tab && ns) next = step(ns, tab.back); else if (tab && !na && stay) next = tab.back ? again(stay) : step(again(stay));
    // Mit Tab geht es ins Feld nach dem geänderten, auch wenn es gerade erst erschienen ist
    if (next && next !== na) { focusTo(next); if (next.select && next.tagName === "INPUT") next.select(); }
    else if (na && document.activeElement !== na) focusTo(na, sel);
    var act = document.activeElement; resume = act && act !== document.body && act.id !== "main" ? null : ns || stay && again(stay);
    var p = na && na === (next || na) ? pa : ns ? ps : stay, e = again(p), at = null;
    var hold = function () {
      if (!e || !e.isConnected || e.offsetParent === null) { if (at == null && Math.abs(root.scrollY - y) > 2) root.scrollTo(0, y); at = root.scrollY; return; }
      if (at != null && Math.abs(root.scrollY - at) > 2) return;   // inzwischen selbst gescrollt
      var d = e.getBoundingClientRect().top - p.top; if (Math.abs(d) > 1) root.scrollBy(0, d);
      if (at == null && next && next !== na) next.scrollIntoView({ block: "nearest" });
      else if (at != null) return;
      p.top = e.getBoundingClientRect().top; at = root.scrollY;
    };
    hold(); if (root.requestAnimationFrame) root.requestAnimationFrame(function () { root.requestAnimationFrame(hold); });
  }

  /* Wer nach einer Eingabe direkt auf einen Knopf drückt, verlässt das Feld schon beim Drücken. Würde dann sofort neu gezeichnet, wäre der Knopf
     beim Loslassen ein anderer und der Klick verloren. Deshalb warten, dann neu zeichnen und den Klick an den neuen Knopf geben. */
  var down = false, waiting = [];
  function flush() { var l = waiting; waiting = []; l.forEach(function (f) { f(); }); }
  function deferChange(fn, src) {
    var go = function () { keep(fn, src); };
    setTimeout(function () { if (down) waiting.push(go); else go(); }, 0);
  }
  // Änderung melden. In Datums- und Monatsfeldern meldet der Browser jede getippte Ziffer, dort zählt beim Tippen erst das Verlassen oder Enter
  function onEdit(e, v) {
    var typed = false, open = null, send = function (ev) { typed = false; open = null; deferChange(function () { v.call(e, ev); }, e); };
    e.addEventListener("change", function (ev) { if (typed) open = ev; else send(ev); });
    if (e.tagName !== "INPUT") return;
    var slow = function () { return e.type === "date" || e.type === "month"; };
    e.addEventListener("keydown", function (ev) { if (!slow()) return; if (ev.key === "Enter" && open) send(open); else if (ev.key !== "Tab") typed = true; });
    e.addEventListener("pointerdown", function () { typed = false; });
    e.addEventListener("blur", function () { if (open) send(open); typed = false; });
  }
  if (root.document && document.addEventListener) {
    document.addEventListener("keydown", function (e) {
      if (e.key !== "Tab" || e.altKey || e.ctrlKey || e.metaKey) return;
      var a = document.activeElement, r = resume; tabbed = { el: a, back: e.shiftKey }; resume = null;
      if (a && a !== document.body && a.id !== "main" || !r || !r.isConnected || document.querySelector(".modalbg")) return;
      var n = step(r, e.shiftKey); if (n) { e.preventDefault(); n.focus(); }   // das Feld mit dem Fokus gibt es nicht mehr: dort weitermachen
    }, true);
    document.addEventListener("pointerdown", function (e) { tabbed = resume = null; pressed = e.target.closest ? e.target.closest(FOCUS) : null; down = e.button === 0 && e.pointerType === "mouse"; }, true);
    ["pointerup", "pointercancel"].forEach(function (t) { document.addEventListener(t, function () { down = false; if (waiting.length) setTimeout(flush, 50); }, true); });
    root.addEventListener("blur", function () { down = false; if (waiting.length) flush(); });
    document.addEventListener("click", function (e) {
      if (!waiting.length) return;
      var l = e.target.closest && e.target.closest("label"), t = e.target.closest && e.target.closest(FOCUS) || l && l.control, p = place(t);
      flush(); if (e.target.isConnected) return;
      e.preventDefault(); e.stopImmediatePropagation(); var n = again(p); if (n) n.click();
    }, true);
  }

  /* Feld-Definition: {id,label,type:'num'|'money'|'btc'|'pct'|'year'|'month'|'select'|'check'|'seg', options:[{v,l,s}], min,max,step,suffix,help,note,show(I)}; s = kleine zweite Zeile im Knopf (seg), note = Hinweis unter dem Feld */
  function parseNum(s, kind) {
    if (typeof s === "number") return s;
    s = String(s).trim().replace(/[\s€$%]|CHF|BTC/gi, "");
    if (/,/.test(s)) s = s.replace(/\./g, "").replace(",", ".");          // 1.234,56
    else if (/^-?[1-9]\d{0,2}(\.\d{3})+$/.test(s) && (kind !== "btc" || /\..*\./.test(s))) s = s.replace(/\./g, "");  // 60.000 = sechzigtausend (nicht bei 0.001 oder BTC-Feldern)
    return parseFloat(s);
  }
  function shown(fd, v) {
    if (v == null || v === "") return "";
    switch (fd.type) {
      case "money": return f().num(v, 0);
      case "btc": return f().num(v, fd.dec != null ? fd.dec : 2);
      case "pct": return f().num(v, fd.dec != null ? fd.dec : 1);
      case "year": return String(v);
      default: return f().num(v, fd.dec != null ? fd.dec : 0);
    }
  }
  function suffix(fd) { return fd.suffix != null ? fd.suffix : fd.type === "money" ? f().sym() : fd.type === "btc" ? "BTC" : fd.type === "pct" ? "%" : ""; }

  function input(fd, I, onChange, inline) {
    var v = I[fd.id], domId = (inline ? "s-" : "f-") + fd.id;   // Satz und Formular können dasselbe Feld zeigen
    if (fd.type === "select") {
      var s = h("select", { id: domId, class: inline ? "inl" : "", "aria-label": fd.label, onchange: function () { onChange(fd.id, s.value); } },
        fd.options.map(function (o) { return h("option", { value: o.v, selected: String(o.v) === String(v) }, [o.l]); }));
      return s;
    }
    if (fd.type === "seg") {
      return h("div", { class: "seg", role: "group", "aria-label": fd.label }, fd.options.map(function (o) {
        return h("button", { type: "button", class: String(o.v) === String(v) ? "on" : "", "aria-pressed": String(o.v) === String(v) ? "true" : "false", onclick: function () { var b = this; deferChange(function () { onChange(fd.id, o.v); }, b); } }, [o.l, o.s ? h("small", {}, [o.s]) : null]);
      }));
    }
    if (fd.type === "check") {
      var off = !!(fd.off && fd.off(I));   // gesperrt: ausgegraut und ohne Haken
      var c = h("input", { type: "checkbox", id: domId, checked: !!v && !off, disabled: off, onchange: function () { onChange(fd.id, c.checked); } });
      return h("label", { class: "chk" + (off ? " off" : "") }, [c, " " + (fd.text || fd.label)]);
    }
    if (fd.type === "month") {   // „JJJJ-MM“ oder null; ohne Monatsauswahl im Browser geht auch „1/2053“
      var mo = h("input", { type: "month", id: domId, value: v || "", placeholder: "MM/JJJJ", "aria-label": fd.label, onchange: function () { var s = mo.value.trim(), p = BN.vermoegen.parseMonth(s); if (s && !p) { mo.value = v || ""; return; } onChange(fd.id, p || null); } });
      return mo;
    }
    if (fd.type === "text") {
      var t = h("input", { id: domId, value: v == null ? "" : v, class: inline ? "inl" : "", onchange: function () { onChange(fd.id, t.value); } });
      return t;
    }
    var el = h("input", {
      id: domId, inputmode: "decimal", class: inline ? "inl" : "", value: shown(fd, v), "aria-label": fd.label,
      onfocus: function () { el.select(); },
      onchange: function () {
        var n = parseNum(el.value, fd.type); if (!isFinite(n)) { el.value = shown(fd, I[fd.id]); return; }
        if (fd.min != null) n = Math.max(fd.min, n); if (fd.max != null) n = Math.min(fd.max, n);
        el.value = shown(fd, n); onChange(fd.id, n);
      },
      onkeydown: function (e) { if (e.key !== "Enter") return; el.blur(); if (root.matchMedia && root.matchMedia("(pointer:fine)").matches) el.focus(); }   // am Handy schließt Enter die Tastatur
    });
    el.style.width = Math.max(4, shown(fd, v).length + 1) + "ch";
    if (!inline) el.style.width = "";
    var sx = inline && fd.sentenceSuffix != null ? fd.sentenceSuffix : suffix(fd);
    return inline ? h("span", { class: "inlw" }, [el, sx ? h("span", { class: "sx" }, [sx]) : null]) : h("span", { class: "fw" }, [el, sx ? h("span", { class: "sx" }, [sx]) : null]);
  }

  function inSentence(fd, I, onChange) {
    var el = input(fd, I, onChange, true);
    return fd.help && fd.help.length > 40 ? h("span", { class: "inlh" }, [describe(el, fd.help), info(fd.help, fd.label)]) : el;
  }
  // Satz mit eingebetteten Feldern: parts = ['Ich habe ', 'btc', ' …'] – Feld-IDs als {f:'id'}
  function sentence(parts, fields, I, onChange, words) {
    var byId = {}; fields.forEach(function (g) { g.items.forEach(function (x) { byId[x.id] = x; }); });
    var p = h("p", { class: "sentence" }, parts.reduce(function (a, p) { return a.concat(typeof p === "string" ? terms(p, words) : [inSentence(byId[p.f], I, onChange)]); }, []));
    p.querySelectorAll(".term").forEach(function (t) { t.tabIndex = -1; });   // Tab geht von Feld zu Feld
    return p;
  }
  // Bestand aus „Bitcoin-Käufe“ (alle Wallets) für Bitcoin-Felder der Rechner
  function myBtc() {
    try { var L = BN.ledger, txs = L && L.store ? L.store.ownTxs() : []; return txs.length ? L.compute(txs).total : 0; } catch (e) { return 0; }
  }
  // Derselbe Bestand nach Eigentümer { a: ich, b: Partner }, wenn in den Steuerregeln Wallets dem Partner zugeordnet sind; sonst null
  function btcByOwner() {
    try {
      var L = BN.ledger, txs = L.store.ownTxs(), R = L.rules(L.store.taxRules()); if (!txs.length || !L.isJoint(R)) return null;
      var r = L.compute(txs), split = false, b = 0;
      Object.keys(r.balances).forEach(function (w) { var o = L.ownerOf(R, w); if (o === "a") return; split = true; b += r.balances[w] * (o === "ab" ? 0.5 : 1); });
      return split ? { a: Math.max(0, r.total - b), b: b } : null;
    } catch (e) { return null; }
  }
  // Hinweis am Feld: eigener Wert ist übernommen, oder ein Knopf dafür. v = BN.holding.values(), falls schon berechnet
  function mineBtn(fd, I, onChange, v) {
    var b = (v || BN.holding.values(I))[fd.id], part = fd.id === "partnerBtc"; if (!(b > 0)) return null;
    if (fd.id !== "btc" && !part) {
      var name = BN.holding.LABELS[fd.id];
      if (BN.holding.same(fd.id, I[fd.id], b)) return h("small", { class: "mine on" }, ["✓ aus Gesamtvermögen"]);
      return h("button", { type: "button", class: "mine", title: "Wert aus Gesamtvermögen übernehmen", onclick: function () { onChange(fd.id, b); } }, [name + " übernehmen: " + BN.fmt.money(b)]);
    }
    var from = myBtc() > 0 ? "deinen Bitcoin-Käufen" : "dem Gesamtvermögen";
    var txt = BN.fmt.num(b, 8).replace(/(,\d*?)0+$/, "$1").replace(/,$/, "") + " BTC";
    if (Math.abs((+I[fd.id] || 0) - b) < 1e-8) return h("small", { class: "mine on" }, [part ? "✓ Bestand aus den Wallets deines Partners" : "✓ Bestand aus " + from]);
    return h("button", { type: "button", class: "mine", title: "Bestand aus " + from + " übernehmen", onclick: function () { onChange(fd.id, b); } }, [(part ? "Bestand des Partners übernehmen: " : "Meinen Bestand übernehmen: ") + txt]);
  }
  // Erklärung an einem Knopf: Antippen oder Klicken öffnet sie, ein weiterer Klick, Escape oder Scrollen schließt sie
  function tip(cls, kid, name, text, title) {
    var pop = null;
    var close = function () { if (!pop) return; pop.remove(); pop = null; b.setAttribute("aria-expanded", "false"); document.removeEventListener("pointerdown", out, true); document.removeEventListener("keydown", esc, true); root.removeEventListener("scroll", close, true); };
    var out = function (e) { if (!pop.contains(e.target) && !b.contains(e.target)) close(); };
    var esc = function (e) { if (e.key === "Escape") { e.stopPropagation(); close(); b.focus(); } };
    // Begriffe stehen mitten im Text: als <span> brechen sie wie normale Wörter um, ein <button> würde davor und danach trennen
    var word = cls === "term", b = h(word ? "span" : "button", { type: word ? null : "button", role: word ? "button" : null, tabindex: word ? "0" : null,
      onkeydown: word ? function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); b.click(); } } : null, class: cls, "aria-label": name, "aria-expanded": "false", onclick: function (e) {
      e.preventDefault(); if (pop) { close(); return; }
      pop = h("div", { class: "infopop", role: "status" }, [title ? h("b", {}, [title]) : null, text]); document.body.appendChild(pop); b.setAttribute("aria-expanded", "true");
      var r = b.getBoundingClientRect(), p = pop.getBoundingClientRect(), below = r.bottom + 6 + p.height < root.innerHeight - 70;
      pop.style.left = Math.max(10, Math.min(document.documentElement.clientWidth - p.width - 10, r.left - 14)) + "px";
      pop.style.top = Math.max(10, below ? r.bottom + 6 : r.top - p.height - 6) + "px";
      document.addEventListener("pointerdown", out, true); document.addEventListener("keydown", esc, true); root.addEventListener("scroll", close, true);
    } }, [kid]);
    return b;
  }
  // Das Info-Symbol liegt nicht im Tab-Weg, damit Tab von Feld zu Feld springt; Vorleseprogramme bekommen den Text am Feld (describe)
  function info(text, label) { var b = tip("info", "i", "Erklärung" + (label ? " zu " + label : ""), text); b.tabIndex = -1; return b; }
  function describe(ctl, text) { var e = /^(INPUT|SELECT)$/.test(ctl.tagName) ? ctl : ctl.querySelector("input,select") || ctl; e.setAttribute("aria-description", text); return ctl; }
  /* Fachbegriffe im Text antippbar machen. list: [{w: [Schreibweisen], t: Titel, d: Erklärung}]; je Text nur beim ersten Vorkommen.
     Rückgabe: Kinder für h(). */
  function terms(text, list) {
    if (!list || !list.length || typeof text !== "string") return [].concat(text);
    var all = []; list.forEach(function (e) { e.w.forEach(function (w) { all.push({ w: w, e: e }); }); });
    all.sort(function (a, b) { return b.w.length - a.w.length; });
    var re = new RegExp("(^|[^\\wäöüß])(" + all.map(function (a) { return a.w; }).join("|") + ")(?![\\wäöüß])", "g"), out = [], pos = 0, seen = [], m;
    while ((m = re.exec(text))) {
      var e = all.find(function (a) { return a.w === m[2]; }).e, at = m.index + m[1].length;
      if (seen.indexOf(e) >= 0) continue;
      seen.push(e); out.push(text.slice(pos, at)); pos = at + m[2].length;
      out.push(tip("term", m[2], m[2] + ", Erklärung öffnen", e.d, e.t));
    }
    out.push(text.slice(pos));
    return out.filter(function (x) { return x !== ""; });
  }
  // Veränderung im Jahr in %, z. B. „+18 % im Jahr“. exact = eine Nachkommastelle, wenn es eine gibt
  function perYear(v, exact) { return signed(v, exact) + " im Jahr"; }
  function signed(v, exact) { var k = exact ? 10 : 1, r = Math.round(v * k) / k; return (r > 0 ? "+" : r < 0 ? "−" : "") + f().num(Math.abs(r), r % 1 ? 1 : 0) + "\u00a0%"; }
  // Auswahl der Kursmodelle, jedes mit der Rendite, die es bis zum 1.1. des Jahres end annimmt. I = Eingaben mit ownReturn und custom
  function modelField(end, I) {
    var any = false, c = I.custom || null, opts = BN.model.MODELS.map(function (m) {
      var own = m.id === "own", y = own && !c ? I.ownReturn : BN.model.perYear(end, { model: m.id, own: I.ownReturn, custom: c, fromToday: I.fromToday }); if (y != null && !own) any = true;
      return { v: m.id, l: m.label, s: y == null ? null : perYear(y, own) };
    });
    return { id: "model", label: "Kursmodell", type: "seg", options: opts,
      note: any ? "Prozent: So stark steigt oder fällt der Bitcoin-Kurs damit im Schnitt pro Jahr, von heute bis zum 1.1." + end + (c ? ", mit deinen eigenen Kursannahmen" : "") + ". Die Inflation ist nicht abgezogen" + (I.model === "own" ? "." : ", einzelne Jahre weichen stark ab.") : null };
  }
  function ownField() {
    return { id: "ownReturn", label: "Eigene Bitcoin-Rendite pro Jahr", type: "pct", dec: 1, min: -50, max: 100, show: function (I) { return I.model === "own"; },
      help: "Der Kurs steigt ab heute jedes Jahr um diesen Satz, ohne Zyklen und Abstürze. Gemeint ist die Rendite vor Abzug der Inflation. Mit einem Minus davor fällt der Kurs." };
  }
  // Schalter: Start beim heutigen Kurs statt auf der Modellkurve. Der Hinweis darunter sagt, was er für das gewählte Modell ändert
  function fromTodayField() {
    return { id: "fromToday", label: "Ab heutigem Kurs rechnen", type: "check", show: function (I) { return I.model !== "own"; }, off: function (I) { return BN.model.fromTodayLocked(I); }, note: fromTodayNote,
      help: "Der Plan startet beim heutigen Kurs, und der Kurs steigt oder fällt jedes Jahr so stark wie im gewählten Kursmodell. Ohne den Schalter wechselt der Plan auf die Kurse des Modells, auch wenn der heutige Kurs darüber oder darunter liegt." };
  }
  function fromTodayNote(I) {
    var m = BN.model;
    if (m.fromTodayLocked(I)) return "Beim unteren Band gerade gesperrt: Der heutige Kurs ist mit " + Math.round(m.D.spot.USD / m.fairUSD(m.todayDay()) * 100) + "\u00a0% vom Fair Value selbst sehr niedrig. Bis " +
      Math.round(m.lowLimit() * 100) + "\u00a0% rechnet der Plan hier immer vorsichtig mit den Kursen am unteren Band." + (I.fromToday ? " Du hast den Schalter eingeschaltet, er wirkt aber nur bei den anderen Kursmodellen." : "");
    if (!m.fromTodayOn(I)) return null;
    var d = Math.round((BN.model.todayGap({ model: I.model, custom: I.custom }) - 1) * 100), floor = I.model === "floor", name = floor ? "dem unteren Band" : "der Modellkurve";
    return (d ? "Der heutige Kurs liegt " + f().num(Math.abs(d), 0) + "\u00a0% " + (d > 0 ? "über " : "unter ") + name + ". Um so viel " + (d > 0 ? "höher" : "niedriger") + " sind damit alle künftigen Kurse." : "Der heutige Kurs liegt fast genau auf " + name + ".") +
      (floor && d >= 0 ? " Der Plan ist damit nicht mehr vorsichtig gerechnet." : "") + (I.model !== "cycle" && !m.fromTodayLocked({ model: "floor" }) ? " Median und Unteres Band steigen gleich stark und ergeben so denselben Plan." : "");
  }
  // Ein Formularfeld: Beschriftung, Eingabe, Zusatz. Kurze Hinweise stehen darunter, längere hinter dem Info-Symbol.
  function field(x, ctl, extra) {
    var long = x.help && x.help.length > 40, i = long ? info(x.help, x.label) : null, check = x.type === "check";
    if (long) describe(ctl, x.help);
    return h("div", { class: "fld" + (check || x.type === "seg" ? " wide" : "") }, [
      check ? null : h("div", { class: "lbl" }, [h("label", { for: "f-" + x.id }, [x.label]), i]),
      check && i ? h("div", { class: "lbl" }, [ctl, i]) : ctl,
      extra && x.note ? h("div", {}, [h("small", {}, [x.note]), " ", extra]) : extra || (x.help && !long ? h("small", {}, [x.help]) : null),   // das Raster hat nur eine Zeile unter der Eingabe
      x.note && !extra ? h("small", {}, [x.note]) : null
    ]);
  }
  function form(fields, I, onChange) {
    return h("div", { class: "groups" }, fields.map(function (g) {
      var items = g.items.filter(function (x) { return !x.show || x.show(I); });
      if (!items.length) return null;
      return h("details", { class: "grp", open: g.open !== false, "data-k": "grp:" + g.label }, [
        h("summary", {}, [h("b", {}, [g.label]), g.sub ? h("span", { class: "mut" }, [" " + g.sub(I)]) : null, g.pro ? null : null]),
        h("div", { class: "grid form" }, items.map(function (x) { return field(typeof x.note === "function" ? Object.assign({}, x, { note: x.note(I) }) : x, input(x, I, onChange, false), x.mine ? mineBtn(x, I, onChange) : x.extra ? x.extra(I, onChange) : null); }))
      ]);
    }));
  }

  // Kacheln je Reihe so, dass am Rechner keine einzelne Kachel übrig bleibt (6 → 3+3, 7 → 4+3)
  function kpis(list) {
    var n = list.length, cols = n <= 5 ? n : n % 3 === 0 ? 3 : 4;
    return h("div", { class: "kpis", style: "--cols:" + cols }, list.map(function (k) {
      return h("div", { class: "kpi" + (k.tone ? " t-" + k.tone : "") }, [h("span", { class: "kl" }, [].concat(k.label)), h("b", {}, [k.value]), k.sub ? h("small", {}, [k.sub]) : null]);
    }));
  }

  /* Liste mit Zeilen wie im Gesamtvermögen: Punkt, Name mit Kurzinfo, Wert rechts, Pfeil.
     x = {color, title, sub, value, note, tone, href | onclick | body: [Elemente zum Aufklappen], key} */
  function listRow(x) {
    var kids = [x.color ? h("span", { class: "lst-dot", style: "background:" + col(x.color) }) : null,
      h("span", { class: "lst-nm" }, [h("b", {}, [x.title]), x.sub ? h("small", {}, [x.sub]) : null]),
      x.value != null ? h("span", { class: "lst-v" + (x.tone ? " " + x.tone : "") }, [x.value, x.note ? h("small", {}, [x.note]) : null]) : null];
    if (x.body) return h("details", { class: "lst-row", "data-k": x.key }, [h("summary", {}, kids), h("div", { class: "lst-body" }, x.body)]);
    return h(x.href ? "a" : "button", { class: "lst-row lst-link", href: x.href, type: x.href ? null : "button", onclick: x.onclick }, kids);
  }
  // Eingeklappter Bereich in einer Liste, z. B. für verkaufte ETF. rows = fertige Zeilen
  function listArchive(key, title, sub, rows) {
    return h("details", { class: "lst-row lst-arc", "data-k": key }, [h("summary", {}, [h("span", { class: "lst-dot", style: "background:" + col("grey") }),
      h("span", { class: "lst-nm" }, [h("b", {}, [title]), h("small", {}, [sub])])])].concat(rows));
  }
  function listHead(title, total) { return h("div", { class: "lst-gh" }, [h("span", {}, [title]), h("span", {}, [total || ""])]); }

  /* Breite Tabellen passen sich an, statt seitlich zu scrollen: erst enger setzen und kürzere Spaltennamen nehmen, dann die unwichtigsten Spalten ausblenden.
     Was ausgeblendet ist, klappt ein Tippen auf die Zeile auf. Gilt für jede table.data in einem .scroll.
     data-keep = Nummern der Spalten, die zuerst stehen bleiben (die erste Spalte bleibt immer); ohne Angabe zählt die Reihenfolge.
     data-keep="all" = Vergleich nebeneinander: statt Spalten auszublenden, stehen die Werte untereinander (stack). */
  // Spaltenkopf: short = kürzerer Name, wenn es eng wird. Der Name bleibt immer in einer Zeile, nur auf Papier und als letzter Ausweg (brk) bricht er um, dann am Leerzeichen oder nach „/“
  function colHead(c) { return h("th", c.short ? { "data-long": c.label, "data-short": c.short } : {}, [c.label]); }
  function longName(th) { return th.getAttribute("data-long") || th.textContent; }
  function setHead(th, text) {
    th.textContent = "";
    text.split(/( |\/)/).forEach(function (s, i, a) {
      if (s === " ") th.appendChild(document.createTextNode(" "));
      else if (s && s !== "/") { th.appendChild(h("span", { class: "nw" }, [s + (a[i + 1] === "/" ? "/" : "")])); if (a[i + 1] === "/") th.appendChild(h("wbr")); }
    });
  }
  function shorten(t, on) {
    t.querySelectorAll("th").forEach(function (th) {
      if (th.querySelector("input")) return;
      var long = longName(th), s = th.getAttribute("data-short");
      setHead(th, on && s ? s : long); if (s) th.title = on ? long : "";
    });
  }
  function moveKids(from, to) { while (from.firstChild) to.appendChild(from.firstChild); }
  function unfit(t) {
    t.classList.remove("tight", "wrap", "brk", "fit", "stack"); shorten(t, false);
    t.style.tableLayout = ""; if (t.tHead) t.tHead.querySelectorAll("th").forEach(function (c) { c.style.width = ""; });
    t.querySelectorAll("tr.xrow").forEach(function (x) { closeRow(x.previousSibling); });
    t.querySelectorAll(".rowx").forEach(function (b) { b.remove(); });
    t.querySelectorAll("[hidden]").forEach(function (c) { c.hidden = false; });
    var hint = t.parentNode.previousSibling; if (hint && hint.className === "fit-hint mut sm") hint.remove();
  }
  function closeRow(tr) {
    var x = tr.nextSibling; if (!x || !x.classList.contains("xrow")) return;
    x.querySelectorAll("dd").forEach(function (d) { moveKids(d, d._cell); });
    x.remove(); tr.classList.remove("open"); tr.querySelector(".rowx").setAttribute("aria-expanded", "false");
  }
  function openRow(tr) {
    var heads = tr.closest("table").tHead.rows[0].cells, dl = h("dl"), shown = 0;
    Array.prototype.forEach.call(tr.cells, function (c, i) {
      if (!c.hidden) { shown++; return; }
      if (!c.childNodes.length) return;
      var d = h("dd", { class: c.className }); d._cell = c; moveKids(c, d);
      if (c._edit) d.addEventListener("click", function () { c._edit(d); });
      dl.appendChild(h("div", {}, [h("dt", {}, [longName(heads[i])]), d]));
    });
    tr.parentNode.insertBefore(h("tr", { class: "xrow" }, [h("td", { colspan: shown }, [dl])]), tr.nextSibling);
    tr.classList.add("open"); tr.querySelector(".rowx").setAttribute("aria-expanded", "true");
  }
  /* Gleichmäßige Spalten (data-even): Die erste Spalte ist so breit wie ihr Inhalt, die übrigen teilen sich den Platz gleich auf.
     Schmale wie Alter oder Lücke bekommen weniger. */
  function evenCols(t) {
    var W = t.parentNode.clientWidth, heads = t.tHead ? Array.prototype.filter.call(t.tHead.rows[0].cells, function (c) { return !c.hidden; }) : [];
    if (heads.length < 3 || t.classList.contains("stack") || t.classList.contains("brk")) return;
    var sum = function (l) { return l.reduce(function (a, b) { return a + b; }, 0); }, wrap = t.classList.contains("wrap");
    var least = function () { t.style.width = "1px"; var l = heads.map(function (c) { return c.getBoundingClientRect().width + 0.05; }); t.style.width = ""; return l; };
    t.classList.remove("wrap");
    var l = least(), first = l.shift();
    if (first + sum(l) > W && wrap) { t.classList.add("wrap"); first = W - sum(l); if (first < least()[0] - 1) return; }   // nur die erste Spalte darf umbrechen
    var R = W - first, mid = l.slice().sort(function (x, y) { return x - y; })[Math.floor(l.length / 2)];
    if (sum(l) > R + 1) return;
    // Breite x, bei der alles aufgeht; keine Spalte wird schmaler als ihr Inhalt
    var lo = 0, hi = W, k, at = function (x) { return l.map(function (v) { return Math.max(v, (v < 0.62 * mid ? 0.6 : 1) * x); }); };
    for (k = 0; k < 30; k++) { var x = (lo + hi) / 2; if (sum(at(x)) > R) hi = x; else lo = x; }
    var w = [first].concat(at(lo));
    heads.forEach(function (c, i) { c.style.width = w[i] + "px"; });
    t.style.tableLayout = "fixed";
  }
  function fitTable(t) { fitCols(t); if (t.hasAttribute("data-even") && t.parentNode.clientWidth) evenCols(t); }
  function fitCols(t) {
    var box = t.parentNode, open = Array.prototype.slice.call(t.querySelectorAll("tr.open"));
    unfit(t);
    var over = function () { return t.offsetWidth > box.clientWidth + 1; };
    if (!box.clientWidth || !over()) return;
    t.classList.add("tight");
    if (!over()) return;
    shorten(t, true);
    if (!over()) return;
    t.classList.add("wrap");
    if (!over()) return;
    var heads = t.tHead ? Array.prototype.slice.call(t.tHead.rows[0].cells) : [], rows = Array.prototype.slice.call(t.tBodies[0].rows);
    if (heads.length > 2 && t.getAttribute("data-keep") === "all") {
      rows.forEach(function (tr) { Array.prototype.forEach.call(tr.cells, function (c, i) { c.setAttribute("data-l", heads[i].textContent); if (heads[i].style.color) c.style.setProperty("--lc", heads[i].style.color); }); });
      t.classList.add("stack");
    } else if (heads.length > 2) {
      t.classList.add("fit");
      rows.forEach(function (tr) { tr.cells[0].insertBefore(h("button", { type: "button", class: "rowx", "aria-expanded": "false", "aria-label": "Weitere Werte" }), tr.cells[0].firstChild); });
      var keep = (t.getAttribute("data-keep") || "").split(",").filter(Boolean).map(Number), i;
      for (i = 1; i < heads.length; i++) if (keep.indexOf(i) < 0) keep.push(i);
      var w = heads.map(function (c) { return c.offsetWidth; }), sum = w.reduce(function (a, b) { return a + b; }, 0), off = [];
      while (keep.length > 1 && sum > box.clientWidth) { i = keep.pop(); sum -= w[i]; off.push(i); }
      var hide = function (i) { heads[i].hidden = true; rows.forEach(function (tr) { if (tr.cells[i]) tr.cells[i].hidden = true; }); };
      off.forEach(hide);
      while (keep.length > 1 && over()) { i = keep.pop(); off.push(i); hide(i); }
      // Bei vielen Spalten lieber eine weniger, als dass „2027 · spart“ jede Zeile doppelt so hoch macht
      if (keep.length > 5) { t.classList.remove("wrap"); while (keep.length > 5 && over()) { i = keep.pop(); off.push(i); hide(i); } if (over()) t.classList.add("wrap"); }
      if (off.length) {
        var names = off.sort(function (a, b) { return a - b; }).map(function (i) { return longName(heads[i]); }).filter(Boolean);
        box.parentNode.insertBefore(h("p", { class: "fit-hint mut sm" }, ["Tippe auf eine Zeile" + (names.length ? " für " + (names.length > 4 ? names.slice(0, 3).join(", ") + " und " + (names.length - 3) + " weitere Werte" : names.join(", ").replace(/, ([^,]*)$/, " und $1")) : ", um mehr zu sehen") + "."]), box);
        open.forEach(function (tr) { if (tr.isConnected) openRow(tr); });
      } else { unfit(t); t.classList.add("tight", "wrap"); shorten(t, true); }
    }
    if (over()) t.classList.add("brk");
  }
  // Neue Tabellen sofort anpassen statt erst beim nächsten Bild, sonst ändert sich die Höhe nach dem Neuzeichnen noch einmal
  function fitNew() {
    if (fitRO) document.querySelectorAll(".scroll>table.data:not([data-fit])").forEach(function (t) { fitTable(t); t.parentNode._w = t.parentNode.clientWidth; });
  }
  var fitted = [], fitRO = null;
  function watchTables() {
    if (typeof ResizeObserver === "undefined" || fitRO) return;
    fitRO = new ResizeObserver(function (es) {
      es.forEach(function (e) {
        var box = e.target, t = box.querySelector("table.data"); if (!t || !box.isConnected || box._w === box.clientWidth) return;
        box._w = box.clientWidth; fitTable(t);
      });
    });
    var scan = function () {
      document.querySelectorAll(".scroll>table.data:not([data-fit])").forEach(function (t) { t.setAttribute("data-fit", ""); fitted.push(t); fitRO.observe(t.parentNode); });
    };
    new MutationObserver(scan).observe(document.body, { childList: true, subtree: true });
    scan();
    var live = function () { return fitted = fitted.filter(function (t) { if (t.isConnected) return true; if (t.parentNode) fitRO.unobserve(t.parentNode); return false; }); };
    var all = function () { live().forEach(fitTable); };
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(all);
    // Gedruckt stehen alle Spalten da
    root.addEventListener("beforeprint", function () { live().forEach(function (t) { unfit(t); t.classList.add("tight"); shorten(t, true); }); });
    root.addEventListener("afterprint", all);
    root.addEventListener("hashchange", function () { setTimeout(live, 0); });
    document.addEventListener("click", function (e) {
      var tr = e.target.closest && e.target.closest("table.fit>tbody>tr:not(.xrow)"); if (!tr) return;
      if (!e.target.closest(".rowx") && (e.target.closest("a,button,input,select,label,.ed") || String(root.getSelection()))) return;
      if (tr.classList.contains("open")) closeRow(tr); else openRow(tr);
    });
  }

  // Tabelle mit Spaltenwahl (gemerkt), editierbaren Zellen. opts.keep = Spalten (id), die auf schmalen Bildschirmen zuerst stehen bleiben
  function table(key, cols, rows, opts) {
    opts = opts || {};
    var vis = BN.store.get("cols:" + key, null) || cols.filter(function (c) { return c.def !== false; }).map(function (c) { return c.id; });
    // Später hinzugekommene Spalten (added) auch bei schon gespeicherter Auswahl zeigen; abgewählt stehen sie dort mit einem Minus davor
    vis = vis.concat(cols.filter(function (c) { return c.added && vis.indexOf(c.id) < 0 && vis.indexOf("-" + c.id) < 0; }).map(function (c) { return c.id; }));
    var wrap = h("div", { class: "tblw" });
    function draw() {
      wrap.innerHTML = "";
      var menu = h("details", { class: "colmenu", "data-k": "cols:" + key }, [h("summary", {}, ["Spalten"]), h("div", {}, cols.map(function (c) {
        var cb = h("input", { type: "checkbox", checked: vis.indexOf(c.id) >= 0, onchange: function () {
          vis = cb.checked ? vis.concat(c.id) : vis.filter(function (x) { return x !== c.id; });
          vis = cols.map(function (x) { return x.id; }).filter(function (id) { return vis.indexOf(id) >= 0; });
          vis = vis.concat(cols.filter(function (c) { return c.added && vis.indexOf(c.id) < 0; }).map(function (c) { return "-" + c.id; }));
          BN.store.set("cols:" + key, vis); draw();
        } });
        return h("label", { class: "chk" }, [cb, " " + c.label]);
      }))]);
      var cs = cols.filter(function (c) { return vis.indexOf(c.id) >= 0; });
      // Selbst eingeblendete Spalten zählen am meisten
      var pos = function (id) { return cs.findIndex(function (c) { return c.id === id; }); };
      var keep = cs.filter(function (c) { return c.def === false; }).map(function (c) { return c.id; }).concat(opts.keep || []).map(pos).filter(function (i, k, a) { return i > 0 && a.indexOf(i) === k; });
      var t = h("table", { class: "data", "data-keep": keep.join(), "data-even": "" }, [
        h("thead", {}, [h("tr", {}, cs.map(colHead))]),
        h("tbody", {}, rows.map(function (r, i) {
          return h("tr", { class: opts.rowClass ? opts.rowClass(r) : "" }, cs.map(function (c) {
            var v, td = h("td", { class: c.cls ? c.cls(r) : "" }, [typeof (v = c.fmt(r, i)) === "string" ? v.replace(/ · /g, "\u00a0· ") : v]);   // bricht „2027 · spart“ um, bleibt der Punkt beim Jahr
            if (c.edit) {
              td.classList.add("ed"); td.title = "Klicken zum Ändern";
              td._edit = function (el) {   // el = die Zelle oder ihr Platz in der aufgeklappten Zeile
                if (el.querySelector("input")) return;
                var inp = h("input", { value: Math.round(c.editValue(r)), inputmode: "decimal" });
                el.innerHTML = ""; el.appendChild(inp); inp.focus(); inp.select();
                var done = function () { var n = parseNum(inp.value); c.edit(r, isFinite(n) ? n : null); };
                inp.addEventListener("blur", done); inp.addEventListener("keydown", function (e) { if (e.key === "Enter") inp.blur(); if (e.key === "Escape") { inp.value = ""; inp.blur(); } });
              };
              td.addEventListener("click", function () { td._edit(td); });
            }
            return td;
          }));
        }))
      ]);
      wrap.appendChild(h("div", { class: "tbltools" }, [menu, opts.note ? h("small", { class: "mut" }, [opts.note]) : null]));
      wrap.appendChild(h("div", { class: "scroll" }, [t]));
    }
    draw();
    return wrap;
  }

  // Diagramme (Chart.js)
  // CSS-Variable als echte Farbe auflösen (light-dark() wird erst am Element berechnet)
  var probe;
  function css(v) {
    if (!probe) { probe = document.createElement("span"); probe.style.display = "none"; document.body.appendChild(probe); }
    probe.style.color = "var(" + v + ")";
    return getComputedStyle(probe).color || "#888";
  }
  var charts = [];
  // Legende: Linien als gefüllter Punkt in Linienfarbe statt als blasser Ring
  function solidLabels(ch) {
    return root.Chart.defaults.plugins.legend.labels.generateLabels(ch).map(function (it) {
      var ds = ch.data.datasets[it.datasetIndex], line = (ds.type || ch.config.type) === "line";
      if (line && ds.borderColor && ds.borderColor !== "transparent" && ds.borderWidth !== 0 && ds.showLine !== false) { it.fillStyle = it.strokeStyle; it.lineWidth = 0; }
      return it;
    });
  }
  function chart(cfg, height) {
    var box = h("div", { class: "chartbox", style: "height:" + (height || 300) + "px" }), cv = h("canvas");
    box.appendChild(cv);
    if (!root.Chart) { box.appendChild(h("p", { class: "mut" }, ["Diagramm-Bibliothek nicht geladen."])); return box; }
    var ink = css("--mut"), grid = css("--line");
    cfg.options = cfg.options || {};
    var o = cfg.options; o.responsive = true; o.maintainAspectRatio = false; o.animation = false;
    o.interaction = o.interaction || { mode: "index", intersect: false };
    o.plugins = o.plugins || {};
    var lg = o.plugins.legend || {}, lab = Object.assign({ color: ink, boxWidth: 8, boxHeight: 8, padding: 12, usePointStyle: true }, lg.labels || {});
    if (cfg.type !== "doughnut" && !lab.generateLabels) lab.generateLabels = solidLabels;
    o.plugins.legend = Object.assign({}, lg, { labels: lab });
    o.plugins.tooltip = Object.assign({}, o.plugins.tooltip || {});
    o.scales = o.scales || {};
    var names = cfg.type === "bar" && !((cfg.data && cfg.data.labels) || []).every(function (l) { return /^[\d\/.]+$/.test(l); });   // Balken mit Namen brauchen jede Beschriftung
    if (!names && cfg.type !== "doughnut" && !Object.keys(o.scales).some(function (k) { return k.charAt(0) === "x"; })) o.scales.x = {};
    var flat = !names ? { maxRotation: 0, autoSkipPadding: 14 } : {};   // Jahre und Daten nicht schräg stellen, lieber weniger zeigen
    Object.keys(o.scales).forEach(function (k) { var s = o.scales[k]; s.ticks = Object.assign({ color: ink }, k.charAt(0) === "x" ? flat : {}, s.ticks || {}); s.grid = Object.assign({ color: grid }, s.grid || {}); });
    // geglättete Linien gehen nie über ihre Punkte hinaus, sonst entstünden Bögen, die es in den Zahlen nicht gibt
    (cfg.data && cfg.data.datasets || []).forEach(function (d) { if (d.tension) d.cubicInterpolationMode = "monotone"; });
    setTimeout(function () { if (cv.isConnected) charts.push(new root.Chart(cv, cfg)); }, 0);
    return box;
  }
  function clearCharts() { charts.forEach(function (c) { try { c.destroy(); } catch (e) { } }); charts = []; }
  var COLORS = { btc: "#f2a900", accent: "var(--acc)", debt: "#d6336c", good: "#2f9e44", warn: "#e8a317", bad: "#d6336c", blue: "#3b5bdb", grey: "#868e96", teal: "#0c8599", violet: "#7048e8" };
  function col(name) { var c = COLORS[name] || name; return c.indexOf("var(") === 0 ? css(c.slice(4, -1)) : c; }

  function modal(title, body, opts) {
    opts = opts || {};
    var close = function () { bg.remove(); document.removeEventListener("keydown", esc); opts.onClose && opts.onClose(); };
    var esc = function (e) { if (e.key === "Escape") close(); };
    var bg = h("div", { class: "modalbg", onclick: function (e) { if (e.target === bg) close(); } }, [
      h("div", { class: "modal" + (opts.wide ? " wide" : ""), role: "dialog", "aria-modal": "true", "aria-label": title }, [
        h("div", { class: "mhead" }, [h("h2", {}, [title]), h("div", { class: "mbtns" }, (opts.buttons || []).concat([h("button", { class: "btn ghost", onclick: close }, ["Schließen"])]))]),
        h("div", { class: "mbody" }, [body])
      ])
    ]);
    document.body.appendChild(bg); document.addEventListener("keydown", esc);
    return { close: close, el: bg };
  }
  function toast(msg) {
    var t = h("div", { class: "toast", role: "status" }, [msg]); document.body.appendChild(t);
    setTimeout(function () { t.classList.add("out"); }, 2200); setTimeout(function () { t.remove(); }, 2700);
  }
  function tabs(list, onPick, active) {
    return h("div", { class: "tabs", role: "tablist" }, list.map(function (t) {
      return h("button", { type: "button", role: "tab", class: t.id === active ? "on" : "", "aria-selected": t.id === active ? "true" : "false", onclick: function () { onPick(t.id); } }, [t.label]);
    }));
  }
  function copyText(text) {
    try { navigator.clipboard.writeText(text).then(function () { toast("Kopiert"); }, function () { toast("Kopieren nicht erlaubt"); }); } catch (e) { toast("Kopieren nicht erlaubt"); }
  }
  function download(name, text, type) {
    try { var a = h("a", { href: URL.createObjectURL(new Blob([text], { type: type || "application/json" })), download: name }); document.body.appendChild(a); a.click(); a.remove(); }
    catch (e) { toast("Download hier nicht möglich – nutze Kopieren."); }
  }

  /* Bereich im Diagramm aufziehen (Maus oder Finger, waagrecht). onRange(von, bis) in Werten der x-Achse.
     opts.label(von, bis) → Text, der schon beim Aufziehen erscheint; opts.off() → true schaltet das Aufziehen ab;
     opts.menu(wert, clientX, clientY) → Rechtsklick bzw. langes Drücken. Rückgabe: Chart.js-Plugin mit .justDragged(). */
  function dragZoom(onRange, opts) {
    opts = opts || {};
    var st = { a: null, b: null, t: 0 }, lp = null;
    return {
      id: "dragzoom",
      justDragged: function () { return Date.now() - st.t < 350; },
      afterInit: function (ch) {
        var cv = ch.canvas, xv = function (e) { var r = cv.getBoundingClientRect(); return e.clientX - r.left; };
        cv.style.touchAction = "pan-y";
        var clamp = function (x) { var a = ch.chartArea; return Math.max(a.left, Math.min(a.right, x)); };
        cv.addEventListener("pointerdown", function (e) {
          if (e.button !== 0 || (opts.off && opts.off())) return;
          var x = xv(e), a = ch.chartArea; if (x < a.left || x > a.right) return;
          st.a = st.b = x;
          if (opts.menu && e.pointerType !== "mouse") { var cx = e.clientX, cy = e.clientY; clearTimeout(lp); lp = setTimeout(function () { if (st.a != null && Math.abs(st.b - st.a) < 6) { st.a = st.b = null; ch.draw(); st.t = Date.now(); opts.menu(ch.scales.x.getValueForPixel(x), cx, cy); } }, 550); }
        });
        cv.addEventListener("pointermove", function (e) { if (st.a == null) return; st.b = clamp(xv(e)); if (Math.abs(st.b - st.a) > 6) clearTimeout(lp); ch.draw(); });
        var end = function () {
          clearTimeout(lp); if (st.a == null) return;
          var a = Math.min(st.a, st.b), b = Math.max(st.a, st.b); st.a = st.b = null; ch.draw();
          if (b - a < 8) return;
          st.t = Date.now(); var s = ch.scales.x; onRange(s.getValueForPixel(a), s.getValueForPixel(b));
        };
        cv.addEventListener("pointerup", end); cv.addEventListener("pointercancel", function () { clearTimeout(lp); st.a = st.b = null; ch.draw(); });
        cv.addEventListener("pointerleave", end);
        if (opts.menu) cv.addEventListener("contextmenu", function (e) {
          var x = xv(e), a = ch.chartArea; if (x < a.left || x > a.right) return;
          e.preventDefault(); clearTimeout(lp); st.a = st.b = null; opts.menu(ch.scales.x.getValueForPixel(x), e.clientX, e.clientY);
        });
      },
      afterDatasetsDraw: function (ch) {
        if (st.a == null || Math.abs(st.b - st.a) < 3) return;
        var c = ch.ctx, ca = ch.chartArea, x = Math.min(st.a, st.b), w = Math.abs(st.b - st.a), acc = css("--acc");
        c.save(); c.globalAlpha = 0.16; c.fillStyle = acc; c.fillRect(x, ca.top, w, ca.bottom - ca.top);
        c.globalAlpha = 0.8; c.strokeStyle = acc; c.lineWidth = 1; c.strokeRect(x + 0.5, ca.top + 0.5, w - 1, ca.bottom - ca.top - 1); c.globalAlpha = 1;
        if (opts.label) {
          var s = ch.scales.x, txt = opts.label(s.getValueForPixel(x), s.getValueForPixel(x + w));
          if (txt) { c.font = "600 12px Inter, system-ui, sans-serif"; var tw = c.measureText(txt).width + 14, tx = Math.min(ca.right - tw, Math.max(ca.left, x + w / 2 - tw / 2));
            c.fillStyle = css("--card"); c.fillRect(tx, ca.top + 4, tw, 22); c.strokeStyle = acc; c.strokeRect(tx + 0.5, ca.top + 4.5, tw - 1, 21);
            c.fillStyle = css("--ink"); c.textBaseline = "middle"; c.textAlign = "left"; c.fillText(txt, tx + 7, ca.top + 15); }
        }
        c.restore();
      }
    };
  }
  /* Kleines Menü an einer Bildschirmposition: items [{label, run}] */
  function popMenu(items, x, y) {
    var old = document.querySelector(".popmenu"); if (old) old.remove();
    var m = h("div", { class: "popmenu", role: "menu" }, items.filter(Boolean).map(function (it) {
      return h("button", { type: "button", role: "menuitem", onclick: function () { close(); it.run(); } }, [it.label]); }));
    var close = function () { m.remove(); document.removeEventListener("pointerdown", out, true); document.removeEventListener("keydown", esc); window.removeEventListener("scroll", close, true); };
    var out = function (e) { if (!m.contains(e.target)) close(); }, esc = function (e) { if (e.key === "Escape") close(); };
    document.body.appendChild(m);
    var r = m.getBoundingClientRect();
    m.style.left = Math.max(6, Math.min(window.innerWidth - r.width - 6, x)) + "px"; m.style.top = Math.max(6, Math.min(window.innerHeight - r.height - 6, y)) + "px";
    setTimeout(function () { document.addEventListener("pointerdown", out, true); document.addEventListener("keydown", esc); window.addEventListener("scroll", close, true); var b = m.querySelector("button"); if (b) b.focus(); }, 0);
    return close;
  }
  /* HTML-Tooltip für Chart.js: render(tooltip) → Element oder null (dann Standardtext aus title/body) */
  function htmlTip(render) {
    return function (ctx) {
      var ch = ctx.chart, tt = ctx.tooltip, box = ch.canvas.parentNode, tip = box.querySelector(".htip");
      if (!tip) { tip = h("div", { class: "htip", role: "tooltip" }); box.appendChild(tip); }
      if (!tt.opacity) { tip.style.opacity = 0; return; }
      tip.innerHTML = "";
      var el = render(tt);
      if (!el) el = h("div", {}, [h("b", {}, [(tt.title || []).join(" ")]), h("div", {}, (tt.body || []).map(function (b) { return h("div", {}, [b.lines.join(" ")]); }))]);
      tip.appendChild(el); tip.style.opacity = 1;
      var bw = box.clientWidth, tw = tip.offsetWidth, x = tt.caretX + 14; if (x + tw > bw) x = Math.max(0, tt.caretX - tw - 14);
      tip.style.left = x + "px"; tip.style.top = Math.max(0, Math.min(box.clientHeight - tip.offsetHeight, tt.caretY - tip.offsetHeight / 2)) + "px";
    };
  }
  BN.ui = { perYear: perYear, signed: signed, modelField: modelField, ownField: ownField, fromTodayField: fromTodayField, info: info, terms: terms, field: field, deferChange: deferChange, keep: keep, myBtc: myBtc, btcByOwner: btcByOwner, mineBtn: mineBtn, dragZoom: dragZoom, popMenu: popMenu, htmlTip: htmlTip, h: h, input: input, sentence: sentence, form: form, kpis: kpis, listRow: listRow, listHead: listHead, listArchive: listArchive, table: table, colHead: colHead, watchTables: watchTables, chart: chart, clearCharts: clearCharts, col: col, css: css, modal: modal, toast: toast, tabs: tabs, copyText: copyText, download: download, parseNum: parseNum };
})(typeof window !== "undefined" ? window : globalThis);
