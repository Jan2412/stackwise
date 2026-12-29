/* Gesetzliche Renten und Krankenversicherung im Ruhestand, für FIRE-Rechner und Haushaltsplan. Reine Rechenlogik (ohne DOM).
   Alle Beträge pro Monat in heutiger Kaufkraft. Renten steigen mit der Inflation (pensionIndex) oder um pensionRise % im Jahr. partner: zweite Person mit eigenem Rentenalter (pensionAge2) und Beitrag (kv2). */
(function (root) {
  var BN = root.BN = root.BN || {};

  /* Freiwillig gesetzlich Versicherte 2027, Kranken- und Pflegeversicherung ohne Krankengeld: 14,0 % + 2,9 % (Durchschnitt) + 3,6 % (mit Kind),
     ohne Kinder 0,9 Punkte mehr. Mindestens auf 1.376,67 €, höchstens auf 6.375 € Einkünfte im Monat. Nur für Hinweis und Vorschlag, der Plan rechnet mit der Eingabe. */
  var GKV = { year: 2027, rate: 20.5, childless: 0.9, min: 1376.67, max: 6375, family: 590 };
  GKV.of = function (base, childless) { return Math.round(base * (GKV.rate + (childless ? GKV.childless : 0)) / 100); };

  /* Rente bei Ruhestand ab Jahr X, pro Monat in heutiger Kaufkraft vor Abzug. Eingetragen ist die Hochrechnung der Renteninformation, die Beiträge
     bis zum Rentenalter annimmt. Mit pensionCut zählt nur, was bis X zusammenkommt: der heute erreichte Anspruch (pensionHave) und davon,
     was bis zum Rentenalter noch dazukäme, der Anteil der Jahre bis X. Die Hochrechnung nimmt gleichbleibende Beiträge an, daher gleichmäßig. */
  /* Rentenbeginn als Zahl der Monate (Jahr × 12 + Monat ab 0). Mit eingetragenem Monat (pensionStart „JJJJ-MM“, steht im Bescheid) zählt genau der,
     sonst Januar des Jahres, in dem das Rentenalter erreicht wird. */
  function begin(I, two) {
    var m = /^(\d{4})-(\d{2})$/.exec((two ? I.pensionStart2 : I.pensionStart1) || "");
    return m && +m[2] >= 1 && +m[2] <= 12 ? +m[1] * 12 + +m[2] - 1 : 12 * (BN.model.currentYear() + +(two ? I.pensionAge2 : I.pensionAge1) - +(two && I.partnerAge != null ? I.partnerAge : I.age));
  }
  // Monate mit Rente im Jahr y
  function months(I, y, two) { return Math.max(0, Math.min(12, 12 * (y + 1) - begin(I, two))); }

  var CAREER = 20;   // ohne eingetragenen Anspruch: Beiträge gleichmäßig ab diesem Alter
  function person(I, two) {
    var age = +(two && I.partnerAge != null ? I.partnerAge : I.age), full = +(two ? I.pension2 : I.pension1) || 0, at = age + begin(I, two) / 12 - BN.model.currentYear(), own = +(two ? I.pensionHave2 : I.pensionHave1) || 0;
    var part = at > CAREER ? Math.max(0, Math.min(1, (age + 1 - CAREER) / (at - CAREER))) : 1;   // Stand Ende des laufenden Jahres
    return { age: age, full: full, at: at, have: own > 0 ? Math.min(own, full) : full * part };
  }
  function have(I, two) { return person(I, two).have; }
  function pension(I, X, two) {
    var p = person(I, two), left = p.at - p.age - 1, y = X - BN.model.currentYear() - 1;   // volle Jahre bis zur Rente und bis zum Ruhestand
    if (!I.pensionCut || y >= left) return p.full;
    return p.have + (p.full - p.have) * Math.max(0, y) / left;
  }

  // Jahresbeträge im Jahr y bei Ruhestand ab Jahr X: Renten nach Abzug (taxIncome) und Beiträge bis zum Rentenalter der jeweiligen Person
  function year(I, y, X) {
    var i = y - BN.model.currentYear(), defl = Math.pow(1 + (+I.inflation || 0) / 100, i), idx = I.pensionIndex ? defl : Math.pow(1 + (+I.pensionRise || 0) / 100, i), k = 1 - (+I.taxIncome || 0) / 100;
    var r1 = months(I, y, false), r2 = I.partner ? months(I, y, true) : 0;   // im ersten Jahr zählen nur die Monate ab dem Beginn
    return {
      p1: r1 ? r1 * pension(I, X, false) * idx * k : 0, p2: r2 ? r2 * pension(I, X, true) * idx * k : 0,
      kv: defl * ((12 - r1) * (+I.kv1 || 0) + (I.partner ? (12 - r2) * (+I.kv2 || 0) : 0))
    };
  }
  // Erstes Jahr mit Rente je Person
  function start(I, two) { return Math.floor(begin(I, two) / 12); }
  // Eingetragener Beginn als „01/2053“, null ohne Eintrag
  function startText(I, two) { var s = two ? I.pensionStart2 : I.pensionStart1; return /^\d{4}-\d{2}$/.test(s || "") ? s.slice(5) + "/" + s.slice(0, 4) : null; }

  BN.rente = { GKV: GKV, CAREER: CAREER, have: have, pension: pension, year: year, begin: begin, start: start, startText: startText };
})(typeof window !== "undefined" ? window : globalThis);
