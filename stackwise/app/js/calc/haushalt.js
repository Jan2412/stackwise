/* Haushaltsplan – reine Rechenlogik (ohne DOM).
   Ansparphase bis zum Ruhestand, danach deckt jedes Jahr (Renten und Krankenversicherung: core/rente.js): Renten + Miete + Nebenverdienst → ETF/Anlagen → Bitcoin → Lücke.
   Mit Partner gibt es einen gemeinsamen Ruhestandsbeginn, angegeben als Alter der ersten Person (retireAge). Bis dahin laufen alle Sparraten. */
(function (root) {
  var BN = root.BN = root.BN || {}; BN.calc = BN.calc || {};

  var DEFAULTS = {
    age: 45, birthYear: null, btc: 0.03, btcSave: 50, btcBasis: 0,
    etf: 120000, etfSave: 300, etfReturn: 5, other: 0, otherReturn: 2, saveIncrease: 0,
    rent: 650, rentIndex: true,
    sideJob: 0, sideYears: 5,   // Nebenverdienst: netto im Monat (heutige Kaufkraft) in den ersten sideYears Jahren des Ruhestands
    pension1: 1400, pensionAge1: 67, pensionIndex: true, pensionRise: 0, pensionStart1: null, pensionStart2: null, birthMonth: "", birthFirst: false, partnerBirthMonth: "", partnerBirthFirst: false,   // Steigerung ohne Inflationsausgleich in %, Beginn „JJJJ-MM“
    partner: false, partnerAge: null, partnerBirthYear: null, partnerBtc: 0, partnerBtcSave: 0, pension2: 0, pensionAge2: 67, kv1: 0, kv2: 0,
    pensionHave1: 0, pensionHave2: 0, pensionCut: false,   // Renten bei frühem Ruhestand kürzen (core/rente.js); ohne geöffneten Plan setzt die Seite den gemeinsamen Wert ein
    // partnerAge null = so alt wie du; ist ein Geburtsjahr da, ergibt sich das Alter daraus
    retireAge: 58, need: 5000, planAge: 92,
    model: "cycle", ownReturn: 8, fromToday: false, cur: "EUR", inflation: 2,
    taxIncome: 0, taxEtf: null, etfTaxSeen: true, taxBtc: 0, hold: true,   // taxEtf null = ohne; die Seite setzt den gemeinsamen Satz ein
    // Bitcoin über btcMax % des Vermögens umschichten: "off", "retire" = ab dem Ruhestand, "step" = ab btcFrom Jahr für Jahr bis dahin,
    // "need" = ohne festen Anteil, so viel wie zur Absicherung des Bedarfs passt (SECURE)
    btcShift: "off", btcMax: 50, btcFrom: null,
    // Ziel: "etf", "cash" = Tagesgeld, "bond" = Anleihen. calmReturn = Zinsen im Jahr vor Steuern, null = CALM des Ziels
    shiftTo: "etf", calmReturn: null,
    cutPct: 0,   // Ausgaben in knappen Jahren um so viel % senken, zählt nur bei spendMode "fix"
    /* Ausgaben im Ruhestand: "fix" = immer der Bedarf, "dyn" = jedes Jahr neu aus dem Vermögen, siehe DYN.
       dynMin = kleinster Betrag im Monat in heutiger Kaufkraft, null = DYN.min mal Bedarf, dynMore = in guten Jahren höchstens so viel % mehr als der Bedarf,
       dynSwing = größte Änderung gegenüber dem Vorjahr in %, dynUse = Kapitalverzehr: so viel % des Vermögens dürfen bis Planende verbraucht werden */
    spendMode: "fix", dynMin: null, dynMore: 0, dynSwing: 10, dynUse: 100,
    loans: [], loanMode: "run",   // Kredite aus dem Gesamtvermögen in EUR, siehe core/kredit.js
    /* Selbst bewohnte Immobilie verkaufen und danach zur Miete wohnen. sellWhen: "retire" = zum Ruhestand, "year" = am 1.1. von sellYear.
       homeValue und homeRent (Miete im Monat) heute, homeCost = laufende Kosten als Eigentümer im Monat, die wegfallen (heutige Kaufkraft),
       homeLoans = ids der Kredite, die der Erlös ablöst, null = alle; sellPenalty = Vorfälligkeitsentschädigung, zählt nur bei laufender Zinsbindung;
       homeFund = Rücklage fürs Haus, die beim Verkauf frei wird, homeFundSave = Rate dafür im Monat, die ab dann bis zum Ruhestand in ETFs geht; sellTo = "etf" | "other" | "btc" */
    sellHome: false, sellWhen: "retire", sellYear: null, homeValue: 0, homeGrowth: 2, sellCost: 4, sellPenalty: 0, homeFund: 0, homeFundSave: 0, homeLoans: null, homeRent: 0, homeRentRise: 2, homeCost: 0, sellTo: "etf",
    events: [],         // [{type:'ausgabe'|'einnahme'|'bedarf'|'pause', year, to, amount}]
    custom: null, crashes: null
  };

  /* Bis 1.32.0 hatte der Partner ein eigenes Alter zum Aufhören (partnerRetire), der Ruhestand begann mit dem Späteren von beiden.
     Ältere Eingaben und Pläne auf das eine Alter umrechnen, damit das Jahr gleich bleibt. */
  var OLD = { partnerAge: 42, partnerBtc: 0.01, partnerBtcSave: 25, pension2: 900 };   // Beispielwerte des Partners bis 1.32.0
  function upgrade(inp) {
    if (!inp || !("partnerRetire" in inp)) return inp;
    var I = Object.assign({}, inp), D = Object.assign({}, DEFAULTS, OLD, inp); delete I.partnerRetire;
    if (D.partner) {
      I = Object.assign({}, OLD, I);
      if (D.partnerRetire != null) I.retireAge = Math.max(+D.retireAge, +D.age + (D.partnerRetire - D.partnerAge));
    } else for (var k in OLD) if (I[k] === OLD[k]) { I[k] = DEFAULTS[k]; if (k === "partnerAge") I.partnerBirthYear = null; }   // nie mit Partner gerechnet: Beispielwerte weg
    return I;
  }

  var CALM = { cash: 2, bond: 3 }, TF = 0.7;   // Vorgabe für die Zinsen; TF = Anteil des ETF-Gewinns, der bei Teilfreistellung zählt
  // Zinssatz des ruhigen Ziels in % vor Steuern
  function calmRate(I) { return I.calmReturn == null || I.calmReturn === "" ? CALM[I.shiftTo] || 0 : +I.calmReturn; }
  // Steuer auf Zinsen (0 bis 1): Satz der ETF-Steuer ohne Teilfreistellung
  function calmTax(I) { return Math.min(1, (+I.taxEtf || 0) / 100 / (I.etfTf ? TF : 1)); }

  /* Umschichten nach Bedarf: nötig = was bis Planende nach Renten, Miete und künftigen Sparraten noch zu zahlen ist, wenn es real % über der Inflation wächst.
     Reicht das Vermögen dafür, liegen share davon außerhalb von Bitcoin. Reicht es noch nicht, ist es entsprechend weniger: Dann braucht der Plan
     das Wachstum. Regel und Werte sind im strengen Zufallstest gewählt, sie trugen bei verschiedenen Plänen meist besser als ein fester Anteil. */
  var SECURE = { share: 0.8, real: 1 };
  // Anteil des Vermögens W, der bei nötigem Betrag R außerhalb von Bitcoin liegen soll
  function secureShare(W, R) { return !(R > 0) || !(W > 0) ? 0 : SECURE.share * Math.min(W / R, R / W); }

  /* Dynamische Entnahme nach dem Vorbild von Vanguard Dynamic Spending und dessen Erweiterung um einen Kapitalverzehr (Generalized Dynamic Spending):
     Jedes Jahr wird neu gerechnet, was das Vermögen hergibt, die Änderung zum Vorjahr ist nach oben und unten begrenzt.
     Dort ist es ein Prozentsatz des Depots. Hier kommen Renten, Miete und Kredite zu verschiedenen Zeiten dazu, deshalb zählt der Anteil des Bedarfs,
     der sich bis Planende gleichbleibend bezahlen lässt, wenn das Vermögen real % über der Inflation wächst. */
  var DYN = { min: 0.8, real: 1 };
  function isDyn(I) { return I.spendMode === "dyn" && +I.need > 0; }
  // Grenzen als Anteil des Bedarfs [kleinster, größter]. Der Mindestbetrag liegt nie über dem Bedarf
  function dynRange(I) { return [I.dynMin == null || I.dynMin === "" ? DYN.min : Math.min(1, Math.max(0, +I.dynMin || 0) / I.need), 1 + Math.max(0, +I.dynMore || 0) / 100]; }

  var TIGHT = 2;   // Rendite über der Inflation, mit der ein Jahr als knapp gilt

  // Volle Monate, die vom laufenden Jahr noch kommen. Die Rate dieses Monats steckt schon im Bestand
  function restMonths() { return 11 - BN.model.D.today.getUTCMonth(); }

  // Aus einem Topf (Wert V, Einstand Bas, Steuersatz t auf den Gewinnanteil) netto X holen.
  // Rückgabe [verkauft brutto, netto erhalten]; Durchschnittskosten-Methode.
  function draw(V, Bas, t, X) {
    if (V <= 0 || X <= 0) return [0, 0];
    var g = Bas >= V ? 0 : 1 - Bas / V, k = 1 - t * g, maxNet = V * k;
    if (maxNet <= X) return [V, maxNet];
    return [X / k, X];
  }

  // Wert der Immobilie am 1.1. des Jahres y
  function homeAt(I, y) { return Math.max(0, +I.homeValue || 0) * Math.pow(1 + (+I.homeGrowth || 0) / 100, y - BN.model.currentYear()); }
  // Jahr des Verkaufs, null ohne Verkauf oder nach dem Planende
  function saleOf(I, retireYear, endYear) {
    if (!I.sellHome || !(+I.homeValue > 0)) return null;
    var y = Math.max(BN.model.currentYear() + 1, I.sellWhen === "year" && +I.sellYear ? +I.sellYear : retireYear), v = homeAt(I, y);
    return y > endYear ? null : { year: y, value: v, cost: v * Math.max(0, Math.min(100, +I.sellCost || 0)) / 100 };
  }

  // etfYear (optional): { jahr: Faktor } auf die ETF-Rendite dieses Jahres, für Zufallsverläufe mit schwankenden Kursen; etfYear.bond = dasselbe für Anleihen
  function run(inp, priceOverride, etfYear) {
    var m = BN.model, I = m.ages(Object.assign({}, DEFAULTS, upgrade(inp)));
    if (I.partnerAge == null) I.partnerAge = I.age;
    var cy = m.currentYear(), y0 = cy + 1, fx = m.fx(I.cur);
    var opt = { model: I.model, own: I.ownReturn, fromToday: I.fromToday, custom: I.custom, crashes: I.crashes, override: priceOverride };
    var inf = 1 + (I.inflation || 0) / 100, rE = (I.etfReturn || 0) / 100, rO = (I.otherReturn || 0) / 100, sInc = 1 + (I.saveIncrease || 0) / 100;
    var tI = (I.taxIncome || 0) / 100, tE = (I.taxEtf || 0) / 100, tB = (I.taxBtc || 0) / 100;
    var partner = !!I.partner, ev = I.events || [], EL = ev.length, k;
    // Ende: beide Personen haben das Planungsalter erreicht
    var endYear = cy + Math.max(I.planAge - I.age, partner ? I.planAge - I.partnerAge : 0);
    if (endYear < y0) endYear = y0;
    var retireYear = Math.max(y0, cy + (I.retireAge - I.age));   // mit Partner für beide gemeinsam
    var btc = I.btc + (partner ? I.partnerBtc || 0 : 0), btcBas = I.btcBasis || 0, bN = 0, basN = 0, etf = I.etf, etfBas = I.etf, oth = I.other, othBas = I.other;
    // Ruhiges Ziel beim Umschichten: Zinsen werden jedes Jahr versteuert, beim Entnehmen fällt deshalb nichts mehr an
    var calm = 0, calmOn = I.shiftTo === "cash" || I.shiftTo === "bond", rC = calmOn ? calmRate(I) / 100 : 0, tC = calmTax(I), swing = I.shiftTo === "bond" && etfYear && etfYear.bond || null;
    var rows = [], tot = { need: 0, income: 0, gap: 0, etf: 0, btc: 0, loan: 0, kv: 0, shift: 0, shiftTax: 0, cut: 0, cutYears: 0 }, firstGap = null, wealthRetire = null, wealthRetireReal = null;
    // Betrag aus Tagesgeld oder Anleihen (Puffer, damit ETFs weiterwachsen), dann ETF, dann weiteren Anlagen, dann Bitcoin holen
    function pull(row, spend, P) {
      if (calm > 0) { var qc = Math.min(calm, spend); calm -= qc; spend -= qc; row.fromCalm += qc; row.fromEtf += qc; }
      var d = draw(etf, etfBas, tE, spend);
      if (d[0] > 0) { etfBas *= etf > 0 ? 1 - d[0] / etf : 0; etf -= d[0]; }
      var got = d[1], rest = spend - got;
      if (rest > 1e-9) {
        d = draw(oth, othBas, tE, rest);
        if (d[0] > 0) { othBas *= oth > 0 ? 1 - d[0] / oth : 0; oth -= d[0]; }
        got += d[1]; rest -= d[1];
      }
      row.fromEtf += got;
      if (rest > 1e-9) {   // zuerst der ältere Bestand, dann Käufe, für die keine Haltefrist gilt
        var V = btc * P; d = draw(V, btcBas, tB, rest);
        if (d[0] > 0) { var q = d[0] / P; btcBas *= btc > 0 ? 1 - q / btc : 0; btc -= q; row.btcSold += q; }
        row.fromBtc += d[1]; rest -= d[1];
      }
      if (rest > 1e-9 && bN > 0) {
        d = draw(bN * P, basN, m.HOLD.rate / 100, rest);
        if (d[0] > 0) { var qn = d[0] / P; basN *= 1 - qn / bN; bN -= qn; row.btcSold += qn; }
        row.fromBtc += d[1]; rest -= d[1];
      }
      row.gap += rest > 0.01 ? rest : 0;
    }
    /* Höchstanteil von Bitcoin am 1.1. des Jahres y, 1 = keine Grenze. Schrittweise sinkt er ab from in gleichen Schritten bis zum ersten Ruhestandsjahr.
       Umgeschichtet wird nur, was darüber liegt: verkaufen, Steuer zahlen, den Rest ins Ziel. Zurückgekauft wird nie. */
    var byNeed = I.btcShift === "need", shiftOn = byNeed || I.btcShift === "retire" || I.btcShift === "step", max = Math.max(0, Math.min(100, +I.btcMax || 0)) / 100, from = Math.min(retireYear, +I.btcFrom || y0);
    function cap(y, W) {
      if (!shiftOn) return 1;
      if (byNeed) return 1 - secureShare(W, goal[y] * Math.pow(inf, y - cy));
      if (y >= retireYear) return max;
      return I.btcShift === "step" && y >= from ? 1 - (1 - max) * (y - from + 1) / (retireYear - from + 1) : 1;
    }
    function shift(row, y, P) {
      var c = cap(y, row.wealthBefore); if (c >= 1 || !(P > 0)) return;
      // erst der ältere Bestand, dann Käufe ohne Haltefrist. x so, dass der Anteil nach der Steuer genau c ist
      [[btc, btcBas, tB], [bN, basN, m.HOLD.rate / 100]].forEach(function (p, k) {
        var B = (btc + bN) * P, V = p[0] * P, over = B - c * (B + etf + oth + calm); if (!(over > 1e-6) || !(V > 0)) return;
        var t = p[2] * (p[1] >= V ? 0 : 1 - p[1] / V), x = Math.min(V, over / (1 - c * t)), q = x / P;
        if (k) { basN *= 1 - q / bN; bN -= q; } else { btcBas *= 1 - q / btc; btc -= q; }
        if (calmOn) calm += x * (1 - t); else { etf += x * (1 - t); etfBas += x * (1 - t); } row.shift += x; row.shiftTax += x * t; row.btcShift += q;
      });
      tot.shift += row.shift; tot.shiftTax += row.shiftTax;
    }
    // Nebenverdienst im Jahr y, in heutiger Kaufkraft
    function side(y) { return y < retireYear + (+I.sideYears || 0) ? 12 * Math.max(0, +I.sideJob || 0) : 0; }
    /* Verkauf der Immobilie am 1.1.: Wert minus Kosten minus Restschuld geht ins Vermögen, ab dann kommt die Miete dazu und Eigentümerkosten fallen weg. */
    var sale = saleOf(I, retireYear, endYear); I.sale = sale ? { year: sale.year, loans: I.homeLoans } : null;
    if (sale) { var st = BN.kredit ? BN.kredit.settle(I, retireYear, endYear) : { debt: 0, names: [], fixed: false }; Object.assign(sale, st); sale.penalty = sale.debt > 0 && sale.fixed ? Math.max(0, +I.sellPenalty || 0) : 0; sale.fund = Math.max(0, +I.homeFund || 0); sale.net = sale.value - sale.cost - sale.penalty - sale.debt + sale.fund; }
    function homeRent(y) { return sale && y >= sale.year ? 12 * Math.max(0, +I.homeRent || 0) * Math.pow(1 + (+I.homeRentRise || 0) / 100, y - cy) : 0; }
    function homeCost(y) { return sale && y >= sale.year ? 12 * Math.max(0, +I.homeCost || 0) * Math.pow(inf, y - cy) : 0; }
    var hasLoan = !!BN.kredit && BN.kredit.active(I);
    /* Knappe Jahre: Das Vermögen am 1.1. reicht nicht für alles, was bis Planende nach Renten und Miete noch zu zahlen ist, wenn es nur mit der
       Inflation und TIGHT % im Jahr darüber wächst. left[y] = dafür nötiges Vermögen in heutiger Kaufkraft. */
    var dyn = isDyn(I) ? dynamic() : null, pace = 1, cutK = dyn ? 0 : Math.max(0, Math.min(100, +I.cutPct || 0)) / 100, left = cutK > 0 ? required(TIGHT, retireYear) : null, goal = byNeed ? required(SECURE.real, y0) : null;
    // Nötiges Vermögen am 1.1. je Jahr ab first bei real % über der Inflation. Vor dem Ruhestand zählen künftige Sparraten und Einnahmen dagegen
    function required(real, first) {
      var left = {}; left[endYear + 1] = 0;
      for (var z = endYear; z >= first; z--) {
        if (z < retireYear) {
          var dv = Math.pow(inf, z - cy), sv = 12 * Math.pow(sInc, z - cy) * ((+I.etfSave || 0) + (+I.btcSave || 0) + (partner ? +I.partnerBtcSave || 0 : 0)), out = sale && z >= sale.year ? homeRent(z) - homeCost(z) - (BN.kredit ? BN.kredit.freed(I, z, endYear) : 0) - 12 * Math.max(0, +I.homeFundSave || 0) : 0;
          for (k = 0; k < EL; k++) { if (ev[k].type === "pause" && z >= ev[k].year && z <= (ev[k].to || ev[k].year)) sv = 0; else if (z === +ev[k].year) out += ev[k].type === "ausgabe" ? +ev[k].amount : ev[k].type === "einnahme" ? -ev[k].amount : 0; }
          var nx = left[z + 1]; if (sale && z + 1 === sale.year) nx -= sale.net / (dv * inf);
          left[z] = Math.max(0, nx / (1 + real / 100) + (out - sv) / dv); continue;
        }
        var dz = Math.pow(inf, z - cy), pz = BN.rente.year(I, z, retireYear), nz = I.need, xz = 0;
        for (k = 0; k < EL; k++) { if (ev[k].type === "bedarf" && z >= ev[k].year) nz = +ev[k].amount; else if (ev[k].type === "ausgabe" && z === +ev[k].year) xz += +ev[k].amount; }
        var lz = hasLoan ? BN.kredit.due(I, z, retireYear, endYear) : 0;
        var later = left[z + 1]; if (sale && z + 1 === sale.year) later = Math.max(0, later - sale.net / (dz * inf));   // der Erlös kommt erst noch
        left[z] = later / (1 + real / 100) + Math.max(0, 12 * nz + (lz + homeRent(z) - homeCost(z) + pz.kv - pz.p1 - pz.p2 - 12 * I.rent * (I.rentIndex ? dz : 1) * (1 - tI)) / dz - side(z)) + xz / dz;
      }
      return left;
    }
    /* → f(y, W): Anteil des Bedarfs, den das Vermögen W (1.1. des Jahres y, heutige Kaufkraft) bis Planende trägt. Das Geld muss auch in jedem Jahr
       dazwischen reichen, denn eine spätere Rente oder ein späterer Erlös bezahlt nicht die Jahre davor. */
    function dynamic() {
      var A = {}, O = {}, In = {}, v = 1 / (1 + DYN.real / 100), hold = 1 - Math.max(0, Math.min(100, I.dynUse == null ? 100 : +I.dynUse || 0)) / 100;
      for (var z = retireYear; z <= endYear; z++) {
        var dz = Math.pow(inf, z - cy), pz = BN.rente.year(I, z, retireYear), nz = I.need, xz = 0, got = sale && z === sale.year ? sale.net : 0;
        for (k = 0; k < EL; k++) { if (ev[k].type === "bedarf" && z >= ev[k].year) nz = +ev[k].amount; else if (z === +ev[k].year) { if (ev[k].type === "ausgabe") xz += +ev[k].amount; else if (ev[k].type === "einnahme") got += +ev[k].amount; } }
        A[z] = 12 * nz; In[z] = got / dz;
        O[z] = ((hasLoan ? BN.kredit.due(I, z, retireYear, endYear) : 0) + homeRent(z) - homeCost(z) + pz.kv - pz.p1 - pz.p2 - 12 * I.rent * (I.rentIndex ? dz : 1) * (1 - tI) + xz) / dz - side(z);
      }
      return function (y, W) {
        var d = 1, a = 0, o = 0, best = Infinity;
        for (var z = y; z <= endYear; z++) {
          a += d * A[z]; o += d * (O[z] - (z > y ? In[z] : 0)); d *= v;   // Einnahmen des Jahres y stecken schon in W
          if (a > 0) best = Math.min(best, (W - o - (z === endYear ? hold * W * d : 0)) / a);
        }
        return best;
      };
    }
    // Vom laufenden Jahr zählen nur die restlichen Monate, bei Sparraten und Rendite.
    // Es erzeugt keine Zeile; Bitcoin wird zum heutigen Kurs gekauft.
    var rest = restMonths();
    for (var y = cy; y <= endYear; y++) {
      var rY = (1 + rE) * (etfYear && etfYear[y] || 1), i = y - cy, defl = Math.pow(inf, i), retired = y >= retireYear;
      if (y === cy && retireYear <= cy) continue;   // schon im Ruhestand: kein Sparjahr mehr
      var P = m.priceUSD(y, opt) * fx;   // laufendes Jahr: heutiger Kurs
      var a1 = I.age + i, a2 = I.partnerAge + i;
      var pause = false, oneOff = 0, inflow = 0, needBase = I.need;
      for (k = 0; k < EL; k++) {
        var e = ev[k];
        if (e.type === "pause" && y >= e.year && y <= (e.to || e.year)) pause = true;
        else if (e.type === "ausgabe" && y === +e.year) oneOff += +e.amount;
        else if (e.type === "einnahme" && y === +e.year) inflow += +e.amount;
        else if (e.type === "bedarf" && y >= e.year) needBase = +e.amount;
      }
      if (inflow > 0) { etf += inflow; etfBas += inflow; }
      var row = { year: y, age: a1, age2: partner ? a2 : null, price: P, retired: retired, need: 0, p1: 0, p2: 0, inc2: 0, rent: 0, side: 0, fromEtf: 0, fromCalm: 0, fromBtc: 0, gap: 0, saveBtc: 0, saveEtf: 0, surplus: 0, btcSold: 0, loan: 0, kv: 0, shift: 0, shiftTax: 0, btcShift: 0, cut: 0, homeRent: homeRent(y), sale: 0 };
      if (sale && y === sale.year) {
        row.sale = sale.net;
        if (!(sale.net > 0)) { if (sale.net < 0) pull(row, -sale.net, P); }   // Erlös reicht nicht für die Kredite
        else if (I.sellTo === "other") { oth += sale.net; othBas += sale.net; }
        else if (I.sellTo === "btc" && P > 0) { if (m.holdTax(I, y)) { bN += sale.net / P; basN += sale.net; } else { btc += sale.net / P; btcBas += sale.net; } }
        else { etf += sale.net; etfBas += sale.net; }
      }
      row.wealthBefore = (btc + bN) * P + etf + oth + calm;   // Stand am 1.1.
      if (shiftOn && y > cy) shift(row, y, P);
      if (byNeed && y > cy) row.secured = goal[y] > 0 ? (etf + oth + calm) / (goal[y] * defl) : null;   // so viel vom nötigen Betrag liegt außerhalb von Bitcoin
      // Jahresfaktor des ruhigen Ziels nach Steuer auf die Zinsen, bei Anleihen im Zufallstest mit Kursschwankung
      var halfC = calm > 0 ? Math.sqrt((1 + rC * (1 - tC)) * (swing && swing[y] || 1)) : 1;
      var half, halfO, spend = oneOff;   // einmalige Ausgaben auch in der Ansparphase aus den Töpfen
      if (!retired) {
        var n = y === cy ? rest : 12, gE = Math.pow(rY, n / 12), gO = Math.pow(1 + rO, n / 12);
        var f = Math.pow(sInc, i), se = pause ? 0 : n * I.etfSave * f;
        var sb = pause ? 0 : n * f * (I.btcSave + (partner ? I.partnerBtcSave || 0 : 0));
        // Bitcoin: alle Monatsraten des Jahres zum Kurs vom 1.1.; ETF: monatlich gespart, im Schnitt zur Jahresmitte. half = zweite Hälfte der Rendite, sie kommt nach den Ausgaben
        if (P > 0 && sb > 0) { if (m.holdTax(I, y)) { bN += sb / P; basN += sb; } else { btc += sb / P; btcBas += sb; } }
        half = Math.sqrt(gE); halfO = Math.sqrt(gO);
        etf = etf * half + se; etfBas += se; oth *= halfO; calm *= halfC;
        row.saveBtc = sb; row.saveEtf = se;
        // Miete statt Kreditrate und Eigentümerkosten: Was sie mehr kostet, kommt aus dem Vermögen, was frei wird, geht in ETFs
        if (sale && y >= sale.year) { row.homeMore = row.homeRent - homeCost(y) - (BN.kredit ? BN.kredit.freed(I, y, endYear) : 0) - 12 * Math.max(0, +I.homeFundSave || 0); if (row.homeMore > 0) spend += row.homeMore; else { etf -= row.homeMore; etfBas -= row.homeMore; } }
      } else {
        // Kreditrate kommt zum Bedarf dazu. Eine Ablösung wird am 1.1. bezahlt, das Geld wächst also nicht mehr mit
        row.loan = hasLoan ? BN.kredit.due(I, y, retireYear, endYear) : 0; tot.loan += row.loan;
        var lump = I.loanMode === "payoff" ? row.loan : 0;
        if (lump > 0) pull(row, lump, P);
        // Ausgegeben wird übers Jahr verteilt, gerechnet zur Jahresmitte: halbe Rendite, Entnahme, halbe Rendite. Bitcoin wird zum Kurs vom 1.1. verkauft
        half = Math.sqrt(rY); halfO = Math.sqrt(1 + rO); etf *= half; oth *= halfO; calm *= halfC;
        var pen = BN.rente.year(I, y, retireYear), idxR = I.rentIndex ? defl : 1;
        row.kv = pen.kv; tot.kv += pen.kv;   // Krankenversicherung bis zur Rente kommt zum Bedarf dazu
        row.needBase = needBase;   // Bedarf dieses Jahres vor dem Anpassen
        if (left && row.wealthBefore < left[y] * defl) { row.cut = 12 * needBase * defl * cutK; needBase *= 1 - cutK; tot.cut += row.cut; tot.cutYears++; }
        if (dyn) {   // erst die Grenze zum Vorjahr, dann Mindest- und Höchstbetrag. Vor dem ersten Jahr gilt der Bedarf
          var sw = Math.max(0, +I.dynSwing || 0) / 100, lim = dynRange(I);
          pace = Math.max(lim[0], Math.min(lim[1], Math.max(pace * (1 - sw), Math.min(pace * (1 + sw), dyn(y, row.wealthBefore / defl)))));
          if (pace < 1 - 1e-9) { row.cut = 12 * needBase * defl * (1 - pace); tot.cut += row.cut; tot.cutYears++; }
          row.pace = pace; needBase *= pace;
        }
        row.living = needBase;   // zum Leben im Monat, heutige Kaufkraft; ohne Kredite, eigene Miete und Krankenversicherung
        var need = Math.max(0, 12 * needBase * defl + (row.loan - lump) + row.kv + row.homeRent - homeCost(y));
        row.p1 = pen.p1; row.p2 = pen.p2;
        row.inc2 = 0;   // bis 1.2.1: Partner-Einkommen im Ruhestand; jetzt gehen beide gemeinsam in den Ruhestand
        row.rent = 12 * I.rent * idxR * (1 - tI);
        row.side = side(y) * defl;
        var incomes = row.p1 + row.p2 + row.inc2 + row.rent + row.side;
        row.need = need;
        tot.need += need; tot.income += Math.min(need, incomes);
        if (incomes > need) { row.surplus = incomes - need; etf += row.surplus; etfBas += row.surplus; }
        spend += Math.max(0, need - incomes);
        row.need += oneOff + lump;
      }
      if (!retired) row.need = spend;
      if (spend > 0) pull(row, spend, P);
      etf *= half; oth *= halfO; calm *= halfC;
      tot.etf += row.fromEtf; tot.btc += row.fromBtc; tot.gap += row.gap;
      if (row.gap > 0 && firstGap == null) firstGap = y;
      if (btc < 1e-12) btc = 0; if (bN < 1e-12) bN = basN = 0; if (etf < 1e-9) etf = 0; if (oth < 1e-9) oth = 0; if (calm < 1e-9) calm = 0;
      row.btc = btc + bN; row.btcValue = row.btc * P; row.etfValue = etf + oth + calm; row.othValue = oth; row.calmValue = calm; row.wealth = row.btcValue + row.etfValue;
      row.wealthReal = row.wealth / defl; row.defl = defl;
      if (y === retireYear - 1) { wealthRetire = row.wealth; wealthRetireReal = wealthRetire / defl; }   // Stand am Ende des letzten Sparjahres
      if (y > cy) rows.push(row);
    }
    if (sale && sale.year === retireYear && wealthRetire != null) { wealthRetire += sale.net; wealthRetireReal += sale.net / Math.pow(inf, retireYear - 1 - cy); }   // Erlös am ersten Tag des Ruhestands
    var last = rows[rows.length - 1];
    return {
      input: I, rows: rows, startYear: y0, endYear: last.year, retireYear: retireYear,
      wealthRetire: wealthRetire == null ? rows[0].wealth : wealthRetire, wealthRetireReal: wealthRetireReal == null ? rows[0].wealth : wealthRetireReal,
      incomeShare: tot.need > 0 ? tot.income / tot.need : 1,
      totals: { need: tot.need, income: tot.income, etf: tot.etf, btc: tot.btc, gap: tot.gap, loan: tot.loan, kv: tot.kv, shift: tot.shift, shiftTax: tot.shiftTax, cut: tot.cut, cutYears: tot.cutYears, wealthEnd: last.wealth, wealthEndReal: last.wealthReal },
      sale: sale, loan: BN.kredit ? BN.kredit.retire(I, retireYear, last.year) : null, endDefl: last.defl,
      firstGap: firstGap, reachYear: firstGap == null ? last.year : firstGap - 1,
      ok: firstGap == null
    };
  }

  BN.calc.haushalt = { restMonths: restMonths, DEFAULTS: DEFAULTS, CALM: CALM, SECURE: SECURE, DYN: DYN, isDyn: isDyn, dynRange: dynRange, secureShare: secureShare, calmRate: calmRate, calmTax: calmTax, run: run, homeAt: homeAt, draw: draw, upgrade: upgrade };
})(typeof window !== "undefined" ? window : globalThis);
