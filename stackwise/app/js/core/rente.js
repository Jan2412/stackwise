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
  /* Regelaltersgrenze in Monaten nach Geburtsjahr (§§ 35, 235 SGB VI): bis Jahrgang 1946 65 Jahre, 1947 bis 1958 je einen Monat mehr,
     bis 1963 je zwei, ab 1964 67 Jahre. Eine höhere Grenze ab Jahrgang 1968 ist geplant, aber nicht beschlossen (Stand Dezember 2026). */
  function limit(born) { return 780 + (born <= 1946 ? 0 : born <= 1958 ? born - 1946 : born <= 1963 ? 12 + 2 * (born - 1958) : 24); }
  function bornIn(I, two) { return BN.model.currentYear() - +(two && I.partnerAge != null ? I.partnerAge : I.age); }
  // Rentenalter in Monaten. 67 steht für die Regelaltersgrenze, sie liegt in Deutschland vor Jahrgang 1964 etwas niedriger
  function ageMonths(I, two) { var a = +(two ? I.pensionAge2 : I.pensionAge1); return a === 67 && (I.tax || "DE") === "DE" ? limit(bornIn(I, two)) : Math.round(12 * a); }
  /* Beginn aus Geburtsmonat (1 bis 12) und Rentenalter: der Monat nach dem Geburtstag. Wer am Ersten geboren ist, vollendet das Lebensjahr
     schon am Tag davor und bekommt die Rente einen Monat früher (§ 99 SGB VI, § 187 Abs. 2 BGB). */
  function due(I, two, month, first) { return 12 * bornIn(I, two) + month - 1 + ageMonths(I, two) + (first ? 0 : 1); }
  function byBirth(I, two) {
    var m = +(two ? I.partnerBirthMonth : I.birthMonth); return m >= 1 && m <= 12 ? due(I, two, m, two ? I.partnerBirthFirst : I.birthFirst) : null;
  }
  /* Rentenbeginn als Zahl der Monate (Jahr × 12 + Monat ab 0). Mit eingetragenem Monat (pensionStart „JJJJ-MM“, steht im Bescheid) zählt genau der,
     sonst der aus dem Geburtsmonat berechnete, ohne beides Januar des Jahres, in dem das Rentenalter erreicht wird. */
  function begin(I, two) {
    var m = /^(\d{4})-(\d{2})$/.exec((two ? I.pensionStart2 : I.pensionStart1) || "");
    if (m && +m[2] >= 1 && +m[2] <= 12) return +m[1] * 12 + +m[2] - 1;
    var b = byBirth(I, two); return b != null ? b : 12 * (bornIn(I, two) + +(two ? I.pensionAge2 : I.pensionAge1));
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
  function text(n) { var m = n % 12 + 1; return (m < 10 ? "0" : "") + m + "/" + Math.floor(n / 12); }   // „01/2053“
  // Steht der Beginn laut Bescheid fest?
  function fixed(I, two) { return /^\d{4}-\d{2}$/.test((two ? I.pensionStart2 : I.pensionStart1) || ""); }
  // Beginn als „01/2053“, eingetragen oder aus dem Geburtsmonat berechnet, sonst null
  function startText(I, two) { return fixed(I, two) || byBirth(I, two) != null ? text(begin(I, two)) : null; }

  BN.rente = { GKV: GKV, CAREER: CAREER, have: have, pension: pension, year: year, begin: begin, start: start, startText: startText, fixed: fixed, limit: limit, ageMonths: ageMonths, byBirth: byBirth, due: due, text: text };
})(typeof window !== "undefined" ? window : globalThis);
