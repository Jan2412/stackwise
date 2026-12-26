/* Gesetzliche Renten und Krankenversicherung im Ruhestand, für FIRE-Rechner und Haushaltsplan. Reine Rechenlogik (ohne DOM).
   Alle Beträge pro Monat in heutiger Kaufkraft. partner: zweite Person mit eigenem Rentenalter (pensionAge2) und Beitrag (kv2). */
(function (root) {
  var BN = root.BN = root.BN || {};

  /* Freiwillig gesetzlich Versicherte 2027, Kranken- und Pflegeversicherung ohne Krankengeld: 14,0 % + 2,9 % (Durchschnitt) + 3,6 % (mit Kind),
     ohne Kinder 0,9 Punkte mehr. Mindestens auf 1.376,67 €, höchstens auf 6.375 € Einkünfte im Monat. Nur für Hinweis und Vorschlag, der Plan rechnet mit der Eingabe. */
  var GKV = { year: 2027, rate: 20.5, childless: 0.9, min: 1376.67, max: 6375, family: 590 };
  GKV.of = function (base, childless) { return Math.round(base * (GKV.rate + (childless ? GKV.childless : 0)) / 100); };

  // Jahresbeträge im Jahr y ab dem Ruhestand: Renten nach Abzug (taxIncome) und Beiträge bis zum Rentenalter der jeweiligen Person
  function year(I, y) {
    var i = y - BN.model.currentYear(), defl = Math.pow(1 + (+I.inflation || 0) / 100, i), idx = I.pensionIndex ? defl : 1, k = 1 - (+I.taxIncome || 0) / 100;
    var r1 = +I.age + i >= I.pensionAge1, r2 = !!I.partner && +(I.partnerAge == null ? I.age : I.partnerAge) + i >= I.pensionAge2;
    return {
      p1: r1 ? 12 * (+I.pension1 || 0) * idx * k : 0, p2: r2 ? 12 * (+I.pension2 || 0) * idx * k : 0,
      kv: 12 * defl * ((r1 ? 0 : +I.kv1 || 0) + (I.partner && !r2 ? +I.kv2 || 0 : 0))
    };
  }
  // Erstes Jahr mit Rente je Person
  function start(I, two) { return BN.model.currentYear() + (two ? I.pensionAge2 - (I.partnerAge == null ? I.age : I.partnerAge) : I.pensionAge1 - I.age); }

  BN.rente = { GKV: GKV, year: year, start: start };
})(typeof window !== "undefined" ? window : globalThis);
