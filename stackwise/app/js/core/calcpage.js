/* Generische Rechner-Seite + Pro-Funktionen (Pläne, Vergleich, Stress-Test, Monte Carlo, Lebensereignisse, Bericht, eigene Kursannahmen).
   Ein Rechner wird nur per Konfiguration beschrieben, siehe README-Abschnitt in SPEC.md und js/pages/bbd.js als Referenz. */
(function (root) {
  var BN = root.BN = root.BN || {};
  var h = function () { return BN.ui.h.apply(null, arguments); };
  var F = function () { return BN.fmt; };

  function todayOn(I) { return BN.model.fromTodayOn(I); }   // „Ab heutigem Kurs rechnen“ ist an und wirkt

  // Gemeinsame Felder: Kursmodell + eigene Kursannahmen
  BN.modelFields = function () {
    return {
      label: "Kursmodell", sub: function (I) { return BN.model.label(I.model, I.ownReturn) + (todayOn(I) ? " · ab heutigem Kurs" : "") + (I.custom ? " · eigene Annahmen" : ""); },
      items: [{ id: "model", label: "Kursmodell", type: "seg", options: BN.model.MODELS.map(function (m) { return { v: m.id, l: m.label }; }) },
        BN.ui.ownField(), BN.ui.fromTodayField(),
        { id: "plFloor", label: "Unteres Band: Faktor × Fair Value", type: "num", dec: 2, min: 0.05, max: 1, suffix: "×",
          help: "Gilt für alle Rechner und Diagramme. Original 0,35; Standard hier 0,30, weil der Kurs im Dezember 2026 unter 0,35 gefallen ist." }]
    };
  };

  /* Rendite je Tabellenzeile in %, null ohne Vergleichswert.
     btc: Veränderung des Bitcoin-Kurses zum Vorjahr laut Kursmodell. yearEnd: Vergangene Jahre stehen zum Kurs am Jahresende
     (Sparplan-Rechner), dann zählt dort das Jahr selbst.
     wealth: Rendite des ganzen Vermögens. parts(Zeile) → [[Betrag, Rendite in % oder null für Bitcoin], …], Schulden mit negativem Betrag.
     Gerechnet wird mit dem Bestand der Vorjahreszeile, so zählen Einzahlungen und Entnahmen nicht als Gewinn oder Verlust.
     Für die erste Zeile gilt der Bestand zu Planbeginn: start(Bitcoin-Kurs davor) → wie parts */
  BN.rowReturn = {
    btc: function (I, x, yearEnd) {
      var m = BN.model, y = x.year;
      if (yearEnd && y < m.currentYear()) return (m.histUSD(m.jan1(y + 1)) / m.histUSD(m.jan1(y)) - 1) * 100;
      return m.yearChange(y, { model: I.model, own: I.ownReturn, fromToday: I.fromToday, custom: I.custom, crashes: I.crashes });
    },
    wealth: function (I, rows, x, parts, yearEnd, start) {
      var m = BN.model, prev = rows[rows.indexOf(x) - 1], rb = this.btc(I, x, yearEnd), sum = 0, gain = 0, y = x.year, before;
      if (rb == null || !prev && !start) return null;
      if (!prev) before = m.fx(I.cur) * (yearEnd && y <= m.currentYear() ? m.histUSD(m.jan1(y)) : m.priceUSD(y - 1, { model: I.model, own: I.ownReturn, fromToday: I.fromToday, custom: I.custom, crashes: I.crashes }));
      (prev ? parts(prev) : start(before)).forEach(function (p) { sum += p[0]; gain += p[0] * (p[1] == null ? rb : p[1]); });
      return sum > 0.5 ? gain / sum : null;
    }
  };
  function pctText(v) { return v == null || !isFinite(v) ? "–" : BN.ui.signed(v); }
  // Spalten dazu. added: erscheint auch bei allen, die ihre Spalten schon ausgewählt haben
  BN.returnColumn = function (I, yearEnd) {
    return { id: "btcReturn", label: "BTC-Rendite", added: true, fmt: function (x) { return pctText(BN.rowReturn.btc(I, x, yearEnd)); } };
  };
  BN.wealthColumn = function (I, rows, parts, start, yearEnd) {
    return { id: "wealthReturn", label: "Vermögensrendite", short: "Verm.-Rendite", added: true, note: "Vermögensrendite: " + (parts.note || "Bitcoin und ETF zusammen") + ". Einzahlungen, Entnahmen und Steuern zählen nicht mit.",
      fmt: function (x) { return pctText(BN.rowReturn.wealth(I, rows, x, parts, yearEnd, start)); } };
  };
  // Erklärung über der Tabelle, für die Jahre, die darin vorkommen
  BN.returnNote = function (rows, I) {
    var m = BN.model, cy = m.currentYear(), w = m.startWeight(cy + 1), has = function (y) { return rows.some(function (x) { return x.year === y; }); };
    return "BTC-Rendite: So stark ändert sich der Bitcoin-Kurs zum Vorjahr, ohne Abzug der Inflation." + (has(cy) ? " Für " + cy + " zählt der echte Kurs seit dem 1. Januar." : "") +
      (has(cy + 1) ? " Für " + (cy + 1) + " steht da, was das Kursmodell für das Jahr vorsieht" + (w < 0.9 && (I.model === "cycle" || I.model === "median") && !todayOn(I) ? ". Der Plan rechnet da noch " + (w > 0.1 ? "zum Teil " : "") + "mit dem heutigen Kurs und wechselt " + (cy + 2) + " auf die Modellkurve, dieser Sprung steckt in der Rendite für " + (cy + 2) + "." :
        ", nicht der Abstand zum heutigen Kurs.") : "");
  };

  // Feld für Kredite aus dem Gesamtvermögen; angezeigt wird es im Kreditblock (box), hier steht es für Bericht und Vergleich
  BN.loanFields = function (word) {
    return { label: "Kredite", items: [{ id: "loanMode", label: "Kredite ab dem " + word, type: "seg", box: true, show: function (I) { return !!(I.loans && I.loans.length); },
      options: [{ v: "run", l: "Rate weiterzahlen" }, { v: "payoff", l: "Zum " + word + " ablösen" }, { v: "off", l: "Nicht mitrechnen" }] }] };
  };

  /* Krankenversicherung zwischen Ruhestand und Rente, je Person (core/rente.js). Der Vorschlag ist nur der Mindestbeitrag
     für freiwillig gesetzlich Versicherte, gerechnet wird mit der Eingabe. */
  BN.kvFields = function (word) {
    var G = BN.rente.GKV, eur = function (v) { return F().num(v, 0) + "\u00a0€"; }, hint = "Kommt zum Bedarf dazu. Steckt der Beitrag schon in deinem Bedarf, zieh ihn dort ab, sonst zählt er doppelt.";
    var help = "Kranken- und Pflegeversicherung, die du ab dem " + word + " bis zu deinem Rentenalter selbst zahlst, in heutiger Kaufkraft. Freiwillig gesetzlich Versicherte zahlen " + G.year + " mindestens rund " + eur(G.of(G.min)) + " und höchstens rund " + eur(G.of(G.max)) + " im Monat (ohne Kinder " + eur(G.of(G.min, true)) + " bis " + eur(G.of(G.max, true)) + ", durchschnittlicher Zusatzbeitrag). Dazwischen sind es rund " + F().num(G.rate, 1) + "\u00a0% der Einkünfte. Zinsen, Dividenden, Gewinne aus ETF-Verkäufen und Mieteinnahmen zählen mit. Bist du privat versichert, trag deinen eigenen Beitrag ein.";
    var help2 = "Wer selbst höchstens " + eur(G.family) + " Einkünfte im Monat hat (" + G.year + "), kann beim gesetzlich versicherten Ehepartner mitversichert sein. Dann bleibt das Feld auf 0. Ab 2028 kostet das meist einen Zuschlag.";
    var item = function (id, label, age, help, show) {
      return { id: id, label: label, type: "money", min: 0, show: show, help: help, note: function (I) { return +I[id] > 0 ? "Läuft bis zur Rente ab " + (BN.rente.startText(I, id === "kv2") || I[age]) + ". " + hint : "0 heißt: Der Beitrag steckt schon im Bedarf oder fehlt im Plan."; },
        extra: function (I, set) {
          var x = Math.round(G.of(G.min) * BN.model.fx(BN.state.cur) / BN.model.fx("EUR")); if (+I[id] > 0 || !BN.shared.isDE(I)) return null;
          return h("button", { type: "button", class: "mine", onclick: function () { set(id, x); } }, ["Mindestbeitrag " + G.year + " einsetzen: " + F().money(x)]);
        } };
    };
    return { label: "Krankenversicherung bis zur Rente", inSimple: true, open: false, sub: function (I) { var v = (+I.kv1 || 0) + (I.partner ? +I.kv2 || 0 : 0); return v > 0 ? F().money(v) + " im Monat" : "nicht extra eingerechnet"; }, items: [
      item("kv1", "Dein Beitrag pro Monat", "pensionAge1", help), item("kv2", "Beitrag Partner pro Monat", "pensionAge2", help2, function (I) { return !!I.partner; })] };
  };
  // Gesetzliche Renten: gemeint ist die Hochrechnung bis zum Rentenalter
  BN.PENSION_HELP = "In heutiger Kaufkraft. Nimm aus der Renteninformation den Betrag, den du bekommst, wenn du bis zum Rentenalter weiter einzahlst wie bisher, ohne angenommene Rentenerhöhungen. Er ist brutto: Für pflichtversicherte Rentner gehen rund 12 bis 13\u00a0% für Kranken- und Pflegeversicherung ab, dazu je nach Einkommen Steuer. Das trägst du bei „Abzug auf Renten“ ein. Hörst du früher auf, kürzt der Plan die Rente, solange „Renten bei frühem Ruhestand kürzen“ an ist.";
  // Felder zur Kürzung; two: Person 2
  BN.pensionHave = function (two) {
    var id = two ? "pensionHave2" : "pensionHave1", full = two ? "pension2" : "pension1";
    return { id: id, label: two ? "Rente Partner, heute schon erreicht" : "Deine Rente, heute schon erreicht", type: "money", min: 0, show: function (I) { return !!I.pensionCut && +I[full] > 0 && (!two || !!I.partner); },
      note: function (I) { return +I[id] > +I[full] ? "Mehr als die ganze Rente, es zählt der kleinere Betrag." : +I[id] > 0 ? null : "0 = nicht eingetragen. Geschätzt sind rund " + F().money(Math.round(BN.rente.have(I, two) / 10) * 10) + ", bei gleichmäßigen Beiträgen ab " + BN.rente.CAREER + "."; },
      help: "Die Rente ohne weitere Beiträge. In der Renteninformation steht sie als bisher erreichte Rentenanwartschaft. Trag sie genauso brutto oder netto ein wie die Rente selbst. Zahlt jemand schon heute nicht mehr ein, sind beide Beträge gleich." };
  };
  var MONTHS = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
  BN.birthMonths = function () { return [{ v: "", l: "nicht eingetragen" }].concat(MONTHS.map(function (m, i) { return { v: String(i + 1), l: m }; })); };
  // Rentenbeginn: aus Alter und Geburtsmonat berechnet oder, sobald er feststeht, der Monat aus dem Bescheid. two: Person 2
  BN.pensionStart = function (two) {
    var id = two ? "pensionStart2" : "pensionStart1";
    var R = BN.rente, month = two ? "partnerBirthMonth" : "birthMonth", first = two ? "partnerBirthFirst" : "birthFirst", on = function (I) { return !two || !!I.partner; };
    var ageTxt = function (n) { var m = n % 12; return Math.floor(n / 12) + " Jahren" + (m ? " und " + m + (m === 1 ? " Monat" : " Monaten") : ""); };
    return [
      { id: two ? "pensionAge2" : "pensionAge1", suffix: "", label: two ? "Rente Partner ab Alter" : "Rente ab Alter", type: "num", min: 50, max: 80, show: function (I) { return on(I) && !BN.rente.fixed(I, two); },
        note: function (I) { var n = R.ageMonths(I, two); return n % 12 ? "Gesetzlich sind es für diesen Jahrgang " + ageTxt(n) + ". Damit wird gerechnet, sobald der Geburtsmonat eingetragen ist." : null; },
        help: "67 ist die gesetzliche Regelaltersgrenze ab Jahrgang 1964. Für ältere Jahrgänge liegt sie etwas niedriger, das rechnet der Plan bei 67 von selbst ein. Eine höhere Grenze ab Jahrgang 1968 ist geplant, aber noch nicht beschlossen (Stand Dezember 2026)." },
      { id: month, label: two ? "Geburtsmonat Partner" : "Dein Geburtsmonat", type: "select", options: BN.birthMonths(), show: on,
        note: function (I) {
          var b = R.byBirth(I, two); if (R.fixed(I, two)) return b == null ? "Es zählt der Rentenbeginn laut Bescheid." : "Berechnet wäre " + R.text(b) + ". Es zählt der Rentenbeginn laut Bescheid.";
          return b != null ? "Die Rente beginnt " + R.text(b) + ", mit " + ageTxt(R.ageMonths(I, two)) + "." : "Je nach Geburtsmonat beginnt die Rente zwischen " + R.text(R.due(I, two, 1, true)) + " und " + R.text(R.due(I, two, 12, false)) + ".";
        },
        help: "Daraus und aus dem Geburtsjahr berechnet der Plan den ersten Monat mit Rente. Das ist der Monat, nachdem das Rentenalter erreicht ist." },
      { id: first, label: "Am 1. des Monats geboren", type: "check", show: function (I) { return on(I) && !!I[month] && !R.fixed(I, two); }, help: "Dann beginnt die Rente einen Monat früher, weil das Lebensjahr rechtlich schon am Tag vor dem Geburtstag vollendet ist." },
      { id: id, label: two ? "Rentenbeginn Partner laut Bescheid" : "Rentenbeginn laut Bescheid", type: "month", show: on,
        note: function (I) { return R.fixed(I, two) ? "Genau ab diesem Monat. Leer lassen, dann rechnet der Plan den Beginn aus." : "Leer: Die Rente zählt ab " + (R.startText(I, two) || "Januar " + R.start(I, two)) + "."; },
        help: "Nur nötig, wenn die Rente in einem anderen Monat beginnt als berechnet. Der Monat steht in der Renteninformation. Im ersten Jahr zählen dann nur die Monate ab dem Beginn, bis dahin läuft die Krankenversicherung weiter." }];
  };
  // Für den Satz oben: „Ab [67]“ oder „Ab 01/2053“
  BN.pensionFrom = function (I, two) { return BN.rente.fixed(I, two) && BN.rente.startText(I, two) || { f: two ? "pensionAge2" : "pensionAge1" }; };
  // Steigerung der Renten: mit der Inflation oder um einen eigenen Satz
  BN.pensionIndex = function () {
    var any = function (I) { return +I.pension1 > 0 || !!I.partner && +I.pension2 > 0; };
    return [
      { id: "pensionIndex", label: "Renten steigen mit der Inflation", type: "check", show: any },
      { id: "pensionRise", label: "Renten steigen pro Jahr um", type: "pct", dec: 1, min: 0, max: 10, show: function (I) { return any(I) && !I.pensionIndex; },
        note: function (I) { return +I.pensionRise > 0 ? "Gilt ab heute, auch vor dem Rentenbeginn." : "0 % heißt: Die Renten bleiben immer gleich hoch, wie heute eingetragen."; },
        help: "Die Renteninformation nennt Beispiele mit 1 % und 2 % im Jahr. Liegt der Satz unter der Inflation, verliert die Rente Jahr für Jahr an Kaufkraft." }];
  };
  BN.pensionCut = function () {
    return { id: "pensionCut", label: "Renten bei frühem Ruhestand kürzen", type: "check", show: function (I) { return +I.pension1 > 0 || !!I.partner && +I.pension2 > 0; },
      help: "Ab dem Ruhestand zahlst du keine Beiträge mehr, deshalb fällt die Rente kleiner aus als hochgerechnet. Der Plan nimmt, was heute schon erreicht ist, und dazu den Teil, der bis zum Ruhestand noch dazukommt. Mit Partner hören beide gleichzeitig auf. Schalte es aus, wenn deine Beträge das schon berücksichtigen." };
  };
  // Satz beim Ergebnis; X = erstes Jahr im Ruhestand
  BN.pensionCutText = function (I, X) {
    var one = function (two) { var a = BN.rente.pension(I, X, two), b = +(two ? I.pension2 : I.pension1) || 0; return b - a >= 0.5 ? F().money(Math.round(a / 10) * 10) + " statt " + F().money(b) + (I.partner ? two ? " für deinen Partner" : " für dich" : "") : null; };
    var a = [one(false), I.partner ? one(true) : null].filter(Boolean); if (!a.length) return "";
    return " Weil " + (I.partner ? "ihr" : "du") + " ab " + X + " keine Rentenbeiträge mehr " + (I.partner ? "zahlt" : "zahlst") + ", rechnet der Plan mit geschätzt rund " + a.join(" und ") + " im Monat" + (+I.taxIncome > 0 ? ", vor dem Abzug von " + F().num(+I.taxIncome, 1) + "\u00a0%" : "") + ".";
  };

  BN.calcPage = function (cfg) {
    BN.page(cfg.id, {
      title: cfg.title, group: cfg.group || "Rechner", pro: cfg.pro, nav: cfg.nav,
      render: function (el) { render(el, cfg); }
    });
  };

  /* Gemeinsame Annahmen: Kursmodell, Inflation, ETF-Rendite, Steuern, Geburtsjahr, Planungsalter und Bedarf gelten (wenn eingeschaltet) in allen Rechnern.
     Ändert man sie in einem Rechner oder unter „Meine Daten“, übernehmen die anderen sie beim nächsten Öffnen. Ein geöffneter Plan behält alle seine
     Werte, jede Abweichung steht beim Ergebnis und unter „Meine Daten“ (differs, others).
     Gespeichert wird { on, v: festgelegte Werte, own: Rechner mit eigener Inflation aus 1.42, ownV: ebenso Angaben im Altersvorsorge-Vergleich,
     all, rente: einmal abgeglichen (settle), open: Angaben, bei denen die Rechner dabei verschiedene Werte hatten }. */
  var SHARED = {
    model: { label: "Kursmodell", ids: { dca: "model", fire: "model", bbd: "model", entnahme: "model", haushalt: "model" } },
    ownReturn: { label: "Eigene Rendite", ids: { dca: "ownReturn", fire: "ownReturn", bbd: "ownReturn", entnahme: "ownReturn", haushalt: "ownReturn" } },
    fromToday: { label: "„Ab heutigem Kurs rechnen“", ids: { dca: "fromToday", fire: "fromToday", bbd: "fromToday", entnahme: "fromToday", haushalt: "fromToday" } },
    custom: { label: "Eigene Kursannahmen", ids: { dca: "custom", fire: "custom", bbd: "custom", entnahme: "custom", haushalt: "custom" } },
    inflation: { label: "Inflation", ids: { fire: "inflation", bbd: "inflation", entnahme: "inflation", haushalt: "inflation" } },
    taxCountry: { label: "Steuer-Land", ids: { fire: "tax", entnahme: "country" } },
    taxRate: { label: "Steuersatz Bitcoin", ids: { fire: "taxRate", entnahme: "taxRate" } },
    hold: { label: "Haltefrist Bitcoin", ids: { dca: "hold", fire: "hold", entnahme: "hold", haushalt: "hold" } },
    etfReturn: { label: "ETF-Rendite", ids: { dca: "etfReturn", fire: "etfReturn", haushalt: "etfReturn" } },
    etfTax: { label: "ETF-Steuer", ids: { dca: "taxEtf", fire: "taxEtf", haushalt: "taxEtf" } },
    birthYear: { label: "Geburtsjahr", ids: { fire: "birthYear", haushalt: "birthYear" } },
    planAge: { label: "Planungsalter", ids: { fire: "endAge", haushalt: "planAge" } },
    need: { label: "Bedarf im Monat", ids: { fire: "needMonthly", haushalt: "need", entnahme: "need" }, times: { entnahme: 12 } },   // im Entnahmeplan pro Jahr
    pension1: { label: "Deine Rente im Monat", ids: { fire: "pension1", haushalt: "pension1" } },
    pensionAge1: { label: "Deine Rente ab Alter", ids: { fire: "pensionAge1", haushalt: "pensionAge1" } },
    birthMonth: { label: "Dein Geburtsmonat", ids: { fire: "birthMonth", haushalt: "birthMonth" } },
    birthFirst: { label: "Du bist am 1. des Monats geboren", ids: { fire: "birthFirst", haushalt: "birthFirst" } },
    pensionStart1: { label: "Dein Rentenbeginn laut Bescheid", ids: { fire: "pensionStart1", haushalt: "pensionStart1" } },
    kv1: { label: "Deine Krankenversicherung bis zur Rente", ids: { fire: "kv1", haushalt: "kv1" } },
    partner: { label: "Mit Partner planen", ids: { fire: "partner", haushalt: "partner" } },
    partnerBirthYear: { label: "Geburtsjahr Partner", ids: { fire: "partnerBirthYear", haushalt: "partnerBirthYear" } },
    pension2: { label: "Rente Partner im Monat", ids: { fire: "pension2", haushalt: "pension2" } },
    pensionAge2: { label: "Rente Partner ab Alter", ids: { fire: "pensionAge2", haushalt: "pensionAge2" } },
    partnerBirthMonth: { label: "Geburtsmonat Partner", ids: { fire: "partnerBirthMonth", haushalt: "partnerBirthMonth" } },
    partnerBirthFirst: { label: "Partner ist am 1. des Monats geboren", ids: { fire: "partnerBirthFirst", haushalt: "partnerBirthFirst" } },
    pensionStart2: { label: "Rentenbeginn Partner laut Bescheid", ids: { fire: "pensionStart2", haushalt: "pensionStart2" } },
    kv2: { label: "Krankenversicherung Partner bis zur Rente", ids: { fire: "kv2", haushalt: "kv2" } },
    pensionHave1: { label: "Deine Rente, heute schon erreicht", ids: { fire: "pensionHave1", haushalt: "pensionHave1" } },
    pensionHave2: { label: "Rente Partner, heute schon erreicht", ids: { fire: "pensionHave2", haushalt: "pensionHave2" } },
    pensionCut: { label: "Renten bei frühem Ruhestand kürzen", ids: { fire: "pensionCut", haushalt: "pensionCut" } },
    taxIncome: { label: "Abzug auf Renten", ids: { fire: "taxIncome", haushalt: "taxIncome" } },
    pensionIndex: { label: "Renten steigen mit der Inflation", ids: { fire: "pensionIndex", haushalt: "pensionIndex" } },
    pensionRise: { label: "Renten steigen pro Jahr um", ids: { fire: "pensionRise", haushalt: "pensionRise" } }
  };
  // Seit 1.45 gemeinsam. Bis dahin kannte sie nur der Haushaltsplan, von dort kommen sie beim ersten Mal (settle)
  var RENTE = ["pension1", "pensionAge1", "kv1", "partner", "partnerBirthYear", "pension2", "pensionAge2", "kv2", "taxIncome", "pensionIndex", "pensionHave1", "pensionHave2", "pensionCut", "pensionRise", "pensionStart1", "pensionStart2", "birthMonth", "birthFirst", "partnerBirthMonth", "partnerBirthFirst"];
  var OF_PARTNER = ["partnerBirthYear", "partnerBirthMonth", "partnerBirthFirst", "pension2", "pensionAge2", "pensionStart2", "kv2", "pensionHave2"];
  // Angaben, die nur zusammen einen Sinn ergeben, auch zusammen übernehmen
  function together(keys) {
    var out = keys.slice(), add = function (k) { if (out.indexOf(k) < 0) out.push(k); };
    if (out.indexOf("partner") >= 0) OF_PARTNER.forEach(add);
    if (["pension1", "pension2", "kv1", "kv2"].some(function (k) { return out.indexOf(k) >= 0; })) ["pensionAge1", "pensionAge2", "taxIncome", "pensionIndex", "pensionCut"].forEach(add);
    if (out.indexOf("pensionAge1") >= 0) ["pensionStart1", "birthMonth", "birthFirst"].forEach(add);
    if (out.indexOf("pensionAge2") >= 0) ["pensionStart2", "partnerBirthMonth", "partnerBirthFirst"].forEach(add);
    if (out.indexOf("pensionIndex") >= 0) add("pensionRise");
    if (out.indexOf("pensionCut") >= 0) ["pensionHave1", "pensionHave2"].forEach(add);
    return out;
  }
  // Dieselben Angaben im Altersvorsorge-Vergleich ("vergleich:in"); Inflation und ETF-Rendite regelt die Seite selbst
  var VFIELD = { model: "model", ownReturn: "ownReturn", fromToday: "fromToday", taxCountry: "country" };
  // Standard, solange nichts festgelegt ist. Persönliches (PERSONAL) hat keinen, bis dahin gelten die Beispielwerte der Rechner
  var STD = { model: "cycle", ownReturn: 8, fromToday: false, custom: null, taxCountry: "DE", hold: true, etfReturn: 5, pensionCut: true, pensionRise: 0, pensionStart1: null, pensionStart2: null, birthMonth: "", birthFirst: false, partnerBirthMonth: "", partnerBirthFirst: false }, PERSONAL = ["birthYear", "planAge", "need"].concat(RENTE);
  function taxOf(c) { var T = BN.calc && BN.calc.fire && BN.calc.fire.TAX; return T && T[c] ? T[c].rate : 26; }
  var busy = false;   // während des Abgleichs
  function yes(x) { return x ? "ja" : "nein"; }
  function given(x) { return +x > 0 ? money(x) : "geschätzt"; }
  function money(x) { return F().money(+x || 0); }
  function birthTxt(x) { return MONTHS[+x - 1] || "nicht eingetragen"; }
  function monthTxt(x) { return x ? x.slice(5) + "/" + x.slice(0, 4) : "berechnet"; }
  var SHOW = {
    model: function (x) { return BN.model.label(x); },
    fromToday: function (x) { return x ? "an" : "aus"; }, hold: function (x) { return x === false ? "entfällt" : "gilt"; },
    custom: function (x) { return x ? "an (Faktor " + F().num(x.factor || 1, 2) + ")" : "aus"; },
    taxCountry: function (x) { var t = BN.calc.fire.TAX[x]; return t ? t.label : x; },
    etfTax: function (x) { return F().num(+x, dec(x, 2)) + "\u00a0%"; }, birthYear: String, planAge: String, need: function (x) { return F().money(x); },
    pensionStart1: monthTxt, pensionStart2: monthTxt, birthMonth: birthTxt, partnerBirthMonth: birthTxt, birthFirst: yes, partnerBirthFirst: yes,
    partner: yes, pensionIndex: yes, pensionCut: yes, pensionHave1: given, pensionHave2: given, partnerBirthYear: String, pensionAge1: String, pensionAge2: String, pension1: money, pension2: money, kv1: money, kv2: money
  };
  function copy(x) { return x && typeof x === "object" ? JSON.parse(JSON.stringify(x)) : x; }
  // Zählt die Angabe bei diesen Eingaben? Ein Bedarf in Kaufkraft eines späteren Jahres ist ein anderer Betrag
  function early(I) {   // Ruhestand vor dem Rentenbeginn?
    var X = function (two) {
      if (BN.rente.startText(I, two)) return 12 * (BN.model.currentYear() + (I.retireAge - I.age)) < BN.rente.begin(I, two);
      return two ? +(I.partnerAge == null ? I.age : I.partnerAge) + (I.retireAge - I.age) < I.pensionAge2 : I.retireAge < I.pensionAge1;
    };
    return +I.pension1 > 0 && X(false) || !!I.partner && +I.pension2 > 0 && X(true); }
  function counts(k, I) {
    if (k === "inflation") return I.inflationOn !== false;
    if (k === "need") return I.inflationOn === false || !I.needBase || I.needBase === "today";
    if (k === "etfReturn" || k === "etfTax") return +I.etf > 0 || +I.etfSave > 0;
    if (k === "ownReturn") return I.model === "own";
    if (k === "fromToday") return I.model !== "own";
    if (k === "hold") return BN.shared.isDE(I);
    if (OF_PARTNER.indexOf(k) >= 0 && !I.partner) return false;
    if (k === "partnerBirthYear") return I[k] != null;
    if (k === "pensionAge1" && I.pensionStart1 || k === "pensionAge2" && I.pensionStart2) return false;   // der Monat geht vor
    if (k === "pensionRise") return !I.pensionIndex && (+I.pension1 > 0 || !!I.partner && +I.pension2 > 0);
    if (k === "birthMonth" || k === "birthFirst") return !I.pensionStart1 && (k === "birthMonth" || !!I.birthMonth) && (+I.pension1 > 0 || +I.kv1 > 0);
    if (k === "partnerBirthMonth" || k === "partnerBirthFirst") return !I.pensionStart2 && (k === "partnerBirthMonth" || !!I.partnerBirthMonth) && (+I.pension2 > 0 || +I.kv2 > 0);
    if (k === "pensionAge1" || k === "pensionStart1") return +I.pension1 > 0 || +I.kv1 > 0;
    if (k === "pensionAge2" || k === "pensionStart2") return +I.pension2 > 0 || +I.kv2 > 0;
    if (k === "pensionHave1") return !!I.pensionCut && +I.pension1 > 0;
    if (k === "pensionHave2") return !!I.pensionCut && +I.pension2 > 0;
    if (k === "pensionCut") return (+I.pension1 > 0 || !!I.partner && +I.pension2 > 0) && ("needMonthly" in I || early(I));   // im FIRE-Rechner steht das Jahr erst nach der Rechnung fest
    if (k === "pensionIndex" || k === "taxIncome") return +I.pension1 > 0 || !!I.partner && +I.pension2 > 0 || k === "taxIncome" && "retireAge" in I && !("needMonthly" in I) && +I.rent > 0;   // im Haushaltsplan auch auf die Miete
    if (k === "taxRate") return (I.tax || I.country) !== "CH";
    return true;
  }
  // Übliche ETF-Steuer des Landes, solange im FIRE-Rechner nichts anderes eingetragen ist
  function r4(x) { return Math.round(x * 1e4) / 1e4; }
  function etfTax(I) { return r4(BN.calc.fire.etfRate(I.tax ? I : { tax: "DE", taxEtf: I.taxEtf }) * 100); }
  /* Gerechnet wird mit dem wirksamen Satz taxEtf. Eingegeben werden der Steuersatz (etfGross) und die Teilfreistellung (etfTf, nur Deutschland).
     Bis 1.42 gab es nur den wirksamen Satz: 18,5 war der gerundete Standard (26,375 % × 70 %), ein eigener Satz gilt ohne Teilfreistellung weiter. */
  var TF = 0.7, ETF_DE = 18.4625;
  function fillTax(I) {
    var de = !I.tax || I.tax === "DE", x;
    if (I.taxEtf === null) { if (!BN.calc.fire.etfRate) return I; I.taxEtf = etfTax(I); I.etfTf = null; }
    if (I.taxEtf === undefined) return I;
    x = +I.taxEtf || 0;
    if (!de) I.etfTf = false;
    else if (I.etfTf == null) { if (x === 18.5) I.taxEtf = x = ETF_DE; I.etfTf = Math.abs(x - ETF_DE) < 0.01; }
    I.etfGross = r4(x / (I.etfTf ? TF : 1)); return I;
  }
  function dec(x, max) { for (var d = 0; d < max; d++) if (Math.abs(x - +(+x).toFixed(d)) < 1e-6) return d; return max; }
  BN.shared = {
    FIELDS: SHARED,
    counts: counts,
    RENTE: RENTE,
    fillTax: fillTax,
    // Rechnen diese Eingaben mit deutschen Regeln? Ohne eigenes Land gilt das gemeinsame
    isDE: function (I) { return (I.tax || I.country || this.on() && this.values().taxCountry || "DE") === "DE"; },
    // Haltefrist für Ausblick und Vergleich
    hold: function (country) { return !(this.on() && this.isDE({ country: country }) && this.values().hold === false); },
    holdField: function () {
      var me = this, R = F().num(BN.model.HOLD.rate, 3) + "\u00a0%";
      return { id: "hold", label: "Haltefrist 1 Jahr gilt", type: "check", show: function (I) { return me.isDE(I); },
        note: function (I) { return I.hold === false ? "Käufe ab 2027 kosten beim Verkauf immer " + R + " Steuer auf den Gewinn. Was bis Ende 2026 gekauft ist, bleibt nach einem Jahr steuerfrei." : "Bitcoin, die du länger als ein Jahr hältst, verkaufst du steuerfrei."; },
        help: "So ist es heute. Nach einem Entwurf des Finanzministeriums soll die Haltefrist für Käufe ab 2027 wegfallen, beschlossen ist das nicht (Stand Dezember 2026). Ohne Häkchen rechnet Stackwise nach diesem Entwurf, ohne Freibeträge. Dein heutiger Bestand gilt als bis Ende 2026 gekauft." };
    },
    // Steuersatz für Bitcoin: In Deutschland zählt er nur innerhalb der Haltefrist
    btcRate: function (I) {
      return this.isDE(I) ? { label: "Steuersatz für Bitcoin unter 1 Jahr", help: "Gilt nur für Bitcoin, die du innerhalb eines Jahres nach dem Kauf wieder verkaufst. Trag deinen persönlichen Einkommensteuersatz samt Soli ein, 26 % sind nur ein Platzhalter. Die Abgeltungsteuer gilt dafür nicht." } :
        { label: "Steuersatz auf Bitcoin-Gewinne", help: "Österreich 27,5 %, USA vereinfacht 15 % (langfristig 0/15/20 %)." };
    },
    // Nach einer Eingabe bei Steuersatz oder Teilfreistellung den wirksamen Satz bilden; id des Feldes, das für alle gilt
    etfInput: function (I, id) { if (id !== "etfGross" && id !== "etfTf") return id; I.taxEtf = r4((+I.etfGross || 0) * (I.etfTf ? TF : 1)); return "taxEtf"; },
    // Die beiden Felder dazu, show(I): nur wenn ETFs vorkommen
    etfFields: function (I, show) {
      var me = this, ok = show || function () { return true; }, eff = function (I) { return "Abgezogen werden " + me.show("etfTax", I.taxEtf) + " vom Gewinn."; };
      var tf = function (I) { return ok(I) && (I.etfTf || me.isDE(I)); };
      return [{ id: "etfGross", label: "Steuersatz auf ETF-Gewinne", type: "pct", dec: dec(I.etfGross || 0, 3), min: 0, max: 60, show: ok, note: function (I) { return tf(I) ? null : eff(I); },
        help: "In Deutschland 26,375 %: 25 % Abgeltungsteuer plus Solidaritätszuschlag, mit Kirchensteuer rund 28 %. Gilt nicht für Bitcoin." },
        { id: "etfTf", label: "Teilfreistellung 30 % (Aktien-ETF)", type: "check", show: tf, note: eff, help: "Bei Aktien-ETFs sind in Deutschland 30 % des Gewinns steuerfrei. Bei Misch- und Anleihen-ETFs ist es weniger oder nichts." }];
    },
    // Wert einer gemeinsamen Angabe aus den Eingaben eines Rechners
    val: function (k, calcId, I) { var S = SHARED[k], f = S.ids[calcId]; return f ? (S.times && S.times[calcId] ? I[f] / S.times[calcId] : I[f]) : I[k]; },
    show: function (k, x) { return SHOW[k] ? SHOW[k](x) : F().num(+x, 1) + "\u00a0%"; },
    get: function () { return BN.store.get("shared:assumptions", { on: true, v: {} }); },
    put: function (g) { g.keeps = true; BN.store.set("shared:assumptions", g); },
    /* Bis 1.41 galten festgelegte Werte auch in geöffneten Plänen. Damit sich beim Umstieg kein Ergebnis ändert, bekommen deren laufende
       Eingaben diese Werte einmal eingetragen. Der gespeicherte Plan bleibt, wie er ist. */
    migrate: function () {
      var g = this.get(), v = g.v || {}; if (g.keeps || !Object.keys(v).length) { this.settle(); return; }
      if (g.on !== false) ["dca", "fire", "bbd", "entnahme", "haushalt"].forEach(function (id) {
        var I = BN.store.get("in:" + id, null), ch = false; if (!I || !BN.plans.open(id)) return;
        for (var k in v) { var f = SHARED[k] && SHARED[k].ids[id]; if (f && JSON.stringify(I[f]) !== JSON.stringify(v[k])) { I[f] = copy(v[k]); ch = true; } }
        if (ch) BN.store.set("in:" + id, I);
      });
      this.put(g); this.settle();
    },
    /* Bis 1.42 galt eine Angabe je Rechner, solange niemand sie festgelegt hatte. Einmaliger Abgleich: Rechnen alle gleich, ist das der gemeinsame
       Wert. Sind sie verschieden, bleibt jeder bei seinem, bis unter „Meine Daten“ einer für alle gewählt ist. */
    settle: function () {
      var g = this.get(), me = this, W = BN.store.get("vergleich:in", null); if (busy || g.all && g.rente || g.on === false || !BN.calc || !BN.calc.fire) return;
      busy = true;
      try {
        var first = !g.all;   // sonst fehlen nur noch die Angaben zu Rente und Krankenversicherung
        g.v = Object.assign({}, g.v); if (first) { g.open = {}; g.ownV = {}; } else g.open = Object.assign({}, g.open);
        (first ? Object.keys(SHARED) : RENTE).forEach(function (k) {
          if (k in g.v || k === "inflation" || k === "etfTax") return;   // diese beiden haben immer einen Wert
          var xs = me.choices(k), std = k === "taxRate" ? taxOf(g.v.taxCountry || "DE") : STD[k];
          if (xs.length > 1) g.open[k] = 1; else if (xs.length && JSON.stringify(xs[0].x) !== JSON.stringify(std)) g.v[k] = copy(xs[0].x);
        });
        if (first && g.open.taxCountry && !("taxRate" in g.v)) g.open.taxRate = 1;   // der Satz gehört zum Land
        if (first && W) { W = Object.assign({}, BN.analysis && BN.analysis.VDEFAULTS, W); Object.keys(VFIELD).forEach(function (k) {   // der Vergleich folgte bisher nicht: abweichende Angaben bleiben und werden gemeldet
          if (k in g.v && counts(k, W) && W[VFIELD[k]] != null && String(W[VFIELD[k]]) !== String(g.v[k])) g.ownV[k] = 1;
        }); }
        g.all = g.rente = true; this.put(g);
      } finally { busy = false; }
    },
    /* Gültige gemeinsame Werte. Die Rechner bringen für die Inflation eigene Startwerte mit (3, 2 und 0 %); solange nichts festgelegt ist,
       gilt ein bis 1.41 im Rechner eingetragener Wert, sonst 2 % (Ziel der EZB). Werte aus geöffneten Plänen zählen dabei nicht. */
    values: function () {
      if (!busy) this.migrate();
      var g = this.get(), v = Object.assign({}, g.v || {}), own = g.own || {}, open = g.open || {};
      for (var k in STD) if (!(k in v) && !open[k]) v[k] = copy(STD[k]);
      if (!("taxRate" in v) && !open.taxRate) v.taxRate = taxOf(v.taxCountry);
      if (!("etfTax" in v) && BN.calc && BN.calc.fire && BN.calc.fire.etfRate) {   // im Haushaltsplan eingetragener Satz, sonst der übliche des Landes
        var hi = BN.store.get("in:haushalt", {}), hh = hi.taxEtf, use = !g.std && +hh > 0 && !BN.plans.open("haushalt");
        v.etfTax = use ? +hh : etfTax({ tax: v.taxCountry || "DE", taxRate: v.taxRate }); v.etfTf = use ? hi.etfTf : null;
      }
      if ("etfTax" in v) { var et = fillTax({ tax: v.taxCountry || "DE", taxEtf: v.etfTax, etfTf: v.etfTf }); v.etfTax = et.taxEtf; v.etfTf = et.etfTf; v.etfGross = et.etfGross; }
      if ("inflation" in v) return v;
      v.inflation = 2;
      if (!g.std) Object.keys(SHARED.inflation.ids).some(function (id) {
        var x = BN.store.get("in:" + id, {}).inflation, c = BN.calc && BN.calc[id];
        if (!c || x == null || own[id] || x === c.DEFAULTS.inflation || BN.plans.open(id)) return false;
        v.inflation = x; return true;
      });
      return v;
    },
    on: function () { return this.get().on !== false; },
    setOn: function (on) { this.migrate(); var g = this.get(); g.on = !!on; if (on) { delete g.all; delete g.rente; } this.put(g); },   // wieder an: neu abgleichen
    // Zurück zum Standard; Geburtsjahr, Planungsalter und Bedarf bleiben. std: Ein früher im Rechner eingetragener Wert zählt nicht mehr
    reset: function () {
      this.migrate(); var g = this.get(), n = { on: this.on(), v: {}, own: g.own || {}, ownV: g.ownV || {}, open: {}, all: true, rente: true, std: true };
      PERSONAL.forEach(function (k) { if (k in (g.v || {})) n.v[k] = g.v[k]; else if ((g.open || {})[k]) n.open[k] = 1; });
      this.put(n);
    },
    canReset: function () { var g = this.get(); return Object.keys(Object.assign({}, g.v, g.open)).some(function (k) { return PERSONAL.indexOf(k) < 0; }); },
    isStd: function (k) { return !(k in (this.get().v || {})); },
    // Das Land setzt die üblichen Sätze mit
    country: function (c, rate) {
      var n = { taxCountry: c, taxRate: rate != null ? rate : taxOf(c) }; if (BN.calc.fire.etfRate) n.etfTax = etfTax({ tax: c, taxRate: n.taxRate }); return n;
    },
    keyOf: function (calcId, fieldId) { for (var k in SHARED) if (SHARED[k].ids[calcId] === fieldId) return k; return null; },
    // Gemeinsame Werte in die Eingaben eines Rechners übernehmen. all: auch dort, wo ein geöffneter Plan oder ein eigener Wert gilt
    apply: function (calcId, I, all) {
      if (!this.on() || !all && BN.plans.open(calcId)) return I;
      return this.take(calcId, I, Object.keys(SHARED).filter(function (k) { return all || k !== "inflation" || !(BN.shared.get().own || {})[calcId]; }));
    },
    take: function (calcId, I, keys) {
      var v = this.values();
      together(keys).forEach(function (k) {
        var S = SHARED[k], f = S.ids[calcId]; if (!f || !(f in I) || !(k in v) || k === "need" && !counts(k, I)) return;
        I[f] = S.times && S.times[calcId] ? v[k] * S.times[calcId] : copy(v[k]); if (k === "etfTax") { I.etfTf = v.etfTf; fillTax(I); }
      });
      return "birthYear" in I && BN.model.ages ? BN.model.ages(I) : I;
    },
    set: function (vals) {                    // gemeinsame Werte festlegen: { model: "floor", … }
      this.migrate(); var g = this.get(); g.v = Object.assign({}, g.v); if ("etfTax" in vals) delete g.v.etfTf; Object.assign(g.v, copy(vals)); this.put(g);
    },
    push: function (calcId, fieldId, I) {     // eine Änderung im Rechner für alle merken
      var k = this.keyOf(calcId, fieldId), n = {}; if (!k || !this.on()) return;
      if (k === "need" && !counts(k, I)) return;
      n[k] = this.val(k, calcId, I);
      if (k === "model" && I.model === "own") n.ownReturn = I.ownReturn;   // zum Modell gehört sein Wert
      if (k === "custom") n.model = I[SHARED.model.ids[calcId]];
      if (k === "etfTax") n.etfTf = !!I.etfTf;
      if (k === "partner" && I.partner && I.partnerBirthYear != null && !("partnerBirthYear" in this.values())) n.partnerBirthYear = I.partnerBirthYear;
      if (k === "taxCountry") Object.assign(n, this.country(n.taxCountry, I[SHARED.taxRate.ids[calcId]]));
      this.set(n);
      if (k === "inflation") this.mark(calcId, I);
    },
    // Dasselbe für den Altersvorsorge-Vergleich
    takeV: function (I) {
      if (!this.on()) return I;
      var v = this.values(), own = this.get().ownV || {}; for (var k in VFIELD) if (k in v && !own[k]) I[VFIELD[k]] = copy(v[k]); return I;
    },
    pushV: function (field, I) {
      var n = {}, g; if (!this.on()) return;
      for (var k in VFIELD) if (VFIELD[k] === field) { n[k] = I[field]; if (k === "model" && I.model === "own") n.ownReturn = I.ownReturn; if (k === "taxCountry") Object.assign(n, this.country(I.country)); }
      if (!Object.keys(n).length) return;
      this.set(n); g = this.get(); g.ownV = Object.assign({}, g.ownV); for (k in n) delete g.ownV[k]; this.put(g);
    },
    // Merken, dass ein Rechner noch mit einer anderen Inflation rechnet
    mark: function (calcId, I) {
      if (!this.on() || !SHARED.inflation.ids[calcId]) return;
      var g = this.get(), was = !!(g.own || {})[calcId], is = +I.inflation !== +this.values().inflation;
      if (was === is) return;
      this.migrate(); g = this.get(); g.own = Object.assign({}, g.own); if (is) g.own[calcId] = 1; else delete g.own[calcId];
      this.put(g);
    },
    // Gemeinsame Angaben, bei denen diese Eingaben abweichen und das am Ergebnis etwas ändern kann
    differs: function (calcId, I) {
      if (!this.on()) return [];
      var v = this.values(), me = this; I = fillTax(Object.assign({}, I));
      return Object.keys(SHARED).filter(function (k) {
        var f = SHARED[k].ids[calcId]; if (!f || !(f in I) || !(k in v)) return false;
        if (!counts(k, I)) return false;
        if (k === "need" || k === "etfTax") return Math.abs(me.val(k, calcId, I) - v[k]) >= 0.01;
        return k === "custom" || k === "fromToday" || k === "partner" || k === "pensionIndex" || k === "pensionCut" ? JSON.stringify(I[f] || null) !== JSON.stringify(v[k] || null) : String(I[f]) !== String(v[k]);
      });
    },
    // ETF-Steuer für Ausblick und Vergleich; country: Land des Vergleichs, weicht es ab, gilt dessen üblicher Satz
    etfTax: function (country) {
      var v = this.values(); return country && country !== (v.taxCountry || "DE") ? etfTax({ tax: country, taxRate: 25 }) : +v.etfTax || 0;
    },
    /* Bis 1.41 rechneten Haushaltsplan (0 %) und Sparplan-Rechner ohne ETF-Steuer. Solche Eingaben bekommen den gemeinsamen Satz, etfTaxNew
       zeigt dazu einen Hinweis. etfTaxSeen steht in allen neueren Eingaben, ein später eingetragenes 0 % bleibt also. */
    withTax: function (calcId, I) {
      if (calcId !== "haushalt" && calcId !== "dca" || !I || !Object.keys(I).length || I.etfTaxSeen) return I;
      var t = this.values().etfTax, add = !(+I.taxEtf > 0) && t > 0;
      return Object.assign({}, I, { etfTaxSeen: true }, add ? { taxEtf: t, etfTf: this.values().etfTf, etfTaxNew: true } : {});
    },
    // Inflation für Ausblick und Altersvorsorge-Vergleich. own = dort selbst eingetragener Wert oder null
    inflation: function (own) { return own != null ? +own : this.on() ? +this.values().inflation : 2; },
    // ETF-Rendite für Ausblick und Vergleich, null = noch keine gemeinsame gewählt
    etfReturn: function () { var x = this.on() ? this.values().etfReturn : null; return x != null ? +x : null; },
    // Verschiedene Werte einer Angabe in den Rechnern: [{ x, ids: [Seiten] }]
    choices: function (k) {
      var me = this, out = [], add = function (id, x) {
        if (x == null && k !== "custom") return; x = k === "fromToday" ? !!x : x == null ? null : x;
        var s = JSON.stringify(x), o = out.find(function (e) { return JSON.stringify(e.x) === s; }); if (o) o.ids.push(id); else out.push({ x: x, ids: [id] });
      };
      Object.keys(SHARED[k].ids).forEach(function (id) {
        var c = BN.calc && BN.calc[id], I = BN.store.get("in:" + id, null); if (!c || !I || RENTE.indexOf(k) >= 0 && !(k in I)) return;
        c = { id: id, calc: c }; I = filled(c, withBirth(c, current(c, I)));
        if (SHARED[k].ids[id] in I && counts(k, I)) add(id, me.val(k, id, I));
      });
      var W = BN.store.get("vergleich:in", null), A = BN.analysis, D = BN.store.get("vermoegen", null) || {}, o = D.outlook, P = BN.prognose;
      if (W && A) {
        W = Object.assign({}, A.VDEFAULTS, W); if (VFIELD[k] && counts(k, W)) add("vergleich", W[VFIELD[k]]);
        if (k === "etfReturn") add("vergleich", W.ret && W.ret.etf != null ? +W.ret.etf : A.PRODUCTS.etf.ret);
      }
      if (o && k === "ownReturn" && o.btcReturn != null) add("vermoegen", +o.btcReturn);
      if (o && P && k === "etfReturn" && (D.items || []).some(function (x) { return x.type === "etf"; })) add("vermoegen", +Object.assign({}, P.DEFAULTS, o).etfReturn);
      return out;
    },
    // Bis 1.41 stand im Altersvorsorge-Vergleich immer ein Wert, 2 war der Startwert; seitdem nur ein selbst eingetragener (inflOwn)
    ownVergleich: function (I) { return I.inflation != null && (I.inflOwn || +I.inflation !== 2) ? +I.inflation : null; },
    // Seiten, die gerade anders rechnen: [{ id, plan: geöffneter Plan?, keys, I }]
    others: function () {
      this.migrate(); if (!this.on()) return [];
      var me = this, out = [], v = +me.values().inflation, own = me.get().own || {};
      ["dca", "fire", "haushalt", "entnahme", "bbd"].forEach(function (id) {
        var c = BN.calc && BN.calc[id], I = BN.store.get("in:" + id, null), plan = !!BN.plans.open(id), keys;
        if (!c || !I || !plan && !own[id]) return;
        I = Object.assign({}, c.DEFAULTS, me.withTax(id, plan && c.upgrade ? c.upgrade(I) : I));
        if (I.birthYear === null) delete I.birthYear;   // noch aus dem Alter abzuleiten
        fillTax(I);
        keys = me.differs(id, I).filter(function (k) { return plan || k === "inflation"; });
        if (keys.length) out.push({ id: id, plan: plan, keys: keys, I: I });
      });
      var o = (BN.store.get("vermoegen", null) || {}).outlook, W = BN.store.get("vergleich:in", {}), w = me.ownVergleich(W), vk = [], e = W.ret && W.ret.etf, ev = me.values().etfReturn;
      if (o && o.inflation != null && +o.inflation !== v) out.push({ id: "vermoegen", keys: ["inflation"], I: { inflation: +o.inflation } });
      if (w != null && w !== v) vk.push("inflation"); if (e != null && ev != null && +e !== +ev) vk.push("etfReturn");
      var wi = { inflation: w, etfReturn: e }, vs = me.values(); W = Object.assign({}, BN.analysis && BN.analysis.VDEFAULTS, W);
      Object.keys(me.get().ownV || {}).forEach(function (k) { if (String(W[VFIELD[k]]) !== String(vs[k])) { vk.push(k); wi[k] = W[VFIELD[k]]; } });
      if (vk.length) out.push({ id: "vergleich", keys: vk, I: wi });
      return out;
    },
    // Überall die gemeinsamen Werte verwenden. Gespeicherte Pläne bleiben, wie sie gespeichert sind
    everywhere: function () {
      var me = this, g;
      me.others().forEach(function (x) {
        if (x.id === "vermoegen") { var D = BN.store.get("vermoegen", {}); D.outlook = Object.assign({}, D.outlook); delete D.outlook.inflation; BN.store.set("vermoegen", D); }
        else if (x.id === "vergleich") { var w = BN.store.get("vergleich:in", {}), vs = me.values(); x.keys.forEach(function (k) { if (VFIELD[k]) w[VFIELD[k]] = copy(vs[k]); }); delete w.inflation; delete w.inflOwn; if (x.keys.indexOf("etfReturn") >= 0) { w.ret = Object.assign({}, w.ret); delete w.ret.etf; } BN.store.set("vergleich:in", w); }
        else BN.store.set("in:" + x.id, me.take(x.id, x.I, x.keys));
      });
      g = me.get(); g.own = {}; g.ownV = {}; me.put(g);
    }
  };

  /* Eigene Werte in den Rechnern: Bestand aus „Bitcoin-Käufe“, Depot, ETF-Sparrate und Miete aus dem Gesamtvermögen. Gemerkt wird je Feld,
     woher der Wert kommt ("btcsrc:<Rechner>", "vmsrc:<Rechner>" = {feld: …}): "mine" folgt den eigenen Daten, "own" ist selbst eingetragen
     und bleibt. Ohne Vermerk (ältere Daten) zählt nur der unveränderte Startwert als nicht eingetragen.
     Felder in OFFER werden nur zum Übernehmen angeboten, nicht von selbst eingesetzt. */
  BN.holding = {
    CALCS: { fire: ["btc", "etf", "etfSave", "rent", "loans"], bbd: ["btc"], entnahme: ["btc"], haushalt: ["btc", "etf", "etfSave", "rent", "other", "loans", "partnerBtc", "homeValue"] },
    OFFER: { other: 1 },
    LABELS: { etf: "ETF-Depot", etfSave: "ETF-Sparrate", rent: "Mieteinnahmen", other: "Konten und Bargeld", homeValue: "Immobilienwert" },
    /* Eigene Werte in der angezeigten Währung; fehlt ein Feld, ist dazu nichts eingetragen.
       Plant I mit Partner und sind Wallets zugeordnet, bekommt jede Person ihren Teil des Bestands. */
    values: function (I) {
      var out = {}, b = BN.ui.myBtc(), V = BN.vermoegen, own = I && I.partner && "partnerBtc" in I && BN.ui.btcByOwner ? BN.ui.btcByOwner() : null;
      if (own) { out.btc = own.a; out.partnerBtc = own.b; } else if (b > 0) out.btc = b;
      if (!V) return out;
      if (out.btc == null && +V.data().btcManual > 0) out.btc = b = +V.data().btcManual;   // ohne Buchungen gilt der Bestand von Hand
      var w = V.forCalc(V.data(), new Date(), V.toEur), k = BN.model.fx(BN.state.cur) / BN.model.fx("EUR");
      [["etf", "etf"], ["etfSave", "etfSave"], ["rent", "rent"], ["other", "konto"]].forEach(function (x) { if (w[x[1]] != null) out[x[0]] = Math.round(w[x[1]] * k); });
      // Wer eigene Daten eingetragen hat, rechnet ohne ETF oder Immobilie im Gesamtvermögen auch ohne sie, nicht mit Beispieldepot und Beispielmiete
      if (b > 0 || (V.data().items || []).length) ["etf", "etfSave", "rent"].forEach(function (f) { if (out[f] == null) out[f] = 0; });
      var hm = V.homeForCalc ? V.homeForCalc(V.data(), new Date()) : null; if (hm) out.homeValue = Math.round(hm.value * k);
      var ls = BN.kredit ? BN.kredit.forCalc(V.data(), new Date()) : []; if (ls.length) out.loans = ls;   // laufende Kredite, immer in EUR
      return out;
    },
    same: function (f, a, b) { return f === "loans" ? JSON.stringify(a || []) === JSON.stringify(b || []) : Math.abs((+a || 0) - b) < (f === "btc" || f === "partnerBtc" ? 1e-8 : 0.5); },
    is: function (f, a, b) { return f === "loans" ? this.same(f, a, b) : a === b; },   // unveränderter Startwert?
    src: function (id) { return Object.assign({ btc: BN.store.get("btcsrc:" + id, null) }, BN.store.get("vmsrc:" + id, {})); },
    keep: function (id, s) {
      var old = this.src(id), o = Object.assign({}, s); delete o.btc;
      if (s.btc !== old.btc) { if (s.btc) BN.store.set("btcsrc:" + id, s.btc); else BN.store.del("btcsrc:" + id); }
      if (JSON.stringify(o) !== JSON.stringify(BN.store.get("vmsrc:" + id, {}))) BN.store.set("vmsrc:" + id, o);
    },
    reset: function (id) { BN.store.del("btcsrc:" + id); BN.store.del("vmsrc:" + id); },
    // Herkunft festhalten. field = gerade von Hand geändert; ohne field alle Felder, etwa nach dem Öffnen eines Plans
    mark: function (id, I, field) {
      var fs = this.CALCS[id], me = this; if (!fs || (field && fs.indexOf(field) < 0)) return;
      var v = this.values(I), s = this.src(id), def = BN.calc[id].DEFAULTS;
      (field ? [field] : fs).forEach(function (f) {
        if (v[f] != null && me.same(f, I[f], v[f])) s[f] = "mine";
        else if (!field && v[f] == null && (I[f] == null || me.is(f, I[f], def[f]))) delete s[f];   // unveränderter Startwert
        else s[f] = "own";
      });
      this.keep(id, s);
    },
    apply: function (id, I) {
      var fs = this.CALCS[id], me = this; if (!fs || BN.plans.open(id)) return I;
      var v = this.values(I), s = this.src(id), def = BN.calc[id].DEFAULTS;
      fs.forEach(function (f) {
        if (s[f] !== "mine" && (s[f] || me.OFFER[f] || !me.is(f, I[f], def[f]))) return;
        if (v[f] != null) { I[f] = v[f]; s[f] = "mine"; }                 // vermerken, sonst gälte der Wert nach dem nächsten Speichern als selbst eingetragen
        else if (s[f] === "mine" && f !== "btc") I[f] = f === "loans" ? [] : 0;               // im Gesamtvermögen inzwischen entfernt
      });
      this.keep(id, s);
      return I;
    }
  };

  // Eingaben aus älteren Versionen auf den heutigen Stand bringen
  function upgrade(cfg, I) { return BN.shared.withTax(cfg.id, cfg.calc.upgrade ? cfg.calc.upgrade(I) : I); }
  // Bis 1.38.0 war statt des Geburtsjahrs das Alter gespeichert, eingetragen im Jahr 2026
  var AGE_YEAR = 2026;
  function withBirth(cfg, I) { return "birthYear" in cfg.calc.DEFAULTS ? BN.model.birth(Object.assign({}, I), AGE_YEAR) : I; }
  // Eingaben mit den Startwerten ergänzen, Alter passend zum Geburtsjahr
  function filled(cfg, I) {
    I = Object.assign({}, cfg.calc.DEFAULTS, cfg.defaults || {}, I);
    fillTax(I);
    return "birthYear" in cfg.calc.DEFAULTS ? BN.model.ages(BN.model.birth(I, BN.model.currentYear())) : I;
  }
  // Ohne geöffneten Plan bekommen laufende Eingaben auch geänderte Voreinstellungen (calc.renew), gespeicherte Pläne rechnen wie bisher
  function current(cfg, I) { return cfg.calc.renew && !BN.plans.open(cfg.id) ? cfg.calc.renew(I) : upgrade(cfg, I); }

  function load(cfg) {
    BN.shared.migrate();
    var I = BN.shared.apply(cfg.id, filled(cfg, withBirth(cfg, current(cfg, BN.store.get("in:" + cfg.id, {})))));
    BN.holding.apply(cfg.id, I);
    var pre = BN.store.get("prefill:" + cfg.id, null);
    if (pre) { BN.model.ages(Object.assign(I, pre)); BN.store.del("prefill:" + cfg.id); Object.keys(pre).forEach(function (k) { BN.holding.mark(cfg.id, I, k); BN.shared.push(cfg.id, k, I); }); BN.store.set("in:" + cfg.id, I); }
    if ("startYear" in I && I.startYear == null) I.startYear = BN.model.currentYear() + 1;
    return I;
  }

  function render(el, cfg) {
    var S = { I: load(cfg), mode: BN.store.get("mode:" + cfg.id, "simple"), view: BN.store.get("view:" + cfg.id, "chart"), chartTab: 0, whatif: {}, planId: BN.plans.open(cfg.id) };
    S.I.cur = BN.state.cur;

    function effective() {
      var I = Object.assign({}, S.I, { cur: BN.state.cur });
      (cfg.whatif || []).forEach(function (w) { if (S.whatif[w.id] && (!w.show || w.show(S.I))) I = w.apply(I); });
      return I;
    }
    function set(id, v) {
      if (id === "plFloor") { BN.model.setFloor(v); BN.store.set("pl:floor", BN.model.PL.floor); draw(); return; }
      S.I[id] = v; BN.model.ages(S.I);
      id = BN.shared.etfInput(S.I, id);
      if (cfg.onInput) S.I = cfg.onInput(S.I, id) || S.I;
      fillTax(S.I);
      BN.shared.push(cfg.id, id, S.I);
      BN.holding.mark(cfg.id, S.I, id);
      if (id === "partner") BN.holding.apply(cfg.id, S.I);   // Bestand neu auf die Personen aufteilen
      BN.store.set("in:" + cfg.id, S.I); draw();
    }
    BN.onChange(function () { if (!el.isConnected) return; BN.holding.apply(cfg.id, S.I); draw(); });   // andere Währung: eigene Werte neu umrechnen

    function T(text) { return BN.ui.terms(text, cfg.terms); }   // Fachbegriffe zum Antippen
    function draw() { BN.ui.keep(paint); }   // Fokus und Lage bleiben
    function paint() {
      BN.ui.clearCharts();
      var I = effective(), res = cfg.calc.run(I);
      S.res = res;
      el.innerHTML = "";
      el.appendChild(head(res, I));
      el.appendChild(sentenceBlock());
      var hero = cfg.hero(res, I);
      el.appendChild(h("section", { class: "result" }, [
        h("div", { class: "hero t-" + (hero.tone || "neutral") }, [
          h("div", { class: "hv" }, [hero.value]), h("div", { class: "hl" }, T(hero.label)), hero.text ? h("p", {}, T(hero.text)) : null
        ]),
        taxNote(),
        sharedNote(),
        horizonNote(I, res),
        BN.ui.kpis(cfg.kpis(res, I).map(function (k) { return Object.assign({}, k, { label: T(k.label) }); }))
      ]));
      el.appendChild(planBar(I, res));
      var hc = cfg.holds ? holdsCard(I, res) : null;
      if (hc) el.appendChild(hc);
      el.appendChild(viewBlock(res, I));
      if (cfg.loans) { var lb = loanBlock(res, I); if (lb) el.appendChild(lb); }
      el.appendChild(inputsBlock(I, hero));
      if (cfg.extra) { var x = cfg.extra(res, I, set); if (x) el.appendChild(x); }
      if (cfg.stress && !hc) el.appendChild(h("section", { class: "card teaser" }, [h("h2", {}, ["Wie belastbar ist dein Plan?"])].concat(stressTeaser(I), BN.waswaere.view(cfg.id, I, res) || [])));
      el.appendChild(h("p", { class: "disc" }, ["Projektion, keine Prognose. Keine Anlage-, Steuer- oder Rechtsberatung. Alle Angaben dienen der Veranschaulichung."]));
    }

    function head(res, I) {
      return h("header", { class: "phead" }, [
        h("div", { class: "crumb" }, [(cfg.group || "Rechner") + " / " + cfg.title]),
        h("h1", {}, [cfg.title, cfg.pro ? null : null]),
        h("p", { class: "lead" }, [cfg.lead]),
        cfg.help ? h("details", { class: "help" }, [h("summary", {}, ["So funktioniert’s"]), h("div", { html: typeof cfg.help === "function" ? cfg.help(res, I) : cfg.help })]) : null
      ]);
    }

    // Plan-Leiste: Plan wählen/speichern, Vergleichen, Stress-Test, Bericht
    function planBar(I, res) {
      var plans = BN.plans.list(cfg.id), cur = plans.find(function (p) { return p.id === S.planId; });
      var sel = h("select", { "aria-label": "Gespeicherter Plan", onchange: function () {
        var p = plans.find(function (x) { return x.id === sel.value; });
        if (p) { S.I = filled(cfg, withBirth(cfg, upgrade(cfg, p.inputs))); S.planId = p.id; } else { S.planId = null; S.I = BN.shared.apply(cfg.id, S.I, true); }   // ein neuer Plan beginnt mit den gemeinsamen Werten
        BN.store.set("plan:" + cfg.id, S.planId); BN.store.set("in:" + cfg.id, S.I); BN.holding.mark(cfg.id, S.I); BN.shared.mark(cfg.id, S.I); draw();
      } }, [h("option", { value: "" }, [cur ? "– neuer Plan –" : "Noch nicht gespeichert"])].concat(plans.map(function (p) { return h("option", { value: p.id, selected: p.id === S.planId }, [p.name]); })));
      var b = [];
      if (cfg.compare !== false) b.push(h("button", { class: "btn", onclick: function () { openCompare(cfg, S); } }, ["Vergleichen"]));
      if (cfg.stress) b.push(h("button", { class: "btn", onclick: function () { openStress(cfg, S); } }, ["Stress-Test"]));
      (cfg.tools || []).forEach(function (t) { b.push(h("button", { class: "btn", onclick: function () { t.open(S, effective(), set); } }, [t.label])); });
      b.push(h("button", { class: "btn", onclick: function () { openReport(cfg, S, effective()); } }, ["Bericht"]));
      // gespeicherter Plan: direkt mit dem echten Bestand vergleichen (Soll-Ist-Vergleich)
      if (cur && BN.pages && BN.pages.plancheck) b.push(h("button", { class: "btn", title: "Soll laut diesem Plan gegen deinen Bestand aus „Bitcoin-Käufe“", onclick: function () { BN.store.set("plancheck:plan", cur.id); location.hash = "plancheck"; } }, ["Liege ich im Plan?"]));
      b.push(h("button", { class: "btn pri", onclick: function () { savePlan(); } }, [cur ? "Plan aktualisieren" : "Plan speichern"]));
      return h("div", { class: "planbar" }, [h("div", { class: "planpick" }, [h("span", { class: "kl" }, ["Dein Plan"]), sel]), h("div", { class: "pbtns" }, b)]);
    }
    function savePlan() {
      var cur = BN.plans.list(cfg.id).find(function (p) { return p.id === S.planId; });
      var inp = h("input", { value: cur ? cur.name : (cfg.planName || cfg.title) + " " + new Date().toLocaleDateString("de-DE"), style: "width:100%" });
      var m = BN.ui.modal("Plan speichern", h("div", {}, [h("label", {}, ["Name"]), inp, h("p", { class: "mut" }, ["Gespeichert wird " + (BN.server.on ? "im Add-on" : "nur in diesem Browser") + ". Sichere deine Pläne ab und zu unter „Meine Daten“."])]), {
        buttons: [h("button", { class: "btn pri", onclick: function () {
          var r = BN.plans.save(cfg.id, inp.value || cfg.title, S.I, S.planId);
          if (r.error) { BN.ui.toast(r.error); return; }
          S.planId = r.id; BN.store.set("plan:" + cfg.id, r.id); m.close(); BN.ui.toast("Plan gespeichert"); draw();
        } }, ["Speichern"])].concat(cur ? [h("button", { class: "btn ghost", onclick: function () { BN.plans.remove(cur.id); S.planId = null; BN.store.set("plan:" + cfg.id, null); S.I = BN.shared.apply(cfg.id, S.I, true); BN.shared.mark(cfg.id, S.I); BN.store.set("in:" + cfg.id, S.I); m.close(); draw(); } }, ["Löschen"])] : [])
      });
      setTimeout(function () { inp.focus(); inp.select(); }, 0);
    }

    function horizonNote(I, res) {
      var span = res.endYear - BN.model.currentYear();
      if (span <= 15 || I.model === "own") return null;
      return h("p", { class: "note" }, ["Das Kursmodell rechnet " + span + " Jahre voraus, kennt aber erst rund 15 Jahre Bitcoin. Späte Werte sind nur Rechenwerte. ",
        h("button", { class: "lnk", onclick: function () { if (I.fromToday) set("fromToday", false); set("model", "floor"); } }, ["Vorsichtiger rechnen →"])]);
    }

    // Ältere Eingaben ohne ETF-Steuer: sagen, dass sie jetzt abgezogen wird und wie viel das ausmacht
    function taxNote() {
      if (!S.I.etfTaxNew || !counts("etfTax", S.I) || !(+S.I.taxEtf > 0)) return null;
      var pick = function (r) { return r.total ? r.total.value : r.totals.wealthEnd; }, I = Object.assign({}, S.I, { cur: BN.state.cur }), d = pick(cfg.calc.run(Object.assign({}, I, { taxEtf: 0 }))) - pick(cfg.calc.run(I));
      return h("p", { class: "note", id: "steuer-neu" }, ["Neu: Hier gehen jetzt " + BN.shared.show("etfTax", S.I.taxEtf) + " Steuer auf ETF-Gewinne ab, bisher war es keine. " + (d >= 0.5 ? "Am Ende bleiben dadurch " + F().money(d) + " weniger. " : ""),
        h("button", { class: "lnk", onclick: function () { S.I.etfTaxNew = false; BN.store.set("in:" + cfg.id, S.I); draw(); } }, ["Verstanden"])]);
    }

    // Rechnet diese Seite mit anderen Werten als den gemeinsamen, steht es direkt beim Ergebnis
    function sharedNote() {
      var SH = BN.shared, keys = SH.differs(cfg.id, S.I), v = SH.values(), open = BN.plans.list(cfg.id).some(function (p) { return p.id === S.planId; });
      if (!keys.length) return null;
      var done = function () { SH.mark(cfg.id, S.I); BN.store.set("in:" + cfg.id, S.I); draw(); };
      return h("p", { class: "note" }, [(open ? "Dieser Plan" : "Dieser Rechner") + " weicht von den ", h("a", { href: "#daten" }, ["gemeinsamen Annahmen"]), " ab: " +
        keys.map(function (k) { return SHARED[k].label + " " + SH.show(k, SH.val(k, cfg.id, S.I)) + " statt " + SH.show(k, v[k]); }).join(", ") + ". ",
        h("button", { class: "lnk", onclick: function () { S.I = SH.take(cfg.id, S.I, keys); done(); if (open) BN.ui.toast("Der gespeicherte Plan ändert sich erst mit „Plan aktualisieren“."); } }, ["Gemeinsame Werte übernehmen"]), " · ",
        h("button", { class: "lnk", onclick: function () { var n = {}; keys.forEach(function (k) { n[k] = SH.val(k, cfg.id, S.I); if (k === "etfTax") n.etfTf = !!S.I.etfTf; }); SH.set(n); done(); } }, ["Diese Werte für alle festlegen"])]);
    }

    function viewBlock(res, I) {
      var box = h("section", { class: "card" });
      var bar = h("div", { class: "ihead" }), cs = S.view === "chart" ? cfg.charts(res, I) : [];
      box.appendChild(bar);
      bar.appendChild(BN.ui.tabs([{ id: "chart", label: "Diagramm" }, { id: "table", label: "Tabelle" }], function (v) { S.view = v; BN.store.set("view:" + cfg.id, v); draw(); }, S.view));
      if (S.view === "chart") {
        if (cs.length > 1) bar.appendChild(BN.ui.tabs(cs.map(function (c, i) { return { id: i, label: c.label }; }), function (i) { S.chartTab = i; draw(); }, S.chartTab));
        var c = cs[Math.min(S.chartTab, cs.length - 1)];
        box.appendChild(BN.ui.chart(c.config, c.height));
        if (c.note) box.appendChild(h("p", { class: "mut sm" }, T(c.note)));
      } else {
        var tc = cfg.columns(res, I, set), wc = tc.find(function (c) { return c.id === "wealthReturn"; });
        var trows = cfg.rows ? cfg.rows(res) : res.rows;
        box.appendChild(BN.ui.table(cfg.id, tc, trows, { note: (cfg.tableNote ? cfg.tableNote + " " : "") + BN.returnNote(trows, I) + (wc ? " " + wc.note : ""), rowClass: cfg.rowClass, keep: cfg.keep }));
      }
      return box;
    }

    /* Kredite aus dem Gesamtvermögen, die im Ruhestand noch laufen: Rate weiterzahlen oder ablösen.
       cfg.loans = { word: "Ruhestand", rows(r) → [{label, n, better, fmt}], wichtigstes Ergebnis zuerst }. Verglichen wird die erste Zeile, die sich unterscheidet */
    function loanBlock(res, I) {
      var f = F(), own = BN.holding.values().loans || [], L = res.loan, W = cfg.loans.word, X = L && L.from;
      var take = function (t) { return h("button", { class: "lnk", onclick: function () { set("loans", own); } }, [t]); };
      var box = h("section", { class: "card loans" }, [h("h2", {}, ["Deine Kredite im Ruhestand"])]), p = function (kids, c) { box.appendChild(h("p", { class: c || "" }, kids)); };
      if (!L) {
        if (!own.length) return null;
        p([(own.length === 1 ? "Im Gesamtvermögen steht ein laufender Kredit" : "Im Gesamtvermögen stehen " + own.length + " laufende Kredite") + ". Dieser Plan rechnet noch ohne. ", take(own.length === 1 ? "Kredit mitrechnen" : "Kredite mitrechnen")]);
        return box;
      }
      if (!BN.holding.same("loans", I.loans, own)) p(["Dieser Plan rechnet mit einem anderen Stand deiner Kredite als dein Gesamtvermögen. ", take("Aktuellen Stand übernehmen")], "mut sm");
      var mon = function (m) { return ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"][+m.slice(5) - 1] + " " + m.slice(0, 4); };
      if (!L.list.length) {
        if (L.sold) { p(["Der Verkauf der Immobilie löst " + (I.loans.length === 1 ? "deinen Kredit" : "Kredite") + " ab, ab dem " + W + " " + X + " ist nichts mehr zu zahlen."]); return box; }
        p([(I.loans.length === 1 ? "Dein Kredit ist" : "Deine Kredite sind") + " vor dem " + W + " " + X + " abbezahlt" + (L.last ? ", die letzte Zahlung ist im " + mon(L.last) : "") + ". Am Ergebnis ändert sich nichts."]);
        return box;
      }
      var fd = null; cfg.fields(S.I).forEach(function (g) { g.items.forEach(function (x) { if (x.id === "loanMode") fd = x; }); });
      box.appendChild(BN.ui.input(fd, S.I, set));
      var table = function (head, rows, keep) {
        return h("div", { class: "scroll" }, [h("table", { class: "data", "data-keep": keep }, [h("thead", {}, [h("tr", {}, head.map(function (c) { return BN.ui.colHead(c.label ? c : { label: c }); }))]),
          h("tbody", {}, rows.map(function (r) { return h("tr", {}, r.map(function (c) { return h("td", {}, [c]); })); }))])]);
      };
      var k = BN.model.fx(I.cur) / BN.model.fx("EUR"), start = new Date(Date.UTC(X, 0, 15));
      box.appendChild(table(["Kredit", { label: "Restschuld Anfang " + X, short: "Restschuld " + X }, { label: "Rate im Monat", short: "Rate" }, "Letzte Zahlung"], L.list.map(function (x) {
        return [x.it.name, f.money(x.bal), f.money(BN.vermoegen.loan(x.it, start).pay * k), x.last ? mon(x.last) : "nach " + res.endYear];
      })));
      if (I.loanMode === "off") { p(["Der Plan rechnet gerade ohne diese Kredite. Es fehlen Zahlungen von " + f.money(L.pay) + "."], "note"); return box; }

      var run = function (mode, floor) { return cfg.calc.run(Object.assign({}, I, { loanMode: mode }, floor ? { model: "floor", custom: null, fromToday: false } : {})); };
      var val = function (r) { return r.n == null ? -Infinity : r.n * r.better; };
      // Unterschied zum anderen Weg, steht unter dem besseren Wert: „€ 74.087 mehr“
      var gap = function (x, y) {
        if (x.n == null || y.n == null || x.n === y.n) return null;
        var d = val(x) > val(y) ? x.n - y.n : y.n - x.n;
        return x.diff ? x.diff(d) : Math.abs(d) < 0.5 ? null : f.money(Math.abs(d)) + (d > 0 ? " mehr" : " weniger");
      };
      var judge = function (floor) {   // → { label, wealth, run, payoff, diff, better, win }
        var a = cfg.loans.rows(run("run", floor)), b = cfg.loans.rows(run("payoff", floor)), i = 0;
        var same = function (x, y) { return x === y || Math.abs(x - y) <= 0.005 * Math.max(Math.abs(x), Math.abs(y)); };
        while (i < a.length - 1 && (a[i].exact ? val(a[i]) === val(b[i]) : same(val(a[i]), val(b[i])))) i++;
        var x = val(a[i]), y = val(b[i]);
        return { label: a[i].label, run: a[i].fmt(a[i].n), payoff: b[i].fmt(b[i].n), wealth: !!a[i].wealth, diff: gap(a[i], b[i]), better: x > y ? "run" : "payoff", win: !a[i].exact && same(x, y) || x === y ? "" : x > y ? "run" : "payoff" };
      };
      var isFloor = I.model === "own" || I.model === "floor" && !I.custom && !todayOn(I) || todayOn(I) && BN.model.priceUSD(X, { model: I.model, custom: I.custom, fromToday: true }) <= BN.model.priceUSD(X, { model: "floor" }),   // neben einer eigenen Rendite wäre das untere Band oft der höhere Kurs
         m = judge(false), lo = isFloor ? null : judge(true);
      box.appendChild(h("h3", {}, ["Lohnt sich die Ablösung?"]));
      var less = function (d) { return d >= 0.5 ? h("small", {}, [f.money(d) + " weniger"]) : null; }, paid = L.pay + L.left - L.bal;
      var row = function (j, add) { var c = function (k) { return h("span", {}, [j[k], j.diff && j.better === k ? h("small", {}, [j.diff]) : null]); }; return [j.label + add, c("run"), c("payoff")]; };
      box.appendChild(table(["", "Weiterzahlen", "Ablösen"], [["Zahlungen ab " + X, h("span", {}, [f.money(L.pay + L.left), less(-paid)]), h("span", {}, [f.money(L.bal), less(paid)])], row(m, lo ? ", dein Kursmodell" : "")].concat(lo ? [row(lo, ", Kurs am unteren Band")] : []), "all"));
      if (m.wealth || lo && lo.wealth) p(["Das Vermögen am Planende (" + res.endYear + ") ist alles, was dann noch da ist, also Bitcoin und Anlagen. Es ist keine Restschuld" + (L.last && L.left <= 0.5 ? ": Zahlst du weiter, " + (L.list.length === 1 ? "ist der Kredit" : "sind die Kredite") + " im " + mon(L.last) + " abbezahlt." : ".")], "mut sm");
      var saves = L.interest > 1 ? "Ablösen spart " + f.money(L.interest) + " Zinsen. " : "", name = { run: "Weiterzahlen", payoff: "Ablösen" };
      p([saves + (!lo || m.win === lo.win ? (m.win ? "Für den Plan ist " + name[m.win] + " besser" + (lo ? ", auch wenn der Kurs nur am unteren Band liegt." : ".") : "Am Ergebnis des Plans ändert sich kaum etwas.") :
        "Es hängt vom Bitcoin-Kurs ab: Mit deinem Kursmodell " + (m.win ? "ist " + name[m.win] + " besser" : "macht es kaum einen Unterschied") + ", am unteren Band " + (lo.win ? "ist " + name[lo.win] + " besser" : "macht es kaum einen Unterschied") + ".")]);
      var notes = ["Die Rate darf nicht schon in deinem Bedarf stecken" + (+I.rent > 0 ? " oder von der Miete abgezogen sein" : "") + ", sonst zählt sie doppelt. Bis zum " + W + " zahlst du sie aus deinem laufenden Einkommen."];
      if (L.list.some(function (x) { return !x.it.fixEnd || x.it.fixEnd >= X + "-01"; })) notes.push("Läuft die Zinsbindung beim Ablösen noch, kann die Bank eine Vorfälligkeitsentschädigung verlangen. Sie fehlt in diesem Vergleich.");
      var old = L.list.filter(function (x) { return x.it.fixEnd && x.it.nextRate == null && (!x.last || x.last > x.it.fixEnd); }).map(function (x) { return x.it.name; });
      if (old.length) notes.push("Nach der Zinsbindung rechnet Stackwise hier mit dem bisherigen Zins weiter (" + old.join(", ") + "). Einen anderen trägst du im Gesamtvermögen ein.");
      // Das untere Band klingt vorsichtig, steigt aber selbst stark: Anstieg vom Ruhestand bis zur letzten Zahlung, mindestens ein Jahr
      var y2 = Math.max(X + 1, L.last && L.list.every(function (x) { return x.last; }) ? +L.last.slice(0, 4) : res.endYear), up = (Math.pow(BN.model.priceUSD(y2, { model: "floor" }) / BN.model.priceUSD(X, { model: "floor" }), 1 / (y2 - X)) - 1) * 100;
      if (I.model !== "own" && (lo || m).win !== "payoff") notes.unshift("Auch das untere Band ist optimistisch: Bitcoin steigt dort in dieser Zeit um rund " + f.num(up, 0) + "\u00a0% im Jahr. Steigt der Kurs weniger, kann Ablösen besser sein.");
      if (L.left > 0.5) notes.push("Am Planende sind noch " + f.money(L.left) + " offen. Im Vergleich sind sie vom Endvermögen abgezogen, im Diagramm nicht.");
      p([notes.join(" ")], "mut sm");
      return box;
    }

    // Die wichtigsten Angaben als Satz, direkt über dem Ergebnis
    function sentenceBlock() {
      var fields = cfg.fields(S.I), parts = cfg.sentence(S.I), ids = sentenceIds();
      var box = h("section", { class: "card ask" }, [BN.ui.sentence(parts, fields, S.I, set, cfg.terms)]);
      // Herkunft der Werte: übernommene aus dem Gesamtvermögen in einer Zeile, abweichende als Knopf
      var row = [], vm = [], v = BN.holding.values(S.I), tip = cfg.hint ? cfg.hint(S.I, v) : null;
      fields.forEach(function (g) { g.items.forEach(function (x) {
        if (!x.mine || ids.indexOf(x.id) < 0) return;
        if (x.id !== "btc" && x.id !== "partnerBtc" && v[x.id] != null && BN.holding.same(x.id, S.I[x.id], v[x.id])) { if (v[x.id] > 0) vm.push(BN.holding.LABELS[x.id]); return; }
        var mb = BN.ui.mineBtn(x, S.I, set, v); if (mb) row.push(mb);
      }); });
      if (vm.length) row.splice(1, 0, h("small", { class: "mine on" }, ["✓ " + vm.join(", ").replace(/, ([^,]*)$/, " und $1") + " aus ", h("a", { href: "#vermoegen" }, ["Gesamtvermögen"])]));
      if (row.length) box.appendChild(h("p", { class: "mine-row" }, row));
      if (tip) box.appendChild(h("p", { class: "note" }, tip));
      return box;
    }
    function sentenceIds() { return cfg.sentence(S.I).filter(function (x) { return x && x.f; }).map(function (x) { return x.f; }); }
    function inputsBlock(I, hero) {
      var box = h("section", { class: "card inputs" }, [h("div", { class: "ihead" }, [h("h2", {}, ["Weitere Angaben"]),
        BN.ui.tabs([{ id: "simple", label: "Einfach" }, { id: "all", label: "Alle Angaben" }], function (v) { S.mode = v; BN.store.set("mode:" + cfg.id, v); draw(); }, S.mode),
        h("button", { class: "lnk", title: "Auf Standardwerte zurücksetzen", onclick: function () { BN.holding.reset(cfg.id); S.I = BN.holding.apply(cfg.id, BN.shared.apply(cfg.id, filled(cfg, {}), true)); BN.shared.mark(cfg.id, S.I); BN.store.set("in:" + cfg.id, S.I); draw(); } }, ["Zurücksetzen"])])]);
      var shared = Object.keys(SHARED).filter(function (k) { return SHARED[k].ids[cfg.id] && k !== "custom" && BN.shared.counts(k, S.I) && (k !== "fromToday" || todayOn(S.I)) && (RENTE.indexOf(k) < 0 || k in BN.shared.values()); });
      // Werte aus einem geöffneten Plan können abweichen; dann nicht behaupten, sie wären gemeinsam
      var dev = BN.shared.differs(cfg.id, S.I); shared = shared.filter(function (k) { return dev.indexOf(k) < 0; });
      if (shared.length && BN.shared.on()) box.appendChild(h("p", { class: "mut sm shared-note" }, [shared.map(function (k) { return RENTE.indexOf(k) >= 0 ? "Renten samt Krankenversicherung" : SHARED[k].label; }).filter(function (x, i, a) { return a.indexOf(x) === i; }).join(", ").replace(/, ([^,]*)$/, " und $1") +
        (shared.length > 1 ? " gelten" : " gilt") + " gemeinsam für alle Rechner. Eine Änderung hier übernehmen auch die anderen." + " ", h("a", { href: "#daten" }, ["Gemeinsame Annahmen"])]));
      // Was schon oben im Satz steht, hier nicht noch einmal zeigen, außer es gehört hier ausdrücklich dazu (both)
      var top = sentenceIds(), fields = cfg.fields(S.I).map(function (g) { return Object.assign({}, g, { items: g.items.filter(function (x) { return (x.both || top.indexOf(x.id) < 0) && !x.box; }).map(function (x) { return x.id === "model" ? Object.assign({}, x, BN.ui.modelField(S.res.endYear, S.I)) : x; }) }); });
      S.I.plFloor = BN.model.PL.floor;
      if (S.mode === "simple") {
        box.appendChild(h("div", { class: "two" }, [
          BN.ui.form(fields.filter(function (g) { return g.inSimple; }), S.I, set),
          whatIf()
        ]));
      } else {
        box.appendChild(BN.ui.form(fields, S.I, set));
        box.appendChild(whatIf());
      }
      box.appendChild(customBlock());
      if (cfg.events) box.appendChild(eventsBlock());
      // Ergebnis bleibt beim Ändern der Angaben im Blick
      box.appendChild(h("div", { class: "nowbar t-" + (hero.tone || "neutral"), "aria-live": "polite" }, [h("b", {}, [hero.value]), h("span", {}, [hero.label])]));
      return box;
    }
    function whatIf() {
      if (!cfg.whatif) return h("div");
      return h("div", { class: "whatif" }, [h("h3", {}, ["Was wäre wenn"])].concat(cfg.whatif.filter(function (w) { return !w.show || w.show(S.I); }).map(function (w) {
        var c = h("input", { type: "checkbox", checked: !!S.whatif[w.id], onchange: function () { S.whatif[w.id] = c.checked; draw(); } });
        return h("label", { class: "chk" }, [c, " " + w.label(S.I)]);
      })));
    }

    // Eigene Kursannahmen (Pro)
    function customBlock() {
      var c = S.I.custom;
      var d = h("details", { class: "grp", open: !!c }, [h("summary", {}, [h("b", {}, ["Eigene Kursannahmen"]), null])]);
      var on = h("input", { type: "checkbox", checked: !!c, onchange: function () { set("custom", on.checked ? { factor: 1, peakAdj: 0, correction: "cycle", dropPct: 70, damping: 0 } : null); } });
      d.appendChild(h("label", { class: "chk" }, [on, " Eigene Annahmen statt reinem Modell verwenden"]));
      if (c) {
        var upd = function (k, v) { var n = Object.assign({}, S.I.custom); n[k] = v; set("custom", n); };
        d.appendChild(h("div", { class: "chips" }, [h("span", { class: "mut" }, ["Vorlage: "])].concat(Object.keys(BN.model.TEMPLATES).map(function (k) {
          var t = BN.model.TEMPLATES[k];
          return h("button", { class: "chip", onclick: function () { S.I.model = "cycle"; set("custom", Object.assign({ factor: 1, peakAdj: 0, correction: "cycle", dropPct: 70, damping: 0 }, t.custom)); } }, [t.label]);
        }))));
        var fl = [
          { id: "factor", label: "Faktor auf alle künftigen Kurse", type: "num", dec: 2, suffix: "×", min: 0.1, max: 3, help: "0,8 heißt: jeder künftige Kurs 20 % niedriger" },
          { id: "peakAdj", label: "Höhe der Zyklus-Spitzen", type: "pct", dec: 0, min: -90, max: 300, help: "+30 % heißt: jede Spitze 30 % höher" },
          { id: "correction", label: "Korrekturjahr (Bärenmarkt)", type: "select", options: [{ v: "cycle", l: "wie Zyklusmodell" }, { v: "floor", l: "bis zum unteren Band" }, { v: "drop", l: "eigener Absturz zum Vorjahr" }] },
          { id: "dropPct", label: "Absturz zum Vorjahr", type: "pct", dec: 0, min: 0, max: 95 },
          { id: "damping", label: "Wachstum dämpfen (Exponent minus)", type: "num", dec: 2, min: 0, max: 1.5, help: "0,3 heißt: Exponent 5,59 → 5,29" }
        ];
        var view = Object.assign({}, c, { peakAdj: (c.peakAdj || 0) * 100 });
        d.appendChild(h("div", { class: "grid form" }, fl.filter(function (x) { return x.id !== "dropPct" || c.correction === "drop"; }).map(function (x) {
          return BN.ui.field(x, BN.ui.input(x, view, function (k, v) { upd(k, k === "peakAdj" ? v / 100 : v); }));
        })));
        if (S.I.model !== "cycle") d.appendChild(h("p", { class: "mut sm" }, [S.I.model === "own" ? "Bei „Eigene Rendite“ wirkt nur der Faktor." : "Spitzen und Korrekturjahr wirken nur im 4-Jahres-Zyklus."]));
      }
      return d;
    }

    // Lebensereignisse (Pro)
    function eventsBlock() {
      var ev = S.I.events || [];
      var d = h("details", { class: "grp", open: ev.length > 0 }, [h("summary", {}, [h("b", {}, ["Lebensereignisse"]), null, h("span", { class: "mut" }, [" " + ev.length + " geplant"])])]);
      var types = cfg.events;
      var list = h("div", { class: "evlist" });
      ev.forEach(function (e, i) {
        var t = types.find(function (x) { return x.type === e.type; }) || types[0];
        var upd = function (k, v) { var n = ev.slice(); n[i] = Object.assign({}, e); n[i][k] = v; set("events", n); };
        var row = h("div", { class: "evrow" }, [
          BN.ui.input({ id: "type", label: "Art", type: "select", options: types.map(function (x) { return { v: x.type, l: x.label }; }) }, e, upd, true),
          h("span", {}, [" ab "]), BN.ui.input({ id: "year", label: "Jahr", type: "year", min: 1990, max: 2200 }, e, upd, true)
        ]);
        if (t.range) { row.appendChild(h("span", {}, [" bis "])); row.appendChild(BN.ui.input({ id: "to", label: "bis Jahr", type: "year", min: 1990, max: 2200 }, e, upd, true)); }
        if (t.amount !== false) { row.appendChild(h("span", {}, [" " + (t.amountLabel || "Betrag") + " "])); row.appendChild(BN.ui.input({ id: "amount", label: "Betrag", type: t.amountType || "money" }, e, upd, true)); }
        row.appendChild(h("button", { class: "lnk", "aria-label": "Ereignis löschen", onclick: function () { var n = ev.slice(); n.splice(i, 1); set("events", n); } }, ["Entfernen"]));
        if (t.hint) row.appendChild(h("small", { class: "mut" }, [t.hint]));
        list.appendChild(row);
      });
      d.appendChild(h("p", { class: "mut sm" }, ["Plane Ausgaben, Einnahmen, Pausen oder einen anderen Bedarf ein. Der Plan rechnet sie Jahr für Jahr mit."]));
      d.appendChild(list);
      d.appendChild(h("button", { class: "btn", onclick: function () {
        var y = (S.res && S.res.startYear || BN.model.currentYear()) + 2;
        set("events", ev.concat([{ type: types[0].type, year: y, to: y + 1, amount: types[0].defAmount || 10000 }]));
      } }, ["+ Ereignis"]));
      return d;
    }

    // Der Plan mit allen Kursannahmen nebeneinander, darunter der Stress-Test. cfg.holds(I, res) → { nodes, lines, more, extra } oder null
    function holdsCard(I, res) {
      var v = cfg.holds(I, res); if (!v) return null;
      return h("section", { class: "card holds" }, [h("h2", {}, ["Hält der Plan?"])].concat(v.nodes, v.more || [], BN.waswaere.view(cfg.id, I, res) || [], cfg.stress ? [h("div", { class: "teaser" }, [h("h3", {}, ["Und wenn der Kurs abstürzt?"])].concat(stressTeaser(I)))] : []));
    }
    function stressTeaser(I) {
      var st = BN.stress.overview(cfg, I);
      return [
        h("p", {}, [st.held + " von " + st.list.length + " Szenarien halten deinen Plan. " + (function () {
          var yr = st.limitYear ? " (" + st.limitYear + ")" : "", bad = st.list.filter(function (s) { return !s.ok && s.id !== "plan"; })[0];
          return (bad ? "Zum Beispiel " + bad.label + ": " + bad.metric + ". " : "") + (st.limit <= 0 ? "Dein Plan hat keinen Puffer: Schon ein kleiner zusätzlicher Absturz im ungünstigsten Jahr" + yr + " bringt ihn ins Wanken." : "Dein Plan hält einen Absturz bis −" + Math.round(st.limit * 100) + " % im ungünstigsten Jahr" + yr + ".");
        })()]),
        h("button", { class: "btn pri", onclick: function () { openStress(cfg, S); } }, ["Stress-Test öffnen"])];
    }

    draw();
  }

  /* ---------- Stress-Test ---------- */
  BN.stress = {
    scenarios: function (cfg, I) {
      // wie die Referenz: „Crash nächstes Jahr“ heißt wirklich nächstes Jahr, auch wenn der Plan erst später beginnt
      var m = BN.model, cy = m.currentYear(), res0 = cfg.calc.run(I), y1 = cy + 1, y;
      var list = [{ id: "plan", label: "Plan wie gerechnet", desc: "Dein Kursmodell ohne Crash", I: I }];
      list.push({ id: "next", label: "Crash nächstes Jahr", desc: "−75 % im Jahr " + y1 + ", Erholung in 4 Jahren", I: Object.assign({}, I, { crashes: (I.crashes || []).concat([{ year: y1, depth: 0.75, recovery: 4 }]) }) });
      // ungünstigster Zeitpunkt wie bei der Referenz: der Moment, ab dem der Plan vom Bestand lebt bzw. sein Ziel erreichen soll
      var yW = BN.stress.keyYear(cfg, res0, cy);
      var JW = Object.assign({}, I, { crashes: (I.crashes || []).concat([{ year: yW, depth: 0.75, recovery: 4 }]) });
      list.push({ id: "worst", label: "Crash zum ungünstigsten Zeitpunkt", desc: "−75 % im Jahr " + yW + " (" + BN.stress.keyLabel(cfg) + "), Erholung in 4 Jahren", I: JW, year: yW });
      // Der lange Bärenmarkt beginnt ebenfalls zum ungünstigsten Zeitpunkt (Ausstieg, Ruhestand, Planende, sonst Planstart)
      var ovB = {}; for (y = yW; y < yW + 3; y++) ovB[y] = I.model === "own" || todayOn(I) ? Math.min(m.fairUSD(m.jan1(y)) * m.PL.floor, m.priceUSD(y, { model: I.model, own: I.ownReturn, fromToday: I.fromToday, custom: I.custom })) : m.fairUSD(m.jan1(y)) * m.PL.floor;
      list.push({ id: "bear", label: "Langer Bärenmarkt", desc: "3 Jahre am unteren Band ab " + yW + " (" + BN.stress.keyLabel(cfg) + ")", I: Object.assign({}, I), override: ovB });
      var ovD = {}; for (y = y1; y < y1 + 10; y++) ovD[y] = m.D.spot.USD;
      list.push({ id: "decade", label: "Verlorenes Jahrzehnt", desc: "10 Jahre seitwärts auf heutigem Kurs", I: Object.assign({}, I), override: ovD });
      list.forEach(function (s) { s.res = cfg.calc.run(s.I, s.override); s.ok = cfg.stress.success(s.res); s.metric = cfg.stress.metric(s.res); });
      return list;
    },
    // Jahr, in dem ein Crash den Plan am härtesten trifft: Ausstieg (FIRE), Ruhestand (Haushalt), Planende (DCA), sonst Planstart
    keyYear: function (cfg, res, cy) {
      var y = cfg.id === "fire" ? res.exitYear : cfg.id === "haushalt" ? res.retireYear : cfg.id === "dca" ? (res.rows.length ? res.rows[res.rows.length - 1].year : res.endYear) : (res.rows.length ? res.rows[0].year : res.startYear);
      return Math.max(cy + 1, y || cy + 1);
    },
    keyLabel: function (cfg) { return { fire: "Ausstieg", haushalt: "Ruhestand", dca: "Planende" }[cfg.id] || "Planstart"; },
    // größter Absturz (zum Vorjahr), den der Plan in jedem künftigen Jahr übersteht; Jahr = wo es zuerst eng wird
    limit: function (cfg, I) {
      var base = cfg.calc.run(I); if (!cfg.stress.success(base)) return { v: 0, year: null };
      var hold = function (y, d) { return cfg.stress.success(cfg.calc.run(Object.assign({}, I, { crashes: (I.crashes || []).concat([{ year: y, depth: d, recovery: 4 }]) }))); };
      var best = 0.95, year = null;
      for (var y = BN.model.currentYear() + 1; y <= base.endYear && best > 0; y++) {
        if (hold(y, best)) continue;
        var lo = 0, hi = best;
        if (!hold(y, 0)) hi = 0;
        else for (var k = 0; k < 12; k++) { var mid = (lo + hi) / 2; if (hold(y, mid)) lo = mid; else hi = mid; }
        best = lo; year = y;
      }
      return { v: best < 0.02 ? 0 : best, year: year };
    },
    overview: function (cfg, I) {
      var list = BN.stress.scenarios(cfg, I), lim = BN.stress.limit(cfg, I);
      return { list: list, held: list.filter(function (s) { return s.ok; }).length, limit: lim.v, limitYear: lim.year };
    },
    // strict = strenger Zufallstest (core/sim.js), sonst Verläufe um das Power Law
    monteCarlo: function (cfg, I, strict) {
      var r0 = cfg.calc.run(I), H = r0.endYear - BN.model.currentYear();
      return BN.sim.run(H, function (ov, etf) { var r = cfg.calc.run(I, ov, etf); return { ok: cfg.stress.success(r), value: cfg.stress.value(r) }; }, { strict: strict });
    }
  };

  function openStress(cfg, S, startTab) {
    var tab = startTab || "overview", I = Object.assign({}, S.I, { cur: BN.state.cur }), mcs = null, strict = true, pick = "worst", myCrashes = (S.I.userCrashes || []).slice();
    var body = h("div");
    var plan = cfg.calc.run(I), years = plan.rows.map(function (r) { return r.year; });
    function lineCfg(series) {
      return { type: "line", data: { labels: years, datasets: series.map(function (s) { return { label: s.label, data: s.data, borderColor: BN.ui.col(s.color), backgroundColor: BN.ui.col(s.color), borderDash: s.dash, pointRadius: 0, tension: 0.25, fill: s.fill || false, borderWidth: 2 }; }) },
        options: { scales: { x: {}, y: { ticks: { callback: function (v) { return cfg.stress.axis ? cfg.stress.axis(v) : BN.fmt.short(v); } } } } } };
    }
    function draw() {
      var mc = mcs && mcs[strict ? 0 : 1];
      BN.ui.clearCharts(); body.innerHTML = "";
      body.appendChild(BN.ui.tabs([{ id: "overview", label: "Überblick" }, { id: "own", label: "Eigener Crash" }, { id: "mc", label: "Monte Carlo" }], function (t) { tab = t; draw(); }, tab));
      body.appendChild(h("p", { class: "mut sm" }, ["Was passiert im Crash? Wo bricht mein Plan? Wie wahrscheinlich geht er auf? Gerechnet mit deinen Eingaben. " + cfg.stress.rule]));
      if (tab === "overview") {
        var ov = BN.stress.overview(cfg, I), sel = ov.list.find(function (s) { return s.id === pick; }) || ov.list[1];
        body.appendChild(BN.ui.kpis([
          { label: "Szenarien gehalten", value: ov.held + " von " + ov.list.length, sub: "feste Szenarien", tone: ov.held === ov.list.length ? "good" : ov.held >= 3 ? "warn" : "bad" },
          { label: "Belastungsgrenze", value: ov.limit <= 0 ? "kein Puffer" : "−" + Math.round(ov.limit * 100) + "\u00a0%", sub: ov.limitYear ? "zusätzlicher Absturz im ungünstigsten Jahr (" + ov.limitYear + ")" : "", tone: ov.limit <= 0 ? "bad" : ov.limit < 0.5 ? "warn" : "good" },
          { label: "Strenger Zufallstest", value: mcs ? Math.round(mcs[0].rate * 100) + "\u00a0%" : "–", sub: mcs ? "von 10.000 Verläufen gehen auf" : "noch nicht gerechnet" }
        ]));
        body.appendChild(h("h3", {}, ["Dein Plan gegen: " + sel.label]));
        body.appendChild(BN.ui.chart(lineCfg([{ label: "Plan", data: cfg.stress.value(plan), color: "grey" }, { label: sel.label, data: cfg.stress.value(sel.res), color: "bad" }]), 260));
        var lev = h("div", { class: "chips" }, [h("span", { class: "mut" }, ["Was deinen Plan sicherer macht: "])]);
        (cfg.stress.levers || []).forEach(function (l) {
          if (l.show && !l.show(I)) return;
          var J = l.apply(I), n = BN.stress.scenarios(cfg, J).filter(function (s) { return s.ok; }).length;
          lev.appendChild(h("button", { class: "chip", title: "In den Plan übernehmen", onclick: function () {
            if (!confirmInline(lev, "„" + l.label + "“ in deinen Plan übernehmen?", function () { var b0 = S.I.btc; Object.assign(S.I, l.apply(S.I)); if (S.I.btc !== b0) BN.holding.mark(cfg.id, S.I, "btc"); BN.store.set("in:" + cfg.id, S.I); I = Object.assign({}, S.I, { cur: BN.state.cur }); draw(); })) return;
          } }, [l.label + " → " + n + " von 5"]));
        });
        body.appendChild(lev);
        body.appendChild(h("div", { class: "scen" }, ov.list.map(function (s) {
          return h("button", { class: "scrow " + (s.ok ? "ok" : "fail") + (s.id === sel.id ? " on" : ""), onclick: function () { pick = s.id; draw(); } }, [
            h("span", {}, [h("b", {}, [s.label]), h("small", {}, [s.desc])]), h("span", { class: "sv" }, [s.metric])
          ]);
        })));
        body.appendChild(h("p", { class: "mut sm" }, ["Grün: Dein Plan hält. Ein Absturz von −75 % „im Jahr X“ heißt: Der Kurs in diesem Jahr liegt 75 % unter dem des Vorjahres, danach erholt er sich schrittweise zum Modellkurs. Annahmen, keine Prognosen."]));
      } else if (tab === "own") {
        var J = Object.assign({}, I, { crashes: (I.crashes || []).concat(myCrashes.map(function (c) { return { year: c.year, depth: c.depth, recovery: c.recovery }; })) });
        var r2 = cfg.calc.run(J);
        body.appendChild(BN.ui.chart(lineCfg([{ label: "Plan", data: cfg.stress.value(plan), color: "grey" }, { label: "Mit deinen Crashs", data: cfg.stress.value(r2), color: "bad" }]), 260));
        var list = h("div", { class: "evlist" });
        myCrashes.forEach(function (c, i) {
          var view = { year: c.year, depth: c.depth * 100, recovery: c.recovery };
          var upd = function (k, v) { myCrashes[i] = Object.assign({}, c); myCrashes[i][k] = k === "depth" ? v / 100 : v; save(); draw(); };
          list.appendChild(h("div", { class: "evrow" }, ["Absturz im Jahr ", BN.ui.input({ id: "year", type: "year", label: "Jahr", min: BN.model.currentYear(), max: 2200 }, view, upd, true),
            " um ", BN.ui.input({ id: "depth", type: "pct", dec: 0, label: "Tiefe", min: 5, max: 95 }, view, upd, true),
            " , Erholung in ", BN.ui.input({ id: "recovery", type: "num", label: "Jahre", min: 1, max: 15, suffix: "Jahren" }, view, upd, true),
            h("button", { class: "lnk", onclick: function () { myCrashes.splice(i, 1); save(); draw(); } }, ["Entfernen"])]));
        });
        if (!myCrashes.length) list.appendChild(h("p", { class: "mut" }, ["Noch kein eigener Crash. Füge einen hinzu oder nimm eine Vorlage."]));
        body.appendChild(list);
        var y0 = BN.model.currentYear() + 1;
        var add = function (d, rec) { if (myCrashes.length >= 3) { BN.ui.toast("Höchstens 3 Crashs"); return; } myCrashes.push({ year: y0 + myCrashes.length * 2, depth: d, recovery: rec }); save(); draw(); };
        body.appendChild(h("div", { class: "chips" }, [h("button", { class: "btn", onclick: function () { add(0.5, 3); } }, ["+ Crash (bis 3)"]), h("span", { class: "mut" }, [" Vorlagen: "]),
          h("button", { class: "chip", onclick: function () { add(0.85, 3); } }, ["wie 2014/15"]), h("button", { class: "chip", onclick: function () { add(0.84, 3); } }, ["wie 2018"]), h("button", { class: "chip", onclick: function () { add(0.77, 2); } }, ["wie 2022"])]));
        body.appendChild(h("p", {}, [h("b", {}, ["Ergebnis: "]), cfg.stress.metric(r2) + (cfg.stress.success(r2) ? " – dein Plan hält." : " – dein Plan hält nicht.")]));
        function save() { S.I.userCrashes = myCrashes; BN.store.set("in:" + cfg.id, S.I); }
      } else {
        var go = h("button", { class: "btn pri", onclick: function () { go.textContent = "Rechne …"; go.disabled = true; setTimeout(function () { var t = Date.now(); mcs = [BN.stress.monteCarlo(cfg, I, true), BN.stress.monteCarlo(cfg, I)]; mcs.ms = Date.now() - t; draw(); }, 30); } }, [mc ? "Neu rechnen (2 × 10.000 Kursverläufe)" : "Monte Carlo starten (2 × 10.000 Kursverläufe)"]);
        body.appendChild(h("div", { class: "row" }, [go, mc ? h("span", { class: "mut sm" }, [" 20.000 Kursverläufe in " + (mcs.ms / 1000).toLocaleString("de-DE", { maximumFractionDigits: 1 }) + " Sekunden gerechnet."]) : null]));
        if (mc) {
          body.appendChild(BN.ui.tabs([{ id: "s", label: "Streng: " + Math.round(mcs[0].rate * 100) + "\u00a0%" }, { id: "p", label: "Power Law gilt weiter: " + Math.round(mcs[1].rate * 100) + "\u00a0%" }], function (t) { strict = t === "s"; draw(); }, strict ? "s" : "p"));
          body.appendChild(h("div", { class: "hero t-" + (mc.rate >= 0.8 ? "good" : mc.rate >= 0.5 ? "warn" : "bad") }, [h("div", { class: "hv" }, [Math.round(mc.rate * 100) + "\u00a0%"]), h("div", { class: "hl" }, [cfg.stress.mcLabel])]));
          if (mc.byTrend) body.appendChild(BN.ui.kpis([["Bitcoin wächst kaum noch", "unter einem Drittel des Power Law"], ["Bitcoin wächst etwa halb so stark", "ein bis zwei Drittel des Power Law"], ["Bitcoin wächst fast wie bisher", "über zwei Drittel des Power Law"]].map(function (x, i) {
            var q = mc.byTrend[i]; return { label: x[0], value: Math.round(q * 100) + "\u00a0%", sub: x[1], tone: q >= 0.8 ? "good" : q >= 0.5 ? "warn" : "bad" };
          })));
          var q = mc.q, log = cfg.stress.logScale, lo = null, ran = false, at = function (a) { return a; };
          if (log) {   // 0 € gibt es auf der logarithmischen Skala nicht: aufgebrauchte Verläufe laufen am unteren Rand weiter, statt abzubrechen
            var all = [].concat(q[0], q[2], q[4], cfg.stress.value(plan), mc.good, mc.bad).filter(function (v) { return v > 0; });
            var most = Math.max.apply(null, all), least = Math.min.apply(null, all);
            lo = Math.pow(10, Math.floor(Math.log10(Math.max(least, most / 1e4)) + 1e-9));
            at = function (a) { return a.map(function (v) { if (v == null) return v; if (v <= 0) ran = true; return Math.max(v, lo); }); };
          }
          var bandCfg = { type: "line", data: { labels: years, datasets: [
            { label: "90 %", data: at(q[4]), borderColor: "transparent", backgroundColor: "rgba(47,158,68,.18)", pointRadius: 0, fill: "+1" },
            { label: "10 bis 90 % der Verläufe", data: at(q[0]), borderColor: "transparent", backgroundColor: "rgba(47,158,68,.18)", pointRadius: 0, fill: false },
            { label: "Mitte (Median)", data: at(q[2]), borderColor: BN.ui.col("good"), pointRadius: 0, borderWidth: 2 },
            { label: "dein Plan (Kursmodell)", data: at(cfg.stress.value(plan)), borderColor: BN.ui.col("btc"), pointRadius: 0, borderWidth: 2 },
            { label: "ein guter Verlauf", data: at(mc.good), borderColor: BN.ui.col("blue"), borderDash: [4, 4], pointRadius: 0, borderWidth: 1.5 },
            { label: "ein schlechter Verlauf", data: at(mc.bad), borderColor: BN.ui.col("bad"), borderDash: [4, 4], pointRadius: 0, borderWidth: 1.5 }
          ] }, options: { plugins: { legend: { labels: { filter: function (it) { return it.text !== "90 %"; } } } }, scales: { x: {}, y: { type: log ? "logarithmic" : "linear", min: log ? lo : undefined, ticks: { callback: function (v) { if (log && !/^[13]/.test(v.toExponential())) return ""; return cfg.stress.axis ? cfg.stress.axis(v) : BN.fmt.short(v); } } } } } };
          body.appendChild(BN.ui.chart(bandCfg, 300));
          if (ran) body.appendChild(h("p", { class: "mut sm" }, ["Läuft eine Linie oder die Fläche am unteren Rand entlang, ist das Geld in diesen Verläufen aufgebraucht."]));
          var fy = 0, ly = years.length - 1, fmtv = cfg.stress.fmt || function (v) { return BN.fmt.money(v); };
          body.appendChild(BN.ui.kpis([
            { label: "Wert " + years[fy] + ", schlechte 10 %", value: fmtv(q[0][fy]) }, { label: "Wert " + years[fy] + ", Mitte", value: fmtv(q[2][fy]) }, { label: "Wert " + years[fy] + ", gute 10 %", value: fmtv(q[4][fy]) },
            { label: "Wert " + years[ly] + ", schlechte 10 %", value: fmtv(q[0][ly]) }, { label: "Wert " + years[ly] + ", Mitte", value: fmtv(q[2][ly]) }, { label: "Wert " + years[ly] + ", gute 10 %", value: fmtv(q[4][ly]) }
          ]));
          var own = I.model === "own";
          body.appendChild(h("p", { class: "mut sm" }, strict ?
            ["Der strenge Test nimmt an, dass das Power Law nicht gelten muss. In jedem Verlauf wächst Bitcoin auf lange Sicht irgendwo zwischen gar nicht mehr und so stark wie bisher, jede Stärke ist gleich wahrscheinlich. Der Kurs darf unter das untere Band fallen und jahrelang dort bleiben." +
              (cfg.stress.etf ? " ETFs bringen im Mittel deine eingetragene Rendite, schwanken aber und brechen manchmal um 30 % oder mehr ein, manchmal zusammen mit Bitcoin." : "") + " Das sind bewusst vorsichtige Annahmen, keine Vorhersage: Die Prozentzahl hilft vor allem beim Vergleichen von Plänen." + (own ? " Deine eigene Rendite geht hier nicht ein." : "")] :
            ["Hier gilt das Power Law in allen 10.000 Verläufen weiter. Gewürfelt wird die bisherige Schwankung darum herum, der Kurs bleibt zwischen unterem Band und 4× Fair Value und kehrt immer wieder zum Fair Value zurück." + (cfg.stress.etf ? " ETFs rechnen mit fester Rendite." : "") + " Das Ergebnis ist deshalb eher zu günstig." +
              (own ? " Deine eigene Rendite geht hier nicht ein: Auf lange Sicht steigen die Verläufe mit dem Power Law, meist deutlich stärker." : todayOn(I) ? " „Ab heutigem Kurs rechnen“ wirkt hier nicht, die Verläufe starten ohnehin beim heutigen Kurs." : "")]));
          body.appendChild(h("p", { class: "mut sm" }, ["Jeder Klick rechnet dieselben Verläufe, so ist ein Vergleich fair."]));
        }
      }
    }
    draw();
    BN.ui.modal("Stress-Test: Wie belastbar ist dein Plan?", body, { wide: true });
  }
  function confirmInline(where, text, ok) {
    var box = h("div", { class: "confirm" }, [text + " ", h("button", { class: "btn pri", onclick: function () { box.remove(); ok(); } }, ["Übernehmen"]), h("button", { class: "btn ghost", onclick: function () { box.remove(); } }, ["Abbrechen"])]);
    where.appendChild(box); return false;
  }

  /* ---------- Szenarien vergleichen ----------
     Dein Plan + bis zu 3 Szenarien. Ansichten: Duell (zwei nebeneinander, Punkt für Punkt), Tafel (alle in einer Tabelle),
     „Was bringt am meisten?“ (jede Angabe einzeln geändert, nach Wirkung sortiert) und beim Entnahmeplan „Verkaufen oder beleihen?“.
     Kennzahlen aus cfg.compareKpis ({label, value, n, better: 1 mehr ist besser | −1 weniger ist besser | 0 neutral}),
     Ziele und Änderungen aus cfg.scenario. */
  var CMP_CSS = [
    ".sc-chips{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:8px 0 12px}",
    ".sc-chip{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--line);border-radius:999px;padding:4px 6px 4px 12px;font-size:14px;background:var(--bg2)}",
    ".sc-chip i{width:10px;height:10px;border-radius:50%;display:inline-block}.sc-chip button{border:0;background:none;color:var(--mut);cursor:pointer;font-size:16px;padding:0 4px}",
    ".sc-duel-pick{display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);gap:10px;align-items:end;margin:8px 0}",
    ".sc-verdict{background:var(--bg2);border-radius:var(--r);padding:12px 14px;margin:10px 0;font-size:16px}.sc-verdict small{display:block;color:var(--mut);text-transform:uppercase;letter-spacing:.04em;font-size:12px}",
    ".sc-duel{display:grid;gap:0}.sc-row{display:grid;grid-template-columns:minmax(0,1fr) 7em minmax(0,1fr);gap:10px;align-items:center;padding:9px 4px;border-bottom:1px solid var(--line)}",
    ".sc-row .r{text-align:right}.sc-row small{display:block;color:var(--mut);font-size:12px}.sc-row b{font-variant-numeric:tabular-nums}.sc-row .mid{text-align:center;font-size:13px;color:var(--mut)}",
    ".sc-row .win{color:var(--good)}.sc-row .lose{color:var(--bad)}",
    ".sc-best{display:grid;gap:10px;margin:8px 0}.sc-card{border:1px solid var(--line);border-radius:var(--r);padding:10px 12px;display:grid;gap:6px}",
    ".sc-card .hd{display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px;align-items:baseline}.sc-card .hd b{font-size:15px}",
    ".sc-bar{display:grid;grid-template-columns:4.5em minmax(0,1fr) 9em;gap:8px;align-items:center;font-size:13px;color:var(--mut)}.sc-bar span.t{text-align:right;font-variant-numeric:tabular-nums;color:var(--ink)}",
    ".sc-bar .b{height:10px;border-radius:5px;background:var(--line);overflow:hidden}.sc-bar .b i{display:block;height:100%;border-radius:5px}",
    ".sc-h{font-size:13px;letter-spacing:.05em;text-transform:uppercase;margin:14px 0 2px}",
    ".sc-new{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(220px,100%),1fr));gap:8px;margin:6px 0 12px}",
    ".sc-new button{text-align:left;border:1px solid var(--line);border-radius:10px;background:var(--bg2);padding:8px 10px;cursor:pointer;color:var(--ink);font:inherit}",
    ".sc-new button small{display:block;color:var(--mut);font-size:12px;margin-top:2px}.sc-new button:hover{border-color:var(--acc)}",
    ".sc-3{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(220px,100%),1fr));gap:10px;margin:8px 0}",
    "table.data.cmp td.best{font-weight:700}table.data.cmp td small{display:block;font-size:12px;color:var(--mut)}"
  ].join("\n");
  function cmpCss() { if (document.getElementById("sc-css")) return; var st = document.createElement("style"); st.id = "sc-css"; st.textContent = CMP_CSS; document.head.appendChild(st); }

  // Feldnamen aus dem Formular (für „Was ist anders“)
  function fieldLabels(cfg, I) {
    var out = {};
    (function walk(list) { (list || []).forEach(function (f) { if (!f) return; if (f.items) walk(f.items); if (f.id && f.label) out[f.id] = f.label; }); })(cfg.fields ? cfg.fields(I) : []);
    out.model = "Kursmodell"; out.custom = "Eigene Kursannahmen"; out.events = "Lebensereignisse"; out.loans = "Kreditdaten"; out.crashes = "Crash";
    return out;
  }
  function fmtVal(v) {
    if (typeof v === "number") return BN.fmt.num(v, Math.abs(v) < 10 && v % 1 ? 4 : v % 1 ? 1 : 0).replace(/(,\d*?)0+$/, "$1").replace(/,$/, "");
    if (typeof v === "boolean") return v ? "an" : "aus";
    if (v == null) return "–";
    if (typeof v === "object") return "geändert";
    var md = BN.model.MODELS.find(function (m) { return m.id === v; }); return md ? md.label : String(v);
  }
  function diffText(cfg, A, B) {
    var opts = {}; (cfg.fields ? cfg.fields(B) : []).forEach(function (g) { (g.items || []).forEach(function (f) { if (f.type === "seg" && f.options && f.id !== "model") opts[f.id] = f.options; }); });
    var name = function (k, v) { var o = (opts[k] || []).find(function (x) { return x.v === v; }); return o ? "„" + o.l + "“" : fmtVal(v); };
    var lab = fieldLabels(cfg, B), out = [], lm = { run: "Rate weiterzahlen", payoff: "ablösen", off: "nicht mitrechnen" };
    Object.keys(Object.assign({}, A, B)).forEach(function (k) {
      if (k === "cur" || k === "userCrashes") return;
      if (JSON.stringify(A[k]) === JSON.stringify(B[k])) return;
      if (!lab[k]) return;
      if (k === "loanMode") { out.push(lab[k] + ": " + lm[B[k] || "run"] + " statt " + lm[A[k] || "run"]); return; }
      out.push(lab[k] + " " + name(k, B[k]) + (typeof B[k] === "object" && B[k] ? "" : " statt " + name(k, A[k])));
    });
    return out.length ? out.join(", ") : "keine Änderung";
  }

  function openCompare(cfg, S, startTab) {
    cmpCss();
    var SC = cfg.scenario || null, F = BN.fmt, colors = ["btc", "blue", "teal", "violet"];
    var saved = BN.store.get("cmp:" + cfg.id, null) || [];
    var V = [{ name: "Dein Plan", I: Object.assign({}, S.I) }].concat(saved.filter(function (v) { return v && v.I; }).slice(0, 3).map(function (v) { return Object.assign({}, v, { I: Object.assign({}, S.I, fillTax(Object.assign({}, current(cfg, v.I)))) }); }));   // Angaben, die ein älteres Szenario noch nicht kennt, sind wie im eigenen Plan
    var tab = startTab || (V.length > 1 ? "duel" : SC ? "best" : "duel"), L = 0, R = Math.min(1, V.length - 1), editing = null, goalId = null, mixShare = 0.5;
    var body = h("div");
    var cur = function (I) { return Object.assign({}, I, { cur: BN.state.cur }); };
    var run = function (I) { return cfg.calc.run(cur(I)); };
    var kpOf = function (r, I) { return (cfg.compareKpis || cfg.kpis)(r, I); };
    var X = { limit: function (I) { return cfg.stress ? BN.stress.limit(cfg, cur(I)).v : 0; } };
    var goalsOf = function (I) { var g = SC && SC.goals; return typeof g === "function" ? g(I) : (g || []); };
    function save() { BN.store.set("cmp:" + cfg.id, V.slice(1).map(function (v) { return { name: v.name, I: v.I, desc: v.desc || null }; })); }
    function descOf(v) { return v.desc || diffText(cfg, V[0].I, v.I); }
    function addVariant(name, I, desc) {
      if (V.length >= 4) { BN.ui.toast("Höchstens 3 Szenarien. Entferne zuerst eines."); return; }
      V.push({ name: name, I: I, desc: desc || null }); save(); L = 0; R = V.length - 1; editing = null; tab = "duel"; draw();
    }
    function same(a, b) {
      var year = function (v) { return v % 1 === 0 && v >= 1900 && v <= 2300; };
      if (year(a) && year(b)) return a === b;   // ein Jahr Unterschied zählt, auch wenn es weniger als 0,5 % sind
      return a === b || (a != null && b != null && Math.abs(a - b) <= Math.max(1e-9, Math.abs(a) * 0.005));
    }

    function draw() {
      BN.ui.clearCharts(); body.innerHTML = "";
      V[0].I = Object.assign({}, S.I);
      var tl = [{ id: "duel", label: "Duell" }, { id: "table", label: "Tafel" }];
      if (SC) tl.push({ id: "best", label: "Was bringt am meisten?" });
      if (SC && SC.sellOrBorrow) tl.push({ id: "sob", label: "Verkaufen oder beleihen?" });
      body.appendChild(BN.ui.tabs(tl, function (t) { tab = t; editing = null; draw(); }, tab));
      body.appendChild(h("div", { class: "sc-chips" }, V.map(function (v, i) {
        return h("span", { class: "sc-chip" }, [h("i", { style: "background:" + BN.ui.col(colors[i]) }), i ? h("button", { style: "color:var(--ink);font-size:14px;padding:0", title: "Szenario bearbeiten", onclick: function () { editing = i; draw(); } }, [v.name]) : v.name,
          i ? h("button", { "aria-label": "Szenario " + v.name + " entfernen", onclick: function () { V.splice(i, 1); save(); L = 0; R = Math.min(1, V.length - 1); editing = null; draw(); } }, ["×"]) : null]);
      }).concat([V.length < 4 ? h("button", { class: "btn", onclick: function () { editing = "new"; draw(); } }, ["+ Szenario"]) : null])));
      if (editing === "new") return creator();
      if (typeof editing === "number" && V[editing]) return editor(editing);
      if (tab === "best" && SC) best();
      else if (tab === "sob" && SC) sellOrBorrow();
      else if (V.length < 2) body.appendChild(h("div", { class: "card" }, [h("h3", {}, ["Noch kein Szenario"]),
        h("p", {}, ["Lege eine Variante deines Plans an, zum Beispiel " + (SC && SC.sellOrBorrow ? "weniger Entnahme" : "eine andere Sparrate") + " oder ein anderes Kursmodell. Dann siehst du Punkt für Punkt, was besser ist."]),
        h("button", { class: "btn pri", onclick: function () { editing = "new"; draw(); } }, ["+ Szenario"]),
        SC ? h("p", { class: "mut sm" }, ["Tipp: Unter „Was bringt am meisten?“ siehst du, welche Änderung am stärksten wirkt."]) : null]));
      else if (tab === "table") table();
      else duel();
      body.appendChild(h("p", { class: "mut sm" }, ["Gerechnet mit denselben Formeln wie die Rechner. Annahmen, keine Prognosen. Keine Anlage- oder Steuerberatung."]));
    }

    // ---- Neues Szenario
    function creator() {
      var I0 = V[0].I, g = goalsOf(I0).filter(function (x) { return !x.heavy; })[0], r0 = run(I0), box = h("section", { class: "card" }, [h("h3", {}, ["Was willst du ausprobieren?"])]);
      var nameIn = h("input", { placeholder: "Name (frei lassen: automatisch)", style: "max-width:320px" });
      box.appendChild(h("div", { class: "sc-new" }, [h("button", { onclick: function () {
        V.push({ name: nameIn.value || "Eigenes Szenario", I: Object.assign({}, I0) }); save(); editing = V.length - 1; L = 0; R = V.length - 1; draw();
      } }, [h("b", {}, ["Eigenes Szenario: alles frei ändern"]), h("small", {}, ["Startet als Kopie deines Plans. Danach änderst du jede Angabe."])])]));
      if (SC && SC.changes) {
        box.appendChild(h("p", { class: "sc-h" }, ["Oder schnell eine Angabe ändern" + (g ? " (Vorschau: " + g.name(r0, I0) + ", heute " + g.fmt(g.get(r0, I0, X)) + ")" : "")]));
        box.appendChild(h("div", { class: "sc-new" }, SC.changes(I0).map(function (c) {
          var J = Object.assign({}, I0, c.I), rv = g ? g.get(run(J), J, X) : null, rb = g ? g.get(r0, I0, X) : null;
          var tone = g && rv != null && rb != null && !same(rv, rb) ? ((rv - rb) * g.better > 0 ? "c-good" : "c-bad") : "mut";
          return h("button", { onclick: function () { addVariant(nameIn.value || c.label, J, c.label); } }, [h("b", {}, [c.label]), g ? h("small", { class: tone }, ["→ " + (rv == null ? "–" : g.fmt(rv))]) : null]);
        })));
      }
      box.appendChild(h("p", { class: "sc-h" }, ["Den Kurs anders annehmen"]));
      var models = BN.model.MODELS.filter(function (m) { return m.id !== I0.model || I0.custom; }).map(function (m) { return { label: "Kursmodell: " + BN.model.label(m.id, I0.ownReturn), I: { model: m.id, custom: null } }; });
      if (I0.model !== "own" && !BN.model.fromTodayLocked(I0)) models.unshift({ label: I0.fromToday ? "Ohne „Ab heutigem Kurs rechnen“" : "Ab heutigem Kurs rechnen", I: { fromToday: !I0.fromToday } });
      Object.keys(BN.model.TEMPLATES).forEach(function (k) { var t = BN.model.TEMPLATES[k]; if (k !== "zyklus") models.push({ label: "Eigene Annahmen: " + t.label, I: { model: "cycle", custom: Object.assign({ factor: 1, peakAdj: 0, correction: "cycle", dropPct: 70, damping: 0 }, t.custom) } }); });
      box.appendChild(h("div", { class: "sc-new" }, models.map(function (m) { return h("button", { onclick: function () { addVariant(nameIn.value || m.label, Object.assign({}, I0, m.I), m.label); } }, [h("b", {}, [m.label])]); })));
      box.appendChild(h("div", { class: "row" }, [h("label", {}, ["Name "]), nameIn, h("span", { class: "mut sm" }, ["Noch " + (4 - V.length) + " Szenario(s) frei. Gespeichert in diesem Rechner."]),
        h("button", { class: "btn ghost", onclick: function () { editing = null; draw(); } }, ["Abbrechen"])]));
      body.appendChild(box);
    }
    function editor(i) {
      var v = V[i], nm = h("input", { value: v.name, onchange: function () { v.name = nm.value || v.name; save(); } });
      var setV = function (id, val) { v.I[id] = val; id = BN.shared.etfInput(v.I, id); if (cfg.onInput) v.I = cfg.onInput(v.I, id) || v.I; fillTax(v.I); v.desc = null; save(); draw(); };
      body.appendChild(h("section", { class: "card" }, [h("h3", {}, ["Szenario bearbeiten"]),
        h("div", { class: "row" }, [h("label", {}, ["Name "]), nm, h("button", { class: "btn pri", onclick: function () { editing = null; L = 0; R = i; tab = "duel"; draw(); } }, ["Fertig, vergleichen"])]),
        h("p", { class: "mut sm" }, ["Anders als dein Plan: " + descOf(v)])]));
      body.appendChild(BN.ui.form(cfg.fields(v.I), v.I, setV));
    }

    // ---- Duell
    function duel() {
      if (R >= V.length) R = V.length - 1; if (L >= V.length) L = 0;
      var sel = function (val, on) { var s = h("select", { onchange: function () { on(+s.value); draw(); } }, V.map(function (v, i) { return h("option", { value: i, selected: i === val }, [v.name]); })); return s; };
      body.appendChild(h("div", { class: "sc-duel-pick" }, [h("div", { class: "fld" }, [h("label", {}, ["Links"]), sel(L, function (x) { L = x; })]), h("b", { style: "padding-bottom:8px" }, ["gegen"]),
        h("div", { class: "fld" }, [h("label", {}, ["Rechts"]), sel(R, function (x) { R = x; }), h("small", { class: "mut" }, [R ? "anders: " + descOf(V[R]) : ""])])]));
      var a = V[L], b = V[R], ra = run(a.I), rb = run(b.I), ka = kpOf(ra, a.I), kb = kpOf(rb, b.I), wa = 0, wb = 0, pts = 0, winsB = [], winsA = [];
      var rows = ka.map(function (k, j) {
        var kk = kb[j] || {}, mid = "anders", ca = "", cb = "";
        if (k.n != null && kk.n != null && k.better) {
          pts++;
          if (same(k.n, kk.n)) mid = "gleich";
          else if ((kk.n - k.n) * k.better > 0) { wb++; mid = (kk.n > k.n ? "mehr" : "weniger") + " →"; cb = "win"; ca = "lose"; winsB.push(k.label + " " + kk.value + " statt " + k.value); }
          else { wa++; mid = "← " + (k.n > kk.n ? "mehr" : "weniger"); ca = "win"; cb = "lose"; winsA.push(k.label + " " + k.value + " statt " + kk.value); }
        } else if (k.value === kk.value) mid = "gleich";
        return h("div", { class: "sc-row" }, [h("div", {}, [h("small", {}, [k.label]), h("b", { class: ca }, [k.value])]), h("div", { class: "mid" }, [mid]), h("div", { class: "r" }, [h("small", {}, [kk.label || k.label]), h("b", { class: cb }, [kk.value])])]);
      });
      var verdict = L === R ? "Links und rechts ist dasselbe Szenario." : wb > wa ? b.name + " gewinnt " + wb + " von " + pts + " Punkten: " + winsB.slice(0, 2).join(", ") + "." : wa > wb ? a.name + " gewinnt " + wa + " von " + pts + " Punkten: " + winsA.slice(0, 2).join(", ") + "." : "Unentschieden: " + wa + " zu " + wb + " Punkten.";
      body.appendChild(h("div", { class: "sc-verdict" }, [h("small", {}, ["Kurz gesagt"]), verdict]));
      body.appendChild(h("div", { class: "sc-duel" }, rows));
      body.appendChild(h("div", { class: "row" }, [R > 0 ? h("button", { class: "btn pri", onclick: function () { adopt(R); } }, ["Rechts als meinen Plan übernehmen"]) : null,
        R > 0 ? h("button", { class: "btn", onclick: function () { editing = R; draw(); } }, ["Rechts bearbeiten"]) : null]));
    }
    function adopt(i) {
      var was = S.I; S.I = Object.assign({}, V[i].I);
      Object.keys(SHARED).forEach(function (k) { var f = SHARED[k].ids[cfg.id]; if (f && JSON.stringify(was[f]) !== JSON.stringify(S.I[f])) BN.shared.push(cfg.id, f, S.I); });   // wie von Hand geändert
      BN.store.set("in:" + cfg.id, S.I); BN.holding.mark(cfg.id, S.I); BN.shared.mark(cfg.id, S.I); BN.ui.toast("„" + V[i].name + "“ ist jetzt dein Plan"); draw();
    }

    // ---- Tafel
    function table() {
      var res = V.map(function (v) { return run(v.I); }), kp = res.map(function (r, i) { return kpOf(r, V[i].I); });
      var head = h("tr", {}, [h("th", {}, ["Kennzahl"])].concat(V.map(function (v, i) { return h("th", { style: "color:" + BN.ui.col(colors[i]) }, [v.name]); })));
      var rows = [h("tr", {}, [h("td", {}, ["Was ist anders"])].concat(V.map(function (v, i) { return h("td", { class: "mut" }, [i ? descOf(v) : "Ausgangsplan"]); })))];
      kp[0].forEach(function (k, j) {
        var vals = kp.map(function (x) { return x[j] || {}; }), bestI = -1;
        if (k.better && vals.every(function (x) { return x.n != null; }) && !vals.every(function (x) { return same(x.n, vals[0].n); })) {
          bestI = 0; vals.forEach(function (x, i) { if ((x.n - vals[bestI].n) * k.better > 0) bestI = i; });
        }
        rows.push(h("tr", {}, [h("td", {}, [k.label])].concat(vals.map(function (x, i) {
          var d = i && x.n != null && vals[0].n != null && !same(x.n, vals[0].n) ? x.n - vals[0].n : null;
          var tone = d == null || !k.better ? "" : d * k.better > 0 ? "c-good" : "c-bad";
          return h("td", { class: (i === bestI ? "best " : "") + tone }, [x.value + (i === bestI ? " ★" : ""), d != null && k.better ? h("small", {}, [(d > 0 ? "+" : "−") + fmtDelta(Math.abs(d), x.value)]) : null]);
        }))));
      });
      var hk = SC && SC.headlineIdx != null ? SC.headlineIdx : kp[0].findIndex(function (k) { return k.better === 1 && k.n != null; }), lead = 0;
      if (hk >= 0 && (!kp[0][hk] || !kp[0][hk].better)) hk = -1;
      if (hk >= 0) kp.forEach(function (x, i) { if (x[hk] && x[hk].n != null && (kp[lead][hk].n == null || (x[hk].n - kp[lead][hk].n) * kp[0][hk].better > 0)) lead = i; });
      if (hk >= 0) body.appendChild(h("div", { class: "sc-verdict" }, [h("small", {}, [SC && SC.headline ? SC.headline : "Vorne"]), h("b", { style: "color:" + BN.ui.col(colors[lead]) }, [V[lead].name]), " · " + kp[lead][hk].label + " " + kp[lead][hk].value + (lead ? " statt " + kp[0][hk].value : "")]));
      body.appendChild(h("div", { class: "scroll" }, [h("table", { class: "data cmp", "data-keep": "all" }, [h("thead", {}, [head]), h("tbody", {}, rows)])]));
      body.appendChild(h("p", { class: "mut sm" }, ["★ bester Wert der Zeile. Grün besser, rot schlechter als dein Plan (erste Spalte)."]));
      var mode = BN.store.get("cmp:chart", "gap"), years = [];
      res.forEach(function (r) { r.rows.forEach(function (x) { if (years.indexOf(x.year) < 0) years.push(x.year); }); }); years.sort();
      var series = res.map(function (r) { var map = {}, vals = cfg.stress ? cfg.stress.value(r) : r.rows.map(function (x) { return x.value; }); r.rows.forEach(function (x, k) { map[x.year] = vals[k]; }); return map; });
      var sets = res.map(function (r, i) {
        if (mode === "gap" && i === 0) return null;
        return { label: V[i].name, data: years.map(function (y) { var v = series[i][y]; if (v == null) return null; if (mode === "gap") { var b = series[0][y]; return b == null ? null : v - b; } return v; }), borderColor: BN.ui.col(colors[i]), pointRadius: 0, borderWidth: 2, tension: 0.25 };
      }).filter(Boolean);
      body.appendChild(h("div", { class: "vg-h2 row" }, [h("h3", { style: "margin:0" }, ["Verlauf im Vergleich"]), BN.ui.tabs([{ id: "gap", label: "Abstand" }, { id: "abs", label: "Verlauf" }], function (t) { BN.store.set("cmp:chart", t); draw(); }, mode)]));
      if (V.length > 1 || mode === "abs") body.appendChild(BN.ui.chart({ type: "line", data: { labels: years, datasets: sets }, options: { scales: { y: { ticks: { callback: function (v) { return BN.fmt.short(v); } } } } } }, 260));
      body.appendChild(h("p", { class: "mut sm" }, [mode === "gap" ? "Vermögen je Jahr gegenüber „Dein Plan“ (Nulllinie)." : "Vermögen je Jahr."]));
    }
    function fmtDelta(d, sample) {
      if (/BTC/.test(sample)) return F.btc(d);
      if (/%/.test(sample)) return F.num(d * 100, 1) + " Punkte";
      if (/×/.test(sample)) return F.num(d, 2) + "×";
      if (/[€$]|CHF/.test(sample)) return F.money(d);
      return F.num(d, 0);
    }

    // ---- Was bringt am meisten?
    function best() {
      var I0 = V[0].I, goals = goalsOf(I0); if (!goals.length) return;
      var g = goals.find(function (x) { return x.id === goalId; }) || goals[0]; goalId = g.id;
      var box = h("section", { class: "card" }, [h("h3", {}, ["Welche Änderung hilft deinem Plan am meisten?"]), h("p", { class: "mut" }, ["Wir ändern jede Angabe einzeln und rechnen deinen Plan neu. Worauf soll es ankommen?"]),
        BN.ui.tabs(goals.map(function (x) { return { id: x.id, label: x.label }; }), function (id) { goalId = id; draw(); }, g.id)]);
      var r0 = run(I0), base = g.get(r0, cur(I0), X);
      box.appendChild(h("p", {}, ["Gemessen an: " + g.name(r0, I0) + ". Heute: " + g.fmt(base) + ". " + (g.better > 0 ? "Je höher, desto besser." : "Je niedriger, desto besser.")]));
      var list = SC.changes(I0).map(function (c) {
        var J = Object.assign({}, I0, c.I), v = g.get(run(J), cur(J), X);
        var eff = v == null && base == null ? 0 : v == null ? -Infinity : base == null ? Infinity : (v - base) * g.better;
        return { c: c, J: J, v: v, eff: eff };
      });
      var good = list.filter(function (x) { return x.eff > 0 && !same(x.v, base); }).sort(function (a, b) { return b.eff - a.eff; });
      var bad = list.filter(function (x) { return x.eff < 0 && !same(x.v, base); }).sort(function (a, b) { return a.eff - b.eff; });
      var groups = {}; list.forEach(function (x) { groups[x.c.group] = groups[x.c.group] || 0; if (good.indexOf(x) >= 0 || bad.indexOf(x) >= 0) groups[x.c.group]++; });
      var none = Object.keys(groups).filter(function (k) { return !groups[k]; });
      var maxAbs = Math.max.apply(null, [Math.abs(base || 0)].concat(list.map(function (x) { return Math.abs(x.v || 0); })).concat([1e-9]));
      var card = function (x, goodOne) {
        var d = x.v == null || base == null ? null : Math.abs(x.v - base);
        var bar = function (lab, val, col) { return h("div", { class: "sc-bar" }, [h("span", {}, [lab]), h("div", { class: "b" }, [h("i", { style: "width:" + Math.max(2, Math.round(Math.abs(val || 0) / maxAbs * 100)) + "%;background:" + col })]), h("span", { class: "t" }, [val == null ? "–" : g.fmt(val)])]); };
        return h("div", { class: "sc-card" }, [h("div", { class: "hd" }, [h("b", {}, [x.c.label]), h("span", { class: goodOne ? "c-good" : "c-bad" }, [d == null ? (goodOne ? "jetzt erreichbar" : "nicht mehr erreichbar") : g.diff(d) + (goodOne ? " besser" : " schlechter")]),
          goodOne && V.length < 4 ? h("button", { class: "lnk", onclick: function () { addVariant(x.c.label, x.J, x.c.label); } }, ["+ als Szenario"]) : null]),
          bar("heute", base, BN.ui.col("grey")), bar("damit", x.v, BN.ui.col(goodOne ? "good" : "bad"))]);
      };
      if (good.length) { box.appendChild(h("p", { class: "sc-h c-good" }, ["Das hilft am meisten"])); box.appendChild(h("div", { class: "sc-best" }, good.map(function (x) { return card(x, true); }))); }
      if (bad.length) { box.appendChild(h("p", { class: "sc-h c-bad" }, ["Das schwächt deinen Plan"])); box.appendChild(h("div", { class: "sc-best" }, bad.map(function (x) { return card(x, false); }))); }
      if (!good.length && !bad.length) box.appendChild(h("p", {}, ["Keine der Änderungen bewegt dieses Ziel."]));
      if (none.length && (good.length || bad.length)) box.appendChild(h("p", { class: "mut" }, ["Kaum Wirkung: " + none.join(", ")]));
      box.appendChild(h("p", { class: "mut sm" }, ["Jede Karte ist eine einzelne Änderung an deinem Plan. Grau ist dein Plan heute, farbig das Ergebnis mit der Änderung. „+ als Szenario“ legt die Änderung als Variante an; im Duell siehst du dann alle Folgen auf einen Blick."]));
      body.appendChild(box);
    }

    // ---- Verkaufen oder beleihen? (Entnahmeplan gegen BBD und eine Mischung)
    function sellOrBorrow() {
      var I0 = cur(V[0].I), B = BN.calc.bbd, E = BN.calc.entnahme, bbdIn = Object.assign({}, B.DEFAULTS, BN.store.get("in:bbd", {}));
      var y0 = I0.startYear || BN.model.currentYear() + 1;
      var common = { startYear: y0, years: I0.years, model: I0.model, ownReturn: I0.ownReturn, fromToday: I0.fromToday, custom: I0.custom, cur: I0.cur };
      var f0 = E.run(I0).startDefl;   // Bedarf in heutiger Kaufkraft: beim Start schon um die Inflation gestiegen
      var loan = function (btc, inc, extra) { return B.run(Object.assign({}, bbdIn, common, { btc: btc, income: inc * f0, inflation: I0.inflationOn ? I0.inflation : 0, events: [], overrides: {}, reinvestMode: "off", wealthTax: false }, extra || {})); };
      var sell = function (btc, need, extra) { return E.run(Object.assign({}, I0, { btc: btc, need: need, tranchesOn: false }, extra || {})); };
      // Mischung: so viel Bitcoin zum Verkaufen, dass der Verkaufsteil genau bis zum Ende reicht
      var s = mixShare, needS = I0.need * s, lo = 0, hi = I0.btc;
      if (!sell(hi, needS).ok) lo = hi; else for (var k = 0; k < 30; k++) { var mid = (lo + hi) / 2; if (sell(mid, needS).ok) hi = mid; else lo = mid; }
      var mixSellBtc = Math.min(I0.btc, hi), mixLoanBtc = Math.max(0, I0.btc - mixSellBtc);
      var rS = sell(I0.btc, I0.need), rB = loan(I0.btc, I0.need), rMS = sell(mixSellBtc, needS), rML = loan(mixLoanBtc, I0.need - needS);
      var endP = rS.rows[rS.rows.length - 1].price, endY = rS.endYear;
      var lastB = rB.rows[rB.rows.length - 1], lastML = rML.rows[rML.rows.length - 1];
      var col = [
        { name: "Verkaufen", live: rS.totals.net, btc: rS.totals.btcLeft, net: rS.totals.valueLeft, cost: rS.totals.tax + rS.totals.wealthTax, costTxt: "Steuern" },
        { name: "Beleihen", live: rB.totals.income, miss: rB.totals.shortfall, btc: lastB.btc, net: rB.totals.net, cost: rB.totals.interest, costTxt: "Zinsen" },
        { name: "Mischung, " + Math.round(s * 100) + " % verkaufen", live: rMS.totals.net + rML.totals.income, miss: rML.totals.shortfall, btc: rMS.totals.btcLeft + lastML.btc, net: rMS.totals.valueLeft + rML.totals.net, cost: rMS.totals.tax + rMS.totals.wealthTax + rML.totals.interest, costTxt: "Steuern und Zinsen" }
      ];
      // gleicher Crash für alle: −75 % im ersten Jahr, Erholung in 4 Jahren
      var cr = { crashes: (I0.crashes || []).concat([{ year: y0, depth: 0.75, recovery: 4 }]) };
      var cS = sell(I0.btc, I0.need, cr), cB = loan(I0.btc, I0.need, cr), cMS = sell(mixSellBtc, needS, cr), cML = loan(mixLoanBtc, I0.need - needS, cr);
      var reach = function (r) { return r.ok ? "Geld reicht bis " + r.endYear : "Geld reicht nur bis " + (r.reachYear || r.startYear - 1); };
      var ltv = function (r) { return "LTV " + F.pct(r.maxLtv.v) + " (Margin Call " + r.input.mc + " %)"; };
      var risk = [reach(cS), ltv(cB), (mixSellBtc > 0 ? reach(cMS) + " · " : "") + (mixLoanBtc > 0 ? ltv(cML) : "")];
      var bestOf = function (key, dir) { var b = 0; col.forEach(function (c, i) { if ((c[key] - col[b][key]) * dir > 0) b = i; }); return b; };
      var bN = bestOf("net", 1), bC = bestOf("cost", -1), bBtc = bestOf("btc", 1);
      var pays = bbdIn.payMode === "pay", other = bbdIn.interestFrom === "other";
      var box = h("section", { class: "card" });
      box.appendChild(h("p", { class: "mut" }, ["Für alle gleich: " + F.btc(I0.btc) + ", " + F.money(I0.need * f0) + " im Jahr ab " + y0 + (I0.inflationOn ? " (steigt mit der Inflation)" : "") + ", " + I0.years + " Jahre, " + BN.model.label(I0.model, I0.ownReturn) + (todayOn(I0) ? " ab heutigem Kurs" : "") + ". Übernommen aus diesem Plan, Kreditbedingungen (Zins " + F.num(+bbdIn.rate, 1) + " %, Margin Call " + bbdIn.mc + " %, Zinsen " + (!pays ? "anwachsend" : other ? "jährlich aus anderem Einkommen gezahlt" : "jährlich aus der Auszahlung gezahlt") + ") aus dem BBD-Rechner."]));
      box.appendChild(h("div", { class: "sc-3" }, [
        h("div", { class: "kpi" }, [h("span", { class: "kl" }, ["Verkaufen · Entnahmeplan"]), h("small", {}, ["Du verkaufst jedes Jahr so viel Bitcoin, wie du brauchst. Keine Schulden, kein Margin Call. Steuern je nach Land und Haltefrist."])]),
        h("div", { class: "kpi" }, [h("span", { class: "kl" }, ["Beleihen · Buy. Borrow. Die."]), h("small", {}, ["Du behältst alle Bitcoin und lebst von einem Kredit. " + (!pays ? "Zinsen wachsen mit" : other ? "Die Zinsen zahlst du zusätzlich aus anderem Einkommen" : "Die Zinsen gehen von der Auszahlung ab") + ", im Crash steigt der LTV. Dafür bleibt der ganze Bestand."])]),
        h("div", { class: "kpi" }, [h("span", { class: "kl" }, ["Mischung · " + Math.round(s * 100) + " % aus Verkauf"]), h("small", {}, [F.btc(mixSellBtc) + " zum Verkaufen, den Rest beleihen. Der Verkaufsteil reicht genau bis zum Ende, für den Rest nimmst du weniger Kredit auf."])])]));
      box.appendChild(h("div", { class: "row" }, [h("span", { class: "kl" }, ["Anteil aus Verkauf"]), BN.ui.tabs([{ id: 0.25, label: "25 %" }, { id: 0.5, label: "50 %" }, { id: 0.75, label: "75 %" }], function (v) { mixShare = v; draw(); }, mixShare)]));
      var tr = function (lab, f, bi) { return h("tr", {}, [h("td", {}, [lab])].concat(col.map(function (c, i) { return h("td", { class: i === bi ? "best" : "" }, [f(c) + (i === bi ? " ★" : "")]); }))); };
      box.appendChild(h("div", { class: "scroll" }, [h("table", { class: "data cmp", "data-keep": "all" }, [h("thead", {}, [h("tr", {}, [h("th", {}, ["Was zählt"])].concat(col.map(function (c) { return h("th", {}, [c.name]); })))]),
        h("tbody", {}, [tr("Zum Leben", function (c) { return F.money(c.live) + (c.miss > 0.5 ? " (für Zinsen fehlen " + F.money(c.miss) + ")" : ""); }, -1), tr("Bitcoin " + endY, function (c) { return F.btc(c.btc, 2); }, bBtc), tr("Nettovermögen " + endY, function (c) { return F.money(c.net); }, bN),
          tr("Kosten", function (c) { return F.money(c.cost) + " " + c.costTxt; }, bC),
          h("tr", {}, [h("td", {}, ["Risiko im Crash", h("small", { class: "mut", style: "display:block" }, ["−75 % im ersten Jahr, Erholung in 4 Jahren"])])].concat(risk.map(function (t) { return h("td", {}, [t]); })))])])]));
      var diffNet = col[1].net - col[0].net;
      box.appendChild(h("div", { class: "sc-verdict" }, [h("small", {}, ["Der Unterschied in einem Satz"]),
        (pays && !other ? "Verkaufen gibt dir " + F.money(col[0].live) + " zum Leben, Beleihen nach Abzug der Zinsen " + F.money(col[1].live) + (col[1].miss > 0.5 ? ", und für die Zinsen fehlen noch " + F.money(col[1].miss) : "") + "." : "Beide geben dir rund " + F.money(col[0].live) + " zum Leben" + (pays ? ", beim Beleihen zahlst du die Zinsen aber zusätzlich aus anderem Einkommen." : ".")) + " Beleihen lässt dir am Ende " + F.money(Math.abs(diffNet)) + (diffNet >= 0 ? " mehr" : " weniger") + ", weil die Bitcoin bleiben, kostet aber " + F.money(col[1].cost) + " Zinsen" + (cB.ok ? "." : " und gerät im Crash über den Margin Call.") +
        " Verkaufen kostet " + F.money(col[0].cost) + " Steuern und hat keinen Margin Call, der Bestand schrumpft aber auf " + F.btc(col[0].btc, 2) + "."]));
      var years = rS.rows.map(function (x) { return x.year; });
      var netS = rS.rows.map(function (x) { return x.valueLeft; }), netB = rB.rows.map(function (x) { return x.net; }), netM = rMS.rows.map(function (x, i) { return x.valueLeft + (rML.rows[i] ? rML.rows[i].net : 0); });
      box.appendChild(h("h3", {}, ["Nettovermögen über die Jahre"]));
      box.appendChild(BN.ui.chart({ type: "line", data: { labels: years, datasets: [
        { label: "Verkaufen", data: netS, borderColor: BN.ui.col("btc"), pointRadius: 0, borderWidth: 2 },
        { label: "Beleihen", data: netB, borderColor: BN.ui.col("blue"), pointRadius: 0, borderWidth: 2 },
        { label: "Mischung", data: netM, borderColor: BN.ui.col("teal"), pointRadius: 0, borderWidth: 2, borderDash: [5, 4] }] },
        options: { scales: { y: { ticks: { callback: function (v) { return BN.fmt.short(v); } } } } } }, 260));
      box.appendChild(h("div", { class: "row" }, [h("a", { class: "btn", href: "#bbd" }, ["Beleihen im BBD-Rechner öffnen"]), cfg.stress ? h("button", { class: "btn", onclick: function () { openStress(cfg, S, "mc"); } }, ["Chancen berechnen (Monte Carlo)"]) : null]));
      body.appendChild(box);
    }

    draw();
    BN.ui.modal("Szenarien vergleichen", body, { wide: true, onClose: function () { location.hash = "#" + cfg.id; BN.route(true); } });
  }

  /* ---------- Bericht ---------- */
  function openReport(cfg, S, I) {
    var res = cfg.calc.run(I), body = h("div", { class: "report" });
    var fields = cfg.fields(I), lines = [];
    body.appendChild(h("p", { class: "mut" }, ["Erstellt am " + new Date().toLocaleDateString("de-DE") + " · Kurs heute " + BN.fmt.money(BN.model.spot(BN.state.cur)) + " · Modell: " + BN.model.label(I.model, I.ownReturn) + (todayOn(I) ? " ab heutigem Kurs" : "") + (I.custom ? " mit eigenen Annahmen" : "")]));
    var hero = cfg.hero(res, I);
    body.appendChild(h("h3", {}, [hero.label + ": " + hero.value]));
    lines.push(cfg.title, hero.label + ": " + hero.value);
    body.appendChild(h("h3", {}, ["Annahmen"]));
    var ul = h("ul");
    fields.forEach(function (g) { g.items.forEach(function (x) {
      if (x.show && !x.show(I)) return; var v = I[x.id]; if (v == null || typeof v === "object") return;
      var s = x.options ? (x.options.find(function (o) { return String(o.v) === String(v); }) || {}).l : x.type === "check" ? (v ? "ja" : "nein") : x.type === "money" ? BN.fmt.money(v) : x.type === "pct" ? BN.fmt.num(v, x.dec > 1 ? x.dec : 1) + "\u00a0%" : x.type === "btc" ? BN.fmt.btc(v, 4) : String(v) + (x.suffix ? " " + x.suffix : "");
      ul.appendChild(h("li", {}, [x.label + ": " + s])); lines.push(x.label + ": " + s);
    }); });
    body.appendChild(ul);
    body.appendChild(h("h3", {}, ["Ergebnis"]));
    var k = cfg.kpis(res, I); body.appendChild(BN.ui.kpis(k)); k.forEach(function (x) { lines.push(x.label + ": " + x.value); });
    var hv = cfg.holds ? cfg.holds(I, res) : null;
    if (hv) { body.appendChild(h("h3", {}, ["Hält der Plan?"])); hv.nodes.forEach(function (n) { body.appendChild(n); }); if (hv.extra) body.appendChild(h("p", {}, [hv.extra])); lines = lines.concat("", hv.lines, hv.extra || [], ""); }
    if (cfg.stress) {
      var ov = BN.stress.overview(cfg, I);
      body.appendChild(h("h3", {}, ["Stress-Test"]));
      body.appendChild(h("ul", {}, ov.list.map(function (s) { lines.push(s.label + ": " + s.metric); return h("li", {}, [(s.ok ? "✓ " : "✗ ") + s.label + " (" + s.desc + "): " + s.metric]); })));
    }
    var ww = BN.waswaere.report(cfg.id, I); if (ww) { body.appendChild(h("p", {}, [ww])); lines.push(ww); }
    body.appendChild(h("h3", {}, ["Jahr für Jahr"]));
    var cols = cfg.columns(res, I, function () { }).filter(function (c) { return c.def !== false; });
    var rows = cfg.rows ? cfg.rows(res) : res.rows;
    body.appendChild(h("div", { class: "scroll" }, [h("table", { class: "data", "data-even": "" }, [h("thead", {}, [h("tr", {}, cols.map(BN.ui.colHead))]),
      h("tbody", {}, rows.map(function (r, i) { return h("tr", {}, cols.map(function (c) { return h("td", {}, [String(c.fmt(r, i))]); })); }))])]));
    lines.push("", cols.map(function (c) { return c.label; }).join("\t"));
    rows.forEach(function (r, i) { lines.push(cols.map(function (c) { return c.fmt(r, i); }).join("\t")); });
    body.appendChild(h("p", { class: "disc" }, ["Projektion, keine Prognose. Keine Anlage-, Steuer- oder Rechtsberatung."]));
    BN.ui.modal("Bericht: " + cfg.title, body, { wide: true, buttons: [
      h("button", { class: "btn", onclick: function () { BN.ui.copyText(lines.join("\n")); } }, ["Als Text kopieren"]),
      h("button", { class: "btn pri", onclick: function () { document.body.classList.add("printing"); try { window.print(); } catch (e) { BN.ui.toast("Drucken ist hier gesperrt – nutze „Als Text kopieren“ oder öffne die App auf dem Umbrel."); } setTimeout(function () { document.body.classList.remove("printing"); }, 500); } }, ["Drucken / PDF"])
    ] });
  }
})(typeof window !== "undefined" ? window : globalThis);
