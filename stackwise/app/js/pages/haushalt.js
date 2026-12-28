/* Haushaltsplan (Pro) – Seitenkonfiguration */
(function () {
  var F = BN.fmt, C = BN.calc.haushalt;
  var mon = function () { return F.sym() + "/Monat"; };
  var we = function (I) { return I.partner ? "Euer" : "Dein"; };

  // Ohne Mieteinnahmen, etwa im selbst bewohnten Haus, ist nur von Renten die Rede
  var incTxt = function (I, and) { return +I.rent > 0 ? "Renten" + (and || " und ") + "Miete" : "Renten"; };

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

  BN.calcPage({
    id: "haushalt", title: "Haushaltsplan", group: "Rechner", pro: true,
    lead: "Bitcoin, ETF, Renten und Miete in einem Plan: Wer bezahlt im Ruhestand was – und reicht es bis zum Schluss?",
    help: "<p>Bis zum Ruhestand sparst du in Bitcoin und ETFs – vom laufenden Jahr zählen die Monate, die noch kommen; die Rate dieses Monats steckt schon in deinem Bestand. Bitcoin kaufst du dabei zum Kurs vom 1. Januar des jeweiligen Jahres (im laufenden Jahr zum heutigen Kurs), der ETF-Sparbetrag eines Jahres wird zum Jahresbeginn angelegt. Mit Partner gibt es einen gemeinsamen Beginn, den du als dein Alter angibst: Bis dahin laufen alle Sparraten weiter, ab dann deckt der Plan den Bedarf für euch beide. Die Renten können für jede Person ab einem anderen Alter beginnen. Ab dem Ruhestand deckt der Plan euren Bedarf jedes Jahr in fester Reihenfolge: zuerst Renten und Miete, dann Verkäufe aus ETF und weiteren Anlagen, erst danach Bitcoin (zum Kurs vom 1. Januar). Was dann noch fehlt, ist die <b>Lücke</b>. Das Depot wächst im Ruhestand jeweils übers Jahr, bevor entnommen wird.</p>" +
      "<p>Laufende Kredite aus dem Gesamtvermögen kommen ab dem Ruhestand zum Bedarf dazu, mit Zinsbindung und Sondertilgungen, bis zur letzten Zahlung. Kreditraten steigen nicht mit der Inflation. Auf Wunsch löst der Plan die Restschuld am 1. Januar des ersten Ruhestandsjahres ab. Vor dem Ruhestand zahlst du die Rate aus deinem laufenden Haushalt.</p><p>Bedarf, Renten und Miete gibst du in heutiger Kaufkraft an; sie steigen mit der Inflation. Mieteinnahmen vor dem Ruhestand fließen in deinen laufenden Haushalt, nicht ins Vermögen. Überschüsse im Ruhestand (Einkünfte größer als Bedarf) fließen ins Depot. Steuern sind stark vereinfacht: ein pauschaler Abzug auf Renten und Miete (Standard 0), ein Satz auf den Gewinnanteil bei ETF-Verkäufen (Standard 26,375 % mit 30 % Teilfreistellung, also 18,46 %; Gewinne vor Planbeginn zählen nicht) und einer für Bitcoin (0 % = in Deutschland nach einem Jahr Haltedauer steuerfrei). Der Plan läuft, bis beide das Planungsalter erreicht haben; Renten laufen bis zum Ende weiter (keine Hinterbliebenen-Regeln).</p><p>Die Krankenversicherung zwischen Ruhestand und Rente trägst du je Person extra ein. Sie kommt bis zum jeweiligen Rentenalter zum Bedarf dazu und steigt mit der Inflation. Ab der Rente gehen die Beiträge von der Rente ab. Trag die Renten deshalb nach Abzügen ein oder stell den Abzug auf Renten ein.</p><p>Die eingetragene Rente gilt für Beiträge bis zum Rentenalter. Beginnt der Ruhestand früher, schätzt der Plan die kleinere Rente: Es zählt, was heute schon erreicht ist, und vom Rest der Anteil der Jahre bis zum Ruhestand. Ist der heutige Stand nicht eingetragen, nimmt der Plan gleichmäßige Beiträge ab 20 an.</p>",
    calc: C,
    holds: BN.planhalt.view,
    // Beim Einschalten ist der Partner zunächst so alt wie du, alles andere trägst du ein
    onInput: function (I, id) { if (id === "partner" && I.partner && I.partnerBirthYear == null) { I.partnerBirthYear = I.birthYear; I.partnerAge = I.age; } return I; },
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
        ["Mit ", { f: "retireAge" }, " gehe ich in den Ruhestand und brauche dann "], [{ f: "need" }, " (heutige Kaufkraft). Ab ", { f: "pensionAge1" }, " bekomme ich ", { f: "pension1" }, " Rente"], +I.rent > 0 ? [", dazu ", { f: "rent" }, " Mieteinnahmen."] : ["."]);
      if (I.partner) s = s.concat([" Mein Partner ist Jahrgang ", { f: "partnerBirthYear" }, " (" + I.partnerAge + " Jahre), hat ", { f: "partnerBtc" }, ", spart ", { f: "partnerBtcSave" }, " in Bitcoin und bekommt ab ", { f: "pensionAge2" }, " ", { f: "pension2" }, " Rente."]);
      return s.concat([" Rechne bis Alter ", { f: "planAge" }, "."]);
    },
    fields: function (I) {
      var cy = BN.model.currentYear();
      return [
        { label: "Über dich", items: [
          { id: "birthYear", label: "Dein Geburtsjahr", type: "year", min: cy - 100, max: cy - 18, note: cy + " wirst du " + I.age + "." },
          { id: "retireAge", suffix: "", label: I.partner ? "Gemeinsamer Ruhestand ab (dein Alter)" : "Ruhestand ab Alter", type: "num", min: 30, max: 110, help: I.partner ? "Gilt für euch beide. Bis dahin laufen alle Sparraten." : "" },
          { id: "need", label: "Bedarf im Ruhestand pro Monat (heutige Kaufkraft)", type: "money", suffix: mon(), min: 0 },
          { id: "planAge", suffix: "", label: "Planungsalter", type: "num", min: 50, max: 120, help: "Bis zu diesem Alter soll das Geld reichen." }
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
        { label: "Renten und Miete", inSimple: true, open: false, sub: function (I) { return F.money(I.pension1) + " ab " + I.pensionAge1 + (I.rent ? " · Miete " + F.money(I.rent) : ""); }, items: [
          { id: "pension1", label: "Deine Rente pro Monat (heutige Kaufkraft)", type: "money", suffix: mon(), min: 0, help: BN.PENSION_HELP },
          BN.pensionHave(false),
          { id: "pensionAge1", suffix: "", label: "Rente ab Alter", type: "num", min: 50, max: 80 },
          { id: "rent", mine: true, label: "Mieteinnahmen netto pro Monat", type: "money", suffix: mon(), min: 0 },
          BN.pensionCut(),
          { id: "pensionIndex", label: "Renten steigen mit der Inflation", type: "check" },
          { id: "rentIndex", label: "Miete steigt mit der Inflation", type: "check" }
        ] },
        { label: "Partner", inSimple: true, open: !!I.partner, sub: function (I) { return I.partner ? I.partnerAge + " Jahre · " + F.num(I.partnerBtc || 0, 4) + " BTC · Rente " + F.money(I.pension2) + " ab " + I.pensionAge2 : "ohne"; }, items: [
          { id: "partner", label: "Mit Partner planen", type: "check" },
          { id: "partnerBirthYear", label: "Geburtsjahr Partner", type: "year", min: cy - 100, max: cy - 18, note: "Wird " + cy + " " + I.partnerAge + ".", show: function (I) { return I.partner; } },
          { id: "pension2", label: "Rente Partner pro Monat (heutige Kaufkraft)", type: "money", suffix: mon(), min: 0, show: function (I) { return I.partner; } },
          BN.pensionHave(true),
          { id: "pensionAge2", suffix: "", label: "Rente Partner ab Alter", type: "num", min: 50, max: 80, show: function (I) { return I.partner; } },
          { id: "partnerBtc", mine: true, label: "Bitcoin Partner heute", type: "btc", dec: 4, min: 0, max: 10000, show: function (I) { return I.partner; } },
          { id: "partnerBtcSave", label: "Sparrate Bitcoin Partner pro Monat", type: "money", suffix: mon(), min: 0, show: function (I) { return I.partner; }, help: "Läuft bis zum gemeinsamen Ruhestand." }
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
        t = W + " Geld deckt den Bedarf bis Alter " + I.planAge + (I.partner ? " (beide)" : "") + ". " + incTxt(I) + " tragen " + F.pct(r.incomeShare, 0) + " davon, am Ende bleiben " + F.money(r.totals.wealthEnd) + " (heutige Kaufkraft " + F.money(r.totals.wealthEndReal) + ")." + bonus(I) + BN.pensionCutText(I, r.retireYear);
        return { value: "Alter " + I.planAge, label: W + " Geld reicht bis zum Planungsalter", tone: "good", text: t };
      }
      var gapRow = r.rows.find(function (x) { return x.year === r.firstGap; });
      var before = r.firstGap <= r.retireYear;
      t = "Ab " + r.firstGap + " (Alter " + gapRow.age + ") reichen " + incTxt(I, ", ") + " und Ersparnisse nicht mehr. Bis " + last.year + " fehlen insgesamt " + F.money(r.totals.gap) + ". Mehr sparen, später in den Ruhestand gehen oder den Bedarf senken hilft – der Stress-Test zeigt, was am meisten bringt." + bonus(I) + BN.pensionCutText(I, r.retireYear);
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
      var inc = { p1: 1, p2: 1, inc2: 1, rent: 1 };
      var real = function (k) { return rr.map(function (x) { var s = x.p1 + x.p2 + x.inc2 + x.rent, f = inc[k] && s > x.need ? x.need / s : 1; return x[k] * f / x.defl; }); };
      var ds = [
        { label: "Rente (du)", data: real("p1"), backgroundColor: ui.col("blue") },
        { label: "Rente Partner", data: real("p2"), backgroundColor: ui.col("teal"), hide: !I.partner },
        { label: "Einkommen Partner", data: real("inc2"), backgroundColor: "#74c0fc", hide: !rr.some(function (x) { return x.inc2 > 0; }) },
        { label: "Miete", data: real("rent"), backgroundColor: ui.col("violet"), hide: !rr.some(function (x) { return x.rent > 0; }) },
        { label: "ETF/Anlagen", data: real("fromEtf"), backgroundColor: ui.col("good") },
        { label: "Bitcoin", data: real("fromBtc"), backgroundColor: ui.col("btc") },
        { label: "Lücke", data: real("gap"), backgroundColor: ui.col("bad"), hide: r.ok }
      ].filter(function (d) { return !d.hide; }).map(function (d) { d.stack = "s"; delete d.hide; return d; });
      var money = function (c) { return c.dataset.label + ": " + F.money(c.parsed.y); };
      var all = r.rows.map(function (x) { return x.year; });
      return [
        { label: "Wer zahlt was", note: "Ruhestandsjahre ab " + r.retireYear + ", in heutiger Kaufkraft. Reihenfolge: " + incTxt(I) + ", dann ETF/Anlagen, dann Bitcoin. Rot: was fehlt." + (r.totals.loan > 0 ? (I.loanMode === "payoff" ? " Im ersten Jahr kommt die Ablösung deiner Kredite dazu." : " Laufende Kreditraten sind im Bedarf enthalten.") : "") + (r.totals.kv > 0 ? " Die Krankenversicherung bis zur Rente ist im Bedarf enthalten." : "") + (rr.some(function (x) { return x.surplus > 0; }) ? " Übersteigen die Einkünfte den Bedarf, fließt der Rest ins Depot." : ""), config: {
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
    keep: ["btcValue", "etfValue", "need", "gap", "wealthReturn", "fromBtc", "fromEtf", "p1", "p2", "btcReturn"],
    columns: function (r, I) {
      var parts = function (x) { return [[x.btcValue, null], [x.etfValue - x.othValue, +I.etfReturn || 0], [x.othValue, +I.otherReturn || 0]]; }; parts.note = "Bitcoin, ETF und weitere Anlagen zusammen";
      return [
        { id: "year", label: "Jahr", fmt: function (x) { return x.year + (x.retired ? "" : " · spart"); } },
        { id: "age", label: "Alter", fmt: function (x) { return x.age + (x.age2 != null ? " / " + x.age2 : ""); } },
        { id: "price", label: "BTC-Kurs", fmt: function (x) { return F.money(x.price); }, def: false },
        BN.returnColumn(I),
        BN.wealthColumn(I, r.rows, parts, function (p) { return [[((+I.btc || 0) + (I.partner ? +I.partnerBtc || 0 : 0)) * p, null], [+I.etf || 0, +I.etfReturn || 0], [+I.other || 0, +I.otherReturn || 0]]; }),
        { id: "need", label: "Bedarf", fmt: function (x) { return F.money(x.need); } },
        { id: "loan", label: "davon Kredite", short: "Kredite", fmt: function (x) { return x.loan ? F.money(x.loan) : "–"; }, def: r.totals.loan > 0 },
        { id: "kv", label: "davon Krankenversicherung", short: "Krankenvers.", fmt: function (x) { return x.kv ? F.money(x.kv) : "–"; }, def: r.totals.kv > 0 },
        { id: "p1", label: "Rente (du)", fmt: function (x) { return F.money(x.p1); } },
        { id: "p2", label: "Rente Partner", fmt: function (x) { return F.money(x.p2); }, def: !!I.partner },
        { id: "inc2", label: "Einkommen Partner", short: "Eink. Partner", fmt: function (x) { return F.money(x.inc2); }, def: false },
        { id: "rent", label: "Miete", fmt: function (x) { return F.money(x.rent); }, def: false },
        { id: "fromEtf", label: "aus ETF/Anlagen", short: "aus Anlagen", fmt: function (x) { return F.money(x.fromEtf); } },
        { id: "fromBtc", label: "aus Bitcoin", fmt: function (x) { return F.money(x.fromBtc); } },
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
        { label: "Bedarf −10 %", apply: function (I) { return Object.assign({}, I, { need: Math.round(I.need * 0.9) }); } },
        { label: "Bedarf −20 %", apply: function (I) { return Object.assign({}, I, { need: Math.round(I.need * 0.8) }); } },
        { label: "2 Jahre später in Ruhestand", apply: function (I) { return Object.assign({}, I, { retireAge: I.retireAge + 2 }); } }
      ]
    }
  });
})();
