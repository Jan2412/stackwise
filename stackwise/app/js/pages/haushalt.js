/* Haushaltsplan (Pro) – Seitenkonfiguration */
(function () {
  var F = BN.fmt, C = BN.calc.haushalt;
  var mon = function () { return F.sym() + "/Monat"; };
  var we = function (I) { return I.partner ? "Euer" : "Dein"; };

  // Ohne Mieteinnahmen, etwa im selbst bewohnten Haus, ist nur von Renten die Rede
  var earns = function (I) { return +I.sideJob > 0 && +I.sideYears > 0; };
  var incTxt = function (I, sep) {
    var a = ["Renten"].concat(+I.rent > 0 ? ["Miete"] : [], earns(I) ? ["Nebenverdienst"] : []);
    return sep ? a.join(sep) : a.length > 1 ? a.slice(0, -1).join(", ") + " und " + a[a.length - 1] : a[0];
  };

  // Beim Einschalten des Verkaufs: Wert, Wertänderung und zugeordnete Kredite aus dem Gesamtvermögen
  var startSale = function (I) {
    var V = BN.vermoegen, x = V && V.homeForCalc(V.data(), new Date()); if (!x) return;
    if (!(+I.homeValue > 0)) I.homeValue = Math.round(x.value * BN.model.fx(BN.state.cur) / BN.model.fx("EUR"));
    if (x.growth != null && I.homeGrowth === C.DEFAULTS.homeGrowth) I.homeGrowth = x.growth;
    I.homeLoans = x.loans;
  };

  // Mit Partner: Jahr des gemeinsamen Ruhestands und wie alt der Partner dann ist
  var joint = function (I) {
    var cy = BN.model.currentYear(), n = Math.max(1, I.retireAge - I.age);
    return { year: cy + n, age2: +(I.partnerAge == null ? I.age : I.partnerAge) + n };
  };

  // Dasselbe ohne Bitcoin, für alle, die ihn nur als Bonus sehen
  var noBtc = BN.planhalt.noBtc, hasBtc = BN.planhalt.hasBtc;
  var bonus = function (I) {
    if (!hasBtc(I)) return "";
    var o = C.run(noBtc(I));
    return " Ganz ohne Bitcoin " + (o.ok ? "reicht es auch, dann bleiben am Ende " + F.money(o.totals.wealthEnd) + "." : o.firstGap <= o.retireYear ? "fehlt schon im ersten Ruhestandsjahr Geld." : "reicht es bis " + o.reachYear + ".");
  };

  var shifts = function (I) { return capped(I) || I.btcShift === "need"; }, capped = function (I) { return I.btcShift === "retire" || I.btcShift === "step"; };
  // Wohin das Umgeschichtete geht
  var AIM = { cash: "Tagesgeld", bond: "Anleihen" }, aim = function (I) { return AIM[I.shiftTo] || "ETFs"; }, calm = function (I) { return shifts(I) && !!AIM[I.shiftTo]; };
  var planText = function (I) {
    return I.btcShift === "need" ? "Umschichten nach Bedarf" + (AIM[I.shiftTo] ? " in " + aim(I) : "") : shifts(I) ? "Bitcoin höchstens " + F.num(I.btcMax, 0) + "\u00a0%" + (I.btcShift === "step" ? " ab " + (I.btcFrom || BN.model.currentYear() + 1) + " schrittweise" : " ab dem Ruhestand") + (AIM[I.shiftTo] ? ", Rest in " + aim(I) : "") : "nicht eingerechnet";
  };
  var dyn = C.isDyn;
  var spendText = function (I) { return F.money(I.need) + (dyn(I) ? " · mindestens " + F.money(BN.dynamik.range(I)[0]) : +I.cutPct > 0 ? " · −" + F.num(I.cutPct, 0) + "\u00a0% in knappen Jahren" : ""); };
  var sells = function (I) { return !!I.sellHome; };
  var sellYear = function (I) { return I.sellWhen === "year" && +I.sellYear ? Math.max(BN.model.currentYear() + 1, +I.sellYear) : joint(I).year; };
  // Kredite, die der Verkauf ablöst: die der Immobilie zugeordneten, sonst alle
  var homeLoans = function (I) { return (I.loans || []).filter(function (x) { return !I.homeLoans || I.homeLoans.indexOf(x.id) >= 0; }); };
  // Läuft beim Verkauf noch eine Zinsbindung, oder ist ihr Ende unbekannt?
  var fixedThen = function (I) { return homeLoans(I).some(function (x) { return !x.fixEnd || x.fixEnd >= sellYear(I) + "-01"; }); };
  // Vorschlag aus den Töpfen „Für später ausgeben“ in „Mein Plan“; ob sie fürs Haus sind, weiß nur der Nutzer
  var fundBtn = function (id, key) {
    return function (I, set) {
      var A = BN.anlageplan, V = BN.vermoegen, x = A && V ? A.spendPots(A.data(), V.data().items, new Date(), V.toEur) : null, v = x ? Math.round(x[key] * BN.model.fx(BN.state.cur) / BN.model.fx("EUR")) : 0;
      if (!(v > 0) || Math.abs((+I[id] || 0) - v) < 0.5) return null;
      return BN.ui.h("button", { type: "button", class: "mine", onclick: function () { set(id, v); } }, ["Aus „Mein Plan“ einsetzen: " + F.money(v) + " (" + x.names.join(", ") + ")"]);
    };
  };
  var saleText = function (r, I) {
    var s = r.sale;
    if (!s) return !sells(I) ? "" : +I.homeValue > 0 ? " Der Verkauf der Immobilie liegt nach dem Planende " + r.endYear + " und zählt deshalb nicht." : " Der Verkauf der Immobilie zählt noch nicht mit: Trag unter „Immobilie verkaufen“ ein, was sie heute wert ist.";
    return " Der Verkauf der Immobilie bringt " + s.year + " nach Kosten" + (s.debt > 0 ? " und Restschuld " : " ") + F.money(s.net) + (+I.homeRent > 0 ? ", danach " + (I.partner ? "zahlt ihr" : "zahlst du") + " Miete (heute " + F.money(I.homeRent) + " im Monat)." : ". Die Miete danach fehlt noch in " + (I.partner ? "euren" : "deinen") + " Angaben.");
  };
  // Sätze beim Ergebnis: Was wurde umgeschichtet, wie oft gespart?
  var measures = function (r, I) {
    var t = r.totals, a = saleText(r, I), first = r.rows.find(function (x) { return x.cut > 0; }), s = r.rows.filter(function (x) { return x.shift > 0; });
    if (s.length) a += " Der Plan schichtet " + (s.length > 1 ? "zwischen " + s[0].year + " und " + s[s.length - 1].year : s[0].year) + " insgesamt " + F.money(t.shift) + " aus Bitcoin in " + aim(I) + " um" + (t.shiftTax >= 0.5 ? ", davon gehen " + F.money(t.shiftTax) + " Steuer ab" : "") + ".";
    else if (shifts(I) && hasBtc(I)) a += " Umschichten muss der Plan nie, " + (I.btcShift === "need" ? "außerhalb von Bitcoin liegt schon genug." : "Bitcoin bleibt unter dem Höchstanteil.");
    var sec = I.btcShift === "need" && hasBtc(I) && r.rows.find(function (x) { return x.year === r.retireYear; });
    if (sec && sec.secured != null) a += " Anfang " + r.retireYear + " liegen damit " + (sec.secured >= 1 ? "mindestens 100" : F.num(sec.secured * 100, 0)) + "\u00a0% des Geldes, das bis zum Planende nötig ist, außerhalb von Bitcoin.";
    if (dyn(I)) {
      var liv = r.rows.filter(function (x) { return x.retired; }), lows = liv.reduce(function (a, x) { return x.living < a.living ? x : a; }, liv[0]), top = liv.reduce(function (a, x) { return x.living > a.living ? x : a; }, liv[0]);
      if (first) a += " Die Ausgaben passen sich an: In " + (t.cutYears === 1 ? "einem Jahr" : t.cutYears + " Jahren") + " liegen sie unter " + (I.partner ? "eurem" : "deinem") + " normalen Betrag, am niedrigsten " + lows.year + " mit " + F.money(lows.living) + " im Monat (heutige Kaufkraft).";
      else a += " Die Ausgaben passen sich an, kürzen " + (I.partner ? "müsst ihr" : "musst du") + " bei diesem Kursverlauf aber nie.";
      if (top && top.living > I.need * 1.005) a += " Im besten Jahr sind es " + F.money(top.living) + ".";
    } else if (first) a += " In " + (t.cutYears === 1 ? "einem Jahr (" + first.year + ")" : t.cutYears + " Jahren, zum ersten Mal " + first.year + ",") + " wird es knapp, dann rechnet er mit " + F.num(I.cutPct, 0) + "\u00a0% weniger Ausgaben.";
    else if (+I.cutPct > 0) a += " Sparen " + (I.partner ? "müsst ihr" : "musst du") + " dabei in keinem Jahr.";
    return a;
  };

  BN.calcPage({
    id: "haushalt", title: "Haushaltsplan", group: "Rechner", pro: true,
    lead: "Bitcoin, ETF, Renten und Miete in einem Plan: Wer bezahlt im Ruhestand was – und reicht es bis zum Schluss?",
    help: "<p>Bis zum Ruhestand sparst du in Bitcoin und ETFs – vom laufenden Jahr zählen die Monate, die noch kommen; die Rate dieses Monats steckt schon in deinem Bestand. Bitcoin kaufst du dabei zum Kurs vom 1. Januar des jeweiligen Jahres (im laufenden Jahr zum heutigen Kurs), der ETF-Sparbetrag zählt im Schnitt ab der Jahresmitte, weil du monatlich sparst. Mit Partner gibt es einen gemeinsamen Beginn, den du als dein Alter angibst: Bis dahin laufen alle Sparraten weiter, ab dann deckt der Plan den Bedarf für euch beide. Die Renten können für jede Person ab einem anderen Alter beginnen. Ab dem Ruhestand deckt der Plan euren Bedarf jedes Jahr in fester Reihenfolge: zuerst Renten, Miete und Nebenverdienst, dann Tagesgeld oder Anleihen aus dem Umschichten, Verkäufe aus ETF und weiteren Anlagen, erst danach Bitcoin (zum Kurs vom 1. Januar). Was dann noch fehlt, ist die <b>Lücke</b>. Im Ruhestand gibst du das Geld übers Jahr verteilt aus, deshalb rechnet der Plan die Entnahme aus dem Depot zur Jahresmitte.</p><p>Unter „Bitcoin umschichten“ kannst du einen Teil von Bitcoin umschichten, nach Bedarf oder mit einem festen Höchstanteil. Was am 1. Januar zu viel in Bitcoin liegt, verkauft der Plan, zieht die Steuer ab und legt den Rest in ETFs, Tagesgeld oder Anleihen an, je nachdem, was du wählst. </p><p>Unter „Ausgaben im Ruhestand“ legst du fest, ob der Bedarf immer gleich bleibt, in knappen Jahren um einen Prozentsatz sinkt oder sich jedes Jahr dynamisch ans Vermögen anpasst, mit einem Mindestbetrag, den der Plan nie unterschreitet.</p>" +
      "<p>Laufende Kredite aus dem Gesamtvermögen kommen ab dem Ruhestand zum Bedarf dazu, mit Zinsbindung und Sondertilgungen, bis zur letzten Zahlung. Verkaufst du die Immobilie, löst der Erlös ihre Kredite ab. Kreditraten steigen nicht mit der Inflation. Auf Wunsch löst der Plan die Restschuld am 1. Januar des ersten Ruhestandsjahres ab. Vor dem Ruhestand zahlst du die Rate aus deinem laufenden Haushalt.</p><p>Bedarf, Renten und Miete gibst du in heutiger Kaufkraft an; sie steigen mit der Inflation. Mieteinnahmen vor dem Ruhestand fließen in deinen laufenden Haushalt, nicht ins Vermögen. Überschüsse im Ruhestand (Einkünfte größer als Bedarf) fließen ins Depot. Steuern sind stark vereinfacht: ein pauschaler Abzug auf Renten und Miete (Standard 0), ein Satz auf den Gewinnanteil bei ETF-Verkäufen (Standard 26,375 % mit 30 % Teilfreistellung, also 18,46 %; Gewinne vor Planbeginn zählen nicht) und einer für Bitcoin (0 % = in Deutschland nach einem Jahr Haltedauer steuerfrei). Den Rentenbeginn berechnet der Plan aus Geburtsjahr, Geburtsmonat und Rentenalter, im ersten Jahr zählen nur die Monate ab dort. Ohne Geburtsmonat zählt das ganze Jahr. Steht im Bescheid ein anderer Monat, trägst du ihn ein, dann gilt er. Statt mit der Inflation können die Renten auch um einen eigenen Satz steigen. Der Plan läuft, bis beide das Planungsalter erreicht haben; Renten laufen bis zum Ende weiter (keine Hinterbliebenen-Regeln).</p><p>Die Krankenversicherung zwischen Ruhestand und Rente trägst du je Person extra ein. Sie kommt bis zum jeweiligen Rentenalter zum Bedarf dazu und steigt mit der Inflation. Ab der Rente gehen die Beiträge von der Rente ab. Trag die Renten deshalb nach Abzügen ein oder stell den Abzug auf Renten ein.</p><p>Die eingetragene Rente gilt für Beiträge bis zum Rentenalter. Beginnt der Ruhestand früher, schätzt der Plan die kleinere Rente: Es zählt, was heute schon erreicht ist, und vom Rest der Anteil der Jahre bis zum Ruhestand. Ist der heutige Stand nicht eingetragen, nimmt der Plan gleichmäßige Beiträge ab 20 an.</p>",
    calc: C,
    holds: BN.planhalt.view,
    // Beim Einschalten ist der Partner zunächst so alt wie du, alles andere trägst du ein
    onInput: function (I, id) { if (id === "spendMode" && I.spendMode === "dyn" && I.dynMin == null) I.dynMin = Math.round(I.need * C.DYN.min / 50) * 50; if (id === "shiftTo") I.calmReturn = C.CALM[I.shiftTo] || null; if (id === "btcShift" && I.btcShift === "step" && !(I.btcFrom > BN.model.currentYear())) I.btcFrom = BN.model.currentYear() + 1; if (id === "sellHome" && I.sellHome) startSale(I); if (id === "sellWhen" && I.sellWhen === "year" && !(I.sellYear > BN.model.currentYear())) I.sellYear = joint(I).year; if (id === "partner" && I.partner && I.partnerBirthYear == null) { I.partnerBirthYear = I.birthYear; I.partnerAge = I.age; } return I; },
    // Der eigene Bestand umfasst alle Wallets, solange keine dem Partner zugeordnet ist
    hint: function (I, v) {
      if (!I.partner || !(I.partnerBtc > 0) || v.partnerBtc != null || !(v.btc > 0) || !BN.holding.same("btc", I.btc, v.btc) || BN.ledger.store.wallets().length < 2) return null;
      return ["Dein Bestand enthält alle deine Wallets. Gehört eine davon deinem Partner, zählt sie hier doppelt. Trag beim Partner dann nur ein, was in Stackwise noch fehlt, oder ordne die Wallets im ", BN.ui.h("a", { href: "#steuer" }, ["Steuerplaner"]), " zu (Zusammenveranlagung)."];
    },
    loans: { word: "Ruhestand", rows: function (r) {
      return [
        { label: "Geld reicht bis", n: r.ok ? r.endYear : r.reachYear, better: 1, exact: true, diff: function (d) { return Math.abs(d) + (Math.abs(d) === 1 ? " Jahr " : " Jahre ") + (d > 0 ? "länger" : "kürzer"); }, fmt: function (v) { return v < r.retireYear ? "reicht nicht" : String(v); } },
        { label: "Lücke gesamt", n: r.totals.gap, better: -1, fmt: F.money },
        { label: we(r.input) + " Vermögen am Planende (heutige Kaufkraft)", wealth: true, n: r.totals.wealthEndReal - (r.input.loanMode === "run" && r.loan ? r.loan.left : 0) / r.endDefl, better: 1, fmt: F.money }
      ];
    } },
    sentence: function (I) {
      var J = joint(I), s = ["Ich bin Jahrgang ", { f: "birthYear" }, " (" + I.age + " Jahre), habe ", { f: "btc" }, " und ", { f: "etf" }, " in ETFs. Ich spare ", { f: "btcSave" }, " in Bitcoin und ", { f: "etfSave" }, " in ETFs. "].concat(I.partner ?
        ["Wir gehen gemeinsam in den Ruhestand, wenn ich ", { f: "retireAge" }, " bin (" + J.year + ", mein Partner ist dann " + J.age2 + "), und brauchen dann "] :
        ["Mit ", { f: "retireAge" }, " gehe ich in den Ruhestand und brauche dann "], [{ f: "need" }, " (heutige Kaufkraft). Ab ", BN.pensionFrom(I, false), " bekomme ich ", { f: "pension1" }, " Rente"], +I.rent > 0 ? [", dazu ", { f: "rent" }, " Mieteinnahmen."] : ["."]);
      if (I.partner) s = s.concat([" Mein Partner ist Jahrgang ", { f: "partnerBirthYear" }, " (" + I.partnerAge + " Jahre), hat ", { f: "partnerBtc" }, ", spart ", { f: "partnerBtcSave" }, " in Bitcoin und bekommt ab ", BN.pensionFrom(I, true), " ", { f: "pension2" }, " Rente."]);
      if (sells(I)) s = s.concat([(I.partner ? " Unsere" : " Meine") + " Immobilie verkaufe ich " + sellYear(I) + (+I.homeRent > 0 ? ", danach " + (I.partner ? "zahlen wir " : "zahle ich ") + F.money(I.homeRent) + " Miete im Monat (heutiger Betrag)." : ".")]);
      return s.concat([" Rechne bis Alter ", { f: "planAge" }, "."]);
    },
    fields: function (I) {
      var cy = BN.model.currentYear();
      return [
        { label: "Über dich", items: [
          { id: "birthYear", label: "Dein Geburtsjahr", type: "year", min: cy - 100, max: cy - 18, note: cy + " wirst du " + I.age + "." },
          { id: "retireAge", suffix: "", label: I.partner ? "Gemeinsamer Ruhestand ab (dein Alter)" : "Ruhestand ab Alter", type: "num", min: 30, max: 110, help: I.partner ? "Gilt für euch beide. Bis dahin laufen alle Sparraten." : "" },
          { id: "planAge", suffix: "", label: "Planungsalter", type: "num", min: 50, max: 120, help: "Bis zu diesem Alter soll das Geld reichen." }
        ] },
        { label: "Ausgaben im Ruhestand", inSimple: true, sub: spendText, items: [
          { id: "need", both: dyn(I), label: dyn(I) ? "Normaler Betrag pro Monat (heutige Kaufkraft)" : "Bedarf im Ruhestand pro Monat (heutige Kaufkraft)", type: "money", suffix: mon(), min: 0 },
          { id: "spendMode", label: "Ausgaben", type: "seg", options: [{ v: "fix", l: "Fest" }, { v: "dyn", l: "Dynamisch" }],
            note: function (I) { return dyn(I) ? "Jeden 1. Januar rechnet der Plan neu, wie viel das Vermögen bis zum Planende hergibt." : "Der Plan rechnet jedes Jahr mit demselben Bedarf, nur die Inflation kommt dazu."; },
            help: "Dynamisch heißt: In schlechten Jahren gibt der Plan weniger aus, in guten wieder den normalen Betrag. Jedes Jahr rechnet er aus, welchen Betrag sich das Vermögen zusammen mit Renten, Miete und Nebenverdienst bis zum Planende leisten kann, wenn es 1 % über der Inflation wächst. Die Idee stammt von Vanguard Dynamic Spending und dem darauf aufbauenden Generalized Dynamic Spending. Dort wird ein Prozentsatz des Depots entnommen. Hier zählen auch spätere Renten und Kredite, deshalb weicht die Formel davon ab. Kreditraten, eigene Miete und Krankenversicherung bleiben immer gleich." },
          { id: "dynMin", label: "Mindestens pro Monat (heutige Kaufkraft)", type: "money", suffix: mon(), min: 0, show: dyn, note: function (I) { return +I.dynMin > +I.need ? "Das liegt über dem normalen Betrag. Der Plan rechnet deshalb immer mit " + F.money(I.need) + "." : "Darunter geht der Plan nie, auch wenn das Geld dann früher ausgeht."; }, help: "Was " + (I.partner ? "ihr" : "du") + " zum Leben auf jeden Fall " + (I.partner ? "braucht" : "brauchst") + ", ohne Kreditraten, eigene Miete nach einem Verkauf und die Krankenversicherung bis zur Rente. Die rechnet der Plan extra. Trägst du unter „Lebensereignisse“ ab einem Jahr einen anderen Bedarf ein, ändert sich der Mindestbetrag im selben Verhältnis." },
          { id: "dynMore", label: "In guten Jahren höchstens mehr", type: "pct", dec: 0, min: 0, max: 100, show: dyn, note: function (I) { return +I.dynMore > 0 ? "Bis zu " + F.money(I.need * (1 + I.dynMore / 100)) + " im Monat. Das Geld reicht dadurch etwas seltener." : "0 % heißt: nie mehr als der normale Betrag."; } },
          { id: "dynSwing", label: "Änderung pro Jahr höchstens", type: "pct", dec: 0, min: 1, max: 50, show: dyn, note: "Gegenüber dem Vorjahr, nach oben und unten.", help: "Je kleiner, desto besser lassen sich die Ausgaben planen. Je größer, desto schneller reagiert der Plan auf schlechte Jahre und desto öfter reicht das Geld." },
          { id: "dynUse", label: "Vermögen darf verbraucht werden zu", type: "pct", dec: 0, min: 0, max: 100, show: dyn, note: function (I) { return +I.dynUse >= 100 ? "Bis zum Planungsalter darf alles ausgegeben sein." : "Der Plan versucht, " + F.num(100 - I.dynUse, 0) + " % des Vermögens zu erhalten, und spart dafür früher."; }, help: "Bei 100 % plant er so, dass das Vermögen bis zum Planungsalter aufgebraucht sein darf. Bei 0 % versucht er, es in heutiger Kaufkraft zu erhalten. Der Mindestbetrag geht immer vor." },
          { id: "cutPct", label: "In knappen Jahren weniger ausgeben", type: "pct", dec: 0, min: 0, max: 60, show: function (I) { return !dyn(I); }, note: +I.cutPct > 0 ? "Aus " + F.money(I.need) + " werden dann " + F.money(I.need * (1 - I.cutPct / 100)) + " im Monat." : "0 % heißt: Die Ausgaben bleiben immer gleich.",
            help: "Knapp ist ein Jahr, wenn das Vermögen am 1. Januar für alles, was nach Renten und Miete bis zum Planende noch zu zahlen ist, nur mit mehr als 2 % Rendite über der Inflation reichen würde. Dann senkt der Plan den Bedarf in diesem Jahr um den Prozentsatz. Kreditraten, eigene Miete und Krankenversicherung bleiben gleich. Erholt sich das Vermögen, gilt wieder der volle Bedarf." }
        ] },
        { label: "Bitcoin", items: [
          { id: "btc", mine: true, label: "Bitcoin heute", type: "btc", dec: 4, min: 0, max: 10000 },
          { id: "btcSave", label: "Sparrate Bitcoin pro Monat", type: "money", suffix: mon(), min: 0 },
          { id: "btcBasis", label: "Einstandswert deines Bestands", type: "money", min: 0, help: "Nur für die Steuer auf Bitcoin-Gewinne nötig." }
        ] },
        { label: "ETF und weitere Anlagen", open: false, items: [
          { id: "etf", mine: true, label: "ETF-Depot heute", type: "money", min: 0 },
          { id: "etfSave", mine: true, label: "Sparrate ETF pro Monat", type: "money", suffix: mon(), min: 0 },
          { id: "etfReturn", label: "ETF-Rendite p. a.", type: "pct", dec: 1, min: -10, max: 20 },
          { id: "other", mine: true, label: "Weitere Anlagen (Tagesgeld, Anleihen …)", type: "money", min: 0 },
          { id: "otherReturn", label: "Rendite weitere Anlagen", type: "pct", dec: 1, min: -10, max: 20 },
          { id: "saveIncrease", label: "Sparraten steigen jährlich um", type: "pct", dec: 1, min: 0, max: 20 }
        ] },
        { label: "Renten und Miete", inSimple: true, open: false, sub: function (I) { return F.money(I.pension1) + " ab " + (BN.rente.startText(I) || I.pensionAge1) + (I.rent ? " · Miete " + F.money(I.rent) : ""); }, items: [
          { id: "pension1", label: "Deine Rente pro Monat (heutige Kaufkraft)", type: "money", suffix: mon(), min: 0, help: BN.PENSION_HELP },
          BN.pensionHave(false)].concat(BN.pensionStart(false), [
          { id: "rent", mine: true, label: "Mieteinnahmen netto pro Monat", type: "money", suffix: mon(), min: 0 },
          BN.pensionCut()], BN.pensionIndex(), [
          { id: "rentIndex", label: "Miete steigt mit der Inflation", type: "check" }
        ]) },
        { label: "Partner", inSimple: true, open: !!I.partner, sub: function (I) { return I.partner ? I.partnerAge + " Jahre · " + F.num(I.partnerBtc || 0, 4) + " BTC · Rente " + F.money(I.pension2) + " ab " + (BN.rente.startText(I, true) || I.pensionAge2) : "ohne"; }, items: [
          { id: "partner", label: "Mit Partner planen", type: "check" },
          { id: "partnerBirthYear", label: "Geburtsjahr Partner", type: "year", min: cy - 100, max: cy - 18, note: "Wird " + cy + " " + I.partnerAge + ".", show: function (I) { return I.partner; } },
          { id: "pension2", label: "Rente Partner pro Monat (heutige Kaufkraft)", type: "money", suffix: mon(), min: 0, show: function (I) { return I.partner; } },
          BN.pensionHave(true)].concat(BN.pensionStart(true), [
          { id: "partnerBtc", mine: true, label: "Bitcoin Partner heute", type: "btc", dec: 4, min: 0, max: 10000, show: function (I) { return I.partner; } },
          { id: "partnerBtcSave", label: "Sparrate Bitcoin Partner pro Monat", type: "money", suffix: mon(), min: 0, show: function (I) { return I.partner; }, help: "Läuft bis zum gemeinsamen Ruhestand." }
        ]) },
        { label: "Nebenverdienst im Ruhestand", inSimple: true, open: false, sub: function (I) { return earns(I) ? F.money(I.sideJob) + " im Monat bis " + (joint(I).year + +I.sideYears - 1) : "nicht eingerechnet"; }, items: [
          { id: "sideJob", label: "Nebenverdienst netto pro Monat", type: "money", suffix: mon(), min: 0, help: "Zum Beispiel Teilzeit oder ein Minijob in den ersten Jahren, in heutiger Kaufkraft und nach Abzügen" + (I.partner ? ", für euch beide zusammen" : "") + ". Er steigt mit der Inflation und senkt, was aus dem Vermögen kommt. Bist du über den Job krankenversichert, trag die Krankenversicherung bis zur Rente entsprechend niedriger ein. Zusätzliche Rentenansprüche daraus zählen nicht mit." },
          { id: "sideYears", suffix: "Jahre", label: "So lange ab dem Ruhestand", type: "num", min: 0, max: 40, show: function (I) { return +I.sideJob > 0; }, note: function (I) { return earns(I) ? "Von " + joint(I).year + " bis " + (joint(I).year + +I.sideYears - 1) + "." : "0 heißt: Der Nebenverdienst zählt nicht."; } }
        ] },
        { label: "Bitcoin umschichten", inSimple: true, open: false, sub: planText, items: [
          { id: "btcShift", label: "Aus Bitcoin umschichten", type: "seg", options: [{ v: "off", l: "Nein" }, { v: "need", l: "Nach Bedarf" }, { v: "retire", l: "Fest ab Ruhestand" }, { v: "step", l: "Fest, schrittweise" }],
            note: function (I) { return I.btcShift === "need" ? "Der Plan sichert " + (I.partner ? "euren" : "deinen") + " Bedarf ab: Je näher das Vermögen an dem liegt, was bis zum Planende nötig ist, desto mehr geht am 1. Januar in " + aim(I) + ". Was darüber hinausgeht, bleibt in Bitcoin." : I.btcShift === "retire" ? "Bis " + joint(I).year + " bleibt alles in Bitcoin. Dann verkauft der Plan an jedem 1. Januar, was über dem Höchstanteil liegt, und legt es in " + aim(I) + " an." : I.btcShift === "step" ? "Der erlaubte Anteil sinkt jedes Jahr ein Stück, bis er " + joint(I).year + " beim Höchstanteil ist. Was darüber liegt, geht am 1. Januar in " + aim(I) + "." : "Verkauft wird Bitcoin erst, wenn ETF und weitere Anlagen aufgebraucht sind."; },
            help: "Ist fast das ganze Vermögen in Bitcoin, hängt der Ruhestand an einem einzigen Kurs. Deshalb kann der Plan nach guten Jahren einen Teil verkaufen und in ETFs, Tagesgeld oder Anleihen anlegen. „Nach Bedarf“ hat keinen festen Anteil: Der Plan rechnet jedes Jahr aus, wie viel Geld nach Renten, Miete und künftigen Sparraten bis zum Planende nötig ist, wenn es 1 % über der Inflation wächst. Reicht das Vermögen, legt er 80 % dieses Betrags außerhalb von Bitcoin an. Reicht es noch nicht, schichtet er entsprechend weniger um, denn dann braucht der Plan das Wachstum von Bitcoin. „Fest“ heißt: Bitcoin macht höchstens den Anteil aus, den du einträgst. Steigt Bitcoin stark weiter, bleibt am Ende weniger übrig. Zurückgekauft wird nicht." },
          { id: "btcMax", label: "Höchstanteil Bitcoin am Vermögen", type: "pct", dec: 0, min: 0, max: 100, show: capped, note: "Welcher Anteil am besten trägt, zeigt der Vergleich unter dem Plan." },
          { id: "btcFrom", label: "Beginn", type: "year", min: cy + 1, max: cy + 60, show: function (I) { return I.btcShift === "step"; }, note: "Erstes Jahr, in dem umgeschichtet wird." },
          { id: "shiftTo", label: "Umschichten in", type: "seg", options: [{ v: "etf", l: "ETFs" }, { v: "cash", l: "Tagesgeld" }, { v: "bond", l: "Anleihen" }], show: shifts,
            note: function (I) { return I.shiftTo === "cash" ? "Schwankt nicht, wächst aber oft kaum stärker als die Preise." : I.shiftTo === "bond" ? "Schwanken deutlich weniger als ETFs, bringen auf Dauer aber meist auch weniger." : "Schwanken stärker, bringen auf Dauer aber meist mehr."; },
            help: "Gemeint sind bei ETFs dein Aktien-Depot mit der ETF-Rendite, bei Anleihen zum Beispiel ein Anleihen-ETF. Was in Tagesgeld oder Anleihen liegt, gibt der Plan im Ruhestand als Erstes aus. So kann dein ETF-Depot länger weiterwachsen. Im strengen Zufallstest schwanken Aktien-ETFs um rund 17 % im Jahr, Anleihen um 6 % und Tagesgeld gar nicht. Deine Sparrate geht weiter in ETFs." },
          { id: "calmReturn", label: "Zinsen im Jahr", type: "pct", dec: 1, min: 0, max: 15, show: calm, note: function (I) { return "Vor Steuern." + (C.calmTax(I) > 0 ? " Nach " + F.num(C.calmTax(I) * 100, 1) + " % Steuer bleiben " + F.num(C.calmRate(I) * (1 - C.calmTax(I)), 1) + " %." : "") + (C.calmRate(I) * (1 - C.calmTax(I)) < I.inflation ? " Das ist weniger als die Inflation." : ""); }, help: "Vorgegeben sind 2 % für Tagesgeld und 3 % für Anleihen. Das sind Annahmen für viele Jahre, keine aktuellen Angebote. Versteuert werden die Zinsen jedes Jahr, ohne Sparerpauschbetrag." }
        ] },
        { label: "Immobilie verkaufen", inSimple: true, open: sells(I), sub: function (I) { return sells(I) ? sellYear(I) + " · " + F.money(I.homeValue) + " · dann Miete " + F.money(I.homeRent) : "nicht geplant"; }, items: [
          { id: "sellHome", label: "Selbst bewohnte Immobilie verkaufen und zur Miete wohnen", type: "check", help: "Der Plan verkauft die Immobilie am 1. Januar, zieht Kosten und Restschuld ab und legt den Rest an. Ab dann kommt die Miete zum Bedarf dazu. Unter dem Plan siehst du den Vergleich mit dem Behalten." },
          { id: "sellWhen", label: "Zeitpunkt", type: "seg", show: sells, options: [{ v: "retire", l: "Zum Ruhestand" }, { v: "year", l: "In einem bestimmten Jahr" }], note: function (I) { return "Verkauf am 1. Januar " + sellYear(I) + "." + (I.sellWhen === "year" ? "" : " Verschiebst du den Ruhestand, wandert der Verkauf mit."); } },
          { id: "sellYear", label: "Jahr des Verkaufs", type: "year", min: cy + 1, max: cy + 80, show: function (I) { return sells(I) && I.sellWhen === "year"; } },
          { id: "homeValue", mine: true, label: "Wert der Immobilie heute", type: "money", min: 0, show: sells },
          { id: "homeGrowth", label: "Wertänderung der Immobilie pro Jahr", type: "pct", dec: 1, min: -10, max: 15, show: sells, help: "Vor Abzug der Inflation. So viel wie die Inflation heißt: Der Wert bleibt in heutiger Kaufkraft gleich." },
          { id: "sellCost", label: "Kosten des Verkaufs", type: "pct", dec: 1, min: 0, max: 30, show: sells, help: "In Prozent des Verkaufspreises, zum Beispiel für Makler und Löschung der Grundschuld. Eine Steuer auf den Gewinn rechnet der Plan nicht. In Deutschland ist der Verkauf einer durchgehend selbst bewohnten Immobilie meist steuerfrei. War sie zwischendurch vermietet und liegt der Kauf weniger als zehn Jahre zurück, frag nach." },
          { id: "sellPenalty", label: "Vorfälligkeitsentschädigung", type: "money", min: 0, show: function (I) { return sells(I) && fixedThen(I); }, note: "Betrag im Jahr des Verkaufs. Er zählt nur, solange die Zinsbindung läuft.", help: "Löst du den Kredit während der Zinsbindung ab, verlangt die Bank dafür meist Geld. Wie viel, hängt vom Zinsunterschied, der Restschuld und der Restlaufzeit ab. Frag die Bank nach einer Schätzung. Zehn Jahre nach der vollständigen Auszahlung kannst du mit sechs Monaten Frist kündigen, dann fällt nichts an." },
          { id: "homeRent", label: "Miete danach pro Monat (heutiger Betrag)", type: "money", suffix: mon(), min: 0, show: sells, help: "Kaltmiete für eine passende Wohnung, in heutigen Preisen. Heizung, Strom und Nebenkosten zahlst du auch als Eigentümer, sie gehören in den Bedarf." },
          { id: "homeRentRise", label: "Miete steigt pro Jahr um", type: "pct", dec: 1, min: 0, max: 15, show: sells },
          { id: "homeCost", label: "Eigentümerkosten, die wegfallen, pro Monat", type: "money", suffix: mon(), min: 0, show: sells, help: "Zum Beispiel Instandhaltung und nicht umlegbares Hausgeld, in heutiger Kaufkraft. Trag nur ein, was in deinem Bedarf steckt, denn der Plan zieht es dort ab. Die Kreditrate gehört nicht dazu, sie fällt von selbst weg." },
          { id: "homeFund", label: "Rücklage fürs Haus, die dann frei wird", type: "money", min: 0, show: sells, extra: fundBtn("homeFund", "have"), help: "Geld, das du für Reparaturen zurückgelegt hast und das nicht schon bei ETF oder weiteren Anlagen steht. Der Plan rechnet mit dem heutigen Betrag, weil du bis zum Verkauf auch davon ausgibst." },
          { id: "homeFundSave", label: "Rate für diese Rücklage pro Monat", type: "money", suffix: mon(), min: 0, show: function (I) { return sells(I) && sellYear(I) < joint(I).year; }, extra: fundBtn("homeFundSave", "rate"), help: "Ab dem Verkauf bis zum Ruhestand geht diese Rate in ETFs. Sondertilgungen gehören nicht hierher. Stehen sie beim Kredit, zählt der Plan sie nach dem Verkauf von selbst als frei." },
          { id: "sellTo", label: "Erlös anlegen in", type: "seg", show: sells, options: [{ v: "etf", l: "ETF" }, { v: "other", l: "Weitere Anlagen" }, { v: "btc", l: "Bitcoin" }],
            note: function (I) { var l = homeLoans(I).map(function (x) { return x.name; }); return l.length ? "Vorher löst der Erlös ab: " + l.join(", ") + "." + (!I.homeLoans && l.length > 1 ? " Kein Kredit ist einer selbst bewohnten Immobilie zugeordnet, deshalb zählen alle. Zuordnen kannst du sie im Gesamtvermögen." : "") : "Laufende Kredite stehen nicht im Plan, der ganze Erlös wird angelegt."; } }
        ] },
        BN.kvFields("Ruhestand"),
        BN.loanFields("Ruhestand"),
        Object.assign(BN.modelFields(), { inSimple: true }),
        { label: "Inflation und Steuern", open: false, sub: function (I) { return F.num(I.inflation, 1) + " % Inflation"; }, items: [
          { id: "inflation", label: "Inflation p. a.", type: "pct", dec: 1, min: 0, max: 20 },
          { id: "taxIncome", label: "Abzug auf Renten, Miete, Einkommen", type: "pct", dec: 1, min: 0, max: 60, help: "Pauschal für Steuern und Sozialabgaben. 0 %, wenn du Renten und Miete schon nach Abzügen eingetragen hast." }
        ].concat(BN.shared.etfFields(I), [
          { id: "taxBtc", label: "Steuer auf Bitcoin-Gewinne", type: "pct", dec: 1, min: 0, max: 60, note: I.hold === false && BN.shared.isDE(I) ? "Gilt für alles, was bis Ende 2026 gekauft ist." : null, help: "0 % passt in Deutschland, wenn du beim Verkauf alles länger als ein Jahr hältst. Dieser Rechner prüft das nicht für jeden Kauf einzeln." },
          BN.shared.holdField()
        ]) }
      ];
    },
    hero: function (r, I) {
      var W = we(I), t, last = r.rows[r.rows.length - 1];
      if (r.ok) {
        t = W + " Geld deckt den Bedarf bis Alter " + I.planAge + (I.partner ? " (beide)" : "") + ". " + incTxt(I) + " tragen " + F.pct(r.incomeShare, 0) + " davon, am Ende bleiben " + F.money(r.totals.wealthEnd) + " (heutige Kaufkraft " + F.money(r.totals.wealthEndReal) + ")." + measures(r, I) + bonus(I) + BN.pensionCutText(I, r.retireYear);
        return { value: "Alter " + I.planAge, label: W + " Geld reicht bis zum Planungsalter", tone: "good", text: t };
      }
      var gapRow = r.rows.find(function (x) { return x.year === r.firstGap; });
      var before = r.firstGap <= r.retireYear;
      t = "Ab " + r.firstGap + " (Alter " + gapRow.age + ") reichen " + incTxt(I, ", ") + " und Ersparnisse nicht mehr. Bis " + last.year + " fehlen insgesamt " + F.money(r.totals.gap) + ". Mehr sparen, später in den Ruhestand gehen oder den Bedarf senken hilft – der Stress-Test zeigt, was am meisten bringt." + measures(r, I) + bonus(I) + BN.pensionCutText(I, r.retireYear);
      var share = (r.firstGap - r.retireYear) / Math.max(1, r.endYear - r.retireYear + 1);
      return { value: before ? "–" : String(r.reachYear), label: before ? "Schon im ersten Ruhestandsjahr fehlt Geld" : W + " Geld reicht bis " + r.reachYear + " (Alter " + (gapRow.age - 1) + ")", tone: share >= 0.8 ? "warn" : "bad", text: t };
    },
    kpis: function (r, I) {
      return [
        { label: "Vermögen zum Ruhestand (" + r.retireYear + ")", value: F.money(r.wealthRetire), sub: "heutige Kaufkraft " + F.money(r.wealthRetireReal) },
        { label: incTxt(I, " + ") + " decken", value: F.pct(r.incomeShare, 0), sub: "des Bedarfs im Ruhestand" + (r.loan && r.loan.pay > 0 && I.loanMode === "run" ? " samt Kreditraten" : "") + (r.totals.kv > 0 ? (r.loan && r.loan.pay > 0 && I.loanMode === "run" ? " und" : " samt") + " Krankenversicherung" : "") },
        { label: "Vermögen am Ende (" + r.endYear + ")", value: F.money(r.totals.wealthEnd), sub: "heutige Kaufkraft " + F.money(r.totals.wealthEndReal) },
        { label: "Lücke gesamt", value: F.money(r.totals.gap), sub: r.ok ? "keine Lücke" : "ab " + r.firstGap, tone: r.ok ? "good" : "bad" }
      ];
    },
    compareKpis: function (r, I) {
      return [
        { label: "Reicht bis", value: r.ok ? "Planungsalter (" + r.endYear + ")" : String(r.reachYear), n: r.ok ? r.endYear : r.reachYear, better: 1 },
        { label: "Vermögen zum Ruhestand", value: F.money(r.wealthRetire), n: r.wealthRetire, better: 1 },
        { label: incTxt(I, " + ") + " decken", value: F.pct(r.incomeShare, 0), n: r.incomeShare, better: 1 },
        { label: "Vermögen am Ende", value: F.money(r.totals.wealthEnd), n: r.totals.wealthEnd, better: 1 },
        { label: "Lücke gesamt", value: F.money(r.totals.gap), n: r.totals.gap, better: -1 }
      ];
    },
    scenario: {
      headline: "Am meisten Vermögen", headlineIdx: 3,
      goals: [
        { id: "limit", label: "Mehr Puffer im Crash", heavy: true, name: function () { return "Belastungsgrenze"; }, get: function (r, I, X) { return Math.round(X.limit(I) * 100); }, fmt: function (v) { return v > 0 ? "bis −" + v + "\u00a0%" : "kein Puffer"; }, diff: function (v) { return v + " Punkte"; }, better: 1 },
        { id: "reach", label: "Geld reicht länger", name: function () { return "Geld reicht bis"; }, get: function (r) { return r.ok ? r.endYear : r.reachYear; }, fmt: function (v) { return String(v); }, diff: function (v) { return v + (v === 1 ? " Jahr" : " Jahre"); }, better: 1 },
        { id: "end", label: "Mehr am Ende", name: function (r) { return "Vermögen am Ende (" + r.endYear + ")"; }, get: function (r) { return r.totals.wealthEnd; }, fmt: F.money, diff: F.money, better: 1 }
      ],
      changes: function (I) {
        var n = function (v) { return F.num(v, 4).replace(/,?0+$/, "").replace(/^$/, "0"); }, b2 = Math.round(((+I.btc || 0) + 0.05) * 1e4) / 1e4, who = I.partner ? " (dein Alter)" : "";
        return [
          { group: "Bitcoin-Bestand", label: n(b2) + " statt " + n(+I.btc || 0) + " BTC" + (I.partner ? " (Person 1)" : ""), I: { btc: b2 } },
          { group: "Monatlicher Bedarf", label: "Bedarf " + F.money(Math.round(I.need * 0.9)) + " statt " + F.money(I.need) + " im Monat", I: { need: Math.round(I.need * 0.9) } },
          { group: "Monatlicher Bedarf", label: "Bedarf " + F.money(Math.round(I.need * 1.1)) + " statt " + F.money(I.need) + " im Monat", I: { need: Math.round(I.need * 1.1) } },
          { group: "Arbeiten bis", label: "Arbeiten bis " + (+I.retireAge + 2) + " statt " + I.retireAge + who, I: { retireAge: +I.retireAge + 2 } },
          { group: "Arbeiten bis", label: "Arbeiten bis " + (I.retireAge - 2) + " statt " + I.retireAge + who, I: { retireAge: Math.max(+I.age, I.retireAge - 2) } },
          { group: "ETF-Sparrate", label: "ETF-Sparrate " + F.money(Math.round(I.etfSave * 1.5)) + " statt " + F.money(I.etfSave), I: { etfSave: Math.round(I.etfSave * 1.5) } },
          { group: "ETF-Sparrate", label: "ETF-Sparrate " + F.money(Math.round(I.etfSave * 0.5)) + " statt " + F.money(I.etfSave), I: { etfSave: Math.round(I.etfSave * 0.5) } }
        ];
      }
    },
    charts: function (r, I) {
      var ui = BN.ui, rr = r.rows.filter(function (x) { return x.retired; });
      if (!rr.length) rr = r.rows.slice(-1);
      var yrs = rr.map(function (x) { return x.year; });
      // Einkünfte über dem Bedarf (Überschuss geht ins Depot) nicht doppelt zeigen: anteilig auf den Bedarf kappen
      var inc = { p1: 1, p2: 1, inc2: 1, rent: 1, side: 1 };
      var real = function (k) { return rr.map(function (x) { var s = x.p1 + x.p2 + x.inc2 + x.rent + x.side, f = inc[k] && s > x.need ? x.need / s : 1; return x[k] * f / x.defl; }); };
      var ds = [
        { label: "Rente (du)", data: real("p1"), backgroundColor: ui.col("blue") },
        { label: "Rente Partner", data: real("p2"), backgroundColor: ui.col("teal"), hide: !I.partner },
        { label: "Einkommen Partner", data: real("inc2"), backgroundColor: "#74c0fc", hide: !rr.some(function (x) { return x.inc2 > 0; }) },
        { label: "Miete", data: real("rent"), backgroundColor: ui.col("violet"), hide: !rr.some(function (x) { return x.rent > 0; }) },
        { label: "Nebenverdienst", data: real("side"), backgroundColor: "#74c0fc", hide: !rr.some(function (x) { return x.side > 0; }) },
        { label: "ETF/Anlagen", data: real("fromEtf"), backgroundColor: ui.col("good") },
        { label: "Bitcoin", data: real("fromBtc"), backgroundColor: ui.col("btc") },
        { label: "Lücke", data: real("gap"), backgroundColor: ui.col("bad"), hide: r.ok }
      ].filter(function (d) { return !d.hide; }).map(function (d) { d.stack = "s"; delete d.hide; return d; });
      var money = function (c) { return c.dataset.label + ": " + F.money(c.parsed.y); };
      var all = r.rows.map(function (x) { return x.year; });
      return [
        { label: "Wer zahlt was", note: "Ruhestandsjahre ab " + r.retireYear + ", in heutiger Kaufkraft. Reihenfolge: " + incTxt(I) + ", dann ETF/Anlagen, dann Bitcoin. Rot: was fehlt." + (r.totals.loan > 0 ? (I.loanMode === "payoff" ? " Im ersten Jahr kommt die Ablösung deiner Kredite dazu." : " Laufende Kreditraten sind im Bedarf enthalten.") : "") + (r.totals.kv > 0 ? " Die Krankenversicherung bis zur Rente ist im Bedarf enthalten." : "") + (r.sale && +I.homeRent > 0 ? " Ab " + r.sale.year + " gehört deine eigene Miete zum Bedarf." : "") + (rr.some(function (x) { return x.surplus > 0; }) ? " Übersteigen die Einkünfte den Bedarf, fließt der Rest ins Depot." : ""), config: {
          type: "bar", data: { labels: yrs, datasets: ds },
          options: { scales: { x: { stacked: true }, y: { stacked: true, ticks: { callback: function (v) { return F.short(v); } } } }, plugins: { tooltip: { callbacks: { label: money } } } }
        } },
        { label: "Vermögen", note: "Wert am 1. Januar, nominal. Die gestrichelte Linie markiert die Summe in heutiger Kaufkraft.", config: {
          type: "line", data: { labels: all, datasets: [
            { label: "ETF/Anlagen", data: r.rows.map(function (x) { return x.etfValue; }), borderColor: ui.col("good"), backgroundColor: "rgba(47,158,68,.18)", fill: "origin", pointRadius: 0, borderWidth: 2, tension: 0.2, stack: "v" },
            { label: "Bitcoin", data: r.rows.map(function (x) { return x.btcValue; }), borderColor: ui.col("btc"), backgroundColor: "rgba(242,169,0,.22)", fill: "-1", pointRadius: 0, borderWidth: 2, tension: 0.2, stack: "v" },
            { label: "Gesamt in heutiger Kaufkraft", data: r.rows.map(function (x) { return x.wealthReal; }), borderColor: ui.col("grey"), borderDash: [4, 4], pointRadius: 0, borderWidth: 1.5, stack: "r" }
          ] }, options: { scales: { x: {}, y: { stacked: true, ticks: { callback: function (v) { return F.short(v); } } } }, plugins: { tooltip: { callbacks: { label: money } } } }
        } }
      ];
    },
    rowClass: function (x) { return x.gap > 0 ? "c-bad" : ""; },
    keep: ["btcValue", "etfValue", "need", "living", "sale", "homeRent", "gap", "shift", "cut", "wealthReturn", "fromBtc", "fromEtf", "p1", "p2", "btcReturn"],
    columns: function (r, I) {
      var parts = function (x) { return [[x.btcValue, null], [x.etfValue - x.othValue - x.calmValue, +I.etfReturn || 0], [x.othValue, +I.otherReturn || 0], [x.calmValue, C.calmRate(I)]]; }; parts.note = "Bitcoin, ETF und weitere Anlagen zusammen";
      return [
        { id: "year", label: "Jahr", fmt: function (x) { return x.year + (r.sale && x.year === r.sale.year ? " · Verkauf" : x.retired ? "" : " · spart"); } },
        { id: "age", label: "Alter", fmt: function (x) { return x.age + (x.age2 != null ? " / " + x.age2 : ""); } },
        { id: "price", label: "BTC-Kurs", fmt: function (x) { return F.money(x.price); }, def: false },
        BN.returnColumn(I),
        BN.wealthColumn(I, r.rows, parts, function (p) { return [[((+I.btc || 0) + (I.partner ? +I.partnerBtc || 0 : 0)) * p, null], [+I.etf || 0, +I.etfReturn || 0], [+I.other || 0, +I.otherReturn || 0], [0, 0]]; }),
        { id: "need", label: "Bedarf", fmt: function (x) { return F.money(x.need); } },
        { id: "living", label: "zum Leben im Monat (heutige Kaufkraft)", short: "im Monat", fmt: function (x) { return x.retired ? F.money(x.living) : "–"; }, def: dyn(I), added: dyn(I) },
        { id: "loan", label: "davon Kredite", short: "Kredite", fmt: function (x) { return x.loan ? F.money(x.loan) : "–"; }, def: r.totals.loan > 0 },
        { id: "kv", label: "davon Krankenversicherung", short: "Krankenvers.", fmt: function (x) { return x.kv ? F.money(x.kv) : "–"; }, def: r.totals.kv > 0 },
        { id: "homeRent", label: "eigene Miete", fmt: function (x) { return x.homeRent > 0 ? F.money(x.homeRent) : "–"; }, def: !!r.sale, added: !!r.sale },
        { id: "sale", label: "Erlös aus der Immobilie", short: "Erlös", fmt: function (x) { return x.sale ? F.money(x.sale) : "–"; }, def: !!r.sale, added: !!r.sale },
        { id: "p1", label: "Rente (du)", fmt: function (x) { return F.money(x.p1); } },
        { id: "p2", label: "Rente Partner", fmt: function (x) { return F.money(x.p2); }, def: !!I.partner },
        { id: "inc2", label: "Einkommen Partner", short: "Eink. Partner", fmt: function (x) { return F.money(x.inc2); }, def: false },
        { id: "rent", label: "Mieteinnahmen", fmt: function (x) { return F.money(x.rent); }, def: false },
        { id: "side", label: "Nebenverdienst", short: "Verdienst", fmt: function (x) { return x.side > 0 ? F.money(x.side) : "–"; }, def: earns(I), added: earns(I) },
        { id: "fromEtf", label: "aus ETF/Anlagen", short: "aus Anlagen", fmt: function (x) { return F.money(x.fromEtf); } },
        { id: "fromBtc", label: "aus Bitcoin", fmt: function (x) { return F.money(x.fromBtc); } },
        { id: "shift", label: "umgeschichtet in " + aim(I), short: "umgeschichtet", fmt: function (x) { return x.shift > 0 ? F.money(x.shift) : "–"; }, def: r.totals.shift > 0, added: r.totals.shift > 0 },
        { id: "calmValue", label: "davon " + aim(I), short: aim(I), fmt: function (x) { return x.calmValue > 0 ? F.money(x.calmValue) : "–"; }, def: calm(I) },
        { id: "cut", label: "weniger ausgegeben", short: "gespart", fmt: function (x) { return x.cut > 0 ? F.money(x.cut) : "–"; }, def: r.totals.cut > 0, added: r.totals.cut > 0 },
        { id: "gap", label: "Lücke", fmt: function (x) { return x.gap > 0 ? F.money(x.gap) : "–"; } },
        { id: "saveBtc", label: "Sparrate BTC", fmt: function (x) { return F.money(x.saveBtc); }, def: false },
        { id: "saveEtf", label: "Sparrate ETF pro Monat", short: "Sparrate ETF", fmt: function (x) { return F.money(x.saveEtf); }, def: false },
        { id: "btc", label: "BTC", fmt: function (x) { return F.num(x.btc, 4); }, def: false },
        { id: "btcValue", label: "Bitcoin-Wert", fmt: function (x) { return F.money(x.btcValue); } },
        { id: "etfValue", label: "ETF/Anlagen", short: "Anlagen", fmt: function (x) { return F.money(x.etfValue); } },
        { id: "wealth", label: "Vermögen", fmt: function (x) { return F.money(x.wealth); }, def: false },
        { id: "wealthReal", label: "Vermögen (heutige Kaufkraft)", short: "Vermögen real", fmt: function (x) { return F.money(x.wealthReal); }, def: false }
      ];
    },
    // Beide Karten rechnen auf Knopfdruck mit dem strengen Zufallstest: Ruhestandsalter und Bedarf, dann der Höchstanteil Bitcoin
    extra: function (r, I, set) { return BN.ui.h("div", {}, [BN.hausverkauf.view(I, r), BN.dynamik.view(I, set), BN.sicherheit.view(I), BN.umschichten.view(I, set)]); },
    whatif: [
      { id: "nobtc", label: function () { return "Ganz ohne Bitcoin"; }, show: hasBtc, apply: noBtc },
      { id: "floor", show: function (I) { return I.model !== "own"; }, label: function () { return "Kurs nur entlang des unteren Bands"; }, apply: function (I) { return Object.assign({}, I, { model: "floor", fromToday: false }); } },
      { id: "longer", label: function (I) { return "5 Jahre länger leben (bis " + (I.planAge + 5) + ")"; }, apply: function (I) { return Object.assign({}, I, { planAge: I.planAge + 5 }); } }
    ],
    events: [
      { type: "ausgabe", label: "Einmalige Ausgabe", range: false, amountLabel: "Betrag", hint: "z. B. Auto, Umbau, Hilfe für die Kinder – kommt aus ETF/Anlagen, dann Bitcoin." },
      { type: "einnahme", label: "Einmalige Einnahme", range: false, amountLabel: "Betrag", hint: "z. B. Erbschaft, Abfindung – fließt ins ETF-Depot." },
      { type: "bedarf", label: "Anderer Bedarf ab Jahr", range: false, amountLabel: "pro Monat", hint: "Neuer monatlicher Bedarf im Ruhestand in heutiger Kaufkraft, gilt ab diesem Jahr.", defAmount: 2500 },
      { type: "pause", label: "Sparpause", range: true, amount: false, hint: "In dieser Zeit fließen keine Sparraten." }
    ],
    stress: {
      etf: true,   // der strenge Zufallstest lässt auch ETFs schwanken
      rule: "Grün heißt: Bis zum Planungsalter entsteht keine Lücke.",
      success: function (r) { return r.ok; },
      score: function (r) { return r.ok ? 1 / (1 + r.totals.wealthEnd) : 1 + r.totals.gap / Math.max(1, 12 * r.input.need); },
      metric: function (r) { return r.ok ? "reicht, am Ende " + F.money(r.totals.wealthEnd) : "Lücke ab " + r.firstGap + ", gesamt " + F.money(r.totals.gap); },
      value: function (r) { return r.rows.map(function (x) { return x.wealth; }); },
      mcLabel: "der Verläufe ohne Lücke bis zum Planungsalter",
      levers: [
        { label: "Bitcoin nach Bedarf umschichten", show: function (I) { return hasBtc(I) && !shifts(I); }, apply: function (I) { return Object.assign({}, I, { btcShift: "need" }); } },
        { label: "Ab dem Ruhestand höchstens 50 % Bitcoin", show: function (I) { return hasBtc(I) && !shifts(I); }, apply: function (I) { return Object.assign({}, I, { btcShift: "retire", btcMax: 50 }); } },
        { label: "5 Jahre lang " + F.money(1000) + " im Monat dazuverdienen", show: function (I) { return !earns(I); }, apply: function (I) { return Object.assign({}, I, { sideJob: 1000, sideYears: 5 }); } },
        { label: "In knappen Jahren −20 % ausgeben", show: function (I) { return !dyn(I) && !(+I.cutPct > 0); }, apply: function (I) { return Object.assign({}, I, { cutPct: 20 }); } },
        { label: "Ausgaben dynamisch anpassen", show: function (I) { return !dyn(I); }, apply: function (I) { return Object.assign({}, I, { spendMode: "dyn" }); } },
        { label: "Bedarf −10 %", apply: function (I) { return Object.assign({}, I, { need: Math.round(I.need * 0.9) }); } },
        { label: "Bedarf −20 %", apply: function (I) { return Object.assign({}, I, { need: Math.round(I.need * 0.8) }); } },
        { label: "2 Jahre später in Ruhestand", apply: function (I) { return Object.assign({}, I, { retireAge: I.retireAge + 2 }); } }
      ]
    }
  });
})();
