/* FIRE-Rechner – Seitenkonfiguration */
(function () {
  var F = BN.fmt, C = BN.calc.fire;
  var cy = function () { return BN.model.currentYear(); };
  // Text „reicht bis …“; reicht es nicht einmal für das erste Entnahmejahr, sag das direkt
  var lasts = function (r) { return r.brokeYear <= r.exitYear ? "reicht nicht für das erste Entnahmejahr (" + r.brokeYear + ")" : "reicht bis " + (r.brokeYear - 1) + " (Alter " + (r.input.age + r.brokeYear - 1 - cy()) + ")"; };
  // Hebel: gefundenes Ergebnis festhalten (Sparrate und Ausstieg fest → Modus „Frühester Ausstieg“ mit festem Jahr)
  var fixAt = function (I, plus) { var r = C.run(I); return { calcMode: "exit", exitMode: "fixed", exitYear: r.exitYear + (plus || 0), saveRate: r.saveRate }; };
  var isRate = function (I) { return I.calcMode !== "exit"; };
  var usesEtf = function (I) { return +I.etf > 0 || +I.etfSave > 0; };
  var perMonth = function (v) { return F.money(v) + " / Monat"; };
  var endTxt = function (r, I) { return r.ok ? "Dein Geld reicht bis " + (I.partner ? "ihr beide mindestens " + I.endAge + " seid" : I.endAge) + " (" + r.endYear + "), am Ende bleiben " + F.money(r.endValue) + (r.bufferOk ? "." : " – weniger als der gewünschte Puffer von " + F.money(r.bufferNeed) + ".") : "Das Geld " + lasts(r) + "."; };

  // Reserve = Sicherheitsfaktor und Puffer; genannt wird immer auch das Jahr ohne sie
  var reserve = function (I) { return [+I.safety > 1 ? "Bedarf × " + String(Math.round(I.safety * 100) / 100).replace(".", ",") : "", +I.bufferYears > 0 ? F.num(+I.bufferYears, 1).replace(/,0$/, "") + (+I.bufferYears === 1 ? " Jahresbedarf" : " Jahresbedarfe") + " Puffer" : ""].filter(Boolean).join(", "); };
  var yearAge = function (y, I) { return y + " (mit " + (I.age + y - cy()) + ")"; };

  // Renten und Krankenversicherung, die mitgerechnet sind, für den Text beim Ergebnis
  var pens = function (I) { return +I.pension1 > 0 || !!I.partner && +I.pension2 > 0; };
  var kvOf = function (I) { return (+I.kv1 || 0) + (I.partner ? +I.kv2 || 0 : 0); };
  var included = function (r, I) {
    var cut = BN.pensionCutText(I, r.exitYear), a = [], y = function (two) { return Math.max(r.exitYear, BN.rente.start(I, two)); };
    if (+I.pension1 > 0) a.push((cut ? "" : F.money(I.pension1) + " ") + "ab " + y(false));
    if (I.partner && +I.pension2 > 0) a.push((cut ? "" : F.money(I.pension2) + " ") + "ab " + y(true));
    var kv = r.totals.kv > 0 ? "Krankenversicherung bis zur Rente (" + perMonth(kvOf(I)) + (I.partner && +I.kv1 > 0 && +I.kv2 > 0 ? " für beide" : "") + ")" : "";
    if (!a.length && !kv) return "";
    return " Eingerechnet " + (a.length + (kv ? 1 : 0) > 1 ? "sind " : "ist ") + (a.length ? (a.length > 1 ? "die gesetzlichen Renten (" : "die gesetzliche Rente (") + a.join(" und ") + ")" : "") + (a.length && kv ? " und die " : kv ? "die " : "") + kv + ", in heutiger Kaufkraft." + cut;
  };

  BN.calcPage({
    id: "fire", title: "FIRE-Rechner", group: "Rechner",
    lead: "Wie viel musst du sparen, um mit Bitcoin in Rente zu gehen – oder ab wann kannst du aufhören? Renten, ETF und Miete rechnest du auf Wunsch mit.",
    help: "<p><b>Benötigte Sparrate</b> (Standard): Du legst fest, mit welchem Alter du aufhörst. Der Rechner sucht die kleinste monatliche Sparrate, mit der dein Geld bis zum Planungsalter reicht (plus Puffer). <b>Frühester Ausstieg</b>: Du gibst deine Sparrate vor, der Rechner probiert jedes Jahr ab " + (BN.model.currentYear() + 1) + " und nennt das erste, das trägt. Mit Sicherheitsfaktor oder Puffer zeigt er auch das Jahr ohne diese Reserve.</p>" +
      "<p>Bis zum Ausstieg kaufst du jedes Jahr für 12 Monatsraten Bitcoin zum Kurs am 1. Januar. Vom laufenden Jahr zählen die Monate, die noch kommen, zum heutigen Kurs; die Rate dieses Monats steckt schon in deinem Bestand. Ab dem Ausstieg verkaufst du jedes Jahr am 1. Januar so viel, dass nach Steuern dein Bedarf gedeckt ist. Der Bedarf steigt mit der Inflation – ab heute (Bedarf in heutiger Kaufkraft, Standard) oder auf Wunsch erst ab Rentenbeginn (Bedarf so, wie du ihn im ersten Rentenjahr brauchst).</p>" +
      "<p>ETF und Miete sind optional. In ETFs sparst du bis zum Ausstieg weiter, das Depot wächst jedes Jahr um die angegebene Rendite. Sparraten und Entnahmen verteilen sich übers Jahr, gerechnet wird mit der Jahresmitte. Ab dem Ausstieg senkt die Miete deinen Bedarf, dann kommt das Geld zuerst aus dem ETF-Depot und erst danach aus Bitcoin, wie im Haushaltsplan. Miete über deinem Bedarf zählt nicht als Vermögen. Mieteinnahmen vor dem Ausstieg fließen in deinen Alltag, nicht in den Plan. Auf ETF-Gewinne rechnet der Plan vereinfacht 18,46 % in Deutschland (26,375 % mit 30 % Teilfreistellung), 27,5 % in Österreich, 0 % in der Schweiz und 15 % in den USA. Der heutige Depotwert gilt dabei als Einstand: Steuer auf bisherige Gewinne, Sparerpauschbetrag und Vorabpauschale fehlen.</p>" +
      "<p>Gesetzliche Renten senken ab dem jeweiligen Rentenalter das, was du entnehmen musst. Rente über deinem Bedarf zählt nicht als Vermögen. Die Krankenversicherung zwischen Ausstieg und Rente trägst du je Person extra ein, sie kommt bis zum Rentenalter zum Bedarf dazu, der Sicherheitsfaktor gilt auch für sie. Steht der Rentenbeginn schon fest, trägst du den Monat ein, im ersten Jahr zählen dann nur die Monate ab dort. Beide steigen mit der Inflation, für die Renten kannst du stattdessen einen eigenen Satz wählen. Planst du mit Partner, gilt der Bedarf für euch beide, und das Geld muss reichen, bis beide das Planungsalter erreicht haben.</p><p>Die eingetragene Rente gilt für Beiträge bis zum Rentenalter. Hörst du früher auf, schätzt der Plan für jedes Ausstiegsjahr die kleinere Rente: Es zählt, was heute schon erreicht ist, und vom Rest der Anteil der Jahre bis zum Ausstieg. Ist der heutige Stand nicht eingetragen, nimmt der Plan gleichmäßige Beiträge ab 20 an. Teilzeit zählt dabei nicht mit.</p>" +
      "<p>Laufende Kredite aus dem Gesamtvermögen kommen ab dem Ausstieg zum Bedarf dazu, mit Zinsbindung und Sondertilgungen, bis zur letzten Zahlung. Kreditraten steigen nicht mit der Inflation, der Sicherheitsfaktor gilt auch für sie. Auf Wunsch löst der Plan die Restschuld am 1. Januar des Ausstiegsjahres ab. Vor dem Ausstieg zahlst du die Rate aus deinem laufenden Einkommen.</p>" +
      "<p>Steuern auf Bitcoin vereinfacht: Deutschland – nach 1 Jahr Haltedauer steuerfrei, sonst Satz auf den Gewinn (Freigrenze 1.000 €); Österreich – Altbestand vor März 2021 frei, sonst 27,5 %; Schweiz – privat steuerfrei; USA – 15 % auf den Gewinn. Verkauft wird nach FIFO (älteste zuerst).</p>" +
      "<p>Im Stress-Test und im Monte Carlo bleiben Sparrate und Ausstiegsjahr so, wie sie gefunden wurden; geprüft wird, ob das Geld bis zum Planungsalter reicht. Der strenge Zufallstest rechnet auch mit schwankenden ETFs und mit einem Bitcoin, der langsamer wächst als das Power Law. Übernimmst du einen Hebel, wechselt der Plan zu „Frühester Ausstieg“ mit festem Jahr.</p>",
    calc: C,
    loans: { word: "Ausstieg", rows: function (r) {
      var end = { label: "Dein Vermögen am Planende (heutige Kaufkraft)", wealth: true, n: r.endValueReal - (r.input.loanMode === "run" && r.loan ? r.loan.left : 0) / r.endDefl, better: 1, fmt: F.money };
      if (r.mode === "rate") return [{ label: "Benötigte Sparrate", n: r.rateFound ? r.needRate : null, better: -1, fmt: function (v) { return v == null ? "nicht erreichbar" : perMonth(v); } }, end];
      return (r.auto ? [{ label: "Frühester Ausstieg", n: r.found ? r.exitYear : null, better: -1, exact: true, diff: function (d) { return Math.abs(d) + (Math.abs(d) === 1 ? " Jahr " : " Jahre ") + (d > 0 ? "später" : "früher"); }, fmt: function (v) { return v == null ? "keiner" : String(v); } }] : [])
        .concat([{ label: "Geld reicht bis", n: r.ok ? r.endYear : r.brokeYear - 1, better: 1, exact: true, diff: function (d) { return Math.abs(d) + (Math.abs(d) === 1 ? " Jahr " : " Jahre ") + (d > 0 ? "länger" : "kürzer"); }, fmt: function (v) { return v < r.exitYear ? "reicht nicht" : String(v); } }, end]);
    } },
    onInput: function (I, id) {
      if (id === "partner" && I.partner && I.partnerBirthYear == null) { I.partnerBirthYear = I.birthYear; I.partnerAge = I.age; }
      if (id === "tax") I.taxRate = C.TAX[I.tax].rate;
      if (id === "tax" || id === "taxRate" && C.TAX[I.tax].etf == null) I.taxEtf = null;   // der übliche Satz folgt daraus
      if (id === "exitMode" && I.exitMode === "fixed" && !I.exitYear) { var r = C.run(Object.assign({}, I, { exitMode: "auto" })); I.exitYear = r.exitYear; }
      if (id === "calcMode" && I.calcMode === "exit") { var q = C.run(Object.assign({}, I, { calcMode: "rate" })); if (q.needRate != null) I.saveRate = q.needRate; I.exitMode = "auto"; }
      if ((id === "endAge" || id === "birthYear") && I.endAge <= I.age) I.endAge = I.age + 1;
      return I;
    },
    sentence: function (I) {
      // ETF und Miete stehen im Satz, sobald etwas davon eingetragen ist
      var more = usesEtf(I) || +I.rent > 0 ? [" Dazu kommen ", { f: "etf" }, " in ETFs" + (+I.rent > 0 ? ", " : " und "), { f: "etfSave" }, " ETF-Sparrate im Monat"].concat(+I.rent > 0 ? [" und ab dem Ausstieg ", { f: "rent" }, " Miete im Monat."] : ["."]) : [];
      // ebenso die gesetzlichen Renten
      if (pens(I)) more = [" Ab ", BN.pensionFrom(I, false), " bekomme ich ", { f: "pension1" }, " gesetzliche Rente im Monat"].concat(I.partner ? [", mein Partner (Jahrgang ", { f: "partnerBirthYear" }, ") ab ", BN.pensionFrom(I, true), " ", { f: "pension2" }, "."] : ["."]).concat(more);
      var kk = I.needBase === "today" ? " (heutige Kaufkraft)" : "";
      if (isRate(I)) return ["Ich bin Jahrgang ", { f: "birthYear" }, " (" + I.age + " Jahre), habe ", { f: "btc" }, " und will mit ", { f: "retireAge" }, " in Rente. Dann brauche ich ", { f: "needMonthly" }, " netto im Monat" + kk + ", geplant bis ", { f: "endAge" }, "."].concat(more);
      return ["Ich bin Jahrgang ", { f: "birthYear" }, " (" + I.age + " Jahre), habe ", { f: "btc" }, " und spare jeden Monat ", { f: "saveRate" }, " in Bitcoin. Wenn ich aufhöre, brauche ich ", { f: "needMonthly" }, " netto im Monat" + kk + ", geplant bis ", { f: "endAge" }, "."].concat(more);
    },
    fields: function (I) {
      var y1 = cy() + 1, g = [
        { label: "Was willst du wissen?", inSimple: true, items: [
          { id: "calcMode", label: "Rechnung", type: "seg", options: [{ v: "rate", l: "Benötigte Sparrate" }, { v: "exit", l: "Frühester Ausstieg" }] }
        ] },
        { label: "Grunddaten", items: [
          { id: "birthYear", label: "Dein Geburtsjahr", type: "year", min: cy() - 90, max: cy() - 16, note: cy() + " wirst du " + I.age + "." },
          { id: "btc", mine: true, label: "Bitcoin heute", type: "btc", dec: 4, min: 0, max: 10000 },
          { id: "retireAge", label: "Rente mit", type: "num", suffix: "Jahren", sentenceSuffix: "", min: 17, max: 100, show: isRate },
          { id: "saveRate", label: "Sparrate pro Monat", type: "money", min: 0, show: function (I) { return !isRate(I); } },
          { id: "saveIncrease", label: "Sparrate steigt jährlich um", type: "pct", dec: 1, min: 0, max: 30 },
          { id: "needMonthly", label: "Bedarf netto pro Monat", type: "money", min: 0 },
          { id: "inflation", label: "Inflation", type: "pct", dec: 1, min: 0, max: 20 },
          { id: "needBase", label: "Bedarf gilt in Kaufkraft", type: "seg", options: [{ v: "today", l: "von heute" }, { v: "retire", l: "bei Rentenbeginn" }] },
          { id: "endAge", label: "Geplant bis Alter", type: "num", suffix: "Jahre", sentenceSuffix: "", min: 18, max: 110, help: "Bis zu diesem Alter muss das Geld reichen." }
        ] },
        { label: "ETF und Miete", inSimple: true, open: false, sub: function (I) { return usesEtf(I) || +I.rent > 0 ? (usesEtf(I) ? F.num(I.etfReturn, 1) + "\u00a0% Rendite" : "Miete " + F.money(I.rent)) : "nicht mitgerechnet"; }, items: [
          { id: "etf", mine: true, label: "ETF-Depot heute", type: "money", min: 0 },
          { id: "etfSave", mine: true, label: "Sparrate ETF pro Monat", type: "money", min: 0, help: "Läuft bis zum Ausstieg, zusätzlich zur Sparrate in Bitcoin." },
          { id: "etfReturn", label: "ETF-Rendite p. a.", type: "pct", dec: 1, min: -10, max: 20 },
          { id: "rent", mine: true, label: "Mieteinnahmen netto pro Monat", type: "money", min: 0, help: "Heutiger Betrag nach Kosten und Steuern. Zählt ab dem Ausstieg." },
          { id: "rentIndex", label: "Miete steigt mit der Inflation", type: "check" }
        ] },
        { label: "Gesetzliche Renten", inSimple: true, open: false, sub: function (I) { return pens(I) ? F.money((+I.pension1 || 0) + (I.partner ? +I.pension2 || 0 : 0)) + " im Monat" : "nicht mitgerechnet"; }, items: [
          { id: "pension1", label: "Deine Rente pro Monat (heutige Kaufkraft)", type: "money", min: 0, help: BN.PENSION_HELP },
          BN.pensionHave(false)].concat(BN.pensionStart(false), [
          { id: "partner", label: "Mit Partner planen", type: "check", note: function (I) { return I.partner ? "Der Bedarf gilt für euch beide." : null; } },
          { id: "partnerBirthYear", label: "Geburtsjahr Partner", type: "year", min: cy() - 100, max: cy() - 18, show: function (I) { return I.partner; } },
          { id: "pension2", label: "Rente Partner pro Monat (heutige Kaufkraft)", type: "money", min: 0, show: function (I) { return I.partner; } },
          BN.pensionHave(true)], BN.pensionStart(true), [
          { id: "taxIncome", label: "Abzug auf Renten", type: "pct", dec: 1, min: 0, max: 60, show: pens, help: "Pauschal für Steuern und Sozialabgaben. 0 %, wenn du die Renten schon nach Abzügen eingetragen hast." },
          BN.pensionCut()], BN.pensionIndex()) },
        BN.kvFields("Ausstieg"),
        BN.loanFields("Ausstieg"),
        Object.assign(BN.modelFields(), { inSimple: true }),
        { label: "Sicherheit", inSimple: true, open: false, sub: function (I) { return (+I.safety > 1 ? "Bedarf × " + F.num(+I.safety, 2) + " · " : "") + (I.bufferYears > 0 ? F.num(I.bufferYears, 0) + " Jahresbedarfe Puffer" : "kein Puffer") + (I.floorCheck ? " · auch am unteren Band" : ""); }, items: [
          { id: "safety", label: "Sicherheitsfaktor auf den Bedarf", type: "num", dec: 2, suffix: "×", min: 1, max: 3, help: "Der Plan gilt erst als tragfähig, wenn er auch das Vielfache deines Bedarfs tragen würde. 1,2 heißt: 20 % Reserve, die Sparrate steigt etwa um diesen Faktor. Entnommen wird im Verlauf weiter nur dein echter Bedarf, der Rest bleibt als Reserve übrig. Die Referenz rechnet standardmäßig mit 1,2, hier ist der Standard 1 (kein Aufschlag)." },
          { id: "bufferYears", label: "Puffer am Ende", type: "num", dec: 1, suffix: "Jahresbedarfe", min: 0, max: 50, help: "So viel muss im Planungsalter noch übrig sein." },
          { id: "floorCheck", label: "Plan muss auch halten, wenn der Kurs dauerhaft am unteren Band liegt", type: "check" }
        ] },
        { label: "Steuern", open: false, sub: function (I) { return C.TAX[I.tax].label + (I.tax === "CH" ? " · steuerfrei" : I.tax === "DE" ? " · Haltefrist " + BN.shared.show("hold", I.hold) : " · " + F.num(I.taxRate, 1) + "\u00a0%"); }, items: [
          { id: "tax", label: "Steuer-Land", type: "select", options: Object.keys(C.TAX).map(function (k) { return { v: k, l: C.TAX[k].label }; }) },
          Object.assign({ id: "taxRate", type: "pct", dec: 1, min: 0, max: 60, show: function (I) { return I.tax !== "CH"; } }, BN.shared.btcRate(I)),
          BN.shared.holdField()
        ].concat(BN.shared.etfFields(I, usesEtf), [
          { id: "costBasis", label: "Einstandskurs deiner heutigen BTC (pro BTC)", type: "money", min: 0, show: function (I) { return I.tax !== "CH" && !(I.tax === "DE" && I.startTaxFree) && !(I.tax === "AT" && I.atAlt); }, help: "Durchschnittlicher Kaufkurs. 0 = unbekannt, dann zählt der ganze Erlös als Gewinn." },
          { id: "startTaxFree", label: "Heutige BTC länger als 1 Jahr gehalten (steuerfrei)", type: "check", show: function (I) { return I.tax === "DE"; } },
          { id: "atAlt", label: "Heutige BTC sind Altbestand (vor März 2021 gekauft, steuerfrei)", type: "check", show: function (I) { return I.tax === "AT"; } }
        ]) }
      ];
      if (!isRate(I)) g.push({ label: "Ausstiegsjahr", open: false, sub: function (I) { return I.exitMode === "fixed" ? "fest " + I.exitYear : "automatisch (frühestes)"; }, items: [
        { id: "exitMode", label: "Ausstiegsjahr", type: "seg", options: [{ v: "auto", l: "frühestes suchen" }, { v: "fixed", l: "selbst festlegen" }] },
        { id: "exitYear", label: "Aufhören ab", type: "year", min: y1, max: y1 + 80, show: function (I) { return I.exitMode === "fixed"; } }
      ] });
      return g;
    },
    hero: function (r, I) {
      var retireTxt = function () {
        return (r.btcAtRetire != null ? "Bei Renteneintritt " + r.exitYear + " (mit " + r.exitAge + ") hast du " + F.btc(r.btcAtRetire) + (r.etfAtRetire > 0 ? " und " + F.money(r.etfAtRetire) + " in ETFs, zusammen " + F.money(r.valueAtRetire) : " im Wert von " + F.money(r.valueAtRetire)) + ". " : "") +
          "Dein Einkommen im ersten Rentenjahr: " + F.money(r.firstNeed) + " (" + perMonth(r.firstNeed / 12) + ")" + (I.inflation > 0 ? ", danach +" + F.num(I.inflation, 1) + " % pro Jahr" : "") + ". ";
      };
      var inc = included(r, I);
      if (r.mode === "rate") {
        if (!r.rateFound) {
          var t0 = r.exitYear <= cy() + 1 ? "Du willst sofort aufhören – dann bleibt keine Zeit zum Sparen. " : "Selbst mit sehr hoher Sparrate reicht es nicht. ";
          return { value: "Nicht erreichbar", label: "mit Rente mit " + r.exitAge, tone: "bad", text: t0 + "Ohne weiteres Sparen: " + endTxt(r, I) + inc + " Später in Rente, weniger Bedarf oder ein früheres Planungsende helfen." };
        }
        if (r.needRate === 0) return { value: perMonth(0), label: +I.etfSave > 0 ? "Du musst nichts mehr in Bitcoin sparen" : "Du musst nichts mehr sparen", tone: "good", text: retireTxt() + endTxt(r, I) + inc };
        return { value: perMonth(r.needRate), label: "benötigte Sparrate bis zur Rente mit " + r.exitAge + " (" + r.exitYear + ")", tone: r.bufferOk ? "good" : "warn",
          text: "So viel musst du ab " + (BN.calc.haushalt.restMonths() > 0 ? "nächstem Monat" : cy() + 1) + " jeden Monat in Bitcoin sparen" + (I.saveIncrease > 0 ? " (jährlich +" + F.num(I.saveIncrease, 1) + " %)" : "") + (+I.etfSave > 0 ? ", zusätzlich zu " + perMonth(+I.etfSave) + " in ETFs" : "") + ". " + retireTxt() + endTxt(r, I) + inc };
      }
      if (r.auto && !r.found) {
        var t = "Mit diesen Angaben reicht kein Ausstiegsjahr bis zum Planungsalter. ";
        t += r.brokeYear ? "Hörst du mit " + r.exitAge + " (" + r.exitYear + ") auf, " + lasts(r).replace("reicht", "reicht das Geld") + "." :
          "Hörst du mit " + r.exitAge + " (" + r.exitYear + ") auf, reicht das Geld zwar, aber der Puffer von " + F.money(r.bufferNeed) + " am Ende fehlt.";
        if (r.noReserve && r.noReserve.year != null) t += " Ohne Reserve (" + reserve(I) + ") ginge es ab " + yearAge(r.noReserve.year, I) + ".";
        t += inc + " Mehr sparen, weniger Bedarf oder ein späteres Planungsziel helfen.";
        return { value: "Noch nicht", label: "kein tragfähiges Ausstiegsjahr", tone: "bad", text: t };
      }
      var now = r.exitYear <= cy() + 1;
      var head = now ? "Du kannst schon " + r.exitYear + " (mit " + r.exitAge + ") aufhören" : "Du kannst ab " + r.exitYear + " (mit " + r.exitAge + ") aufhören";
      var txt = (r.noReserve ? "Frühestes tragfähiges Jahr mit Reserve (" + reserve(I) + "). " + (r.noReserve.year < r.exitYear ? "Ohne Reserve ginge es schon ab " + yearAge(r.noReserve.year, I) + ". " : "Ohne Reserve wäre es dasselbe Jahr. ") : r.auto ? "Frühestes tragfähiges Jahr. " : "Von dir festgelegtes Ausstiegsjahr. ") + retireTxt();
      if (!r.ok) return { value: r.exitYear + " · " + r.exitAge, label: head.replace("Du kannst", "Geplant:"), tone: "bad", text: txt + "Aber: " + endTxt(r, I) + inc };
      return { value: r.exitYear + " · " + r.exitAge, label: head, tone: r.bufferOk ? "good" : "warn", text: txt + endTxt(r, I) + inc };
    },
    kpis: function (r, I) {
      var ys = r.exitYear - cy() - 1;
      var end = { label: "Am Ende (" + I.endAge + ")", value: r.ok ? F.money(r.endValue) : (r.brokeYear <= r.exitYear ? "reicht nicht" : "reicht bis " + (r.brokeYear - 1)), sub: r.ok ? "≈ " + F.short(r.endValueReal) + " in heutiger Kaufkraft · Puffer " + (r.bufferOk ? "erfüllt" : "verfehlt") : "Lücke " + F.money(r.short), tone: r.ok ? (r.bufferOk ? "good" : "warn") : "bad" };
      var atRet = { label: "Portfoliowert bei Rentenbeginn", value: r.valueAtRetire != null ? F.money(r.valueAtRetire) : "–", sub: r.btcAtRetire != null ? F.btc(r.btcAtRetire) + (r.etfAtRetire > 0 ? " + ETF " + F.short(r.etfAtRetire) : "") + " (Kurs " + (r.exitYear - 1) + ")" : "" };
      var income = { label: "Jahreseinkommen", value: F.money(r.firstNeed), sub: "im ersten Rentenjahr" + (r.totals.loan > 0 ? " ohne Kredite" + (r.totals.kv > 0 ? " und Krankenversicherung" : "") : r.totals.kv > 0 ? " ohne Krankenversicherung" : "") + (I.inflation > 0 ? ", danach +" + F.num(I.inflation, 1) + " %/Jahr" : "") };
      if (r.mode === "rate") return [
        { label: "Benötigte Sparrate", value: r.rateFound ? perMonth(r.needRate) : "nicht erreichbar", sub: ys <= 0 ? "keine Sparjahre" : ys + (ys === 1 ? " Jahr" : " Jahre") + " bis " + (r.exitYear - 1) + ", gesamt " + F.money(r.totals.saved), tone: r.rateFound ? null : "bad" },
        atRet, income, end
      ];
      return [
        { label: r.noReserve && r.found ? "Ausstieg mit Reserve" : "Ausstieg", value: r.exitYear + " (mit " + r.exitAge + ")", sub: ys <= 0 ? "sofort" : "noch " + ys + (ys === 1 ? " Jahr" : " Jahre") + " sparen, gesamt " + F.money(r.totals.saved + r.totals.savedEtf), tone: r.auto && !r.found ? "bad" : null }
      ].concat(r.noReserve ? [{ label: "Ausstieg ohne Reserve", value: r.noReserve.year != null ? yearAge(r.noReserve.year, I) : "keiner", sub: r.noReserve.year == null ? "reicht auch so nicht" : !r.found ? "mit Reserve kein Jahr" : r.noReserve.year < r.exitYear ? (r.exitYear - r.noReserve.year) + (r.exitYear - r.noReserve.year === 1 ? " Jahr" : " Jahre") + " früher" : "dasselbe Jahr" }] : [], [atRet, income, end]);
    },
    compareKpis: function (r, I) {
      return [
        { label: "Sparrate", value: r.mode === "rate" ? (r.rateFound ? perMonth(r.needRate) + " (benötigt)" : "nicht erreichbar") : perMonth(r.saveRate), n: r.mode === "rate" ? (r.rateFound ? r.needRate : null) : r.saveRate, better: r.mode === "rate" ? -1 : 0 },
        { label: "Ausstieg", value: (r.auto && !r.found ? "keins tragfähig (" : "") + r.exitYear + " mit " + r.exitAge + (r.auto && !r.found ? ")" : ""), n: r.exitYear, better: r.mode === "rate" ? 0 : -1 },
        { label: "Portfoliowert bei Rentenbeginn", value: r.valueAtRetire != null ? F.money(r.valueAtRetire) : "–", n: r.valueAtRetire, better: 1 },
        { label: "Entnommen netto", value: F.money(r.totals.net), n: r.totals.net, better: 1 },
        { label: "Steuern", value: F.money(r.totals.tax), n: r.totals.tax, better: -1 },
        { label: "Am Ende", value: r.ok ? F.money(r.endValue) : lasts(r), n: r.ok ? r.endValue : -1, better: 1 }
      ];
    },
    scenario: {
      headline: "Am wenigsten sparen", headlineIdx: 0,
      goals: function (I) {
        // Ernstfall: der Plan muss auch einen Crash von −75 % genau im Ausstiegsjahr überstehen
        var money = function (v) { return v == null ? "nicht erreichbar" : perMonth(v); };
        if (isRate(I)) return [
          { id: "rate", label: "Weniger sparen müssen", name: function () { return "Benötigte Sparrate"; }, get: function (r) { return r.rateFound ? r.needRate : null; }, fmt: money, diff: F.money, better: -1 },
          { id: "safe", label: "Sicher auch im Ernstfall", name: function () { return "Sparrate für den Ernstfall (−75 % im Ausstiegsjahr)"; }, get: function (r, J) { return C.crashRate(J); }, fmt: money, diff: F.money, better: -1 },
          { id: "retire", label: "Mehr Vermögen zur Rente", name: function () { return "Vermögen zur Rente"; }, get: function (r) { return r.valueAtRetire; }, fmt: F.money, diff: F.money, better: 1 }
        ];
        return [
          { id: "exit", label: "Früher aufhören", name: function () { return "Ausstieg"; }, get: function (r) { return r.exitYear; }, fmt: function (v) { return String(v); }, diff: function (v) { return v + (v === 1 ? " Jahr" : " Jahre"); }, better: -1 },
          { id: "retire", label: "Mehr Vermögen zur Rente", name: function () { return "Vermögen zur Rente"; }, get: function (r) { return r.valueAtRetire; }, fmt: F.money, diff: F.money, better: 1 },
          { id: "end", label: "Mehr am Ende", name: function () { return "Vermögen am Ende"; }, get: function (r) { return r.ok ? r.endValue : 0; }, fmt: F.money, diff: F.money, better: 1 }
        ];
      },
      changes: function (I) {
        var n = function (v) { return F.num(v, 4).replace(/,?0+$/, "").replace(/^$/, "0"); }, b = +I.btc || 0, b2 = b > 0 ? Math.round(b * 1.25 * 1e4) / 1e4 : 0.1, out = [
          { group: "Bitcoin heute", label: n(b2) + " statt " + n(b) + " BTC heute", I: { btc: b2 } },
          { group: "Bedarf", label: F.money(Math.round(I.needMonthly * 0.9)) + " statt " + F.money(I.needMonthly) + " netto im Monat", I: { needMonthly: Math.round(I.needMonthly * 0.9) } },
          { group: "Bedarf", label: F.money(Math.round(I.needMonthly * 1.1)) + " statt " + F.money(I.needMonthly) + " netto im Monat", I: { needMonthly: Math.round(I.needMonthly * 1.1) } },
          { group: "Lebenserwartung", label: "Lebenserwartung " + (+I.endAge + 5) + " statt " + I.endAge, I: { endAge: +I.endAge + 5 } },
          { group: "Lebenserwartung", label: "Lebenserwartung " + (I.endAge - 5) + " statt " + I.endAge, I: { endAge: Math.max(+I.age + 1, I.endAge - 5) } }
        ];
        if (isRate(I)) out.splice(1, 0, { group: "Rentenalter", label: "Rente mit " + (+I.retireAge + 2) + " statt " + I.retireAge, I: { retireAge: +I.retireAge + 2 } }, { group: "Rentenalter", label: "Rente mit " + (I.retireAge - 2) + " statt " + I.retireAge, I: { retireAge: Math.max(+I.age + 1, I.retireAge - 2) } });
        else {
          var rate = function (key, name, f) { var to = Math.round(I[key] * f), o = {}; o[key] = to; return { group: name, label: name + " " + F.money(to) + " statt " + F.money(I[key]), I: o }; }, more = [];
          if (+I.saveRate > 0) more.push(rate("saveRate", "Sparrate", 1.25), rate("saveRate", "Sparrate", 0.75));
          if (+I.etfSave > 0) more.push(rate("etfSave", "ETF-Sparrate", 1.25), rate("etfSave", "ETF-Sparrate", 0.75));
          out.splice.apply(out, [1, 0].concat(more));
        }
        return out;
      }
    },
    charts: function (r, I) {
      var ui = BN.ui, years = r.rows.map(function (x) { return x.year; }), X = r.exitYear;
      var acc = r.rows.map(function (x) { return x.year <= X ? x.value : null; });
      var ret = r.rows.map(function (x) { return x.year >= X ? x.value : null; });
      var mark = r.rows.map(function (x) { return x.year === X ? x.value : null; });
      var buf = r.rows.map(function (x, i) { return i === r.rows.length - 1 && r.bufferNeed > 0 ? r.bufferNeed : null; });
      var money = function (c) { return c.dataset.label + ": " + F.money(c.parsed.y); };
      var vals = r.rows.map(function (x) { return x.value; }).filter(function (v) { return v > 0; });
      var log = vals.length > 1 && Math.max.apply(null, vals) / Math.min.apply(null, vals) > 100;
      var yAx = log ? { type: "logarithmic", ticks: { callback: function (v) { var e = Math.log10(v); return Math.abs(e - Math.round(e)) < 1e-9 ? F.short(v) : ""; } } } : { ticks: { callback: function (v) { return F.short(v); } } };
      return [
        { label: usesEtf(I) ? "Vermögen" : "Bitcoin-Wert", note: (usesEtf(I) ? "Bitcoin und ETF zusammen. " : "") + (log ? "Logarithmische Skala (jede Linie = Faktor 10), damit frühe und späte Jahre lesbar bleiben. " : "") + "Orange: Ansparphase, grün: Entnahmephase. Das Dreieck markiert den Ausstieg " + X + "." + (r.bufferNeed > 0 ? " Der graue Punkt am Ende ist der gewünschte Puffer." : ""), config: {
          type: "line", data: { labels: years, datasets: [
            { label: "Ansparen", data: acc, borderColor: ui.col("btc"), backgroundColor: "rgba(242,169,0,.15)", fill: !log, pointRadius: 0, borderWidth: 2.5, tension: 0.2, spanGaps: false },
            { label: "Entnahmephase", data: ret, borderColor: ui.col("good"), backgroundColor: "rgba(47,158,68,.12)", fill: !log, pointRadius: 0, borderWidth: 2.5, tension: 0.2, spanGaps: false },
            { label: "Ausstieg " + X, data: mark, borderColor: ui.col("debt"), backgroundColor: ui.col("debt"), pointStyle: "triangle", pointRadius: 9, pointHoverRadius: 11, showLine: false }
          ].concat(r.bufferNeed > 0 ? [{ label: "Puffer-Ziel", data: buf, borderColor: ui.col("grey"), backgroundColor: ui.col("grey"), pointRadius: 6, showLine: false }] : []) }, options: { scales: { x: {}, y: yAx }, plugins: { tooltip: { filter: function (c) { return c.parsed.y != null; }, callbacks: { label: money } } } }
        } },
        { label: "Entnahmen", note: "Je Jahr: Sparbetrag (" + (r.totals.savedEtf > 0 ? "Bitcoin blau, ETFs türkis" : "blau") + ") vor dem Ausstieg, danach Netto-Entnahme (grün) und Steuer (rot). Rot schraffiert: Lücke, die nicht mehr gedeckt ist.", config: {
          type: "bar", data: { labels: years, datasets: [
            r.totals.saved > 0 || !(r.totals.savedEtf > 0) ? { label: r.totals.savedEtf > 0 ? "Gespart in Bitcoin" : "Gespart", data: r.rows.map(function (x) { return x.saved; }), backgroundColor: ui.col("blue"), stack: "w" } : null,
            r.totals.savedEtf > 0 ? { label: "Gespart in ETFs", data: r.rows.map(function (x) { return x.savedEtf; }), backgroundColor: ui.col("teal"), stack: "w" } : null,
            { label: "Netto entnommen", data: r.rows.map(function (x) { return x.net; }), backgroundColor: ui.col("good"), stack: "w" },
            { label: "Steuer", data: r.rows.map(function (x) { return x.tax; }), backgroundColor: ui.col("bad"), stack: "w" },
            { label: "Lücke", data: r.rows.map(function (x) { return x.short; }), backgroundColor: "rgba(214,51,108,.25)", borderColor: ui.col("bad"), borderWidth: 1, stack: "w" }
          ].filter(Boolean) }, options: { scales: { x: { stacked: true }, y: { stacked: true, ticks: { callback: function (v) { return F.short(v); } } } }, plugins: { tooltip: { callbacks: { label: money } } } }
        } }
      ];
    },
    rowClass: function (x) { return x.short > 0 ? "c-bad" : ""; },
    keep: ["value", "btc", "net", "short", "etfValue", "wealthReturn", "btcReturn", "saved", "price", "tax", "gross"],
    columns: function (r, I) {
      return [
        { id: "year", label: "Jahr", fmt: function (x) { return x.year + (x.year === r.exitYear ? " · Ausstieg" : I.model === "cycle" ? " · " + x.phase : ""); } },
        { id: "age", label: "Alter", fmt: function (x) { return String(x.age); } },
        { id: "price", label: "BTC-Kurs", fmt: function (x) { return F.money(x.price); } },
        BN.returnColumn(I)
      ].concat(usesEtf(I) ? [BN.wealthColumn(I, r.rows, function (x) { return [[x.btcValue, null], [x.etfValue, +I.etfReturn || 0]]; }, function (p) { return [[(+I.btc || 0) * p, null], [+I.etf || 0, +I.etfReturn || 0]]; })] : [], [   // ohne ETF wäre sie gleich der BTC-Rendite
        { id: "saved", label: r.totals.savedEtf > 0 ? "Gespart Bitcoin" : "Gespart", fmt: function (x) { return x.saved ? F.money(x.saved) : "–"; } }
      ], r.totals.savedEtf > 0 ? [{ id: "savedEtf", label: "Gespart ETF", fmt: function (x) { return x.savedEtf ? F.money(x.savedEtf) : "–"; } }] : [], [
        { id: "need", label: "Bedarf", fmt: function (x) { return x.need ? F.money(x.need) : "–"; }, def: false },
        { id: "loan", label: "davon Kredite", short: "Kredite", fmt: function (x) { return x.loan ? F.money(x.loan) : "–"; }, def: r.totals.loan > 0 },
        { id: "kv", label: "davon Krankenversicherung", short: "Krankenvers.", fmt: function (x) { return x.kv ? F.money(x.kv) : "–"; }, def: r.totals.kv > 0 },
        { id: "pension", label: "Gesetzliche Renten", short: "Renten", fmt: function (x) { return x.pension ? F.money(x.pension) : "–"; }, def: r.totals.pension > 0 },
        { id: "target", label: "Entnahme netto (Soll)", short: "Netto (Soll)", fmt: function (x) { return x.target ? F.money(x.target) : "–"; }, def: false },
        { id: "rent", label: "Miete", fmt: function (x) { return x.rent ? F.money(x.rent) : "–"; }, def: +I.rent > 0 },
        { id: "gross", label: "Verkauf brutto", short: "Brutto", fmt: function (x) { return x.gross ? F.money(x.gross) : "–"; } },
        { id: "tax", label: "Steuer", fmt: function (x) { return x.tax ? F.money(x.tax) : "–"; } },
        { id: "net", label: "Netto", fmt: function (x) { return x.net ? F.money(x.net) : "–"; } },
        { id: "fromEtf", label: "davon aus ETF", short: "aus ETF", fmt: function (x) { return x.fromEtf ? F.money(x.fromEtf) : "–"; }, def: usesEtf(I) },
        { id: "short", label: "Lücke", fmt: function (x) { return x.short ? F.money(x.short) : "–"; }, cls: function (x) { return x.short ? "c-bad" : ""; } },
        { id: "sold", label: "Verkauft BTC", fmt: function (x) { return x.sold ? F.num(x.sold, 4) : "–"; }, def: false },
        { id: "btc", label: "BTC", fmt: function (x) { return F.num(x.btc, 4); } },
        { id: "etfValue", label: "ETF-Wert", fmt: function (x) { return x.etfValue ? F.money(x.etfValue) : "–"; }, def: usesEtf(I) },
        { id: "value", label: "Wert", fmt: function (x) { return F.money(x.value); } }
      ]);
    },
    whatif: [
      { id: "floor", show: function (I) { return I.model !== "own"; }, label: function () { return "Kurs nur am unteren Band"; }, apply: function (I) { return Object.assign({}, I, { model: "floor", fromToday: false }); } },
      { id: "life5", label: function (I) { return "5 Jahre länger leben (bis " + (I.endAge + 5) + ")"; }, apply: function (I) { return Object.assign({}, I, { endAge: I.endAge + 5 }); } }
    ],
    events: [
      { type: "expense", label: "Einmalausgabe", range: false, amountLabel: "Betrag", defAmount: 20000, hint: "z. B. Auto, Umbau – wird aus ETF bezahlt, sonst aus Bitcoin" },
      { type: "income", label: "Einmaleinnahme", range: false, amountLabel: "Betrag", defAmount: 20000, hint: "z. B. Erbe, Abfindung – wird in Bitcoin angelegt" },
      { type: "parttime", label: "Teilzeit", range: true, amountLabel: "pro Monat", defAmount: 200, hint: "vor dem Ausstieg: geringere Sparrate, nur in Bitcoin; danach: Zuverdienst, der die Entnahme senkt" }
    ],
    stress: {
      etf: true,   // der strenge Zufallstest lässt auch ETFs schwanken
      logScale: true,
      rule: "Grün heißt: Mit der gefundenen Sparrate und dem Ausstiegsjahr reicht das Geld bis zum Planungsalter.",
      success: function (r) { return r.ok; },
      score: function (r) { return r.brokeYear != null ? 1 + (r.endYear - r.brokeYear + 1) : -r.endValue / Math.max(1, r.lastNeed) / 1000; },
      metric: function (r) { var I = r.input; return r.ok ? "reicht bis " + I.endAge + ", Rest " + F.short(r.endValue) : lasts(r); },
      value: function (r) { return r.rows.map(function (x) { return x.value; }); },
      mcLabel: "der Verläufe reicht das Geld bis zum Planungsalter",
      levers: [
        { label: "Bedarf −10 %", apply: function (I) { return Object.assign({}, I, fixAt(I), { needMonthly: Math.round(I.needMonthly * 0.9) }); } },
        { label: "2 Jahre länger arbeiten", apply: function (I) { return Object.assign({}, I, fixAt(I, 2)); } },
        { label: "Sparrate +20 %", apply: function (I) { var f = fixAt(I); return Object.assign({}, I, f, { saveRate: Math.round(f.saveRate * 1.2) }); } }
      ]
    }
  });
})();
