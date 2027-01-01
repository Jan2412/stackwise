/* Regressionstests für die Rechenkerne der App (ohne Browser, ohne Netz).
   Aufruf: node stackwise/tests/test_calc.js
   Grundlage ist der eingebaute Kurs-Snapshot (app/data/prices.js, market.js). Wird der Snapshot erneuert,
   verschieben sich die Referenzwerte; dann die Werte unten mit dem Abgleich gegen die eigene Rechnung anpassen. */
"use strict";
const vm = require("vm"), fs = require("fs"), path = require("path");

const APP = path.join(__dirname, "..", "app");
const FILES = ["data/prices.js", "data/market.js", "data/chronik.js", "data/bip39.js", "js/core/model.js", "js/core/rente.js", "js/core/sim.js", "js/core/market.js",
  "js/core/indicators.js", "js/core/analysis.js", "js/core/toolcalc.js", "js/core/ledger.js", "js/core/csvimport.js",
  "js/calc/bbd.js", "js/calc/dca.js", "js/calc/fire.js", "js/calc/entnahme.js", "js/calc/haushalt.js", "js/core/planhalt.js", "js/core/umschichten.js", "js/core/waswaere.js", "js/core/sicherheit.js", "js/core/hausverkauf.js", "js/core/dynamik.js", "js/calc/smartdca.js", "js/core/vermoegen.js", "js/core/kredit.js", "js/core/anlageplan.js", "js/core/prognose.js", "js/core/rendite.js", "js/core/etfsteuer.js", "js/core/plantarget.js", "js/core/calcpage.js", "js/core/pdf.js", "js/core/notfall.js"];

const ctx = { console, Math, Date };
ctx.window = ctx; ctx.self = ctx;
vm.createContext(ctx);
for (const f of FILES) vm.runInContext(fs.readFileSync(path.join(APP, f), "utf8"), ctx, { filename: f });
const BN = ctx.BN;

let fails = 0, count = 0;
function ok(cond, msg, val) {
  count++;
  if (!cond) { fails++; console.log("✗", msg, val === undefined ? "" : "→ " + JSON.stringify(val)); }
}
function near(v, ref, tolRel, msg) { ok(Math.abs(v - ref) <= Math.abs(ref) * tolRel, msg + " (≈ " + ref + ")", v); }

// ---------------------------------------------------------------- Power Law
const m = BN.model;
ok(m.currentYear() >= 2026, "Snapshot-Datum gesetzt", m.currentYear());
ok(m.spot("EUR") > 0 && m.spot("USD") > 0, "Spot-Kurs im Snapshot");
// log10(P) = −16,180 + 5,592 · log10(d), d = Tage seit 1.1.2009
const d2030 = m.jan1 ? m.jan1(2030) : (Date.UTC(2030, 0, 1) - Date.UTC(2009, 0, 1)) / 864e5;
near(Math.pow(10, -16.18 + 5.592 * Math.log10(d2030)), Math.pow(10, m.PL.a + m.PL.b * Math.log10(d2030)), 1e-9, "Power-Law-Formel");

// ---------------------------------------------------------------- Altersvorsorge: Immobilie sofort, Startkapital in jedem Pfad
{
  const alle = I => BN.analysis.compare(Object.assign({ rate: 300, years: 25, cur: "EUR", country: "DE", paths: BN.analysis.COUNTRY_PATHS.DE }, I));
  const p = (r, id) => r.paths.find(x => x.id === id), ohne = alle({}), E = 14981.35, mit = alle({ start: E });
  const kredit = 300 * (1 - Math.pow(1 + 0.035 / 12, -300)) / (0.035 / 12);
  near(p(ohne, "immo").final, kredit * Math.pow(1.02, 25), 1e-9, "Immobilie ohne Eigenkapital: Objektwert, Darlehen getilgt");
  ok(p(ohne, "immo").extra.equity0 === 0 && p(ohne, "immo").extra.ltvActual === 1, "Immobilie ohne Eigenkapital voll finanziert");
  near(p(mit, "immo").rows[0].value, 18006, 0.001, "Immobilie mit 20 % Eigenkapital nach einem Jahr");
  near(p(mit, "immo").final, 122892, 0.001, "Immobilie mit 20 % Eigenkapital nach 25 Jahren");
  ok(mit.paths.every(x => Math.abs(x.deposit - (90000 + E)) < 1e-6), "Startkapital zählt in jedem Pfad als Einzahlung", mit.paths.map(x => x.deposit));
  near(p(mit, "etf").final - p(ohne, "etf").final, E * Math.pow(1.08, 25), 1e-9, "Startkapital im ETF");
  near(p(mit, "btc").rows[24].btc - p(ohne, "btc").rows[24].btc, E / m.spot("EUR"), 1e-9, "Startkapital in Bitcoin zum heutigen Kurs");
  const ch = alle({ country: "CH", paths: ["s3a"], start: 10000 }).paths[0];
  ok(Math.abs(ch.deposit - 100000) < 1e-6 && Math.abs(ch.rows[0].etfPart - 10000 * 1.08) < 1e-6, "Säule 3a: Startkapital geht in den ETF", ch.rows[0]);
  ok(alle({ rate: 0 }).paths.every(x => x.final === 0), "Altersvorsorge ohne Geld bleibt bei 0");
}

{ // Laufendes Jahr: es zählen nur Raten, die noch kommen; Bitcoin rechnet wie der DCA-Plan
  const cmp = o => BN.analysis.compare(Object.assign({ paths: ["btc", "etf"] }, o)), t = m.D.today, cy = m.currentYear();
  for (const model of ["cycle", "median", "floor"]) near(cmp({ model }).btc.final, BN.calc.dca.run({ rate: 500, years: 20, model }).valueEnd, 1e-9, "Vergleich im Dezember = DCA-Plan ab Januar, " + model);
  const kauf = (r, k, y) => 500 * k / m.price(y, { model: "median" }, "EUR");
  m.D.today = new Date(Date.UTC(cy, 5, 15)); const juni = cmp({ model: "median", years: 1 }), soll6 = kauf(juni, 6, cy) + kauf(juni, 6, cy + 1); m.D.today = new Date(Date.UTC(cy, 0, 10)); const jan = cmp({ model: "median", years: 1 }), soll1 = kauf(jan, 11, cy) + kauf(jan, 1, cy + 1); m.D.today = t;
  near(juni.btc.rows[0].btc, soll6, 1e-9, "Vergleich im Juni: sechs Raten zum heutigen Kurs, sechs im nächsten Jahr");
  near(jan.btc.rows[0].btc, soll1, 1e-9, "Vergleich im Januar: elf Raten im laufenden Jahr");
  ok(juni.first.year === cy && juni.first.month === 7 && cmp({}).first.year === cy + 1 && cmp({}).first.month === 1 && juni.deposits === 6000, "Vergleich: erste Rate im nächsten Monat", juni.first);
}
{ // „Kurs fällt im Korrekturjahr aufs untere Band“ trifft das Band, nie höher als das Modell
  for (const o of [{ model: "cycle" }, { model: "median" }, { model: "cycle", custom: { factor: 0.8, correction: "floor" } }]) {
    const y = m.nextCorrectionYear(m.currentYear() + 1), c = Object.assign({}, o, { crashes: [m.floorCrash(y, o)] });
    near(m.priceUSD(y, c), Math.min(m.fairUSD(m.jan1(y)) * m.PL.floor, m.priceUSD(y, o)), 1e-9, "Absturz aufs untere Band"); near(m.priceUSD(y + 1, c), m.priceUSD(y + 1, o), 1e-9, "danach wieder Modellkurs");
  }
}
{ // FIRE: kein Beispiel beim Einstandskurs, Altbestand nur auf Angabe
  const FI = BN.calc.fire, X = o => FI.run(Object.assign({ calcMode: "exit", exitMode: "fixed", exitYear: m.currentYear() + 1, btc: 5, saveRate: 0, tax: "AT", taxRate: 27.5 }, o)).rows[0];
  near(X({}).tax, X({}).gross * 0.275, 1e-9, "FIRE: ohne Einstandskurs zählt der ganze Erlös als Gewinn"); ok(X({ atAlt: true }).tax === 0, "FIRE: Altbestand steuerfrei");
  const alt = FI.upgrade({ costBasis: 30000, btc: 1 }), neu = { costBasis: 30000, atAlt: false };
  ok(alt.costBasis === 0 && alt.btc === 1 && FI.upgrade({ costBasis: 41000 }).costBasis === 41000 && FI.upgrade(neu) === neu, "FIRE: Beispielwert aus älteren Eingaben fällt weg", alt);
}

// ---------------------------------------------------------------- Stress-Test: der lange Bärenmarkt beginnt, wo er am meisten schadet
{
  const cfg = id => ({ id: id, calc: BN.calc[id], stress: { success: r => r.ok, metric: () => "" } });
  const bear = (id, I) => BN.stress.scenarios(cfg(id), I).find(s => s.id === "bear");
  const jahr = (id, I) => Math.min(...Object.keys(bear(id, I).override).map(Number)), cy = m.currentYear();
  const D = { rate: 4000, years: 5 };
  ok(jahr("dca", D) === cy + 5, "Langer Bärenmarkt im DCA-Plan ab Planende", jahr("dca", D));
  ok(jahr("haushalt", {}) === BN.calc.haushalt.run({}).retireYear, "Langer Bärenmarkt im Haushaltsplan ab Ruhestand", jahr("haushalt", {}));
  ok(jahr("fire", {}) === BN.calc.fire.run({}).exitYear, "Langer Bärenmarkt bei FIRE ab Ausstieg", jahr("fire", {}));
  ok(jahr("entnahme", {}) === BN.calc.entnahme.run({}).rows[0].year, "Langer Bärenmarkt im Entnahmeplan ab Planstart", jahr("entnahme", {}));
  ok(jahr("bbd", {}) === cy + 1, "Langer Bärenmarkt bei BBD ab Planstart", jahr("bbd", {}));
  const r = bear("dca", D).res;
  near(r.valueEnd, r.btc * m.fairUSD(m.jan1(cy + 5)) * m.PL.floor * m.fx("EUR"), 1e-9, "DCA im langen Bärenmarkt: Endwert am unteren Band");
}

// ---------------------------------------------------------------- Rechner (Referenzwerte aus dem Abgleich mit dem Original)
const bbd = BN.calc.bbd.run({});
near(bbd.maxLtv.v, 0.573, 0.01, "BBD: höchster LTV");
ok(bbd.maxLtv.year === 2027, "BBD: höchster LTV im Jahr 2027", bbd.maxLtv.year);
near(bbd.rows[bbd.rows.length - 1].debt, 3150125, 0.001, "BBD: Schulden am Ende");
{ // Es wird nie Bitcoin verkauft; gezahlte Zinsen und Reinvestition kommen aus der Auszahlung
  const run = o => BN.calc.bbd.run(Object.assign({ inflation: 0 }, o)), pay = run({ payMode: "pay" }), y = pay.rows;
  ok(y.every(x => x.btc === 2), "BBD: Bestand bleibt bei gezahlten Zinsen gleich");
  near(y[19].debt, 1e6, 1e-9, "BBD: Schulden wachsen nur um die Auszahlungen");
  near(y[0].cash, 45000, 1e-9, "BBD: Zinsen gehen von der Auszahlung ab");
  ok(Math.abs(y[9].cash) < 0.01 && y[9].shortfall < 0.01 && pay.shortfallYear === y[10].year, "BBD: nach zehn Jahren ist die Auszahlung für Zinsen weg", pay.shortfallYear);
  near(pay.totals.income, 225000, 1e-9, "BBD: Summe zum Leben"); near(pay.totals.shortfall, 275000, 1e-9, "BBD: Fehlbetrag");
  const oth = run({ payMode: "pay", interestFrom: "other" });
  ok(oth.totals.income === 1e6 && oth.totals.shortfall === 0 && oth.shortfallYear == null, "BBD: Zinsen aus anderem Einkommen", oth.totals);
  near(oth.totals.interest, 1050000, 1e-9, "BBD: Zinsen wie im Original");
  ok(run({ payMode: "pay", events: [{ type: "pause", year: y[3].year, to: y[3].year }] }).rows[3].shortfall > 0, "BBD: Pause lässt die Zinsen offen");
  const off = run({}), re = run({ reinvestMode: "amount", reinvestAmount: 10000 });
  ok(re.totals.debt === off.totals.debt && re.rows[0].cash === 40000, "BBD: Reinvestieren erhöht die Schulden nicht", re.rows[0]);
  near(re.rows[0].btc, 2 + 10000 / re.rows[0].price, 1e-9, "BBD: Reinvestieren erhöht den Bestand");
  const max = run({ reinvestMode: "pct", reinvestPct: 150 });
  ok(max.rows[0].reinvest === 50000 && max.rows[0].cash === 0 && max.reinvestCutYear === max.startYear, "BBD: höchstens die Auszahlung wird reinvestiert", max.rows[0]);
  const both = run({ payMode: "pay", reinvestMode: "amount", reinvestAmount: 20000 });
  ok(both.rows[8].reinvest < 20000 && both.rows.every(x => x.cash >= 0 && Math.abs(x.cash + x.reinvest + Math.min(x.withdrawal, x.interest) - x.withdrawal) < 0.01), "BBD: Zinsen gehen vor Reinvestieren", both.rows[8]);
}

const dca = BN.calc.dca.run({});
near(dca.btc, 0.2839, 0.01, "DCA 500 €/Monat, 10 Jahre: BTC");
near(dca.valueEnd, 356355, 0.02, "DCA: Endwert");
{ // S&P-Vergleich: der Startbestand zählt auf beiden Seiten mit seinem Wert zu Beginn
  const o = { rate: 1000, years: 15, spReturn: 10 }, ohne = BN.calc.dca.run(o), mit = BN.calc.dca.run(Object.assign({ startBtc: 1 }, o));
  near(mit.sp.value, ohne.sp.value + mit.startValue * Math.pow(1.1, 15), 1e-9, "DCA: S&P 500 mit Startbestand");
  const nur = BN.calc.dca.run({ rate: 0, startBtc: 1, years: 10, spReturn: 0 });
  near(nur.sp.value, nur.startValue, 1e-9, "DCA: S&P 500 ohne Rendite bleibt beim Startwert");
}

{ // ETF-Sparplan neben Bitcoin
  const run = I => BN.calc.dca.run(Object.assign({ rate: 500, years: 10 }, I)), nur = run({}), beide = run({ etfSave: 300, etfReturn: 6 });
  ok(!nur.etf.on && nur.total.value === nur.valueEnd && nur.total.capital === nur.capital && nur.total.multiple === nur.multiple, "DCA ohne ETF: zusammen = Bitcoin");
  ok(beide.btc === nur.btc && beide.valueEnd === nur.valueEnd, "DCA: der ETF-Sparplan ändert Bitcoin nicht");
  const q = Math.pow(1.06, 1 / 12);
  near(beide.etf.value, 300 * q * (Math.pow(q, 120) - 1) / (q - 1), 1e-9, "DCA: ETF-Endwert wie Rentenformel (vorschüssig)");
  near(beide.total.value, beide.valueEnd + beide.etf.value, 1e-12, "DCA: zusammen = Bitcoin + ETF");
  ok(beide.total.invested === 96000 && beide.rows[beide.rows.length - 1].total === beide.total.value, "DCA: Einzahlungen beider Sparpläne", beide.total);
  near(run({ etf: 10000, etfReturn: 6 }).etf.value, 10000 * Math.pow(1.06, 10), 1e-9, "DCA: ETF-Startdepot wächst mit");
  const sp = run({ etfSave: 300, etf: 10000, etfReturn: 10, rate: 0, spReturn: 10 });
  near(sp.etf.value, sp.sp.value, 1e-9, "DCA: ETF mit S&P-Rendite = S&P-Vergleich");
  const cyD = m.currentYear(), ev = run({ etfSave: 300, etfReturn: 0, events: [{ type: "pause", year: cyD + 2, to: cyD + 2 }, { type: "etfRate", year: cyD + 5, amount: 100 }, { type: "etfBuy", year: cyD + 3, amount: 5000 }] });
  near(ev.etf.value, 300 * 36 + 100 * 72 + 5000, 1e-9, "DCA: Pause, andere ETF-Rate und Einmalkauf ETF");
  near(ev.invested, 500 * 108, 1e-9, "DCA: ETF-Ereignisse lassen die Bitcoin-Rate unberührt");
  near(run({ etfSave: 100, etfReturn: 0, increase: 10, years: 2 }).etf.value, 1200 * 2.1, 1e-9, "DCA: Steigerung gilt auch für den ETF");
}

// Referenz: Bedarf in Geld des ersten Rentenjahrs, Entnahmeplan ohne Inflation
const FREF = { needBase: "retire" }, EREF = { inflationOn: false };
const fire = BN.calc.fire.run(FREF);
ok(Math.abs(fire.saveRate - 76) <= 1, "FIRE: benötigte Sparrate 76 €/Monat", fire.saveRate);

const ent = BN.calc.entnahme.run(EREF);
near(ent.rows[ent.rows.length - 1].btc, 0.2397, 0.015, "Entnahmeplan: Rest am Ende");

const hh = BN.calc.haushalt.run({});
// Die Referenz zählt das laufende Jahr voll (2051). Hier zählen nur die Monate, die noch kommen, im Dezember also keiner
// Seit 1.51 gehen Ausgaben und Sparraten zur Jahresmitte vom Depot ab oder hinein (vorher am Jahresende und Jahresanfang: 2047)
ok(hh.reachYear === 2046, "Haushaltsplan: Geld reicht bis 2046", hh.reachYear);
near(hh.rows[0].etfValue, 120000 * 1.05 + 3600 * Math.sqrt(1.05), 1e-9, "Haushaltsplan: ETF 2027 (Sparbetrag zur Jahresmitte)");
// Haushalt mit Partner (Beispiel der Referenz: Partner 42, 0,01 BTC, 25 €/Monat, Rente 900 € ab 67; gemeinsamer Ruhestand 2042 = Partner 58)
const hp = BN.calc.haushalt.run({ partner: true, retireAge: 61, partnerAge: 42, partnerBtc: 0.01, partnerBtcSave: 25, pension2: 900 });
ok(hp.retireYear === 2042, "Partner: ein gemeinsamer Ruhestandsbeginn (2042)", hp.retireYear);
ok(hp.reachYear === 2076 && hp.ok, "Partner: Geld reicht bis Planende 2076", hp.reachYear);
near(hp.wealthRetire, 659757, 0.01, "Partner: Vermögen zum Ruhestand (Referenz mit vollem laufendem Jahr: 754.497)");
near(hp.rows.find(r => r.year === 2041).etfValue, 120000 * Math.pow(1.05, 15) + 3600 * Math.sqrt(1.05) * (Math.pow(1.05, 15) - 1) / 0.05, 1e-9, "Partner: ETF-Sparrate läuft bis zum gemeinsamen Ruhestand");
near(hp.rows.find(r => r.year === 2027).btc, 0.04 + 900 / m.price(2027, { model: "cycle" }, "EUR"), 1e-9, "Partner: Bitcoin beider Personen");

ok(Math.abs(hp.incomeShare - 0.52) < 0.01, "Partner: Renten und Miete decken 52 %", hp.incomeShare);
ok(hp.rows.filter(r => !r.retired).every(r => r.saveBtc === 900), "Partner: beide Bitcoin-Sparraten bis zum gemeinsamen Ruhestand");
ok(hp.rows.find(r => r.p1 > 0).year === 2048 && hp.rows.find(r => r.p2 > 0).year === 2051, "Partner: Renten beginnen je Person mit eigenem Alter");
{ // Eingaben bis 1.32.0 mit eigenem Alter des Partners (partnerRetire): das spätere Jahr gilt weiter
  const U = BN.calc.haushalt.upgrade, HR = BN.calc.haushalt.run, alt = { partner: true, age: 45, retireAge: 58, partnerAge: 42, partnerRetire: 58 };
  const neu = U(alt); ok(neu.retireAge === 61 && !("partnerRetire" in neu) && alt.partnerRetire === 58, "Alter Plan: Partner hört später auf", neu);
  ok(HR(alt).retireYear === 2042 && U(neu) === neu, "Alter Plan: gleiches Jahr, nur einmal umgerechnet", HR(alt).retireYear);
  ok(U(Object.assign({}, alt, { retireAge: 65 })).retireAge === 65, "Alter Plan: du hörst später auf");
  const ohne = U(Object.assign({}, alt, { partner: false })); ok(ohne.retireAge === 58 && !("partnerRetire" in ohne) && ohne.partnerAge === null, "Alter Plan ohne Partner: Beispielwerte des Partners weg", ohne);
  const leer = U({ partner: true, partnerRetire: 58 }); ok(leer.pension2 === 900 && leer.partnerBtc === 0.01 && leer.retireAge === 61, "Alter Plan mit Partner behält seine Werte", leer);
}
{ // Laufendes Jahr: am 15. Juni kommen noch sechs Raten und ein halbes Jahr Rendite
  const t = m.D.today, HR = BN.calc.haushalt.run, o = { btc: 1, btcSave: 100, etf: 100000, etfSave: 100, other: 1000, otherReturn: 2, age: 45, retireAge: 47 };
  m.D.today = new Date(Date.UTC(2026, 5, 15)); const a = HR(o).rows[0], P27 = m.price(2027, { model: "cycle" }, "EUR"); m.D.today = new Date(Date.UTC(2026, 0, 1)); const b = HR(o).rows[0]; m.D.today = t;
  near(a.etfValue, (100000 * Math.sqrt(1.05) + 600 * Math.pow(1.05, 0.25)) * 1.05 + 1200 * Math.sqrt(1.05) + 1000 * Math.pow(1.02, 1.5), 1e-9, "Laufendes Jahr: halbes Jahr Rendite im Juni");
  near(a.btc, 1 + 600 / m.price(2026, { model: "cycle" }, "EUR") + 1200 / P27, 1e-9, "Laufendes Jahr: sechs Bitcoin-Raten im Juni");
  near(b.etfValue, (100000 * Math.pow(1.05, 11 / 12) + 1100 * Math.pow(1.05, 11 / 24)) * 1.05 + 1200 * Math.sqrt(1.05) + 1000 * Math.pow(1.02, 23 / 12), 1e-9, "Laufendes Jahr: elf Raten im Januar");
  const p0 = HR({ partner: true }), p1 = HR({}); ok(p0.totals.wealthEnd === p1.totals.wealthEnd && p0.input.partnerAge === 45, "Partner ohne Angaben ändert nichts am Ergebnis", p0.input);
}
// Crash-Modell (Referenz: BBD-Standardplan, −75 % im Jahr 2027 → höchster LTV 241,4 % im Jahr 2028; Vorlage 2022: 248,3 % im Jahr 2027)
const cr = BN.calc.bbd.run({ crashes: [{ year: 2027, depth: 0.75, recovery: 4 }] });
ok(cr.maxLtv.year === 2028, "Crash 2027: höchster LTV im Jahr 2028", cr.maxLtv.year);
near(cr.maxLtv.v, 2.414, 0.015, "Crash 2027: höchster LTV");
const c22 = BN.calc.bbd.run({ crashes: [{ year: 2027, depth: 0.77, recovery: 2 }] });
near(c22.maxLtv.v, 2.483, 0.015, "Crash wie 2022: höchster LTV im Crashjahr");
ok(m.price(2031, { model: "cycle", crashes: [{ year: 2027, depth: 0.75, recovery: 4 }] }, "EUR") === m.price(2031, { model: "cycle" }, "EUR"), "Nach der Erholung wieder Modellkurs");
// Entnahmeplan mit Lebensereignis (Referenz: Wohnung 60.000 € im Jahr 2038 → Rest 0,2002 BTC)
const ew = BN.calc.entnahme.run({ inflationOn: false, events: [{ type: "ausgabe", year: 2038, amount: 60000 }] });
near(ew.rows.find(r => r.year === 2038).gross, 100000, 1e-9, "Ereignis: Entnahme 2038 = 40.000 + 60.000");
near(ew.rows[ew.rows.length - 1].btc, 0.2002, 0.02, "Ereignis: Rest am Ende");
const ee = BN.calc.entnahme.run({ inflationOn: false, events: [{ type: "einnahme", year: 2038, amount: 100000 }] });
ok(ee.rows.find(r => r.year === 2038).sold === 0 && ee.rows[ee.rows.length - 1].btc > ent.rows[ent.rows.length - 1].btc, "Einmalige Einnahme deckt den Bedarf, Rest wird angelegt");
// Zyklusmodell: Jahreskurse der Referenzrechnung (EUR, Entnahmeplan 2030–2049), Abweichung inkl. Wechselkurs < 1,2 %
const REF = { 2030: 222494, 2033: 800829, 2035: 731397, 2039: 1720296, 2042: 3260589, 2045: 7368395, 2047: 6976068, 2049: 13157808 };
for (const y in REF) near(m.price(+y, { model: "cycle" }, "EUR"), REF[y], 0.012, "Zykluskurs " + y);

{ // Bedarf in heutiger Kaufkraft; ältere Pläne rechnen wie bisher, laufende Eingaben wechseln
  const FI = BN.calc.fire, E = BN.calc.entnahme, cy = m.currentYear(), n = 60 - 40;
  near(FI.run({ inflation: 2 }).firstNeed, 36000 * Math.pow(1.02, n), 1e-9, "FIRE: Bedarf steigt ab heute"); ok(FI.run({ inflation: 2 }).needRate === 107 && FI.run({ inflation: 2, needBase: "retire" }).needRate === 72, "FIRE: Sparrate 107 statt 72 €", FI.run({ inflation: 2 }).needRate);
  const a = E.run({ startYear: cy + 4 }), b = E.run({ startYear: cy + 4, needBase: "start" });
  near(a.rows[0].need, 40000 * Math.pow(1.02, 4), 1e-9, "Entnahme: Bedarf im Startjahr um vier Jahre Inflation höher"); near(a.rows[3].cash, 40000, 1e-9, "Entnahme: Netto in heutiger Kaufkraft"); near(b.rows[1].need, 40800, 1e-9, "Entnahme: Kaufkraft des Startjahrs");
  ok(E.run({ startYear: cy }).rows[0].need === 40000, "Entnahme: Start im laufenden Jahr ohne Aufschlag");
  const pe = Object.assign({}, E.DEFAULTS, E.upgrade({})), pf = Object.assign({}, FI.DEFAULTS, FI.upgrade({}));
  ok(E.run(pe).totals.btcLeft === ent.totals.btcLeft && FI.run(pf).needRate === fire.needRate, "Ältere Pläne ohne Vermerk rechnen wie bisher");
  ok(E.renew({ btc: 2, inflationOn: false }).inflationOn && FI.renew({ needBase: "retire" }).needBase === "today", "Laufende Eingaben wechseln auf heutige Kaufkraft");
  const e1 = { needBase: "start", inflationOn: false }, f1 = { needBase: "retire", atAlt: false }; ok(E.renew(e1) === e1 && FI.renew(f1) === f1, "Eigene Wahl danach bleibt");
}

// ---------------------------------------------------------------- Indikatoren
const ind = BN.indicators.today();
near(ind.total, 4.83, 0.01, "Gesamtsignal");
ok(/Kaufzone/.test(JSON.stringify(ind.level)), "Gesamtsignal = Kaufzone", ind.level);

// ---------------------------------------------------------------- Buchungsliste, FIFO und Steuer (DE)
const L = BN.ledger;
const txs = [
  { id: "a", type: "buy", date: "2024-01-15", wallet: "boerse", btc: 1, fiat: 40000, cur: "EUR" },
  { id: "b", type: "buy", date: "2025-03-01", wallet: "boerse", btc: 1, fiat: 80000, cur: "EUR" },
  { id: "c", type: "transfer", date: "2025-04-01", wallet: "boerse", toWallet: "hw", btc: 0.5, feeBtc: 0 },
  { id: "d", type: "sell", date: "2025-06-01", wallet: "boerse", btc: 1, fiat: 90000, cur: "EUR" }
];
const res = L.compute(txs, { cur: "EUR" });
near(res.total, 1, 1e-9, "Bestand nach Verkauf");
near(res.balances.hw, 0.5, 1e-9, "Umbuchung auf Hardware-Wallet");
ok(res.lots.some(l => l.wallet === "hw" && l.acquired === "2024-01-15"), "Umbuchung behält Kaufdatum (FIFO-Kette)");
// Verkauf 1 BTC aus der Börse: 0,5 aus Kauf a (steuerfrei, > 1 Jahr) + 0,5 aus Kauf b (steuerpflichtig)
const ty = L.taxYear(res, 2025, { country: "DE" });
near(ty.freeGain, 45000 - 20000, 1e-9, "DE: steuerfreier Gewinn aus Altposten");
near(ty.taxableGain, 45000 - 40000, 1e-9, "DE: steuerpflichtiger Gewinn aus Neuposten");
// Haltefrist: genau ein Jahr ist noch steuerpflichtig, einen Tag später steuerfrei
ok(!L.isFree("2024-01-15", "2025-01-15", { country: "DE" }), "DE: Verkauf nach genau 1 Jahr steuerpflichtig");
ok(L.isFree("2024-01-15", "2025-01-16", { country: "DE" }), "DE: Verkauf nach 1 Jahr + 1 Tag steuerfrei");
ok(L.freeFrom("2024-02-29", { country: "DE" }) === "2025-02-28", "DE: Schalttag-Regel (§ 188 Abs. 3 BGB)");
// Freigrenze: Gewinn unter 1.000 € steuerfrei, ab 1.000 € voll steuerpflichtig
const small = L.compute([{ id: "x", type: "buy", date: "2025-01-01", wallet: "w", btc: 1, fiat: 1000, cur: "EUR" },
  { id: "y", type: "sell", date: "2025-02-01", wallet: "w", btc: 1, fiat: 1999, cur: "EUR" }], { cur: "EUR" });
ok(L.taxYear(small, 2025, { country: "DE" }).tax === 0, "DE: Freigrenze 999 € Gewinn");
const big = L.compute([{ id: "x", type: "buy", date: "2025-01-01", wallet: "w", btc: 1, fiat: 1000, cur: "EUR" },
  { id: "y", type: "sell", date: "2025-02-01", wallet: "w", btc: 1, fiat: 2000, cur: "EUR" }], { cur: "EUR" });
ok(L.taxYear(big, 2025, { country: "DE" }).tax > 0, "DE: 1.000 € Gewinn voll steuerpflichtig");
// Überverkauf erzeugt eine Warnung
const over = L.compute([{ id: "s", type: "sell", date: "2025-01-01", wallet: "w", btc: 1, fiat: 1, cur: "EUR" }], { cur: "EUR" });
ok(over.warnings.length === 1, "Warnung bei Verkauf ohne Bestand");

// ---------------------------------------------------------------- Bitvavo-Import (Aufbau wie echter Export 2025, Werte erfunden)
const C = BN.csvimport;
const bv = [
  "Timezone,Date,Time,Type,Currency,Amount,Quote Currency,Quote Price,Received / Paid Currency,Received / Paid Amount,Fee currency,Fee amount,Status,Transaction ID,Address",
  "Europe/Berlin,2025-03-01,09:00:00,deposit,EUR,500,,,,,EUR,0,Completed,00000000-0000-0000-0000-000000000001,",
  "Europe/Berlin,2025-03-01,09:05:00.120,buy,BTC,0.00498750,EUR,80000,EUR,-400.00,EUR,0.99999999,Completed,00000000-0000-0000-0000-000000000002,",
  "Europe/Berlin,2025-03-02,10:00:00,buy,BTC,0.00099750,EUR,100000,EUR,-100.00,EUR,0.25,Completed,00000000-0000-0000-0000-000000000003,",
  "Europe/Berlin,2025-03-02,10:00:01,rebate,EUR,0.04,,,,,,,Completed,00000000-0000-0000-0000-000000000004,",
  "Europe/Berlin,2025-03-03,12:00:00,withdrawal,BTC,-0.005985,,,,,BTC,0.0000063,Completed,00000000-0000-0000-0000-000000000005,bc1qexampleexampleexampleexampleexample0",
  "Europe/Berlin,2025-03-04,12:00:00,buy,BTC,0.001,EUR,90000,EUR,-90.00,EUR,0.2,Canceled,00000000-0000-0000-0000-000000000006,"
].join("\n");
const bt = C.parse(bv);
ok(C.detect(bt.header) === "bitvavo", "Bitvavo-Export erkannt", C.detect(bt.header));
const bres = C.convert(bt, C.autoMap(bt.header, "bitvavo"), { template: "bitvavo", wallet: "bv", today: "2026-12-20", withdrawals: "transfer", otherWallet: "hw" });
const bbuys = bres.txs.filter(t => t.type === "buy");
ok(bbuys.length === 2, "Bitvavo: 2 abgeschlossene Käufe (abgebrochener übersprungen)", bbuys.length);
ok(bbuys[0].fiat === 400 && bbuys[1].fiat === 100, "Bitvavo: bezahlter Betrag enthält die Gebühr schon (nicht doppelt)", bbuys.map(t => t.fiat));
const bw = bres.txs.find(t => t.type === "transfer");
ok(bw && Math.abs(bw.btc - 0.0059787) < 1e-9 && bw.feeBtc === 0.0000063, "Bitvavo: Auszahlung = Menge − Netzwerkgebühr", bw);
const bl = L.compute(bres.txs, { cur: "EUR" });
ok(bl.warnings.length === 0 && Math.abs((bl.balances.bv || 0)) < 1e-9, "Bitvavo: Börse nach Auszahlung leer, keine Warnung", [bl.balances, bl.warnings.length]);

// ---------------------------------------------------------------- Plan-Check: Entnahme/BBD und Ziel
const PT = BN.plantarget;
const ePlan = { id: "e", type: "entnahme", name: "e", created: "2026-12-01", inputs: {} };
const eT = PT.target(ePlan, {});
ok(eT.anchor && eT.withdraw && eT.startBtc === 1, "Plan-Check: Entnahmeplan vergleicht ab Planbestand", [eT.anchor, eT.startBtc]);
const eTx = [{ id: "a", type: "buy", date: "2026-10-02", wallet: "w", btc: 0.2, fiat: 15000, cur: "EUR" }, { id: "b", type: "sell", date: "2026-12-05", wallet: "w", btc: 0.05, fiat: 2000, cur: "EUR" }];
const eC = PT.compare(eT, PT.actualFromTxs(eTx, PT.addMonths(eT.start, -1), "2026-12", "EUR"), { upTo: "2026-12" });
ok(Math.abs(eC.ist - 0.95) < 1e-9, "Plan-Check: Ist = Planbestand + Bewegungen seit Start", eC.ist);
ok(eC.total === 1 && eC.kept === 0, "Plan-Check: Verkauf über der geplanten Entnahme wird erkannt", [eC.kept, eC.total]);
const eG = PT.goal(ePlan, eT, eC);
ok(eG && eG.kind === "reach", "Plan-Check: Entnahme-Ziel = wie lange es reicht", eG);
const bT = PT.target({ id: "b", type: "bbd", name: "b", created: "2026-12-01", inputs: {} }, {});
ok(bT.months.length > 0 && bT.startBtc === 2, "Plan-Check: BBD-Plan hat eine Soll-Reihe", bT.months.length);
const dPlan = PT.demo.plan(), dT = PT.target(dPlan, {}), dC = PT.compare(dT, PT.actualFromTxs(PT.demo.txs("2026-12-20"), PT.addMonths(dT.start, -1), "2026-12", "EUR"), { upTo: "2026-12" });
const dG = PT.goal(dPlan, dT, dC);
ok(dC.diffBtc < 0 && dG.kind === "accumulate" && dG.delay > 0, "Plan-Check: Rückstand verschiebt das Ziel nach hinten", dG);
const aG = PT.goal(dPlan, dT, Object.assign({}, dC, { ist: dC.soll + 0.2 }));
ok(aG.delay < 0, "Plan-Check: Vorsprung erreicht das Ziel früher", aG);

// Stress-Test wie die Referenz (Entnahme-Standardplan: Crash im Startjahr 2030 → reicht bis 2031, bei 30.000 € bis 2034;
// Belastungsgrenze „kein Puffer“ im Jahr 2028, weil der Absturz zum Vorjahreskurs zählt)
const EN = BN.calc.entnahme, crashAt = (y, d, extra) => EN.run(Object.assign({ inflationOn: false, crashes: [{ year: y, depth: d, recovery: 4 }] }, extra || {}));
ok(crashAt(2030, 0.75).reachYear === 2031, "Stress: Crash im Startjahr, reicht bis 2031", crashAt(2030, 0.75).reachYear);
ok(crashAt(2030, 0.75, { need: 30000 }).reachYear === 2034, "Stress: 30.000 €, reicht bis 2034", crashAt(2030, 0.75, { need: 30000 }).reachYear);
ok(!crashAt(2028, 0.02).ok && crashAt(2028, 0.5, { need: 30000 }).ok && !crashAt(2028, 0.6, { need: 30000 }).ok, "Stress: Belastungsgrenze 2028 (kein Puffer / gut −55 %)");
near(m.priceUSD(2030, { model: "cycle", crashes: [{ year: 2030, depth: 0.75, recovery: 4 }] }), 0.25 * m.priceUSD(2029, { model: "cycle" }), 1e-9, "Crash: −75 % zum Vorjahreskurs");
// FIRE: Sparrate für den Ernstfall (−75 % im Ausstiegsjahr); Referenz 133 €, eigene Rechnung 126 €, 0,1 BTC → 0
near(BN.calc.fire.crashRate(FREF), 126, 0.02, "FIRE: Sparrate für den Ernstfall");
ok(BN.calc.fire.crashRate({ needBase: "retire", btc: 0.1 }) === 0, "FIRE: Ernstfall mit 0,1 BTC ohne Sparrate");
{ // Referenz-Annahmen (Inflation aus, Sicherheitsfaktor 1,2): Referenz zeigt 75 / 132 €, Modell liegt ~1–2 % höher
  const ref = { inflation: 0, safety: 1.2, needBase: "retire" }, r = BN.calc.fire.run(ref), plain = BN.calc.fire.run({ inflation: 0 });
  near(r.needRate, 75, 0.04, "FIRE: Sparrate mit Referenz-Annahmen", r.needRate);
  near(BN.calc.fire.crashRate(ref), 132, 0.03, "FIRE: Ernstfall mit Referenz-Annahmen");
  near(r.needRate / plain.needRate, 1.2, 0.03, "FIRE: Sicherheitsfaktor hebt die Sparrate etwa um den Faktor");
  ok(r.endValue > plain.endValue * 2 && r.ok, "FIRE: Sicherheitsfaktor bleibt als Reserve übrig, entnommen wird der echte Bedarf", [r.endValue, plain.endValue]);
}

{ // FIRE: frühestes Jahr mit und ohne Reserve
  const FI = BN.calc.fire, X = o => FI.run(Object.assign({ calcMode: "exit", birthYear: m.currentYear() - 41, btc: 1, saveRate: 0, needMonthly: 4000, inflation: 3, endAge: 90, model: "floor", etf: 100000, etfSave: 1500 }, o));
  const mit = X({ safety: 1.3, bufferYears: 1 }), ohne = X({});
  ok(mit.exitYear > ohne.exitYear && mit.noReserve.year === ohne.exitYear, "FIRE: Jahr ohne Reserve = Ergebnis mit Faktor 1 und Puffer 0", [mit.exitYear, mit.noReserve, ohne.exitYear]);
  ok(X({ bufferYears: 1 }).noReserve.year === ohne.exitYear, "FIRE: Puffer allein zählt als Reserve");
  ok(ohne.noReserve === null && X({ safety: 1.3, exitMode: "fixed", exitYear: 2040 }).noReserve === null && X({ safety: 1.3, calcMode: "rate" }).noReserve === null, "FIRE: ohne Reserve, bei festem Jahr und bei der Sparrate kein zweites Jahr");
  ok(X({ safety: 1.3, etf: 0, etfSave: 0, btc: 0 }).noReserve.year === null, "FIRE: auch ohne Reserve kein Jahr");
}

{ // FIRE mit ETF und Miete
  const FI = BN.calc.fire, X = o => FI.run(Object.assign({ calcMode: "exit", exitMode: "fixed", exitYear: 2030, age: 40, endAge: 60, needMonthly: 1000, inflation: 0, saveRate: 0, btc: 0, tax: "CH" }, o || {}));
  const a = X({ etf: 100000, etfSave: 100, etfReturn: 0 });
  // 3 Sparjahre (2027–2029) à 1.200 €, dann 12.000 € im Jahr
  ok(a.etfAtRetire === 103600 && a.valueAtRetire === 103600 && a.totals.savedEtf === 3600, "FIRE: ETF-Depot zum Ausstieg", a.etfAtRetire);
  ok(a.brokeYear === 2038 && Math.abs(a.rows.find(r => r.year === 2030).etfValue - 91600) < 1e-6, "FIRE: Entnahme aus dem ETF-Depot", a.brokeYear);
  ok(X({ etf: 100000, etfReturn: 0, rent: 500 }).rows.find(r => r.year === 2030).net === 6000, "FIRE: Miete senkt die Entnahme ab dem Ausstieg");
  ok(X({ rent: 1000 }).ok && X({ rent: 1000 }).rows[0].rent === 0, "FIRE: Miete deckt den Bedarf, vor dem Ausstieg zählt sie nicht");
  const rI = i => X({ rent: 1000, rentIndex: i, inflation: 2, needBase: "today" }).ok; ok(rI(true) && !rI(false), "FIRE: Miete mit und ohne Inflation");
  const b = X({ btc: 1, etf: 12000, etfReturn: 0, exitYear: 2027 });
  ok(b.rows[0].sold === 0 && b.rows[1].sold > 0 && b.rows[1].fromEtf === 0, "FIRE: erst ETF, dann Bitcoin", b.rows.slice(0, 2));
  // 100.000 € verdoppeln sich bis zum Ausstieg und wachsen bis zur Jahresmitte weiter, 18,4625 % auf den Gewinnanteil
  const t = X({ tax: "DE", etf: 100000, etfReturn: (Math.pow(2, 1 / 3) - 1) * 100 }).rows.find(r => r.year === 2030);
  near(t.tax, 12000 / (1 - 0.184625 * (1 - Math.pow(2, -3.5 / 3))) - 12000, 1e-6, "FIRE: Steuer auf ETF-Gewinne", t.tax);
  const need = o => FI.run(Object.assign({}, o)).needRate;
  ok(need({ etf: 50000 }) < need({}) && need({ rent: 1000 }) < need({}) && need({ etfSave: 200 }) < need({}), "FIRE: ETF und Miete senken die nötige Sparrate", [need({}), need({ etf: 50000 }), need({ rent: 1000 }), need({ etfSave: 200 })]);
}
{ // Angaben aus dem Gesamtvermögen für die Rechner
  const T = new Date("2026-12-21T12:00:00Z"), q = items => BN.vermoegen.forCalc({ items }, T, c => (c === "EUR" ? 1 : c === "USD" ? 0.5 : NaN));
  ok(JSON.stringify(q([])) === '{"etf":null,"etfSave":null,"rent":null,"konto":null}', "Rechnerwerte: ohne Einträge leer", q([]));
  const P = (start, end) => ({ type: "etf", value: 1000, plan: { amount: 100, start, end } });
  const r = q([P("2025-01", null), P("2025-01", "2026-12"), P("2025-01", "2026-11"), P("2027-01", null), { type: "etf", units: 10, lastPrice: 100, lastCur: "USD" }, { type: "etf", units: 10, lastPrice: 100, lastCur: "JPY", value: 700 },
    { type: "immobilie", rent: 600 }, { type: "immobilie", rent: 150 }, { type: "immobilie" }, { type: "konto", value: 5000 }, { type: "kredit", balance: 9 }]);
  ok(r.etf === 5200 && r.etfSave === 200 && r.rent === 750 && r.konto === 5000, "Rechnerwerte: Depots, laufende Sparpläne, Miete, Konten", r);
  ok(q([{ type: "immobilie", value: 300000 }]).rent === 0, "Rechnerwerte: selbst bewohntes Haus heißt keine Miete");
}

// Steuerplaner: Verlustvortrag, Rücktrag und Erträge (DE)
const TX = (id, type, date, btc, fiat, w) => ({ id, type, date, wallet: w || "w", btc, fiat, cur: "EUR" });
const lossTx = [TX("a", "buy", "2023-01-10", 1, 20000), TX("b", "sell", "2023-06-01", 0.1, 3000),   // 2023: +1.000 steuerpflichtig
  TX("c", "buy", "2024-01-10", 1, 40000), TX("d", "sell", "2024-03-01", 0.9, 18000),                    // FIFO aus Posten a (2023) → steuerfrei? nein, a ist > 1 Jahr alt erst ab 11.01.2024 → frei
  TX("e", "sell", "2024-06-01", 0.5, 10000),                                                             // Posten c: 0,5 × 40.000 = 20.000 Einstand → −10.000 Verlust
  TX("f", "buy", "2025-01-05", 1, 10000, "w2"), TX("g", "sell", "2025-05-01", 0.5, 5500, "w2")];       // 2025: +500 → unter Freigrenze, Vortrag bleibt
const LR = L.compute(lossTx, { cur: "EUR" }), DE = { country: "DE", rate: 26 };
const y23 = L.taxYear(LR, 2023, DE), y24 = L.taxYear(LR, 2024, DE), y25 = L.taxYear(LR, 2025, DE);
near(y24.taxableGain, -10000, 1e-9, "Verlust: 2024 steuerpflichtiger Verlust");
ok(y24.loss.back === 1000 && y23.taxBase === 0 && y23.tax === 0, "Verlust: Rücktrag ins Vorjahr löscht 2023", [y24.loss.back, y23.taxBase]);
near(y24.loss.carryOut, 9000, 1e-9, "Verlust: Rest als Vortrag");
ok(y25.loss.carryIn === 9000 && y25.loss.carryOut === 9000 && y25.freigrenzeApplied, "Verlust: Jahr unter Freigrenze lässt Vortrag stehen", y25.loss);
const noBack = L.taxYear(LR, 2023, { country: "DE", rate: 26, lossBack: false });
near(noBack.tax, 260, 1e-9, "Verlust: ohne Rücktrag bleibt 2023 steuerpflichtig");
const bigL = L.compute(lossTx.concat([TX("i", "buy", "2026-02-01", 1, 50000, "w3"), TX("j", "sell", "2026-05-01", 0.5, 31000, "w3")]), { cur: "EUR" });
const y26 = L.taxYear(bigL, 2026, DE);
ok(Math.abs(y26.taxBase - 0) < 1e-9 && Math.abs(y26.loss.carryOut - 3000) < 1e-9, "Verlust: Vortrag mindert späteren Gewinn (6.000 − 9.000)", y26.loss);
const pre = L.taxYear(L.compute([TX("a", "buy", "2026-01-02", 1, 10000), TX("b", "sell", "2026-03-01", 0.5, 8000)], { cur: "EUR" }), 2026, { country: "DE", rate: 25, lossCarry: 2000 });
near(pre.tax, 250, 1e-9, "Verlust: Vortrag aus dem Steuerbescheid (3.000 − 2.000) × 25 %");
const inc1 = L.compute([TX("s1", "income", "2026-02-01", 0.001, 100), TX("s2", "income", "2026-08-01", 0.001, 120)], { cur: "EUR" });
const ti1 = L.taxYear(inc1, 2026, DE);
ok(ti1.incomeValue === 220 && ti1.incomeFree && ti1.tax === 0, "Ertrag: 220 € unter der Freigrenze von 256 €", ti1);
const inc2 = L.compute([TX("s1", "income", "2026-02-01", 0.001, 100), TX("s2", "income", "2026-08-01", 0.002, 200)], { cur: "EUR" });
near(L.taxYear(inc2, 2026, DE).tax, 78, 1e-9, "Ertrag: 300 € ganz steuerpflichtig");
ok(inc2.lots.length === 2 && inc2.lots[0].cost === 100 && L.isFree("2026-02-01", "2027-02-02", DE), "Ertrag: neuer Posten mit Wert als Einstand, 1 Jahr Haltefrist");
ok(C.normalizeType ? C.normalizeType("Staking reward") === "income" && C.normalizeType("Gift") === "receive" : true, "Import: Staking als Ertrag, Geschenk als Erhalten");

// ---------------------------------------------------------------- Unteres Band (einstellbar)
ok(m.PL.floor === 0.3 && m.floorTxt() === "0,30×", "Unteres Band: Standard 0,30×", m.PL.floor);
const fp25 = m.floorPrice(2030, "USD");
ok(m.setFloor(0.35) === 0.35 && Math.abs(m.floorPrice(2030, "USD") / fp25 - 0.35 / 0.3) < 1e-9, "Unteres Band: Faktor ändert den Bodenkurs");
ok(m.setFloor(5) === 0.35 && m.setFloor("x") === 0.35 && m.setFloor(0.333) === 0.33, "Unteres Band: ungültige Werte ignoriert, auf 2 Stellen gerundet");
m.setFloor(m.FLOOR_DEFAULT);

// ---------------------------------------------------------------- Chronik (Archiv der Live-Analyse)
const CH = BN.CHRONIK, MK = BN.market;
ok(Array.isArray(CH) && CH.length >= 50, "Chronik: mindestens 50 Ereignisse", CH && CH.length);
ok(CH.every((e, i) => /^20(2[0-6])-\d\d-\d\dT/.test(e.time) && ["belastend", "stützend", "neutral"].includes(e.dir) && ["hoch", "mittel", "niedrig"].includes(e.impact) && e.title && e.text && (i === 0 || CH[i - 1].time <= e.time)),
  "Chronik: Felder gültig und nach Datum sortiert");
ok(!JSON.stringify(CH).toLowerCase().includes("nest"), "Chronik: keine Verweise auf die Referenz");
const covid = MK.reaction(MK.dayOf("2020-03-08"), 14), etf = MK.priceAt(MK.dayOf("2024-01-10"));
ok(covid < -0.2, "Chronik: Corona-Crash in den Wochenkursen sichtbar", covid);
ok(etf > 35000 && etf < 55000, "Chronik: Kurs am ETF-Tag aus den Wochenkursen", etf);
ok(MK.priceAt(MK.dayOf("2000-01-01")) === null && MK.reaction(m.todayDay(), 7) === null, "Kurs außerhalb der Reihe: null");

// ---------------------------------------------------------------- Sparplan nach Bewertung (Rückblick)
{
  const SD = BN.calc.smartdca, r = SD.run({ start: "2018-01", monthly: 100, strength: "normal" });
  ok(r.rows[0].month === "2018-01" && r.fixed.invested === 100 * r.rows.length, "Bewertung: Monate und Einsatz", r.rows.length);
  ok(Math.abs(r.smart.spent + r.smart.cash - r.fixed.invested) < 1e-6, "Bewertung: ausgegeben + Reserve = gleicher Einsatz");
  ok(r.rows.every(x => x.cash >= -1e-9 && x.buy <= 300 + 1e-9), "Bewertung: nie mehr als die Reserve, höchstens 3×");
  ok(SD.weight(1, "normal") === 1 && SD.weight(0.5, "normal") === 3 && Math.abs(SD.weight(2, "sanft") - 0.5) < 1e-12, "Bewertung: Gewichte");
  ok(r.moreBtc > 0, "Bewertung: seit 2018 mehr Bitcoin als der feste Plan", r.moreBtc);
  ok(SD.run({ start: "2005-03" }).rows[0].month === "2013-01", "Bewertung: Start frühestens 2013");
}

// ---------------------------------------------------------------- Kredite: Zinsbindung, Sondertilgung, Vergleich
{
  const VM = BN.vermoegen, K = BN.kredit, T = new Date(Date.UTC(2026, 11, 23)), at = s => new Date(s + "T12:00:00Z");
  const x = o => Object.assign({ id: "e", date: "2027-01-10", amount: 5000 }, o), k0 = { type: "kredit", balance: 100000, date: "2026-12", rate: 0, payment: 1000 };
  const now = (o, d) => VM.loan(Object.assign({}, k0, o), at(d)).now;
  ok(now({ extras: [x()] }, "2027-01-09") === 99000 && now({ extras: [x()] }, "2027-01-10") === 94000 && now({ extras: [x()] }, "2027-02-01") === 93000, "Kredit: Sondertilgung zählt ab ihrem Tag");
  ok(now({ extras: [x({ date: "2026-12-05" })] }, "2026-12-23") === 100000, "Kredit: Sondertilgung im Monat des Stands ist darin enthalten");
  ok(now({ extras: [x({ yearly: true, until: "2028-12" })] }, "2029-12-01") === 100000 - 36000 - 10000, "Kredit: jährliche Sondertilgung bis zum Ende");
  ok(VM.loan(Object.assign({}, k0, { extras: [x({ amount: 99000 })] }), at("2027-01-05")).payoff === "2027-01", "Kredit: noch in diesem Monat geplante Ablösung");
  ok(VM.loan(Object.assign({}, k0, { rate: 6, payment: 400, extras: [x({ yearly: true, amount: 9000 })] }), T).never === false, "Kredit: Rate unter den Zinsen, Sondertilgung gleicht es aus");
  const F = { type: "kredit", balance: 200000, date: "2026-12", rate: 2, payment: 1000, fixEnd: "2032-12" };
  const p = K.plan(F, T), mid = p.fix.pays.find(y => y.rate === 2);
  near(mid.pay, 1000, 1e-9, "Zinsbindung: gleicher Zins, gleiche Rate"); ok(!p.fix.set && !p.has && p.saved === 0, "Zinsbindung: ohne Annahme und Sondertilgung", p.fix);
  near(p.fix.bal, 200000 * Math.pow(1 + 0.02 / 12, 72) - 1000 * (Math.pow(1 + 0.02 / 12, 72) - 1) / (0.02 / 12), 1e-9, "Zinsbindung: Restschuld nach Annuitätenformel");
  const G = Object.assign({}, F, { nextRate: 4 }), g = K.plan(G, T), after = VM.loan(G, at("2033-06-01"));
  ok(Math.abs(VM.monthsBetween(g.payoff, p.payoff)) <= 1 && after.pay > 1000 && Math.abs(after.rate - 4) < 1e-9, "Zinsbindung: neuer Zins, gleiche Laufzeit", [g.payoff, p.payoff, after]);
  near(after.pay, g.fix.pays.find(y => y.rate === 4).pay, 1e-9, "Zinsbindung: angezeigte Rate ist die gerechnete");
  ok(VM.loan(Object.assign({}, G, { date: "2032-12" }), at("2033-06-01")).pay === 1000, "Zinsbindung: Stand am Ende oder danach nutzt die neuen Angaben");
  const E = Object.assign({}, F, { rate: 3.5, extraMax: 5000, extras: [x({ date: "2027-06-01", yearly: true })] }), e = K.plan(E, T);
  ok(e.has && e.saved > 0 && e.payoff < e.basePayoff && e.fix.bal < e.fix.base && e.over === null, "Sondertilgung: spart Zinsen und Zeit, erlaubte Höhe eingehalten", [e.saved, e.payoff, e.basePayoff]);
  ok(K.over(Object.assign({}, E, { extraMax: 4000 }), T, 0).year === 2027 && K.over(E, T, 5001).year === 2026, "Sondertilgung: Hinweis über der erlaubten Höhe");
  const c = K.compare(Object.assign({}, F, { rate: 3.5 }), 10000, 5, 0.26375, T), D = 10000 * Math.pow(1 + 0.035 / 12, 72), k = 0.26375 * 0.7;
  near(c.repay, D, 1e-9, "Vergleich: Sondertilgung wächst mit dem Kreditzins"); ok(c.months === 72 && c.atFix, "Vergleich: bis zum Ende der Zinsbindung", c);
  near(c.needBtc, 3.557, 1e-3, "Vergleich: nötige Rendite Bitcoin"); near(c.needEtf, 4.28, 5e-3, "Vergleich: nötige Rendite ETF");
  const gleich = K.compare(Object.assign({}, F, { rate: 3.5 }), 10000, c.needEtf, 0.26375, T); near(gleich.etf, D, 1e-9, "Vergleich: bei der nötigen Rendite gleich viel");
  ok(K.compare(F, 200000, 5, 0.26, T).full && K.compare(F, 0, 5, 0.26, T) === null && K.compare(Object.assign({}, F, { fixEnd: "2027-06" }), 1000, 5, 0.26, T).needBtc === null, "Vergleich: volle Ablösung, kein Betrag, unter einem Jahr");
  const H = { items: [{ id: "h", type: "immobilie", buyPrice: 300000, buyDate: "2020-01", growth: 0 }, Object.assign({}, k0, { linkTo: "h", extras: [x({ date: "2026-06-15" })] })], history: {} };
  VM.remember(H, VM.summary(H, 0, T, () => 1), T); const s = VM.series(H, { price: () => 1 }, T), net = q => s.find(y => y.month === q).net;
  ok(net("2026-06") - net("2026-05") === 6000 && net("2026-07") - net("2026-06") === 1000, "Verlauf: frühere Sondertilgung zurückgerechnet", [net("2026-05"), net("2026-06")]);
}

// ---------------------------------------------------------------- Kredite in Haushaltsplan und FIRE-Rechner
{
  const K = BN.kredit, FI = BN.calc.fire, HH = BN.calc.haushalt, T = new Date(Date.UTC(2026, 11, 23)), sum = (r, f) => r.rows.reduce((a, x) => a + f(x), 0);
  const L = o => K.forCalc({ items: [Object.assign({ id: "k", type: "kredit", name: "Haus", balance: 100000, date: "2026-12", rate: 0, payment: 1000 }, o)] }, T);
  const X = o => FI.run(Object.assign({ calcMode: "exit", exitMode: "fixed", exitYear: 2030, age: 40, endAge: 60, needMonthly: 1000, inflation: 3, needBase: "today", saveRate: 0, btc: 0, tax: "CH", etf: 1e6, etfReturn: 0 }, o || {}));
  const y = (r, n) => r.rows.find(x => x.year === n), base = X(), run = X({ loans: L() }), pay = X({ loans: L(), loanMode: "payoff" });
  // 100 Raten ab Januar 2027, letzte im April 2035; Anfang 2030 sind 64.000 € offen
  ok(y(run, 2029).loan === 0 && y(run, 2030).loan === 12000 && y(run, 2034).loan === 12000 && y(run, 2035).loan === 4000 && y(run, 2036).loan === 0, "Kredit im FIRE-Rechner: Rate bis zur letzten Zahlung, ohne Inflation", run.rows.map(x => x.loan));
  ok(run.loan.bal === 64000 && run.loan.pay === 64000 && run.loan.last === "2035-04" && run.loan.left === 0, "Kredit im FIRE-Rechner: Restschuld zum Ausstieg", run.loan);
  near(base.endValue - run.endValue, 64000, 1e-9, "Kredit im FIRE-Rechner: Raten fehlen am Ende"); near(base.endValue - pay.endValue, 64000, 1e-9, "Kredit im FIRE-Rechner: Ablösung im ersten Jahr");
  ok(y(pay, 2030).loan === 64000 && y(pay, 2031).loan === 0, "Kredit im FIRE-Rechner: Ablösung nur einmal");
  ok(X({ loans: L(), loanMode: "off" }).endValue === base.endValue && X({ loans: L({ payment: 5000 }) }).endValue === base.endValue, "Kredit im FIRE-Rechner: nicht mitgerechnet oder vorher abbezahlt ändert nichts");
  const z = X({ loans: L({ rate: 3 }) }).loan, bal = 100000 * Math.pow(1.0025, 36) - 1000 * (Math.pow(1.0025, 36) - 1) / 0.0025;
  near(z.bal, bal, 1e-9, "Kredit im FIRE-Rechner: Restschuld nach Annuitätenformel"); near(z.interest, z.pay - bal, 1e-9, "Kredit im FIRE-Rechner: gesparte Zinsen");
  ok(X({ loans: L({ extras: [{ date: "2031-06-01", amount: 5000 }, { date: "2028-06-01", amount: 5000 }] }) }).rows.filter(x => x.loan).map(x => x.loan).join() === "12000,17000,12000,12000,6000", "Kredit im FIRE-Rechner: Sondertilgungen", 0);
  const fx = L({ rate: 2, fixEnd: "2031-12", nextRate: 5 }), fr = X({ loans: fx }); ok(y(fr, 2032).loan > y(fr, 2031).loan + 1, "Kredit im FIRE-Rechner: neue Rate nach der Zinsbindung", [y(fr, 2031).loan, y(fr, 2032).loan]);
  const nv = X({ loans: L({ rate: 6, payment: 500 }) }).loan; near(nv.left, 100000, 1e-9, "Kredit im FIRE-Rechner: nur Zinsen, Restschuld bleibt offen"); ok(nv.last === null, "Kredit im FIRE-Rechner: kein Ende");
  near(X({ loans: L(), cur: "USD" }).loan.bal, 64000 * m.fx("USD") / m.fx("EUR"), 1e-9, "Kredit im FIRE-Rechner: in der angezeigten Währung");
  const rate = o => FI.run(Object.assign({ retireAge: 45 }, o)).needRate; ok(rate({ loans: L() }) > rate({}) && rate({ loans: L(), loanMode: "off" }) === rate({}), "Kredit im FIRE-Rechner: höhere nötige Sparrate", [rate({}), rate({ loans: L() })]);

  const H = o => HH.run(Object.assign({ age: 55, retireAge: 58, etf: 3e6, etfSave: 0, btcSave: 0, etfReturn: 0, inflation: 0, rent: 0, pension1: 0 }, o || {}));
  const h0 = H(), h1 = H({ loans: L() }), h2 = H({ loans: L(), loanMode: "payoff" });   // Ruhestand ab 2029, Restschuld 76.000 €
  ok(h1.retireYear === 2029 && h1.loan.bal === 76000 && sum(h1, x => x.loan) === 76000 && y(h1, 2029).need === 72000, "Kredit im Haushaltsplan: Rate kommt zum Bedarf dazu", y(h1, 2029));
  near(h0.totals.wealthEnd - h1.totals.wealthEnd, 76000, 1e-9, "Kredit im Haushaltsplan: Raten"); near(h0.totals.wealthEnd - h2.totals.wealthEnd, 76000, 1e-9, "Kredit im Haushaltsplan: Ablösung");
  // Kredit und Depot mit gleicher Rendite: Ablösen und Weiterzahlen unterscheiden sich nur durch die Zahlung am Jahresende
  const g = o => H(Object.assign({ loans: L({ rate: 12 * (Math.pow(1.05, 1 / 12) - 1) * 100 }), etfReturn: 5 }, o)).totals.wealthEnd; near(g({}), g({ loanMode: "payoff" }), 0.003, "Kredit im Haushaltsplan: gleiche Rendite, gleiches Ergebnis");
  ok(H({ loans: L(), pension1: 7000, pensionAge1: 50 }).incomeShare === 1 && H({ loans: L(), pension1: 5000, pensionAge1: 50 }).incomeShare < 1, "Kredit im Haushaltsplan: Einkünfte tragen auch die Rate");
  ok(H({ etf: 0, btc: 0, need: 0, loans: L(), loanMode: "payoff" }).totals.gap === 76000, "Kredit im Haushaltsplan: fehlendes Geld für die Ablösung ist eine Lücke");
  ok(K.forCalc({ items: [{ type: "kredit", balance: 0, payment: 1 }, { type: "konto", value: 1 }] }, T).length === 0, "Kredite für die Rechner: nur laufende");
}

// ---------------------------------------------------------------- Gesamtvermögen
{
  const VM = BN.vermoegen, T = new Date(Date.UTC(2026, 11, 21));
  const L = VM.loan({ balance: 100000, date: "2026-01", rate: 0, payment: 1000 }, T);
  ok(L.now === 89000 && L.payoff === "2034-05", "Vermögen: Kredit ohne Zins", L);
  const L2 = VM.loan({ balance: 100000, date: "2026-12", rate: 6, payment: 400 }, T);
  ok(L2.never && L2.now === 100000, "Vermögen: Rate unter den Zinsen", L2);
  near(VM.property({ value: 300000, date: "2024-12", growth: 2 }, T), 300000 * 1.02 ** 2, 0.002, "Vermögen: Immobilie mit 2 % im Jahr");
  ok(VM.property({ value: 300000, date: "2020-01", growth: 0 }, T) === 300000, "Vermögen: Immobilie ohne Wertänderung bleibt");
  near(VM.property({ buyPrice: 300000, buyDate: "2016-12", value: 0, date: "2026-12", growth: 3 }, T), 300000 * 1.03 ** 10, 0.003, "Vermögen: ohne Marktwert ab Kaufpreis und Kaufdatum");
  // Konto mit Zinsen
  const sv = (o, d) => VM.savings(Object.assign({ type: "konto", value: 10000, date: "2025-12-31", rate: 2 }, o), new Date(d + "T12:00:00Z"));
  let z = sv({ credit: "year" }, "2026-12-30"); ok(z.now === 10000 && z.next.date === "2026-12-31" && Math.abs(z.next.amount - 200) < 1e-9, "Zinsen: vor der Gutschrift unverändert", z);
  z = sv({ credit: "year" }, "2027-12-31"); near(z.now, 10404, 1e-9, "Zinsen: jährlich mit Zinseszins"); near(z.credited, 404, 1e-9, "Zinsen: gutgeschrieben");
  z = sv({ credit: "quarter" }, "2026-04-01"); near(z.now, 10000 + 200 * 90 / 365, 1e-9, "Zinsen: vierteljährlich taggenau"); ok(z.next.date === "2026-06-30", "Zinsen: nächstes Quartal", z);
  z = sv({ date: "2028-02-10", tax: "26.375" }, "2028-02-29"); near(z.now, 10000 + 200 * 0.73625 * 19 / 366, 1e-9, "Zinsen: monatlich, Schaltjahr, nach Steuern");
  z = sv({ rate: null }, "2027-06-01"); ok(z.now === 10000 && z.next === null, "Zinsen: ohne Zinssatz bleibt der Betrag", z);
  ok(sv({ date: "2026-05" }, "2026-06-29").now === 10000 && sv({ date: "" }, "2026-06-29").now === 10000 && sv({ date: "2030-01-01" }, "2026-06-29").now === 10000, "Zinsen: Monatsangabe gilt ab Monatsende, ohne oder mit künftigem Stand ab heute");
  near(VM.forCalc({ items: [{ type: "konto", value: 10000, date: "2025-12-31", rate: 2, credit: "year" }] }, new Date("2027-01-05T00:00:00Z")).konto, 10200, 1e-9, "Zinsen: Rechner bekommen den Stand mit Zinsen");
  const S = VM.summary({ target: 25, items: [{ type: "konto", value: 10000 }, { type: "etf", value: 5000, units: 10, lastPrice: 100, lastCur: "EUR" }, { type: "kredit", balance: 4000, date: "2026-12", rate: 0, payment: 100 }] }, 9000, T, () => 1);
  ok(S.assets === 11000 && S.debt === 4000 && S.net === 16000 && Math.abs(S.share - 0.45) < 1e-9 && Math.abs(S.offTarget - 4000) < 1e-9, "Vermögen: Summe, Anteil, Abweichung vom Ziel", S);
  const D = { history: {} }; ok(VM.remember(D, S, T) && !VM.remember(D, S, T) && D.history["2026-12"].net === 16000, "Vermögen: Monatsstand nur bei Änderung");

  // Verlauf, auch rückwirkend
  const at = (r, m) => r.find(x => x.month === m), P = () => 50000;
  ok(["2015", "2015-06", "6.2015", "06/2015", "2015-6"].map(VM.parseMonth).join() === "2015-01,2015-06,2015-06,2015-06,2015-06" && ["", null, "13.2015", "Juni"].every(x => VM.parseMonth(x) === null), "Monatseingabe: auch als Text, sonst abgelehnt");
  const house = { id: "h", type: "immobilie", buyPrice: 300000, buyDate: "2020-01", growth: 0 }, credit = { id: "k", type: "kredit", linkTo: "h", balance: 100000, date: "2026-12", rate: 0, payment: 1000 };
  const E = { items: [{ id: "g", type: "konto", value: 20000 }, house, credit], history: {} }, sE = VM.summary(E, 100000, T, () => 1);
  VM.remember(E, sE, T);
  const tx = [{ id: "a", type: "buy", date: "2018-03-10", btc: 1, wallet: "w" }, { id: "b", type: "buy", date: "2024-05-10", btc: 1, wallet: "w" }];
  const o = { btcNow: 100000, txs: tx, price: P }, r = VM.series(E, o, T);
  ok(r[0].month === "2018-03" && r.length === 106 && r[105].net === sE.net && r[105].saved && !r[104].saved, "Verlauf: vom ersten Kauf bis zum heutigen Stand", [r[0], r.length, r[105]]);
  ok(at(r, "2025-12").net === 100000 + 20000 + 300000 - 112000, "Verlauf: Bitcoin, Konto, Immobilie und zurückgerechneter Kredit", at(r, "2025-12"));
  ok(at(r, "2019-12").net === 50000 + 20000 + 300000 - 183000 && at(r, "2020-01").net === at(r, "2019-12").net, "Verlauf: kein Sprung beim Immobilienkauf", at(r, "2019-12"));
  ok(at(r, "2024-04").btc === 50000 && at(r, "2024-05").btc === 100000, "Verlauf: Bitcoin nach Bestand");
  const own = VM.series({ items: [{ id: "h", type: "immobilie", buyPrice: 200000, buyDate: "2016-12", value: 400000, date: "2026-12", growth: 9 }], history: { "2026-12": { net: 400000, btc: 0 } } }, { price: P }, T);
  near(at(own, "2021-11").net, 200000 * 2 ** (59 / 120), 0.003, "Verlauf: vom Kaufpreis gleichmäßig zum Marktwert");
  const gap = VM.series({ items: [], history: { "2026-06": { net: 10000, btc: 0 }, "2026-12": { net: 16000, btc: 0 } } }, { price: P }, T);
  ok(gap.map(x => x.net).join() === "10000,11000,12000,13000,14000,15000,16000" && gap.filter(x => x.saved).length === 2, "Verlauf: Lücken zwischen Ständen aufgefüllt", gap);
  const late = VM.series({ items: [house], history: { "2026-11": { net: 5000, btc: 0, ids: [] }, "2026-12": { net: 305000, btc: 0, ids: ["h"] } } }, { price: P }, T);
  ok(late.every(x => x.net === 305000), "Verlauf: später eingetragene Immobilie zählt rückwirkend", late.slice(-2));
  const sold = VM.series({ items: [], history: { "2026-11": { net: 305000, btc: 0, ids: ["h"] }, "2026-12": { net: 310000, btc: 0, ids: [] } } }, { price: P }, T);
  ok(sold[0].net === 305000 && sold[1].net === 310000, "Verlauf: gelöschte Posten ändern gespeicherte Stände nicht", sold);
  ok(VM.series({ items: [] }, { price: P }, T).length === 0, "Verlauf: ohne Daten leer");

  // ETF mit Buchungen
  const F1 = { id: "e", type: "etf", units: 100, lastPrice: 100, lastCur: "EUR", date: "2026-10-31", hist: { p: { "2026-08": 40, "2026-09": 50, "2026-10": 80, "2026-11": 50 } },
    txs: [{ id: "1", date: "2026-08-03", type: "buy", units: 10, fiat: 400 }, { id: "2", date: "2026-09-01", type: "buy", units: 20, fiat: 1000 }, { id: "3", date: "2026-11-02", type: "buy", units: 4, fiat: 200 }] };
  const eu = d => VM.etfAt(F1, d, T, () => 1);
  ok(eu("2026-12-21").units === 104 && eu("2026-12-21").base === 70 && VM.value(F1, T, () => 1) === 10400, "ETF: Buchungen vor dem Stand sind enthalten, spätere kommen dazu", eu("2026-12-21"));
  ok(eu("2026-08-31").units === 80 && eu("2026-08-31").value === 3200 && eu("2026-07-31").units === 70, "ETF: früherer Bestand", eu("2026-08-31"));
  const more = Object.assign({}, F1, { txs: F1.txs.concat({ id: "0", date: "2026-05-04", type: "buy", units: 30, fiat: 900 }) });
  ok(VM.value(more, T, () => 1) === 10400, "ETF: nachgetragener alter Kauf ändert den Bestand heute nicht");
  const only = { id: "e", type: "etf", lastPrice: 100, txs: [{ date: "2026-01-02", type: "buy", units: 10, fiat: 500 }, { date: "2026-02-02", type: "buy", units: 10, fiat: 800 }, { date: "2026-03-02", type: "sell", units: 15, fiat: 1500 }] };
  const eg = VM.etfGain(only, T); ok(eg.units === 5 && eg.cost === 400 && eg.gain === 100 && eg.realized === 600 && eg.base === 0, "ETF: Einstand und Gewinn, älteste zuerst verkauft", eg);
  const out = (id, d, n) => ({ id, type: "etf", units: 0, lastPrice: 100, txs: [{ date: "2026-01-02", type: "buy", units: 10, fiat: 500 }, { date: d, type: "sell", units: n, fiat: 900 }] });
  const s1 = out("a", "2026-03-02", 10), s2 = out("b", "2026-05-04", 9.9996), s3 = out("c", "2026-04-01", 9);
  ok(VM.soldOn(s1, T) === "2026-03-02" && VM.soldOn(s2, T) === "2026-05-04" && VM.soldOn(s3, T) === null && VM.soldOn({ type: "etf", units: 0, value: 0 }, T) === null, "ETF: komplett verkauft erkannt, Teilverkauf und leerer Posten nicht");
  const back = Object.assign({}, s1, { txs: s1.txs.concat({ date: "2026-06-01", type: "buy", units: 1, fiat: 90 }) });
  ok(VM.soldOn(back, T) === null && VM.soldOn(out("d", "2027-01-04", 10), T) === null, "ETF: nach neuem Kauf oder vor dem Verkaufstag nicht im Archiv");
  const sp = VM.splitSold([s1, s3, s2, F1], T, () => 1); ok(sp.held.map(x => x.id).join() === "c,e" && sp.sold.map(x => x.id).join() === "b,a", "ETF: Archiv, zuletzt verkaufte zuerst", sp);
  ok(VM.etfGain(F1, T, () => 1).cost === 1600 && Math.abs(VM.etfGain(F1, T, () => 1).gain - 1800) < 1e-6, "ETF: Gewinn nur für gebuchte Stücke", VM.etfGain(F1, T, () => 1));
  ok(VM.value(Object.assign({}, only, { lastPrice: null }), T) === 5 * 100, "ETF: ohne Kurs zählt der letzte gebuchte Preis");
  ok(VM.etfAt(Object.assign({}, only, { lastCur: "USD" }), "2026-12-21", T, () => 0.5).value === 250, "ETF: Kurs in Dollar");
  const plan = { type: "etf", plan: { id: "p", amount: 200, day: 15, start: "2026-09", end: null, last: null }, txs: [] }, days = [["2026-09-14", 40], ["2026-09-16", 50], ["2026-10-15", 80], ["2026-11-16", 100]];
  const due = VM.planDue(plan, T, d => VM.dayPrice(days, d));
  ok(due.txs.length === 4 && due.txs[0].date === "2026-09-16" && due.txs[0].units === 4 && due.txs[1].units === 2.5 && due.last === "2026-12", "Sparplan: Käufe am nächsten Handelstag", due);
  plan.plan.last = "2026-12"; ok(VM.planDue(plan, T, d => VM.dayPrice(days, d)).txs.length === 0, "Sparplan: gelöschte Käufe kommen nicht wieder");
  plan.plan.last = null; plan.plan.end = "2026-10"; ok(VM.planDue(plan, T, d => VM.dayPrice(days, d)).txs.length === 2 && VM.planDue(plan, T, () => null).txs.length === 0, "Sparplan: Ende, und ohne Kurs kein Kauf");
  ok(VM.planDue({ plan: { id: "p", amount: 5, day: 28, start: "2026-12" } }, T, () => ({ price: 1 })).txs.length === 0, "Sparplan: Kauftag noch nicht erreicht");
  const wd = (day, ms) => ms.map(m => VM.planDay({ day }, m)).join();
  ok(wd(1, ["2026-08", "2026-12", "2027-01", "2027-05", "2029-04", "2033-10", "2020-06"]) === "2026-08-03,2026-12-01,2027-01-04,2027-05-03,2029-04-03,2033-10-04,2020-06-02", "Sparplan: erster Werktag, auch nach Neujahr, 1. Mai, Ostern, Einheitstag und Pfingsten", wd(1, ["2026-08", "2026-12", "2027-01", "2027-05", "2029-04", "2033-10", "2020-06"]));
  ok(wd(25, ["2026-12"]) === "2026-12-28" && wd(26, ["2027-03"]) === "2027-03-30" && wd(6, ["2027-05"]) === "2027-05-07" && wd(28, ["2027-02"]) === "2027-03-01" && wd(15, ["2026-10"]) === "2026-10-15", "Sparplan: anderer Tag rückt auf den nächsten Werktag");
  const ny = d => VM.planDue({ plan: { id: "p", amount: 5, day: 1, start: "2026-12", last: "2026-12" } }, new Date(d + "T12:00:00Z"), x => ({ price: 1, date: x })).txs.map(t => t.date).join();
  ok(ny("2027-01-01") === "" && ny("2027-01-03") === "" && ny("2027-01-04") === "2027-01-04", "Sparplan: an Neujahr und am Wochenende wird nicht gebucht");
  const G = { items: [{ id: "g", type: "konto", value: 5000 }, F1], history: {} }; VM.remember(G, VM.summary(G, 0, T, () => 1), T);
  const g = VM.series(G, { price: P, fx: () => 1 }, T);
  ok(g[0].month === "2026-08" && g[0].net === 5000 + 3200 && g[4].net === 15400, "Verlauf: ETF aus Buchungen", g);
}

// ---------------------------------------------------------------- Verlauf der ETF und Rendite je Anlagegruppe
{
  const V = BN.vermoegen, R = BN.rendite, T = new Date("2026-12-22T12:00:00Z"), one = () => 1, eq = (a, b, t) => Math.abs(a - b) < (t || 1e-9);
  // Kurse: vor dem ersten Monatskurs gelten die Preise der Buchungen
  const it = { id: "e", type: "etf", lastPrice: 200, txs: [{ id: "1", date: "2024-12-22", type: "buy", units: 10, fiat: 1000 }, { id: "2", date: "2025-12-22", type: "buy", units: 10, fiat: 1500 }] };
  const c = V.etfCurve(it, T, 1);
  ok(c.at("2020-01-01") === 100 && c.at("2025-12-22") === 150 && c.at("2026-12-22") === 200 && c.at("2025-06-22") > 120 && c.at("2025-06-22") < 130 && c.est, "ETF-Kurse: ohne frühere Kurse aus den Käufen", c.at("2025-06-22"));
  const c2 = V.etfCurve(Object.assign({}, it, { hist: { p: { "2025-01": 90, "2025-12": 140 }, y: { 2025: { d: "2025-01-02", a: 80, z: 140 } } } }), T, 1);
  ok(c2.at("2024-12-22") === 100 && c2.at("2025-01-02") === 80 && c2.at("2025-12-31") === 140, "ETF-Kurse: echte Kurse gehen vor", [c2.at("2024-12-22"), c2.at("2025-12-22")]);
  const c3 = to => V.etfCurve(Object.assign({}, it, { hist: { early: { ref: "WLD.PA", to }, p: { "2024-11": 95, "2025-12": 140 } } }), T, 1).est;
  ok(c3("2025-04-21") && !c3("2024-12-01"), "ETF-Kurse: Käufe vor dem ersten eigenen Kurs sind geschätzt");
  // Verlauf mit ETF-Linie
  const D = { items: [it, { id: "f", type: "etf", value: 500 }], history: {} }; V.remember(D, V.summary(D, 0, T, one), T);
  const s = V.series(D, { price: () => 1, fx: one }, T), last = s[s.length - 1];
  ok(D.history["2026-12"].etf === 4500 && last.etf === 4500 && last.net === 4500 && s[0].month === "2024-12" && s[0].etf > 1500 && s[0].etf < 1520, "Verlauf: ETF-Linie", [s[0], last]);
  D.history["2026-11"] = { net: 4300, btc: 0, etf: 4300, ids: ["e", "f"] };
  ok(eq(V.series(D, { price: () => 1, fx: one }, T).find(x => x.month === "2026-11").etf, 4300, 1e-6), "Verlauf: gespeicherter ETF-Stand gilt");
  // Kennzahlen: ein Kauf, zwei Jahre, Verdopplung
  const x1 = { price: d => (d >= "2026-12-22" ? 200 : 100), ev: [{ date: "2024-12-22", du: 1, pay: 100 }], divs: [] }, m1 = R.measure([x1], null, T);
  ok(eq(m1.twror, 1) && eq(m1.izf, Math.SQRT2 - 1) && m1.gain === 100 && !m1.short, "Rendite: Verdopplung in zwei Jahren", m1);
  ok(eq(m1.real, m1.izf - m1.inflation) && eq(m1.inflation, Math.sqrt(R.cpi("2026-12-22") / 120.5) - 1), "Rendite: Realrendite = IZF − Inflation", m1);
  // Großer Kauf vor dem Rückgang: TWROR 0 %, IZF negativ
  const px = d => (d < "2025-12-22" ? 100 : d < "2026-12-22" ? 200 : 100), m2 = R.measure([{ price: px, ev: [{ date: "2024-12-22", du: 1, pay: 100 }, { date: "2025-12-22", du: 10, pay: 2000 }], divs: [] }], null, T);
  ok(eq(m2.twror, 0) && m2.izf < -0.4 && m2.gain === -1000, "Rendite: TWROR ohne, IZF mit Zeitpunkt der Käufe", m2);
  // Ausschüttung und Ertrag zählen, ein Jahr Zeitraum
  const m3 = R.measure([{ price: () => 100, ev: [{ date: "2020-01-01", du: 1, pay: 50 }], divs: [{ date: "2021-01-01", fiat: 7 }, { date: "2026-12-22", fiat: 5 }] }], R.since(1, T), T);
  ok(eq(m3.twror, 0.05) && eq(m3.izf, 0.05) && m3.gain === 5 && m3.start === "2025-12-22" && !m3.short, "Rendite: Ausschüttung, Zeitraum ein Jahr", m3);
  const m4 = R.measure([{ price: () => 100, ev: [{ date: "2025-12-22", du: 1, pay: 100 }, { date: "2026-06-01", du: 0.1, pay: 0 }], divs: [] }], null, T);
  ok(eq(m4.twror, 0.1) && eq(m4.izf, 0.1) && eq(m4.gain, 10), "Rendite: Ertrag in Bitcoin", m4);
  // Kürzer als ein Jahr: nicht hochgerechnet
  const m5 = R.measure([{ price: d => (d < "2026-12-22" ? 100 : 110), ev: [{ date: "2026-11-22", du: 1, pay: 100 }], divs: [] }], null, T);
  ok(m5.short && eq(m5.izf, 0.1, 1e-6), "Rendite: unter einem Jahr für den Zeitraum", m5);
  // Verkauft: bis zum Verkauf gemessen; vor dem Zeitraum verkauft: nichts
  const gone = [{ price: () => 120, ev: [{ date: "2022-01-01", du: 1, pay: 100 }, { date: "2023-01-01", du: -1, pay: -120 }], divs: [] }], m6 = R.measure(gone, null, T);
  ok(m6.end === "2023-01-01" && m6.value === 0 && m6.gain === 20 && eq(m6.izf, 0.2) && R.measure(gone, R.since(1, T), T) === null, "Rendite: verkaufte Anlage", m6);
  // Zwei Anlagen gewichtet
  const up = { price: d => (d < "2026-12-22" ? 100 : 200), ev: [{ date: "2025-12-22", du: 3, pay: 300 }], divs: [] }, flat = { price: () => 100, ev: [{ date: "2025-12-22", du: 1, pay: 100 }], divs: [] };
  ok(eq(R.measure([up, flat], null, T).twror, 0.75), "Rendite: Gruppe nach Wert gewichtet");
  ok(R.irr([{ date: "2025-01-01", v: 5 }], "2026-01-01") === null && eq(R.irr([{ date: "2024-12-22", v: -100 }, { date: "2025-12-22", v: 1e6 }], "2025-12-22"), 9999, 1e-3), "Rendite: IZF ohne Einzahlung leer, hoher Zins gefunden");
  ok(R.since("ytd", T) === "2025-12-31" && R.since(1, new Date("2028-02-29T00:00:00Z")) === "2027-02-28" && R.cpi("2026-11-30") === 125.9 && R.cpi("2026-12-22") > 125.9, "Rendite: Zeiträume und Preisindex", [R.since(1, new Date("2028-02-29T00:00:00Z"))]);
  // Ganze Rechnung mit Bitcoin, ETF und Immobilie
  const all = { items: [Object.assign({}, it, { dists: [{ date: "2026-03-01", fiat: 40 }] }), { id: "f", type: "etf", name: "ohne", value: 500 }, { id: "h", type: "immobilie", buyPrice: 100000, buyDate: "2024-12", growth: 2 }] };
  const G = R.groups(all, { txs: [{ id: "a", type: "buy", date: "2024-12-22", btc: 1, fiat: 1000, cur: "EUR" }], price: d => (d >= "2026-12-22" ? 1500 : 1000), fx: one }, 0, T), of = k => G.rows.find(r => r.k === k).r;
  ok(eq(of("btc").twror, 0.5) && eq(of("etf").gain, 4000 - 2500 + 40) && eq(of("immobilie").izf, 0.02, 1e-4) && G.out.length === 1 && G.est && !G.noCost && eq(G.all.gain, of("btc").gain + of("etf").gain, 1e-6) && R.houseAsset({ buyPrice: 1, buyDate: "2015" }, T).ev[0].date === "2015-01-01" && R.houseAsset({ buyPrice: 1, buyDate: "2015-03" }, T).ev[0].date === "2015-03-01", "Rendite: alle Gruppen", G);
}

// ---------------------------------------------------------------- Jahreswechsel: Kurs, Alter und Pläne springen nicht
{
  const t = m.D.today, at = (d, f) => { m.D.today = new Date(d + "T00:00:00Z"); try { return f(); } finally { m.D.today = t; } }, P = (y, o) => m.priceUSD(y, Object.assign({ model: "cycle" }, o));
  const a = at("2026-12-31", () => [P(2027), P(2028), P(2029)]), b = at("2027-01-01", () => [P(2027), P(2028), P(2029)]);
  near(b[1], a[1], 1e-9, "Neujahr: Kurs 2028 bleibt beim Modell"); ok(b[0] === a[0] && b[2] === a[2], "Neujahr: übrige Jahre unverändert", [a, b]);
  ok(at("2027-12-01", () => P(2028)) === m.D.spot.USD, "Zyklus: im Dezember gilt für den nächsten 1. Januar der heutige Kurs");
  let max = 0; for (let d = Date.UTC(2027, 0, 1), v = null; d <= Date.UTC(2027, 11, 31); d += 864e5) { const x = at(new Date(d).toISOString().slice(0, 10), () => P(2028)); if (v) max = Math.max(max, Math.abs(x / v - 1)); v = x; }
  ok(max < 0.006, "Zyklus: gleitender Übergang übers Jahr", max);
  const drop = { custom: { factor: 0.8, correction: "drop", dropPct: 50 } }; near(at("2029-01-01", () => P(2030, drop)), m.D.spot.USD * 0.5 * 0.8, 1e-9, "Zyklus: Korrektur zum laufenden Jahr ohne doppelten Faktor");
  // Geburtsjahr: Alter wächst mit, Ruhestand und Ausstieg bleiben im selben Jahr
  const H = BN.calc.haushalt.run, F = BN.calc.fire.run, hi = { birthYear: 1981, partner: true, partnerBirthYear: 1984 }, fi = { birthYear: 1986, btc: 0.3, calcMode: "exit" };
  const h0 = at("2026-12-31", () => H(hi)), h1 = at("2027-01-01", () => H(hi)), f0 = at("2026-12-31", () => F(fi)), f1 = at("2027-01-01", () => F(fi));
  ok(h0.input.age === 45 && h1.input.age === 46 && h1.input.partnerAge === 43 && h0.retireYear === 2039 && h1.retireYear === 2039, "Geburtsjahr: Alter wächst mit, gleiches Ruhestandsjahr", [h0.retireYear, h1.retireYear]);
  ok(f0.endYear === f1.endYear && Math.abs(f0.exitYear - f1.exitYear) <= 1 && f1.exitAge === f1.exitYear - 1986, "FIRE: Neujahr verschiebt den Ausstieg nicht", [f0.exitYear, f1.exitYear]);
  ok(H({ age: 45 }).retireYear === H({ age: 50, birthYear: m.currentYear() - 45 }).retireYear, "Geburtsjahr geht vor Alter");
  const old = m.birth({ age: 45, partnerAge: null }, 2026); ok(old.birthYear === 1981 && old.partnerBirthYear == null && m.birth({ age: 45, birthYear: 1990 }, 2026).birthYear === 1990, "Ältere Eingaben: Geburtsjahr aus dem Alter", old);
  // FIRE: am 15. Juni kommen vom laufenden Jahr noch sechs Raten, im Dezember keine
  const fx = { btc: 0, calcMode: "exit", exitMode: "fixed", exitYear: 2028, saveRate: 100, etf: 10000, etfSave: 50, model: "own", ownReturn: 0 }, sv = d => at(d, () => F(fx).totals);
  ok(sv("2026-06-15").saved === 1800 && sv("2026-06-15").savedEtf === 900 && sv("2026-12-15").saved === 1200, "FIRE: restliche Raten des laufenden Jahres", sv("2026-06-15"));
}

// ---------------------------------------------------------------- Steuer auf ETF
{
  const E = BN.etfTax, V = BN.vermoegen, T = new Date("2026-12-22T12:00:00Z"), eq = (a, b) => Math.abs(a - b) < 1e-6;
  const row = (r, y) => r.rows.find(x => x.year === y);
  ok(eq(E.rate({}), 0.26375) && Math.abs(E.rate({ church: 8 }) - 0.278186) < 1e-6 && Math.abs(E.rate({ church: 9 }) - 0.279951) < 1e-6, "ETF-Steuer: Sätze mit Soli und Kirchensteuer", [E.rate({ church: 8 }), E.rate({ church: 9 })]);
  ok(E.allowance(2026, true) === 2000 && E.allowance(2022, false) === 801 && E.allowance(2022, true) === 1602, "ETF-Steuer: Pauschbetrag, bei Paaren gemeinsam");
  ok(E.dueDate(2025) === "2026-01-02" && E.dueDate(2026) === "2027-01-04" && E.dueDate(2027) === "2028-01-03", "ETF-Steuer: erster Werktag des Folgejahres");
  ok(eq(E.perShare(100, 120, 0, 2026), 2.24) && eq(E.perShare(100, 101, 0, 2026), 1) && E.perShare(100, 90, 0, 2026) === 0 && eq(E.perShare(100, 120, 1, 2026), 1.24) && E.perShare(100, 120, 3, 2026) === 0 && E.perShare(100, 120, 0, 2022) === 0, "Vorabpauschale je Stück: Basisertrag, Deckel, Ausschüttung, negativer Basiszins");
  ok(eq(E.perShare(100, 99, 1.5, 2026), 0), "Vorabpauschale: Deckel ist Wertzuwachs samt Ausschüttung");
  // 1.000 Stück, am 2.1.2025 zu 100 € gekauft; Kurse 100 → 110 → 120
  const hist = { p: {}, y: { 2025: { d: "2025-01-02", a: 100, z: 110 }, 2026: { d: "2026-01-02", a: 110, z: 118 } }, d: {} };
  const A = x => Object.assign({ id: "a", type: "etf", name: "World", lastPrice: 120, lastCur: "EUR", hist, txs: [{ id: "1", date: "2025-01-02", type: "buy", units: 1000, fiat: 100000 }] }, x);
  const c = E.compute([A()], {}, T);
  ok(eq(row(c, 2026).vp, 1771) && eq(row(c, 2026).taxable, 1239.7) && eq(row(c, 2026).tax, 239.7 * 0.26375) && row(c, 2025).tax === 0, "ETF-Steuer: Vorabpauschale 2025 zählt 2026", c.rows);
  ok(eq(row(c, 2027).vp, 2464) && row(c, 2027).planned && !row(c, 2027).est && c.due === "2027-01-04", "ETF-Steuer: Ausblick auf das Folgejahr", row(c, 2027));
  // Januar: Steuer auf die Vorabpauschale des Vorjahres für sich, ohne spätere Verkäufe
  const jan = E.compute([A({ txs: A().txs.concat({ id: "2", date: "2027-01-08", type: "sell", units: 500, fiat: 60000 }) })], {}, new Date("2027-01-10T12:00:00Z")), v = jan.now.advance;
  ok(v.year === 2026 && v.due === "2027-01-04" && eq(v.vp, 2464) && eq(v.tax, (2464 * 0.7 - 1000) * 0.26375) && jan.now.tax > v.tax && jan.next.noBase, "ETF-Steuer: im Januar bleibt die Steuer für das Vorjahr sichtbar", v);
  ok(eq(row(E.compute([A()], {}, T), 2027).advance.tax, row(E.compute([A()], {}, T), 2027).tax), "ETF-Steuer: Ausblick und einzelne Vorabpauschale gleich");
  ok(row(E.compute([A()], { joint: true }, T), 2026).tax === 0 && eq(row(E.compute([A()], { joint: true }, T), 2026).left, 760.3), "ETF-Steuer: gemeinsamer Pauschbetrag auch für das Depot einer Person");
  ok(eq(row(E.compute([A()], { capitalOther: 400 }, T), 2026).base, 639.7), "ETF-Steuer: andere Kapitalerträge verbrauchen den Pauschbetrag");
  ok(eq(row(E.compute([A({ fund: "sonst" })], {}, T), 2026).taxable, 1771) && E.fundOf({ name: "Global Aggregate Bond" }) === "sonst" && E.fundOf({ name: "World" }) === "aktien", "ETF-Steuer: Fondsart");
  const mai = E.position(A({ txs: [{ date: "2025-05-20", type: "buy", units: 1000, fiat: 100000 }] }), T);
  ok(eq(mai.years[2025].vp, 1771 * 8 / 12), "Vorabpauschale: Kauf im Mai zählt 8/12", mai.years[2025]);
  const s = E.sale([A()], {}, T, null, { a: { units: 500 } });
  ok(eq(s.gain, 10000 - 885.5) && eq(s.taxable, (10000 - 885.5) * 0.7) && eq(s.taxNow, 0.26375 * (10000 - 885.5) * 0.7) && s.taxNext < 0, "ETF-Verkauf: angesetzte Vorabpauschale mindert den Gewinn, keine neue für verkaufte Stücke", s.gain);
  const auto = E.position(A({ hist: Object.assign({}, hist, { d: { "2025-02-10": 1, "2026-02-10": 5 } }) }), T);
  ok(eq(auto.years[2025].dist, 1000) && eq(auto.years[2025].vp, 771) && auto.years[2026].vp === 0 && eq(auto.years[2026].dist, 5000), "Ausschüttung: zählt selbst und mindert die Vorabpauschale", auto.years);
  const hand = E.position(A({ hist: auto.it.hist, dists: [{ date: "2025-02-20", fiat: 500 }] }), T);
  ok(eq(hand.years[2025].dist, 500) && eq(hand.years[2025].vp, 1271) && eq(hand.years[2026].dist, 5000), "Ausschüttung: Eintrag von Hand ersetzt die automatische des Jahres", hand.years);
  const late = E.position(A({ hist: auto.it.hist, txs: [{ date: "2025-02-10", type: "buy", units: 10, fiat: 1000 }] }), T);
  ok(late.years[2025].dist === 0, "Ausschüttung: Kauf am Ex-Tag bekommt nichts");
  const loss = E.compute([A({ txs: A().txs.concat({ date: "2025-06-02", type: "sell", units: 500, fiat: 45000 }) })], {}, T);
  ok(eq(row(loss, 2025).carryOut, 3500) && row(loss, 2026).lossUsed > 0 && row(loss, 2026).used === 0, "ETF-Steuer: Verlust geht ins Folgejahr, vor dem Pauschbetrag", loss.rows);
  const base = A({ txs: [], units: 1000, date: "2026-10-01" }), b = E.position(base, T);
  ok(eq(b.years[2026].vp, 2464) && b.years[2026].est && b.noCost === 1000 && eq(E.sale([base], {}, T, null, { a: { units: 100 } }).noCost, 100), "ETF-Steuer: Bestand ohne Buchung ist Schätzung, Gewinn unbekannt", b);
  const known = E.position(Object.assign({}, base, { baseDate: "2026-07-01", basePrice: 90 }), T);
  ok(eq(known.years[2026].vp, 1232) && !known.years[2026].est && known.cost === 90000, "ETF-Steuer: Kaufdatum und Kaufpreis für den Bestand ohne Buchung", known);
  const today = Object.assign({}, base, { date: "2026-12-22", basePrice: 100 });
  ok(eq(E.sale([today], {}, T, null, { a: { units: 1000 } }).gain, 20000), "ETF-Verkauf: am Stand-Tag kein doppelter Bestand");
  ok(!E.position({ id: "x", type: "etf", value: 5000 }, T).ok && E.position(A({ hist: null }), T).years[2026].noPrice, "ETF-Steuer: ohne Stück oder Kurse keine Rechnung");
  ok(E.compute([A({ hist: Object.assign({}, hist, { ref: "EUNL.DE" }) })], {}, T).next.est, "ETF-Steuer: Ersatzkurse machen die Rechnung zur Schätzung");
  const early = to => E.position(A({ hist: Object.assign({}, hist, { early: { ref: "WLD.PA", to } }) }), T).years[2026].est;
  ok(early("2026-04-21") && !early("2025-04-21"), "ETF-Steuer: Ersatzkurse nur vor dem ersten eigenen Kurs geschätzt");
  // Echte Kurse ersetzen geschätzte Sparplan-Käufe, eigene Buchungen bleiben
  const j = { type: "etf", hist: { month: "2026-12", ref: "EUNL.DE", p: {} }, txs: [{ date: "2026-02-02", type: "buy", units: 9, fiat: 100, est: true, plan: "p" }, { date: "2026-02-02", type: "buy", units: 7, fiat: 100, est: true }, { date: "2026-02-02", type: "buy", units: 8, fiat: 100, plan: "p" }] };
  const lh = { type: "etf", hist: { month: "2026-12", p: {}, y: {} } }, ok26 = { cur: "EUR", prices: { "2026-01-02": 10, "2026-12-21": 15 } };
  ok(!V.histFresh(lh, T) && !V.histFresh((V.applyHist(lh, { prices: {} }, T), lh), T), "Kurse: leere Antwort gilt nicht als geholt");
  V.applyHist(lh, ok26, T); V.applyHist(lh, { prices: {} }, T); ok(lh.hist.y[2026].a === 10 && V.histFresh(lh, T), "Kurse: leere Antwort löscht vorhandene Kurse nicht", lh.hist);
  ok(!V.histFresh(j, T), "Kurse: alter Stand ohne Jahreskurse wird neu geholt");
  const r = V.applyHist(j, { cur: "EUR", ref: null, prices: { "2026-01-02": 10, "2026-02-02": 12.5, "2026-12-21": 15 }, dividends: { "2026-02-10": 0.2 } }, T);
  ok(r.changed === 1 && j.txs.map(x => x.units).join() === "8,7,8" && !j.txs[0].est && j.txs[1].est && j.hist.y[2026].a === 10 && j.hist.y[2026].z === 15 && j.hist.p["2026-02"] === 12.5 && V.histFresh(j, T), "Kurse: geschätzte Sparplan-Käufe nachgerechnet", j);
}

// ---------------------------------------------------------------- Pauschbetrag ausnutzen: verkaufen und neu kaufen
{
  const E = BN.etfTax, T = new Date("2026-12-22T12:00:00Z"), hist = { p: {}, y: { 2025: { d: "2025-01-02", a: 100, z: 110 }, 2026: { d: "2026-01-02", a: 110, z: 118 } }, d: {} };
  const A = x => Object.assign({ id: "a", type: "etf", name: "World", lastPrice: 120, lastCur: "EUR", hist, txs: [{ id: "1", date: "2025-01-02", type: "buy", units: 1000, fiat: 100000 }] }, x);
  const R = { joint: true }, tax = (items, id, units) => E.sale(items, R, T, null, { [id]: { units } }).taxNow;
  const c = E.compute([A()], R, T), f = E.refill(c, false), t = f.list[0];
  near(f.left, 760.3, 1e-9, "Pauschbetrag: Rest nach der Vorabpauschale");
  ok(t.units === Math.floor(760.3 / 0.7 / (20 - 1.771)) && t.units === 59 && !t.all, "Pauschbetrag: Stückzahl mit Teilfreistellung und angerechneter Vorabpauschale", t);
  ok(tax([A()], "a", t.units) === 0 && tax([A()], "a", t.units + 1) > 0, "Pauschbetrag: ein Stück mehr kostet Steuer");
  near(t.saves, t.gain * 0.7 * 0.26375, 1e-9, "Pauschbetrag: gesparte Steuer");
  const n = E.refill(c, true); near(n.left, 2000 - 2464 * 0.7, 1e-9, "Pauschbetrag im nächsten Jahr: nach der Vorabpauschale");
  ok(n.year === 2027 && n.list[0].units === Math.floor(275.2 / 0.7 / (20 - 1.771 - 2.464)), "Pauschbetrag im nächsten Jahr: Vorabpauschale 2026 schon angerechnet", n.list[0]);
  // Teure Stücke zuerst: Der Verlust darin macht Platz für mehr Gewinn
  const two = A({ txs: [{ id: "1", date: "2026-02-02", type: "buy", units: 10, fiat: 1500 }, { id: "2", date: "2026-03-02", type: "buy", units: 1000, fiat: 100000 }] }), l2 = E.refill(E.compute([two], R, T), false).list[0];
  ok(l2.units === 10 + Math.floor((2000 / 0.7 + 300) / 20) && tax([two], "a", l2.units) === 0 && tax([two], "a", l2.units + 1) > 0, "Pauschbetrag: älteste Stücke zuerst, auch mit Verlust", l2);
  // Verlust aus einem Vorjahr wird zuerst verrechnet, spart aber keinen Pauschbetrag
  const old = A({ txs: A().txs.concat({ id: "3", date: "2025-06-02", type: "sell", units: 500, fiat: 45000 }) }), lo = E.refill(E.compute([old], R, T), false), l3 = lo.list[0];
  ok(lo.carry > 2000 && lo.left === 2000 && tax([old], "a", l3.units) === 0 && Math.abs(l3.saves - (l3.taxable - lo.carry) * 0.26375) < 1e-6, "Pauschbetrag: mit Verlustvortrag", lo.carry);
  const small = A({ id: "b", txs: [{ id: "1", date: "2026-02-02", type: "buy", units: 5.5, fiat: 500 }] }), m = E.refill(E.compute([small, A()], R, T), false);
  ok(m.list.length === 2 && m.list[0].p.it.id === "a" && m.list[1].all && m.list[1].units === 5.5, "Pauschbetrag: zuerst der ETF, der ihn ganz füllt", m.list);
  const none = E.refill(E.compute([A({ txs: [], units: 1000, date: "2026-10-01" })], R, T), false); ok(!none.list.length && none.unknown.length === 1, "Pauschbetrag: ohne Kaufpreis keine Zahl");
  ok(!E.refill(E.compute([A({ lastPrice: 90 })], R, T), false).list.length, "Pauschbetrag: ohne Gewinn nichts zu tun");
}

// ---------------------------------------------------------------- Rentenbeginn nach Monat und eigene Steigerung
{
  const R = BN.rente, cy = m.currentYear(), I = { age: 41, partner: true, partnerAge: 45, pension1: 1500, pension2: 1000, pensionAge1: 67, pensionAge2: 67, kv1: 300, kv2: 200, inflation: 0, pensionIndex: true };
  const s = R.start(I, false), J = Object.assign({}, I, { pensionStart1: (s + 1) + "-01", pensionStart2: R.start(I, true) + "-11" });
  ok(R.start(J, false) === s + 1 && R.year(J, s, 2036).p1 === 0 && R.year(J, s + 1, 2036).p1 === 18000 && R.startText(J) === "01/" + (s + 1), "Rentenbeginn: Januar nach dem Jahr des Rentenalters");
  const y2 = R.start(I, true), a = R.year(J, y2, 2036); ok(a.p2 === 2000 && a.kv === 12 * 300 + 10 * 200, "Rentenbeginn im November: zwei Monate Rente, zehn Monate Krankenversicherung", a);
  ok(JSON.stringify(R.year(Object.assign({}, I, { pensionStart1: null, pensionRise: 3 }), s, 2036)) === JSON.stringify(R.year(I, s, 2036)) && JSON.stringify(R.year(Object.assign({}, I, { pensionStart1: "Mist" }), s, 2036)) === JSON.stringify(R.year(I, s, 2036)), "Ohne Monat und mit Inflation rechnet alles wie bisher");
  const K = Object.assign({}, I, { pensionIndex: false, inflation: 3 }); near(R.year(Object.assign({}, K, { pensionRise: 1 }), s, 2036).p1, 18000 * Math.pow(1.01, s - cy), 1e-12, "Renten steigen um einen eigenen Satz"); ok(R.year(K, s, 2036).p1 === 18000, "Ohne Satz bleiben sie gleich");
  const C = Object.assign({}, I, { pensionCut: true, pensionHave1: 700 }); ok(R.pension(Object.assign({}, C, { pensionStart1: (s + 1) + "-01" }), 2036, false) < R.pension(C, 2036, false), "Kürzung: späterer Beginn, kleinerer Anteil der Jahre");
  const F = o => BN.calc.fire.run(Object.assign({ birthYear: 1985, btc: 0.5, calcMode: "exit", saveRate: 500, needMonthly: 3000, pension1: 2500, pensionIndex: false, model: "own", ownReturn: 6 }, o));
  ok(F({}).endValue < F({ pensionRise: 2, exitMode: "fixed", exitYear: F({}).exitYear }).endValue && F({ pensionStart1: "2060-01", exitMode: "fixed", exitYear: 2050 }).rows.find(x => x.year === 2055).pension === 0, "FIRE rechnet mit Steigerung und Beginn");
}

// ---------------------------------------------------------------- Rentenbeginn aus dem Geburtsmonat
{
  const R = BN.rente, cy = m.currentYear(), P = (y, mo, first, o) => Object.assign({ age: cy - y, pensionAge1: 67, pensionAge2: 67, birthMonth: mo && String(mo), birthFirst: !!first }, o), t = (...a) => R.startText(P(...a));
  ok(t(1985, 12) === "01/2053" && t(1981, 10) === "11/2048" && t(1985, 1) === "02/2052" && t(1985, 1, true) === "01/2052" && t(1985, 12, true) === "12/2052", "Rentenbeginn: Monat nach dem Geburtstag, am Ersten Geborene einen früher");
  ok(t(1961, 5) === "12/2027" && t(1961, 5, true) === "11/2027" && t(1960, 1) === "06/2026" && t(1963, 12) === "11/2030" && t(1964, 1) === "02/2031", "Rentenbeginn: Jahrgänge vor 1964 nach § 235 SGB VI");
  ok([1946, 1947, 1958, 1959, 1963, 1964, 1985].map(R.limit).join() === "780,781,792,794,802,804,804", "Regelaltersgrenze je Jahrgang");
  ok(t(1961, 5, false, { pensionAge1: 66 }) === "06/2027" && t(1961, 5, false, { tax: "AT" }) === "06/2028", "Eigenes Alter und andere Länder: volle Jahre");
  ok(t(1985, "") === null && R.begin(P(1985, "")) === 12 * 2052 && R.begin(P(1961, "")) === 12 * 2028, "Ohne Geburtsmonat wie bisher ab Januar");
  ok(t(1985, 6, false, { pensionStart1: "2053-01" }) === "01/2053", "Der Monat laut Bescheid geht vor");
  const I = P(1985, 6, false, { partner: true, partnerAge: cy - 1981, partnerBirthMonth: "10", pension1: 1500, pension2: 1000, kv1: 300, kv2: 200, inflation: 0, pensionIndex: true }), a = R.year(I, 2048, 2036), b = R.year(I, 2052, 2036);
  ok(R.startText(I, true) === "11/2048" && a.p2 === 2000 && b.p1 === 9000 && b.kv === 6 * 300, "Beide Partner getrennt, im ersten Jahr nur die Monate ab dem Beginn", [a, b]);
  const F = o => BN.calc.fire.run(Object.assign({ birthYear: 1985, age: cy - 1985, btc: 0.5, calcMode: "exit", exitMode: "fixed", exitYear: 2050, needMonthly: 3000, pension1: 2500, pensionIndex: false, model: "own", ownReturn: 6 }, o)).rows.find(x => x.year === 2052).pension;
  near(F({ birthMonth: "6" }), F({}) / 2, 1e-9, "FIRE rechnet mit dem Geburtsmonat");
}

// ---------------------------------------------------------------- Haushaltsplan: Bitcoin-Anteil begrenzen, in knappen Jahren sparen
{
  const H = BN.calc.haushalt, cy = m.currentYear(), b = { birthYear: cy - 41, retireAge: 51, planAge: 90, btc: 2, btcSave: 0, etf: 100000, etfSave: 1000, etfReturn: 5, need: 3000, rent: 0, pension1: 1500, model: "median", taxEtf: 0, partner: false }, X = cy + 10;
  const r = o => H.run(Object.assign({}, b, o)), share = x => x.btcValue / x.wealth, strip = x => JSON.stringify([x.rows, x.totals]);
  ok(strip(r({})) === strip(r({ btcMax: 10, btcFrom: cy + 2, cutPct: 0 })) && r({}).totals.shift === 0, "Ohne Auswahl ändert sich nichts");
  const a = r({ btcShift: "retire", btcMax: 50 }), at = (q, y) => q.rows.find(x => x.year === y);
  ok(a.rows.filter(x => x.year < X).every(x => !x.shift) && at(a, X).shift > 0, "Ab dem Ruhestand: vorher bleibt alles in Bitcoin");
  { const x = at(a, X); near(at(r({}), X).wealthBefore, x.wealthBefore, 1e-12, "Umschichten: Vermögen vorher gleich"); near(x.btc * x.price, x.wealthBefore / 2, 1e-9, "Umschichten: genau auf den Höchstanteil"); }
  ok(a.rows.every(x => !x.retired || (x.btc + x.btcSold) * x.price <= x.wealthBefore * 0.5 + 1), "Danach nie über dem Höchstanteil");
  const st = r({ etf: 0, etfSave: 0, btcShift: "step", btcMax: 40, btcFrom: cy + 1 }); [1, 5, 10].forEach(i => { const x = at(st, cy + i); near((x.btc + x.btcSold) * x.price, x.wealthBefore * (1 - 0.6 * i / 10), 1e-9, "Schrittweise: Anteil im Jahr " + i); });
  ok(at(r({ etf: 0, etfSave: 0, btcShift: "step", btcMax: 40, btcFrom: cy + 6 }), cy + 5).shift === 0 && at(r({ etf: 0, etfSave: 0, btcShift: "step", btcMax: 40, btcFrom: cy + 6 }), cy + 6).shift > 0, "Schrittweise: späterer Beginn");
  // Steuer: auf den Gewinnanteil, Anteil nach der Steuer genau am Ziel
  const t = at(r({ btcShift: "retire", btcMax: 50, taxBtc: 25, btcBasis: 50000 }), X), g = 1 - 50000 / (2 * t.price);
  near(t.shiftTax, t.shift * g * 0.25, 1e-9, "Umschichten: Steuer auf den Gewinn"); near((2 - t.btcShift) * t.price, (t.wealthBefore - t.shiftTax) / 2, 1e-9, "Umschichten: Anteil nach Steuer");
  const n = at(r({ btc: 0, btcSave: 2000, btcShift: "retire", btcMax: 0, hold: false }), X); ok(n.shiftTax > 0 && n.btc < 1e-9 && Math.abs(n.shift - n.btcShift * n.price) < 1e-3, "Umschichten: Käufe ohne Haltefrist kosten Steuer", n);
  ok(r({ btc: 0, btcShift: "step", btcMax: 50 }).totals.shift === 0, "Ohne Bitcoin nichts umzuschichten");
  // Knappe Jahre
  const arm = { btc: 0, etf: 400000, etfSave: 0, etfReturn: 5 }, c0 = r(arm), c = r(Object.assign({ cutPct: 20 }, arm)), k = c.rows.find(x => x.cut > 0);
  ok(c.totals.cutYears > 0 && c.reachYear >= c0.reachYear && c.totals.gap < c0.totals.gap, "Sparen in knappen Jahren: Geld reicht länger", [c0.reachYear, c.reachYear]);
  near(k.need, 12 * 3000 * k.defl * 0.8, 1e-9, "Sparen: 20 % weniger Bedarf"); near(k.cut, 12 * 3000 * k.defl * 0.2, 1e-9, "Sparen: Betrag");
  ok(r(Object.assign({}, arm, { etf: 5e6, cutPct: 20 })).totals.cutYears === 0 && c.rows.every(x => x.retired || !x.cut), "Sparen: nicht bei genug Vermögen und nicht vor dem Ruhestand");
  const kv = r(Object.assign({}, arm, { cutPct: 20, kv1: 300 })), q = kv.rows.find(x => x.cut > 0 && x.kv > 0); near(q.need - q.kv, 12 * 3000 * q.defl * 0.8, 1e-9, "Sparen: Krankenversicherung bleibt");
  // Vergleich der Höchstanteile
  const U = BN.umschichten, V = U.variants(Object.assign({}, H.DEFAULTS, b, { btcShift: "step", btcMax: 60 }));
  ok(V.length === 12 && V[11].mode === "need" && V[0].mode === "off" && V.filter(v => v.max === 60).length === 2 && U.variants(b).length === 10, "Vergleich: eigener Höchstanteil kommt dazu", V.map(v => v.max));
  V.slice(0, 5).forEach(v => { v.res = U.rate(v.I, 300); }); ok(V.slice(0, 5).every(v => v.res.rate >= 0 && v.res.rate <= 1 && v.res.byTrend.length === 3), "Vergleich: Quoten");
  const L = [0.27, 0.36, 0.37, 0.30].map((x, i) => ({ max: [100, 70, 50, 30][i], mode: i ? "retire" : "off", res: { rate: x, byTrend: [0, 0.1, 0.8] } }));
  ok(U.best(L).max === 70 && U.verdict(b, L).includes("70"), "Vergleich: fast gleich gut heißt höherer Anteil"); L[0].res.rate = 0.36; ok(U.best(L).mode === "off" && U.verdict(b, L).includes("bringt hier nichts"), "Vergleich: ohne spürbaren Vorteil keine Grenze");
}

// ---------------------------------------------------------------- Haushaltsplan: Umschichten in Tagesgeld oder Anleihen
{
  const H = BN.calc.haushalt, cy = m.currentYear(), X = cy + 10, b = { birthYear: cy - 41, retireAge: 51, planAge: 90, btc: 2, btcSave: 0, etf: 100000, etfSave: 1000, etfReturn: 6, need: 3000, rent: 0, pension1: 1500, model: "median", taxEtf: 18.4625, etfTf: true, partner: false, btcMax: 50 };
  const r = (o, e) => H.run(Object.assign({}, b, o), null, e), at = (q, y) => q.rows.find(x => x.year === y), strip = x => JSON.stringify(x.rows);
  ok(strip(r({ btcShift: "off", shiftTo: "cash" })) === strip(r({ btcShift: "off" })), "Ruhiges Ziel: ohne Umschichten keine Wirkung");
  ok(strip(r({ btcShift: "retire", shiftTo: "etf", calmReturn: 9 })) === strip(r({ btcShift: "retire" })), "Ziel ETFs: rechnet wie bisher");
  near(H.calmTax(b), 0.26375, 1e-9, "Zinsen: Steuer ohne Teilfreistellung"); ok(H.calmRate({ shiftTo: "cash" }) === 2 && H.calmRate({ shiftTo: "bond", calmReturn: 0 }) === 0, "Zinsen: Vorgabe und eigener Wert");
  const c = r({ btcShift: "retire", shiftTo: "cash" }), x = at(c, X), i = 1 + 0.02 * (1 - 0.26375);
  near(x.calmValue, (x.shift * Math.sqrt(i) - x.fromCalm) * Math.sqrt(i), 1e-9, "Tagesgeld: Zinsen nach Steuer, Entnahme zur Jahresmitte"); near(x.fromCalm, x.fromEtf, 1e-9, "Tagesgeld: zahlt vor dem ETF-Depot");
  near((2 - x.btcShift) * x.price, x.wealthBefore / 2, 1e-9, "Tagesgeld: Höchstanteil genau getroffen");
  const g = r({ btcShift: "retire", shiftTo: "cash", calmReturn: 0, inflation: 0, etfReturn: 0 }), z = at(g, X), e0 = at(g, X - 1); near(z.wealth, e0.wealth + (z.price - e0.price) * 2 - z.fromCalm - z.fromBtc, 0.5, "Tagesgeld: es geht nichts verloren");
  const f = { bond: {} }; for (let y = cy; y < cy + 60; y++) f.bond[y] = 0.95; ok(at(r({ btcShift: "retire", shiftTo: "bond" }, f), X).calmValue < at(r({ btcShift: "retire", shiftTo: "bond" }), X).calmValue && strip(r({ btcShift: "retire", shiftTo: "cash" }, f)) === strip(c), "Nur Anleihen schwanken");
  ok(c.rows.every(y => Math.abs(y.wealth - y.btcValue - y.etfValue) < 1e-6 && y.calmValue <= y.etfValue + 1e-6), "Tagesgeld zählt zum Vermögen");
  const L = r({ btcShift: "retire", shiftTo: "cash", loans: [{ id: "k", name: "K", start: cy + "-01", balance: 80000, rate: 3, payment: 500, date: cy + "-12" }], loanMode: "payoff" }), y = at(L, X); ok(y.loan > 0, "Ablösung vorhanden");
  near(y.calmValue, ((y.shift - y.loan) * Math.sqrt(i) - (y.fromCalm - y.loan)) * Math.sqrt(i), 1e-9, "Tagesgeld: Ablösung am 1.1. ohne Zinsen des Jahres");
  const P = BN.sim.strict(40), l = []; for (let p = 0; p < 2000; p++) l.push(Math.log(BN.sim.pathEtf(P, p).bond[cy + 5])); const mu = l.reduce((a, q) => a + q, 0) / 2000; ok(Math.abs(mu) < 0.005 && Math.abs(Math.sqrt(l.reduce((a, q) => a + (q - mu) * (q - mu), 0) / 2000) - 0.06) < 0.004, "Anleihen: 6 % Schwankung", mu);
  const U = BN.umschichten, V = U.variants(Object.assign({}, H.DEFAULTS, b, { btcShift: "step", shiftTo: "cash", calmReturn: 1 })), O = U.others(V[1]); ok(U.others(V[0]).length === 0 && O.map(q => q.to).join() === "etf,bond" && O[1].I.calmReturn === null && V[1].I.shiftTo === "cash", "Vergleich: die beiden anderen Ziele");
  O.forEach((q, k) => { q.res = { rate: 0.3 + k / 10 }; }); ok(/Tagesgeld\. Mit ETFs wären es 30.%, mit Anleihen 40.%\./.test(U.aims(V[1], O)), "Vergleich: Satz zu den Zielen", U.aims(V[1], O));
}

// ---------------------------------------------------------------- Haushaltsplan: Umschichten nach Bedarf
{
  const H = BN.calc.haushalt, cy = m.currentYear(), X = cy + 10, b = { birthYear: cy - 41, retireAge: 51, planAge: 90, btc: 4, btcSave: 0, etf: 100000, etfSave: 0, etfReturn: 6, need: 3000, rent: 0, pension1: 0, inflation: 2, model: "own", ownReturn: 5, taxEtf: 0, partner: false, btcShift: "need" };
  const r = o => H.run(Object.assign({}, b, o)), at = (q, y) => q.rows.find(x => x.year === y), out = x => 1 - (x.btc + x.btcSold) * x.price / x.wealthBefore, S = H.secureShare;
  near(S(100, 100), 0.8, 1e-12, "Nach Bedarf: Vermögen genau ausreichend"); near(S(50, 100), 0.4, 1e-12, "Nach Bedarf: halb gedeckt, halb so viel"); near(S(400, 100), 0.2, 1e-12, "Nach Bedarf: Überschuss bleibt in Bitcoin"); ok(S(100, 0) === 0 && S(0, 100) === 0, "Nach Bedarf: nichts nötig, nichts umschichten");
  // Nötiger Betrag im ersten Ruhestandsjahr: 40 Jahre lang 36.000 € in heutiger Kaufkraft, mit 1 % real abgezinst
  const need = y => { let s = 0; for (let k = Math.max(y, X); k <= cy + 49; k++) s += 36000 / Math.pow(1.01, k - y); return s; };
  for (const btc of [1.5, 4, 12]) for (const y of [cy + 1, X]) { const x = at(r({ btc, etf: 0 }), y), R = need(y) * Math.pow(1.02, y - cy); if (x.shift > 0) near(out(x), S(x.wealthBefore, R), 1e-9, "Nach Bedarf: Anteil bei " + btc + " BTC im Jahr " + y); near(x.secured, out(x) * x.wealthBefore / R, 1e-9, "Nach Bedarf: abgesicherter Teil"); }
  ok(at(r({ etf: 0 }), cy + 1).shift > 0, "Nach Bedarf: beginnt im nächsten Jahr");
  ok(r({ pension1: 9000, pensionAge1: 41 }).totals.shift === 0 && at(r({ pension1: 9000, pensionAge1: 41 }), X).secured === null, "Nach Bedarf: Rente deckt alles, Bitcoin bleibt");
  const first = o => at(r(Object.assign({ etf: 0 }, o)), cy + 1).secured, share = o => { const x = at(r(Object.assign({ etf: 0, btc: 1.5 }, o)), cy + 1); return out(x); };
  ok(share({ etfSave: 1500 }) > share({}) && share({ events: [{ type: "ausgabe", year: cy + 3, amount: 100000 }] }) < share({}) && share({ events: [{ type: "einnahme", year: cy + 3, amount: 100000 }] }) > share({}), "Nach Bedarf: Sparraten, Ausgaben und Einnahmen zählen mit", [share({}), first({})]);
  ok(share({ etfSave: 1500, events: [{ type: "pause", year: cy + 1, to: cy + 9 }] }) - share({}) < 1e-9, "Nach Bedarf: Sparpause zählt mit");
  const sale = { sellHome: true, homeValue: 400000, sellWhen: "year", homeRent: 0 }; ok(share(Object.assign({ sellYear: cy + 5 }, sale)) > share({}), "Nach Bedarf: Hausverkauf zählt mit");
  ok(JSON.stringify(r({ btcShift: "step" }).rows) === JSON.stringify(H.run(Object.assign({}, b, { btcShift: "step" })).rows) && at(r({ btcShift: "step" }), X).secured === undefined, "Fester Anteil: ohne Angabe zur Absicherung");
  const c = r({ etf: 0, shiftTo: "cash" }); ok(c.rows.some(x => x.calmValue > 0) && c.rows.every(x => x.wealth > -1e-6), "Nach Bedarf: auch in Tagesgeld");
  const U = BN.umschichten, L = [["off", 100, 0.3], ["retire", 50, 0.4], ["need", "need", 0.45]].map(([mode, max, rate]) => ({ mode, max, I: b, res: { rate, byTrend: [0, 0.2, 0.9] } }));
  ok(U.best(L).mode === "need" && U.verdict(b, L).startsWith("Am besten trägt das Umschichten nach Bedarf"), "Vergleich: nach Bedarf"); L[2].res.rate = 0.41; ok(U.best(L).max === 50, "Vergleich: nach Bedarf nur mit spürbarem Vorsprung");
}

// ---------------------------------------------------------------- Haushaltsplan: Nebenverdienst und Tabelle „Wann reicht es wie sicher?“
{
  const H = BN.calc.haushalt, cy = m.currentYear(), b = { birthYear: cy - 41, retireAge: 51, planAge: 90, btc: 0.5, btcSave: 0, etf: 300000, etfSave: 1000, etfReturn: 5, need: 3000, rent: 0, pension1: 1500, model: "median", taxEtf: 0, partner: false }, X = cy + 10;
  const r = o => H.run(Object.assign({}, b, o)), a = r({ sideJob: 1000, sideYears: 5 }), n = r({}), at = (q, y) => q.rows.find(x => x.year === y);
  ok(a.rows.filter(x => x.side > 0).map(x => x.year).join() === [0, 1, 2, 3, 4].map(i => X + i).join(), "Nebenverdienst: genau die ersten fünf Jahre");
  near(at(a, X).side, 12000 * at(a, X).defl, 1e-9, "Nebenverdienst: in heutiger Kaufkraft"); near(at(n, X).fromEtf - at(a, X).fromEtf, at(a, X).side, 1e-9, "Nebenverdienst: weniger aus dem Vermögen");
  ok(a.totals.wealthEnd > n.totals.wealthEnd && JSON.stringify(n.rows) === JSON.stringify(r({ sideJob: 1000, sideYears: 0 }).rows) && at(a, X).need === at(n, X).need, "Nebenverdienst: Bedarf bleibt, ohne Jahre keine Wirkung");
  ok(at(r({ sideJob: 5000 }), X).surplus > 0 && at(r({ sideJob: 1000, retireAge: 55 }), X + 4).side > 0, "Nebenverdienst: Überschuss ins Depot, wandert mit dem Ruhestand");
  const k = { btc: 0, etf: 400000, etfSave: 0, cutPct: 20 }; ok(r(Object.assign({ sideJob: 1500, sideYears: 10 }, k)).totals.cutYears < r(k).totals.cutYears, "Nebenverdienst: weniger knappe Jahre");
  const S = BN.sicherheit, J = Object.assign({}, H.DEFAULTS, b, { age: 41, events: [{ type: "bedarf", year: X + 5, amount: 2000 }] }), V = S.variants(J);
  ok(V.length === 15 && V[0].age === 49 && V[0].year === X - 2 && V[0].need === 2400 && V[0].I.events[0].amount === 1600 && V.find(v => v.plan && v.f === 1).I.need === 3000 && J.events[0].amount === 2000, "Tabelle: Alter und Bedarf, auch bei späterem Bedarf", V[0]);
  ok(S.variants(Object.assign({}, J, { retireAge: 42 })).every(v => v.age > 41) && S.variants(Object.assign({}, J, { retireAge: 88 })).every(v => v.age < 90), "Tabelle: kein Alter vor heute oder nach Planende");
  V.forEach(v => { v.res = BN.umschichten.rate(v.I, 200); }); const q = (g, f) => V.find(v => v.age === g && v.f === f).res.rate;
  ok(q(57, 1) >= q(49, 1) && q(51, 0.8) >= q(51, 1), "Tabelle: später und sparsamer ist sicherer", V.map(v => v.res.rate));
  const fmt0 = BN.fmt; BN.fmt = Object.assign({}, fmt0, { money: String });
  V.forEach(v => { v.res = { rate: v.age >= 55 && v.f === 1 ? 0.81 : 0.45 }; }); ok(S.verdict(J, V).includes("in 45\u00a0% der Verläufe") && S.verdict(J, V).includes("ab 55 beim vollen Bedarf"), "Tabelle: Satz nennt das erste Alter ab 80 %", S.verdict(J, V));
  V.forEach(v => { v.res = { rate: 0.4 }; }); ok(S.verdict(J, V).includes("erreicht keine Kombination"), "Tabelle: 80 % nicht erreichbar"); BN.fmt = fmt0;
}

// ---------------------------------------------------------------- Haushaltsplan: dynamische Entnahme
{
  const H = BN.calc.haushalt, D = BN.dynamik, cy = m.currentYear(), X = cy + 1, b = { birthYear: cy - 60, age: 60, retireAge: 61, planAge: 90, btc: 0, btcSave: 0, etf: 900000, etfSave: 0, etfReturn: 5, need: 5000, rent: 0, pension1: 1500, kv1: 200, taxEtf: 0, partner: false };
  const r = o => H.run(Object.assign({}, b, o)), dy = o => r(Object.assign({ spendMode: "dyn", dynMin: 4000 }, o)), ret = q => q.rows.filter(x => x.retired), eq = (a, c) => JSON.stringify([a.rows, a.totals]) === JSON.stringify([c.rows, c.totals]);
  ok(eq(r({}), r({ dynMin: 1000, dynMore: 50, dynSwing: 30, dynUse: 0 })), "Fest: Angaben zur dynamischen Entnahme ändern nichts");
  const a = dy({}), f = ret(a).map(x => x.living);
  ok(f.every(x => x >= 4000 - 1e-6 && x <= 5000 + 1e-6) && Math.min(...f) < 4999, "Dynamisch: zwischen Mindestbetrag und normalem Betrag", f);
  ok(a.reachYear > r({}).reachYear && a.reachYear <= r({ need: 4000 }).reachYear, "Dynamisch: reicht länger als fest, nie länger als durchgehend das Minimum", [r({}).reachYear, a.reachYear, r({ need: 4000 }).reachYear]);
  ok(f.every((x, i) => { const p = i ? f[i - 1] : 5000; return x >= p * 0.9 - 1e-6 && x <= p * 1.1 + 1e-6; }), "Dynamisch: höchstens 10 % Änderung im Jahr, das erste Jahr gegenüber dem Bedarf");
  ok(Math.abs(ret(dy({ etf: 100000, dynMin: 3000, dynSwing: 5 }))[0].living - 4750) < 1e-6, "Dynamisch: eigene Schwankung begrenzt das erste Jahr");
  ok(ret(dy({ etf: 100000 })).slice(5).every(x => Math.abs(x.living - 4000) < 1e-6) && dy({ etf: 100000 }).firstGap != null, "Dynamisch: auch ohne Geld nie unter dem Mindestbetrag, die Lücke bleibt sichtbar");
  const rich = dy({ etf: 6e6, dynMore: 20 }); ok(Math.abs(Math.max(...ret(rich).map(x => x.living)) - 6000) < 1e-6 && ret(dy({ etf: 6e6 })).every(x => x.living === 5000) && dy({ etf: 6e6 }).totals.cutYears === 0, "Dynamisch: nach oben nur mit Aufschlag, höchstens bis dahin");
  // Von Hand: ohne Renten und mit genau 1 % Rendite über der Inflation trägt das Vermögen einen gleichbleibenden Betrag
  { const o = { pension1: 0, kv1: 0, inflation: 0, etfReturn: 1, dynSwing: 100, dynMin: 0, etf: 700000 }, q = dy(o), W = ret(q)[0].wealthBefore, n = q.endYear - X + 1; let an = 0; for (let i = 0; i < n; i++) an += Math.pow(1.01, -i); near(ret(q)[0].living, W / an / 12, 1e-9, "Dynamisch: Betrag wie eine Annuität"); ok(q.ok && q.totals.wealthEnd < 0.05 * W, "Dynamisch: Vermögen am Ende fast verbraucht", q.totals.wealthEnd);
    const k = dy(Object.assign({}, o, { dynUse: 0 })); near(ret(k)[0].living, W * (1 - 1 / 1.01) / 12, 1e-9, "Ohne Kapitalverzehr: nur der reale Ertrag"); near(k.totals.wealthEnd, W, 0.03, "Ohne Kapitalverzehr: Vermögen bleibt erhalten"); }
  // Die Rente ab 67 bezahlt nicht die Jahre davor
  { const q = ret(dy({ etf: 250000, pension1: 6000, dynMin: 1000, dynSwing: 100, kv1: 0 })); ok(q[0].living < 4500 && q.find(x => x.age === 68).living === 5000, "Dynamisch: spätere Rente zählt erst, wenn sie kommt", q.map(x => Math.round(x.living))); }
  const kv = ret(a).find(x => x.kv > 0 && x.cut > 0); near(kv.need - kv.kv, 12 * kv.living * kv.defl, 1e-9, "Dynamisch: Krankenversicherung bleibt"); near(kv.cut, 12 * (5000 - kv.living) * kv.defl, 1e-9, "Dynamisch: gesparter Betrag");
  ok(eq(dy({ cutPct: 20 }), a), "Dynamisch: Sparen in knappen Jahren zählt nicht doppelt");
  const ev = ret(dy({ events: [{ type: "bedarf", year: X + 10, amount: 2500 }] })); ok(ev.slice(10).every(x => x.living >= 2000 - 1e-6 && x.living <= 2500 + 1e-6), "Dynamisch: anderer Bedarf ab einem Jahr, Mindestbetrag im selben Verhältnis");
  ok(H.dynRange({ need: 5000, dynMin: 7000 })[0] === 1 && H.dynRange({ need: 5000, dynMin: null })[0] === 0.8 && !H.isDyn({ spendMode: "dyn", need: 0 }), "Dynamisch: Grenzen");
  // Vergleich
  const I = Object.assign({}, H.DEFAULTS, b, { btc: 0.5, dynMin: 4000 }), V = D.variants(I), J = D.job(V, 300); while (J.step(1000));
  const g = id => V.find(v => v.id === id).res; ok(V.map(v => v.id).join() === "fix,dyn,min" && D.variants(Object.assign({}, I, { cutPct: 20 })).map(v => v.id).join() === "fix,cut,dyn,min" && D.variants(Object.assign({}, I, { dynMin: 5000 })).length === 2, "Vergleich: Spalten");
  ok(g("fix").rate <= g("dyn").rate && g("dyn").rate <= g("min").rate && g("min").less === g("min").years && Math.abs(g("min").mid - 4000) < 1e-6, "Vergleich: dynamisch liegt zwischen fest und Minimum", V.map(v => v.res));
  near(g("fix").rate, BN.umschichten.rate(V[0].I, 300).rate, 1e-12, "Vergleich: Quote wie in den anderen Karten");
  { const K = Object.assign({}, I, { spendMode: "dyn", dynMore: 20, retireAge: 64 }), S = BN.planhalt.shaky(K, 60); while (S.step(500)); const P = BN.sim.strict(H.run(K).endYear - cy), q = x => { let n = 0; for (let p = 0; p < 60; p++) if (H.run(K, BN.sim.steadyOverride(P, p, x), BN.sim.pathEtf(P, p)).ok) n++; return n / 60; };
    ok(S.res.rate > -50 && q(S.res.rate) >= 0.8 && q(Math.round((S.res.rate - 0.1) * 10) / 10) < 0.8, "Dynamisch: nötige Rendite mit Schwankungen zählt alle Verläufe", S.res); }
  const l = D.living(r({ etf: 0, kv1: 0 }), 1); ok(l.years === l.less && l.avg > 0 && l.avg < 1500, "Vergleich: ohne Vermögen bleibt nur die Rente", l);
}

// ---------------------------------------------------------------- Sparen und Ausgeben übers Jahr verteilt: Haushaltsplan, FIRE und Monatsrechnung
{
  const cy = m.currentYear(), X = cy + 10, b = { birthYear: cy - 41, partner: false, btc: 0, etf: 900000, etfSave: 1000, etfReturn: 6, taxEtf: 0, rent: 0, pension1: 0, kv1: 0, inflation: 2, model: "own", ownReturn: 4 };
  const run = (o, p) => ({ h: BN.calc.haushalt.run(Object.assign({}, b, { btcSave: 0, other: 0, retireAge: 51, need: 4000, planAge: 80 }, o), null, p), f: BN.calc.fire.run(Object.assign({}, b, { calcMode: "exit", exitMode: "fixed", exitYear: X, saveRate: 0, saveIncrease: 0, needMonthly: 4000, endAge: 80 }, o), null, p) });
  const at = (r, y) => r.rows.find(x => x.year === y), same = (r, msg) => ok(r.h.rows.every(x => Math.abs(x.etfValue - at(r.f, x.year).etfValue) < 1e-6 * Math.max(1, x.etfValue)), msg, [at(r.h, X), at(r.f, X)]);
  const r = run({}); same(r, "ETF-Depot in beiden Rechnern gleich"); same(run({ taxEtf: 18.4625 }), "auch mit Steuer"); same(run({}, { [X]: 0.7, [X + 1]: 1.2 }), "auch mit schwankender Rendite");
  let e = 900000 * Math.pow(1.06, BN.calc.haushalt.restMonths() / 12), g = Math.pow(1.06, 1 / 12); for (let k = 0; k < BN.calc.haushalt.restMonths(); k++) e += 1000 * Math.pow(g, k + 0.5);
  for (let y = cy + 1; y <= X + 9; y++) for (let k = 0; k < 12; k++) e = e * g + (y < X ? 1000 : -4000 * Math.pow(1.02, y - cy)) * Math.sqrt(g);
  near(at(r.h, X + 9).etfValue, e, 2e-3, "Jahresmitte trifft die Rechnung Monat für Monat");
  near(at(BN.calc.haushalt.run(Object.assign({}, b, { etf: 0, etfSave: 0, other: 500000, otherReturn: 2, retireAge: 51, need: 3000, planAge: 80 })), X).othValue, (500000 * Math.pow(1.02, (BN.calc.haushalt.restMonths() / 12) + 9.5) - 36000 * Math.pow(1.02, 10)) * Math.sqrt(1.02), 1e-9, "Weitere Anlagen: Entnahme zur Jahresmitte");
}

// ---------------------------------------------------------------- Zusammenveranlagung: Freigrenze je Person
{
  const L = BN.ledger, D = (wallet, gain, y = 2025) => ({ date: y + "-06-01", acquired: y + "-01-05", wallet, btc: 1, cost: 0, proceeds: gain, gain });
  const J = (owners, x) => Object.assign({ country: "DE", rate: 25, joint: true, owners }, x);
  const T = (ds, R, y = 2025) => L.taxYear({ disposals: ds, incomes: [] }, y, R);
  ok(T([D("w", 1900)], J({})).tax === 475, "Gemeinsam: Coins einer Person, nur eine Freigrenze");
  ok(T([D("w", 1900)], J({ w: "ab" })).tax === 0 && T([D("w", 1900)], J({ w: "ab" })).freigrenzeApplied, "Gemeinsam: je zur Hälfte, 1.900 € frei");
  ok(T([D("w", 2000)], J({ w: "ab" })).tax === 500, "Gemeinsam: ab 2.000 € zählt alles");
  ok(T([D("w", 900), D("p", 1500)], J({ p: "b" })).tax === 375, "Gemeinsam: eine Person frei, die andere voll");
  ok(T([D("w", 1190, 2023)], J({ w: "ab" }), 2023).tax === 0 && T([D("w", 1200, 2023)], J({ w: "ab" }), 2023).tax === 300, "Gemeinsam: bis 2023 zweimal 600 €");
  ok(T([D("w", 1900)], J({ w: "ab" }, { joint: false })).tax === 475 && T([D("w", 1900)], J({ w: "ab" }, { country: "XX", rate: 25 })).tax === 475, "Gemeinsam: abgewählt oder anderes Land ohne Wirkung");
  ok(T([D("w", -400), D("p", 1500)], J({ p: "b" })).taxBase === 1100, "Gemeinsam: Verlust im selben Jahr mindert den Gewinn der anderen Person");
  const f = T([D("w", -400), D("p", 900)], J({ p: "b" }));
  ok(f.tax === 0 && f.loss.carryOut === 400, "Gemeinsam: freier Gewinn verbraucht keinen Verlust", f.loss);
  ok(T([D("p", 1500)], J({ p: "b" }, { lossCarry: 5000 })).taxBase === 1500 && T([D("p", 1500)], J({ p: "b" }, { lossCarryB: 500 })).taxBase === 1000, "Gemeinsam: Verlustvortrag nur für eigene Gewinne");
  const I = R => L.taxYear({ disposals: [], incomes: [{ date: "2025-02-01", wallet: "w", value: 500 }] }, 2025, R).tax;
  ok(I(J({ w: "ab" })) === 0 && I(J({})) === 125, "Gemeinsam: Freigrenze für Erträge je Person");
}

// ---------------------------------------------------------------- Ausblick im Gesamtvermögen
{
  const VM = BN.vermoegen, P = BN.prognose, T = new Date("2026-12-23T12:00:00Z"), one = () => 1, eq = (a, b, t) => Math.abs(a - b) < (t || 1e-6), end = x => new Date(Date.UTC(+x.slice(0, 4), +x.slice(5, 7), 0));
  const run = (items, o) => P.run({ items }, Object.assign({ btc: 0, months: 240, etfReturn: 0, btcSave: 0, fx: one }, o), T), last = a => a[a.length - 1];
  const konten = ["month", "quarter", "year"].map(credit => ({ type: "konto", value: 10000, rate: 3, credit, tax: "26.375", date: "2026-11-10" }));
  const kredite = [{ type: "kredit", balance: 200000, date: "2026-10", rate: 2, payment: 1000, fixEnd: "2032-12", nextRate: 4, extras: [{ id: "a", date: "2026-12-28", amount: 3000 }, { id: "b", date: "2028-05-01", amount: 5000, yearly: true }] },
    { type: "kredit", balance: 5000, date: "2026-12", rate: 0, payment: 500 }, { type: "kredit", balance: 9000, date: "2027-06", rate: 1, payment: 100 }];
  const haus = { type: "immobilie", value: 300000, date: "2026-06", growth: 2 };
  konten.concat(kredite, [haus]).forEach((it, i) => {
    const r = run([it]);
    ok(eq(r[0].by[it.type], VM.value(it, T, one)) && r.slice(1).every(x => eq(x.by[it.type], VM.value(it, end(x.month), one), 1e-4)), "Ausblick: Posten " + i + " wie in der Vermögensrechnung am jeweiligen Tag");
  });
  ok(last(run([kredite[1]])).base === 0 && run([kredite[0]])[0].base < 0, "Ausblick: Schulden zählen negativ und enden bei 0");
  ok(last(run([{ type: "konto", value: 100, rate: 12 }], { months: 12 })).base > 112, "Ausblick: Konto ohne Stand verzinst ab heute");
  ok(eq(last(run([{ type: "kredit", balance: 1000, rate: 0, payment: 100 }], { months: 4 })).base, -600), "Ausblick: Kredit ohne Stand tilgt ab heute");
  const etf = (o, x) => last(run([{ type: "etf", value: 1000, plan: Object.assign({ id: "p", amount: 100, day: 1, start: "2026-01", last: "2026-12" }, o) }], Object.assign({ months: 12 }, x))).by.etf;
  ok(eq(etf({}), 2200) && eq(etf({ end: "2027-03" }), 1300) && eq(etf({ start: "2027-11" }), 1200), "Ausblick: ETF-Sparplan mit Beginn und Ende", etf({}));
  ok(eq(etf({ day: 28, last: "2026-11" }), 2300) && eq(etf({ day: 5, last: "2026-11" }), 2200), "Ausblick: Rate dieses Monats nur, wenn sie noch bevorsteht");
  near(etf({ amount: 0 }, { etfReturn: 5 }), 1000 * Math.pow(1.05, 372.5 / 365.25), 1e-9, "Ausblick: ETF-Rendite pro Jahr");
  const b = run([], { btc: 1, btcSave: 100, months: 120 }), spot = m.spot("EUR"), z = last(b), fair = m.fairUSD(m.daysSince(end(z.month).getTime())) * m.fx("EUR");
  ok(b.length === 121 && z.month === "2036-12" && P.CASES.every(c => eq(b[0].net[c], spot)), "Ausblick: beginnt beim heutigen Wert");
  ok(eq(z.net.flat, spot + 12000, 1e-3), "Ausblick: gleicher Kurs, nur Sparrate kommt dazu");
  ok(eq(z.price.low / fair, m.PL.floor) && eq(z.price.mid / fair, 1), "Ausblick: nach 4 Jahren auf Band und Median");
  ok(b.every((x, i) => !i || P.CASES.every(c => Math.abs(Math.log(x.price[c] / b[i - 1].price[c])) < 0.1)), "Ausblick: Kurs ohne Sprung");
  near(P.yearly(b, "flat", T) + 1, 1, 1e-9, "Ausblick: gleicher Kurs heißt 0 % im Jahr");
  const g = P.reach(run([{ type: "etf", value: 0, plan: { amount: 1000, day: 1, start: "2027-01" } }]), 24000);
  ok(g.flat === "2028-12" && g.mid === "2028-12" && P.reach(b, 1e12).mid === null && P.reach(b, 1).flat === "2026-12", "Ausblick: Monat, in dem das Ziel erreicht ist", g);
  const nom = run([{ type: "sonstiges", value: 10000 }], { btc: 1, months: 240 }), re = P.real(nom, 2, T), f = Math.pow(1.02, -(end("2046-12") - T) / (365.25 * 864e5));
  ok(eq(last(re).by.sonstiges, 10000 * f) && P.CASES.every(c => eq(last(re).net[c], last(nom).net[c] * f, 1e-3) && last(re).price[c] === last(nom).price[c]) && re[0] === nom[0], "Ausblick: heutige Kaufkraft kürzt Beträge, nicht den Kurs und nicht heute", last(re).by);
  ok(P.real(nom, 0, T).every((x, i) => eq(x.net.mid, nom[i].net.mid)), "Ausblick: 0 % Inflation ändert nichts");
  ok(P.reach(P.real(run([{ type: "etf", value: 0, plan: { amount: 1000, day: 1, start: "2027-01" } }]), 2, T), 24000).flat > "2028-12", "Ausblick: Ziel in heutiger Kaufkraft wird später erreicht");
  ok(eq(P.avgBuy([{ type: "buy", date: "2026-01-05", fiat: 600 }, { type: "buy", date: "2025-12-23", fiat: 999 }, { type: "sell", date: "2026-02-01", fiat: 50 }, { type: "buy", date: "2026-12-23", fiat: 600, cur: "EUR" }], T), 100), "Ausblick: Schnitt der Käufe aus zwölf Monaten");
}

// ---------------------------------------------------------------- Angenommene Rendite je Kursmodell
{
  const cy = m.currentYear(), end = cy + 20, yrs = (m.jan1(end) - m.todayDay()) / 365.25;
  m.MODELS.concat([{ id: "cycle", custom: { factor: 0.8 } }]).forEach(x => {
    const o = { model: x.id, custom: x.custom }, r = m.perYear(end, o);
    near(m.D.spot.USD * Math.pow(1 + r / 100, yrs), m.priceUSD(end, o), 1e-9, "Rendite im Jahr führt zum Modellkurs: " + x.id);
  });
  ok(m.perYear(end, { model: "median" }) > m.perYear(end, { model: "floor" }), "Rendite: Median über unterem Band");
  ok(m.perYear(cy, {}) === null && m.perYear(cy - 3, {}) === null, "Rendite: ohne Angabe unter einem Jahr und in der Vergangenheit");
}

// ---------------------------------------------------------------- Eigene Rendite
{
  const cy = m.currentYear(), o = { model: "own", own: 8 }, spot = m.D.spot.USD, T = new Date("2026-12-23T12:00:00Z"), P = BN.prognose;
  near(m.perYear(cy + 10, o), 8, 1e-9, "Eigene Rendite: 8 % im Jahr");
  near(m.priceUSD(cy + 6, o) / m.priceUSD(cy + 2, o), Math.pow(1.08, 4), 2e-4, "Eigene Rendite: gleichmäßig");
  ok(m.priceUSD(cy, o) === spot && m.priceUSD(cy + 5, { model: "own", own: 0 }) === spot && m.priceUSD(cy + 5, { model: "own", own: -10 }) < spot, "Eigene Rendite: heute, 0 % und fallend");
  near(m.priceUSD(cy + 9, { model: "own" }), m.priceUSD(cy + 9, { model: "own", own: m.OWN_DEFAULT }), 1e-12, "Eigene Rendite: ohne Angabe gilt der Standard");
  ["dca", "fire", "bbd", "entnahme", "haushalt"].forEach(id => {
    const C = BN.calc[id], run = r => JSON.stringify(C.run(Object.assign({}, C.DEFAULTS, { model: "own", ownReturn: r })).rows);
    ok(C.DEFAULTS.ownReturn === m.OWN_DEFAULT && run(3) !== run(12), "Eigene Rendite wirkt im Rechner: " + id);
  });
  ok(BN.calc.bbd.run(Object.assign({}, BN.calc.bbd.DEFAULTS, { model: "own", ownReturn: 0 })).rows.every(r => r.ltvFloor >= r.ltv), "Eigene Rendite: LTV am unteren Band nie besser als im Plan");
  const v = r => BN.analysis.compare(Object.assign({}, BN.analysis.VDEFAULTS, { model: "own", ownReturn: r })).btc.final;
  ok(v(3) < v(12), "Eigene Rendite wirkt im Altersvorsorge-Vergleich");
  const rows = P.run({ items: [] }, { btc: 1, months: 120, btcReturn: 8, fx: () => 1 }, T);
  near(P.yearly(rows, "own", T), 8, 2e-3, "Ausblick: eigene Rendite");
  near(P.yearly(rows, "own", T, 2), (1 + P.yearly(rows, "own", T) / 100) / 1.02 * 100 - 100, 1e-9, "Ausblick: Rendite nach Inflation");
  near(P.yearly(rows, "flat", T, 2), 100 / 1.02 - 100, 1e-9, "Ausblick: gleicher Kurs verliert die Inflation");
  ok(m.label("own", 7.5).includes("7,5") && m.label("floor") === "Unteres Band", "Name des Kursmodells", m.label("own", 7.5));
}

// ---------------------------------------------------------------- Gesetzliche Renten und Krankenversicherung (core/rente.js)
{
  const cy = m.currentYear(), HH = BN.calc.haushalt, FI = BN.calc.fire, two = { birthYear: 1985, partner: true, partnerBirthYear: 1981, pension1: 1500, pension2: 1000, kv1: 300, kv2: 250, inflation: 2 };
  const base = Object.assign({ model: "own", ownReturn: 4, etf: 1200000, etfSave: 0, etfReturn: 4, btc: 0, rent: 0, taxEtf: 0 }, two);
  const h = HH.run(Object.assign({}, base, { btcSave: 0, other: 0, retireAge: 2036 - 1985, need: 4000, planAge: 90 }));
  const f = FI.run(Object.assign({}, base, { calcMode: "exit", exitMode: "fixed", exitYear: 2036, saveRate: 0, needMonthly: 4000, endAge: 90 }));
  const at = (r, y) => r.rows.find(x => x.year === y), D = y => 12 * Math.pow(1.02, y - cy);
  ok(at(h, 2035).kv === 0 && at(f, 2035).kv === 0, "Krankenversicherung erst ab dem Ruhestand");
  [[2036, 550, 0], [2047, 550, 0], [2048, 300, 1000], [2051, 300, 1000], [2052, 0, 2500], [2060, 0, 2500]].forEach(([y, kv, p]) => {
    near(at(h, y).kv + 1, kv * D(y) + 1, 1e-9, "Haushaltsplan: Krankenversicherung " + y); near(at(f, y).kv + 1, kv * D(y) + 1, 1e-9, "FIRE: Krankenversicherung " + y);
    near(at(h, y).p1 + at(h, y).p2 + 1, p * D(y) + 1, 1e-9, "Haushaltsplan: Renten " + y); near(at(f, y).pension + 1, p * D(y) + 1, 1e-9, "FIRE: Renten " + y);
    near(at(f, y).need, at(h, y).need, 1e-9, "Gleicher Bedarf in beiden Rechnern " + y);
    near(at(f, y).target, (4000 + kv - p) * D(y), 1e-9, "FIRE: Entnahme nach Renten " + y);
  });
  ok(f.endYear === h.endYear && f.endYear === 1985 + 90, "Beide rechnen bis zum selben Jahr", [f.endYear, h.endYear]);
  ok(FI.run(Object.assign({}, f.input, { partnerBirthYear: 1990 })).endYear === 1990 + 90, "FIRE: bis auch der jüngere Partner das Planungsalter erreicht");
  const X = o => FI.run(Object.assign({}, base, { calcMode: "exit", saveRate: 0, etf: 700000, needMonthly: 4000, endAge: 90, etfSave: 2000 }, o)).exitYear, none = X({ pension1: 0, pension2: 0, kv1: 0, kv2: 0 }), pen = X({ kv1: 0, kv2: 0 }), all = X({});
  ok(pen < none && all > pen && all <= none, "FIRE: Renten ziehen den Ausstieg vor, Krankenversicherung schiebt ihn zurück", [none, pen, all]);
  ok(FI.run({ kv1: 300, btc: 0 }).needRate > FI.run({ btc: 0 }).needRate && FI.run({ pension1: 1000, btc: 0 }).needRate < FI.run({ btc: 0 }).needRate, "FIRE: Sparrate folgt Rente und Krankenversicherung");
  const s = o => FI.run(Object.assign({ btc: 0, partner: false, pension1: 0, kv1: 0 }, o)); ok(s({ pension2: 900, kv2: 300 }).needRate === s({}).needRate, "Ohne Partner zählen dessen Angaben nicht");
  near(at(FI.run(Object.assign({}, f.input, { taxIncome: 10, pensionIndex: false })), 2052).pension, 2500 * 12 * 0.9, 1e-9, "FIRE: Abzug auf Renten, ohne Anstieg");
  const rich = FI.run(Object.assign({}, f.input, { pension1: 9000, rent: 500 })), rr = at(rich, 2055); ok(rr.target === 0 && rr.rent === 0 && Math.abs(rr.pension - rr.need) < 1e-6, "Rente über dem Bedarf: keine Entnahme", rr);
  ok(BN.rente.GKV.of(1376.67) === 282 && BN.rente.GKV.of(6375) === 1307 && BN.rente.GKV.of(1376.67, true) === 295, "Mindest- und Höchstbeitrag 2027");
}

// ---------------------------------------------------------------- Rente bei frühem Ruhestand kürzen
{
  const cy = m.currentYear(), R = BN.rente, I = { age: 41, partner: true, partnerAge: 45, pension1: 1500, pension2: 1000, pensionAge1: 67, pensionAge2: 67, pensionHave1: 700, pensionHave2: 0, pensionCut: true };
  near(R.pension(I, cy + 1, false), 700, 1e-12, "Ruhestand nächstes Jahr: nur der erreichte Anspruch");
  near(R.pension(I, cy + 10, false), 700 + 800 * 9 / 25, 1e-12, "Erreichter Anspruch und Anteil der Jahre bis zum Ruhestand");
  ok(R.pension(I, cy + 26, false) === 1500 && R.pension(I, cy + 40, false) === 1500 && R.pension(I, cy - 5, false) === 700, "Volle Rente ab dem Rentenalter, nie unter dem Anspruch");
  near(R.pension(I, cy + 10, true), 1000 * (55 - 20) / 47, 1e-12, "Ohne Angabe: gleichmäßig ab 20, eigenes Alter des Partners");
  ok(R.pension(Object.assign({}, I, { pensionHave1: 2000 }), cy + 3, false) === 1500 && R.pension(Object.assign({}, I, { pensionCut: false }), cy + 1, false) === 1500, "Anspruch höchstens die ganze Rente, ohne Schalter keine Kürzung");
  ok(R.pension(Object.assign({}, I, { age: 70 }), cy + 1, false) === 1500 && R.pension(Object.assign({}, I, { age: 66 }), cy + 1, false) === 1500, "Schon im Rentenalter: keine Kürzung");
  const b = { birthYear: 1985, partner: true, partnerBirthYear: 1981, pension1: 1500, pension2: 1000, pensionHave1: 700, pensionCut: true, taxIncome: 10, inflation: 0, model: "own", ownReturn: 4, etf: 900000, etfSave: 1000, rent: 0, btc: 0 };
  const h = BN.calc.haushalt.run(Object.assign({}, b, { btcSave: 0, retireAge: 51, need: 4000, planAge: 90 })), F = o => BN.calc.fire.run(Object.assign({}, b, { calcMode: "exit", saveRate: 0, needMonthly: 4000, endAge: 90 }, o)), f = F({ exitMode: "fixed", exitYear: 2036 });
  const J = h.input, soll = 12 * 0.9 * (R.pension(J, 2036, false) + R.pension(J, 2036, true)), at = (r, y) => r.rows.find(x => x.year === y);
  near(at(h, 2060).p1 + at(h, 2060).p2, soll, 1e-9, "Haushaltsplan rechnet mit gekürzten Renten"); near(at(f, 2060).pension, soll, 1e-9, "FIRE rechnet mit gekürzten Renten");
  near(at(F({ exitMode: "fixed", exitYear: 2045 }), 2060).pension, 12 * 0.9 * (R.pension(J, 2045, false) + R.pension(J, 2045, true)), 1e-9, "FIRE: späterer Ausstieg, höhere Rente");
  ok(F({}).exitYear >= F({ pensionCut: false }).exitYear && F({ exitMode: "fixed", exitYear: 2036 }).endValue < F({ exitMode: "fixed", exitYear: 2036, pensionCut: false }).endValue, "FIRE: Kürzung macht den Plan nicht günstiger");
  const none = BN.planhalt.rows(Object.assign({}, h.input, { btc: 0.01, etf: 1100000 })).slice(-1)[0], full = BN.planhalt.rows(Object.assign({}, h.input, { btc: 0.01, etf: 1100000, pensionCut: false })).slice(-1)[0];
  ok(none.ok ? none.endReal < full.endReal : none.gapReal > full.gapReal || none.reach < full.reach, "Kürzung kommt in „Hält der Plan?“ an", [none, full]);
}

// ---------------------------------------------------------------- Rendite Jahr für Jahr
{
  const cy = m.currentYear(), o = { model: "own", own: 8 };
  near(m.yearChange(cy + 5, o), 8, 1e-2, "Rendite zum Vorjahr: eigene Rendite");
  near(m.yearChange(cy + 1, o), 8, 1e-2, "Rendite im nächsten Jahr: eigene Rendite");
  near(m.yearChange(cy + 1, { model: "floor" }), (m.fairUSD(m.jan1(cy + 1)) / m.fairUSD(m.jan1(cy)) - 1) * 100, 1e-9, "Rendite im nächsten Jahr: Modellkurve, nicht der Abstand zum heutigen Kurs");
  near(m.yearChange(cy + 1, { model: "median", custom: { factor: 0.8 } }), m.yearChange(cy + 1, { model: "median" }), 1e-9, "Rendite im nächsten Jahr: Faktor ist keine Rendite");
  near(m.yearChange(cy + 1, { model: "floor", crashes: [{ year: cy + 1, depth: 0.75, recovery: 4 }] }), -75, 1e-9, "Rendite im nächsten Jahr: Crash");
  ok(["cycle", "median", "floor"].every(x => { const a = m.yearChange(cy + 1, { model: x }), b = m.yearChange(cy + 5, { model: x }); return a > b && a < b + 40; }), "Rendite im nächsten Jahr passt zur Reihe (gleiche Zyklusphase vier Jahre später)");
  ok(["drop", "floor"].every(c => isFinite(m.yearChange(cy + 1, { model: "cycle", custom: { factor: 0.8, correction: c, dropPct: 70 } }))), "Rendite im nächsten Jahr mit eigenen Kursannahmen");
  near(m.yearChange(cy, o), (m.D.spot.USD / m.histUSD(m.jan1(cy)) - 1) * 100, 1e-9, "Rendite im laufenden Jahr: echter Kurs seit 1.1.");
  near(m.yearChange(cy + 4, { model: "cycle", crashes: [{ year: cy + 4, depth: 0.75, recovery: 4 }] }), -75, 1e-9, "Rendite zum Vorjahr: Crash");
  near(m.yearChange(cy - 2), (m.histUSD(m.jan1(cy - 2)) / m.histUSD(m.jan1(cy - 3)) - 1) * 100, 1e-12, "Rendite zum Vorjahr: echte Kurse in der Vergangenheit");
  // Produkt der Jahre = Kurs am Ende, und jede Zeile passt zum Kurs in der Tabelle
  const rows = BN.calc.bbd.run(Object.assign({}, BN.calc.bbd.DEFAULTS, { model: "median" })).rows;
  ok(rows.slice(1).every((r, i) => r.year <= cy + 1 || Math.abs(r.price / rows[i].price - 1 - m.yearChange(r.year, { model: "median" }) / 100) < 1e-9), "Rendite zum Vorjahr passt zur Kursspalte");
  // Ohne Ein- und Auszahlungen ist die Vermögensrendite genau die Veränderung des Vermögens
  const R = BN.rowReturn, C = BN.calc, chk = (name, r, val, parts, from, end) => {
    const list = r.rows.filter((x, i) => i && x.year >= from);
    ok(list.length > 3 && list.every(x => Math.abs(val(x) / val(r.rows[r.rows.indexOf(x) - 1]) - 1 - R.wealth(r.input, r.rows, x, parts, end) / 100) < 1e-9), "Vermögensrendite: " + name);
  };
  const H = C.haushalt.run(Object.assign({}, C.haushalt.DEFAULTS, { partner: false, btc: 1, etf: 50000, other: 20000, otherReturn: 1, etfReturn: 6, etfSave: 0, btcSave: 0, model: "median" }));
  chk("Haushaltsplan", { input: H.input, rows: H.rows.filter(x => !x.retired) }, x => x.wealth, x => [[x.btcValue, null], [x.etfValue - x.othValue, 6], [x.othValue, 1]], cy + 2);
  const D = C.dca.run(Object.assign({}, C.dca.DEFAULTS, { startBtc: 1, etf: 40000, etfReturn: 5, rate: 0, etfSave: 0, startAmount: 0, startYear: cy + 1, startMonth: 1, years: 8 }));
  chk("Sparplan-Rechner", D, x => x.total, x => [[x.value, null], [x.etf, 5]], cy + 2, true);
  const B = C.bbd.run(Object.assign({}, C.bbd.DEFAULTS, { events: [{ type: "pause", year: cy + 2, to: cy + 30 }], wealthTax: false, reinvestMode: "none", payMode: "accrue", model: "floor" }));
  chk("Buy Borrow Die", B, x => x.net, x => [[x.collateral, null], [-x.debt, B.input.rate]], cy + 2);
  // Einzahlungen ändern sie nur über die Aufteilung: reines Bitcoin-Vermögen hat genau die Bitcoin-Rendite
  const S = C.dca.run(Object.assign({}, C.dca.DEFAULTS, { rate: 500, startYear: cy + 1, years: 8 }));
  ok(S.rows.slice(2).every(x => Math.abs(R.wealth(S.input, S.rows, x, z => [[z.value, null]], true) - R.btc(S.input, x, true)) < 1e-9), "Vermögensrendite: Sparraten zählen nicht als Gewinn");
  const h0 = H.rows[0], sp = m.spot("EUR"), rb = R.btc(H.input, h0);
  near(R.wealth(H.input, H.rows, h0, null, false, p => [[p, null], [50000, 6], [20000, 1]]), (sp * rb + 50000 * 6 + 20000) / (sp + 70000), 1e-9, "Vermögensrendite: erste Zeile mit dem Bestand zu Planbeginn");
}

// ---------------------------------------------------------------- Übergang vom heutigen Kurs zum Modell
{
  const D = m.D, cy = m.currentYear(), t = D.today, usd = D.spot.USD, at = (mo, d, fn) => { D.today = new Date(Date.UTC(cy, mo, d)); const r = fn(); D.today = t; return r; };
  const fair = m.fairUSD(m.jan1(cy + 1)), p = (x, y) => m.priceUSD(y || cy + 1, { model: x });
  near(at(11, 20, () => p("median")), usd, 1e-9, "Median: kurz vor Neujahr noch der heutige Kurs, kein Sprung in wenigen Tagen");
  near(at(0, 1, () => p("median")), fair, 1e-9, "Median: ein Jahr vorher der Fair Value");
  const mitte = at(6, 1, () => p("median")); ok(mitte > Math.min(usd, fair) && mitte < Math.max(usd, fair), "Median: dazwischen gleitend", mitte);
  near(p("median", cy + 2), m.fairUSD(m.jan1(cy + 2)), 1e-9, "Median: ab dem zweiten Jahr das Modell");
  D.spot.USD = fair * 0.2; near(at(11, 20, () => p("floor")), fair * 0.2, 1e-9, "Unteres Band: liegt der Kurs darunter, startet der Plan nicht darüber");
  D.spot.USD = fair * 0.6; near(at(11, 20, () => p("floor")), fair * m.PL.floor, 1e-9, "Unteres Band: liegt der Kurs darüber, bleibt es beim Band");
  D.spot.USD = usd;
  ok(["cycle", "median", "floor"].every(x => BN.calc.bbd.run(Object.assign({}, BN.calc.bbd.DEFAULTS, { model: x })).rows.every(r => r.ltvFloor >= r.ltv - 1e-9)), "Buy Borrow Die: LTV am unteren Band nie besser als im Plan");
}

// ---------------------------------------------------------------- Ab heutigem Kurs rechnen
{
  const D = m.D.spot, low = D.USD, high = m.fairUSD(m.todayDay()) * 0.45; D.USD = high;   // über der Grenze, ab der der Schalter beim unteren Band frei ist
  const cy = m.currentYear(), spot = D.USD, on = (model, x) => Object.assign({ model, fromToday: true }, x), C = BN.calc, ids = ["dca", "fire", "bbd", "entnahme", "haushalt"];
  ["cycle", "median", "floor"].forEach(x => {
    ok(m.priceUSD(cy, on(x)) === spot, "Ab heutigem Kurs: Start beim heutigen Kurs, " + x);
    near(m.priceUSD(cy + 9, on(x)) / m.priceUSD(cy + 3, on(x)), m.priceUSD(cy + 9, { model: x }) / m.priceUSD(cy + 3, { model: x }), 1e-9, "Ab heutigem Kurs: gleiche Rendite wie das Modell, " + x);
    near(m.priceUSD(cy + 5, on(x)) / m.priceUSD(cy + 5, { model: x }), m.todayGap({ model: x }), 1e-9, "Ab heutigem Kurs: Abstand zur Kurve bleibt, " + x);
    near(m.yearChange(cy + 1, on(x)), m.yearChange(cy + 1, { model: x }), 1e-9, "Ab heutigem Kurs: Rendite für nächstes Jahr, " + x);
  });
  near(m.priceUSD(cy + 6, on("floor")), m.priceUSD(cy + 6, on("median")), 1e-9, "Ab heutigem Kurs: Median und unteres Band wachsen gleich");
  near(m.priceUSD(cy + 6, on("own", { own: 5 })), m.priceUSD(cy + 6, { model: "own", own: 5 }), 1e-12, "Ab heutigem Kurs: eigene Rendite rechnet immer so");
  near(m.priceUSD(cy + 4, on("median", { crashes: [{ year: cy + 4, depth: 0.75, recovery: 4 }] })) / m.priceUSD(cy + 3, on("median")), 0.25, 1e-9, "Ab heutigem Kurs: Crash");
  near(m.priceUSD(cy + 4, on("median", { custom: { factor: 0.8 } })), m.priceUSD(cy + 4, on("median")) * 0.8, 1e-9, "Ab heutigem Kurs: Faktor zählt einmal");
  D.USD = low;
  // Unteres Band: gesperrt bis 40 % vom Fair Value, bei den anderen Modellen nie
  const at = (f, fn) => { D.USD = m.fairUSD(m.todayDay()) * f; const r = fn(); D.USD = low; return r; }, lock = x => m.fromTodayLocked({ model: x });
  ok(at(0.39, () => lock("floor")) && !at(0.41, () => lock("floor")) && !at(0.2, () => lock("median") || lock("cycle") || lock("own")), "Ab heutigem Kurs: Sperre nur beim unteren Band und niedrigem Kurs");
  m.setFloor(0.5); ok(at(0.49, () => lock("floor")) && !at(0.51, () => lock("floor")), "Ab heutigem Kurs: Sperre auch bis zu einem höher eingestellten Band"); m.setFloor(m.FLOOR_DEFAULT);
  ids.forEach(id => ok(at(0.3, () => { const j = x => JSON.stringify(C[id].run(Object.assign({}, C[id].DEFAULTS, { model: "floor", calcMode: "exit" }, x)).rows); return j({}) === j({ fromToday: true }); }), "Ab heutigem Kurs: gesperrt ohne Wirkung, " + id));
  D.USD = high;
  // Kein Sprung an Neujahr: Bei gleichem Kurs bleibt der Plan am 31.12. und am 1.1. gleich
  const day = m.D.today, gap = (y, d, x) => { m.D.today = new Date(Date.UTC(y, d ? 0 : 11, d || 31, d ? 0 : 23, 59)); const g = m.todayGap({ model: x }); m.D.today = day; return g; };
  ["cycle", "median"].forEach(x => near(gap(cy + 1, 1, x), gap(cy, 0, x), 1e-3, "Ab heutigem Kurs: kein Sprung an Neujahr, " + x));
  ids.forEach(id => {
    const run = x => C[id].run(Object.assign({}, C[id].DEFAULTS, { model: "floor", calcMode: "exit" }, x)), j = x => JSON.stringify(run(x).rows);
    ok(C[id].DEFAULTS.fromToday === false && j({}) === j({ fromToday: undefined }) && j({}) !== j({ fromToday: true }), "Ab heutigem Kurs: wirkt im Rechner und ist zunächst aus, " + id);
    ok(BN.shared.FIELDS.fromToday.ids[id] === "fromToday", "Ab heutigem Kurs: gemeinsame Annahme, " + id);
  });
  const F = x => C.fire.run(Object.assign({}, C.fire.DEFAULTS, { model: "median", floorCheck: false, btc: 0.1, needMonthly: 3000 }, x)).needRate, a = F({}), b = F({ fromToday: true });
  ok(a != null && a !== b && F({}) === a, "Ab heutigem Kurs: FIRE sucht die Sparrate neu", [a, b]);
  const v = x => BN.analysis.compare(Object.assign({}, BN.analysis.VDEFAULTS, { model: "median" }, x)).btc.final;
  ok(v({}) !== v({ fromToday: true }) && v({ floorOnly: true }) === v({ floorOnly: true, fromToday: true }), "Ab heutigem Kurs: Altersvorsorge-Vergleich, „nur am unteren Band“ bleibt vorsichtig");
  const K = f => BN.toolcalc.investValue(1000, "2020-01-01", (cy + 5) + "-01-01", "EUR", f);
  near(K(true).priceTo / K(false).priceTo, m.todayGap({ model: "cycle" }), 1e-9, "Ab heutigem Kurs: Kursrechner");
  ok(K(true).priceFrom === K(false).priceFrom, "Ab heutigem Kurs: vergangene Kurse bleiben");
  D.USD = low;
}

// ---------------------------------------------------------------- Mein Plan
{
  const A = BN.anlageplan, VM = BN.vermoegen, P = BN.prognose, T = new Date("2026-12-23T12:00:00Z"), one = () => 1, eq = (a, b, t) => Math.abs(a - b) < (t || 1e-6), last = a => a[a.length - 1];
  const r = (from, to, amount) => ({ id: from + amount, from, to, amount });
  const D = A.clean({ budget: [r("2027-01", "2027-02", 900), r("2027-03", null, 800)], pots: [
    { id: "a", name: "Welt", use: "anlegen", isin: "IE00B4L5Y983", rates: [r("2027-01", "2027-02", 100), r("2027-03", null, 500)] },
    { id: "b", name: "Tilgung", use: "kredit", item: "geld", rates: [r("2027-01", null, 200)] },
    { id: "c", name: "Reserve", use: "ruecklage", item: "konto", goal: 1500, rates: [r("2027-01", "2027-02", 600)] }] });
  const loan = { id: "kr", type: "kredit", balance: 50000, date: "2026-12", rate: 0, payment: 100, extras: [{ id: "x", date: "2027-12-15", amount: 2400, yearly: true, until: "2028-12" }] };
  const items = [{ id: "welt", type: "etf", isin: "IE00B4L5Y983", value: 1000 }, { id: "geld", type: "etf", value: 100, ret: 0 }, { id: "konto", type: "konto", value: 500 }, loan];
  const ps = A.periods(D, T);
  ok(ps.length === 2 && ps[0].from === "2027-01" && ps[0].to === "2027-02" && ps[0].total === 900 && ps[0].budget === 900 && ps[1].to === null && ps[1].total === 700 && ps[1].budget === 800, "Mein Plan: Zeiträume mit Summe und Budget", ps);
  ok(A.item(D.pots[0], items).id === "welt" && A.potOf(D, items, items[1]).id === "b" && A.loan(D.pots[1], items) === loan, "Mein Plan: Posten über ISIN oder Auswahl, einziger Kredit von selbst");
  let S = A.status(D.pots[1], items, T, one);
  ok(S.due.date === "2027-12-15" && S.coming === 2400 && S.missing === 0 && S.have === 100, "Mein Plan: Topf reicht bis zur Sondertilgung", S);
  ok(A.nextExtra(loan, new Date("2028-12-16T00:00:00Z")) === null && A.nextExtra(loan, new Date("2028-01-02T00:00:00Z")).date === "2028-12-15", "Mein Plan: jährliche Sondertilgung endet");
  S = A.status(D.pots[2], items, T, one); ok(S.reach === "2027-02" && A.status(Object.assign({}, D.pots[2], { goal: 9000 }), items, T, one).reach === null, "Mein Plan: Ziel erreicht oder nicht", S);

  // Sparplan aus dem Topf
  let q = A.savingsPlan(D.pots[0], null, T, "n");
  ok(q.start === "2027-01" && q.amount === 100 && q.end === null && JSON.stringify(q.steps) === '[{"from":"2027-03","amount":500}]' && VM.planRate(q, "2027-02") === 100 && VM.planRate(q, "2030-01") === 500, "Mein Plan: neuer Sparplan mit späterer Rate", q);
  const due = VM.planDue({ plan: Object.assign({}, q, { steps: [{ from: "2027-02", amount: 0 }].concat(q.steps) }) }, new Date("2027-03-05T00:00:00Z"), d => ({ price: 10, date: d }));
  ok(due.txs.map(t => t.date + ":" + t.fiat + ":" + t.units).join() === "2027-01-04:100:10,2027-03-01:500:50" && due.last === "2027-03", "Sparplan: Pause und neue Rate werden gebucht", due);
  const old = { id: "alt", amount: 50, day: 9, start: "2025-01", end: "2026-11", last: "2026-11" }; q = A.savingsPlan(D.pots[0], old, T, "n");
  ok(q.id === "alt" && q.day === 9 && q.last === "2026-11" && ["2025-05", "2026-12", "2027-01", "2027-04"].map(m => VM.planRate(q, m)).join() === "50,0,100,500", "Mein Plan: laufender Sparplan behält Vergangenheit und Kennung", q);
  ok(A.inSync(D.pots[0], { type: "etf", plan: q }, T) && !A.inSync(D.pots[0], { type: "etf", plan: old }, T) && !A.inSync(D.pots[0], { type: "etf" }, T), "Mein Plan: Abweichung vom Sparplan erkannt");
  ok(A.savingsPlan({ rates: [r("2025-01", null, 70)] }, null, T, "n").start === "2026-12", "Mein Plan: nichts wird rückwirkend gebucht");

  // Ausblick: Raten bis zum Ziel, Sondertilgung kommt aus dem Topf
  const run = (its, plan, months) => last(P.run({ items: its }, { btc: 0, months, etfReturn: 0, btcSave: 0, fx: one, plan }, T));
  let z = run(items, D, 12);
  ok(eq(z.by.etf, 1000 + 200 + 5000 + 100 + 2400 - 2400) && eq(z.by.konto, 1500) && eq(z.by.kredit, 50000 - 1200 - 2400), "Ausblick mit Plan: Raten, Ziel und Sondertilgung", z.by);
  ok(eq(z.base - (1600 - 50000), 200 + 5000 + 2400 + 1000 + 1200), "Ausblick mit Plan: Nettovermögen steigt nur um Raten und Tilgung, die Sondertilgung zählt nicht zusätzlich", z.base);
  const same = Object.assign({}, items[0], { plan: A.savingsPlan(D.pots[0], null, T, "n") });
  ok(eq(run([same].concat(items.slice(1)), D, 12).base, z.base), "Ausblick mit Plan: übernommener Sparplan zählt nicht doppelt");
  z = run([items[1], Object.assign({}, loan, { balance: 1000, payment: 0 })], D, 12); ok(eq(z.by.etf, 1500) && z.by.kredit === 0, "Ausblick mit Plan: nur die offene Restschuld geht vom Topf ab", z.by);
  const zins = Object.assign({}, items[2], { rate: 12, credit: "year", value: 0 }), y = run([zins], { pots: [Object.assign({}, D.pots[2], { goal: 0 })] }, 12).by.konto;
  ok(y > 1200 + 120 && y < 1200 + 135, "Ausblick mit Plan: Einzahlungen werden verzinst", y);
  ok(eq(run([{ type: "etf", value: 1000, ret: 10 }], null, 12).by.etf, 1000 * Math.pow(1.1, 372.5 / 365.25), 1e-6), "Ausblick: eigene Rendite je ETF");

  // Rechner: nur Geld für den Ruhestand
  let c = VM.forCalc({ items }, T, one, D); ok(c.etf === 1000 && c.etfSave === 500 && c.konto === 500, "Rechner mit Plan: Topf für Sondertilgung zählt nicht zum Depot", c);
  c = VM.forCalc({ items }, T, one, A.clean({ pots: [Object.assign({}, D.pots[1], { use: "ruecklage" })] })); ok(c.etf === 1000 && c.konto === 600 && c.etfSave === null, "Rechner mit Plan: Notgroschen im ETF zählt zu den Konten", c);
  ok(JSON.stringify(VM.forCalc({ items }, T, one, A.clean(null))) === JSON.stringify({ etf: 1100, etfSave: null, rent: null, konto: 500 }), "Rechner ohne Plan: wie bisher");

  // Aufgaben
  const t = { id: "t", due: "2025-12", yearly: true, until: "2027-12", done: null }, st = () => A.task(t, T);
  ok(st().over && st().due === "2025-12", "Aufgabe: überfällig"); A.check(t, T); ok(st().now && st().due === "2026-12", "Aufgabe: nächstes Jahr"); A.check(t, T); A.check(t, T); ok(st().done, "Aufgabe: nach dem letzten Mal erledigt");
  A.uncheck(t); ok(!st().done && st().due === "2027-12", "Aufgabe: Abhaken zurückgenommen"); A.uncheck(t); A.uncheck(t); ok(t.done === null, "Aufgabe: ganz zurück");
  const o = { id: "o" }; A.check(o, T); ok(A.task(o, T).done, "Aufgabe ohne Termin"); A.uncheck(o); ok(!A.task(o, T).done, "Aufgabe wieder offen");

  // Abgleich
  const day = d => new Date(d + "T12:00:00Z"), buy = (m, fiat, o) => Object.assign({ id: "spq-" + m, date: m + "-04", type: "buy", units: 1, fiat, plan: "q" }, o);
  const R = A.clean({ pots: [
    { id: "a", use: "anlegen", item: "e", rates: [r("2027-01", "2027-02", 100), r("2027-03", null, 500)] },
    { id: "b", use: "kredit", item: "g", rates: [r("2027-01", null, 200)] },
    { id: "c", use: "ruecklage", item: "k", rates: [r("2027-01", "2027-02", 600)] },
    { id: "d", use: "ausgabe", rates: [r("2027-02", null, 50)] }] });
  const e = { id: "e", type: "etf", lastPrice: 999, plan: { id: "q", amount: 100, day: 1, start: "2027-01", last: "2027-02", steps: [{ from: "2027-03", amount: 500 }] }, txs: [buy("2027-01", 100), buy("2027-02", 100, { date: "2027-03-01" }), { id: "x", date: "2027-02-10", type: "buy", units: 1, fiat: 30 }] };
  const g = { id: "g", type: "etf", txs: [{ id: "y", date: "2027-01-05", type: "buy", units: 1, fiat: 150 }, { id: "z", date: "2027-01-20", type: "sell", units: 1, fiat: 90 }] };
  const k = { id: "k", type: "konto", value: 1000, rate: 3, credit: "month", date: "2026-12-20" }, its = [e, g, k, loan];
  const rv = (m, d, x) => A.review(R, x || its, m, day(d)), row = (v, id) => v.rows.find(x => x.pot.id === id);
  ok(!A.reviewMonths(R, T).length && A.planned(R) === "2027-01" && A.planned(A.clean({ pots: [{ id: "n" }] })) === null && A.reviewMonths(R, day("2027-03-02")).join() === "2027-01,2027-02,2027-03" && !rv("2026-12", "2027-03-02").rows.length, "Abgleich: beginnt mit dem Plan, vorher nichts");
  let v = rv("2027-01", "2027-03-02");
  ok(row(v, "a").have === 100 && row(v, "a").auto === 100 && !row(v, "a").seen && v.check === 1 && !v.running, "Abgleich: Sparplan-Kauf gezählt, aber ungeprüft", v);
  ok(row(v, "b").have === 150 && row(v, "b").sold === 90 && row(v, "b").auto === 0, "Abgleich: Verkauf mindert die Einzahlung nicht", row(v, "b"));
  ok(row(v, "c").have === null && row(v, "c").why === "stand" && v.missing === 1 && v.have === 250 && v.known === 300 && v.plan === 900 && !row(v, "d"), "Abgleich: ohne Kontostand offen statt 0", v);
  R.pots[0].seen["2027-01"] = 100; ok(rv("2027-01", "2027-03-02").check === 0, "Abgleich: geprüft"); R.pots[0].seen["2027-01"] = 90; ok(rv("2027-01", "2027-03-02").check === 1, "Abgleich: geänderte Buchung gilt wieder als ungeprüft");
  v = rv("2027-02", "2027-03-02");
  ok(row(v, "a").have === 130 && row(v, "a").auto === 100 && row(v, "b").why === "buchung" && row(v, "d").why === "link", "Abgleich: Kauf zählt im fälligen Monat, fehlende Buchung bleibt offen", v);
  v = rv("2027-03", "2027-03-02"); ok(v.running && row(v, "a").why === "offen" && row(v, "a").have === null && !row(v, "c"), "Abgleich: laufender Monat, Kauf steht noch aus", v);
  const gone = Object.assign({}, e, { txs: e.txs.slice(1) }); ok(row(rv("2027-01", "2027-03-02", [gone]), "a").have === 0, "Abgleich: gelöschter Sparplan-Kauf heißt nicht gekauft");
  R.pots[2].hand["2027-01"] = 0; v = row(rv("2027-01", "2027-03-02"), "c"); ok(v.have === 0 && v.src === "hand", "Abgleich: eigene Angabe, auch 0", v); delete R.pots[2].hand["2027-01"];
  ok(rv("2027-12", "2028-01-02").extras[0].amount === 2400 && !rv("2027-11", "2028-01-02").extras.length, "Abgleich: Sondertilgung im Monat genannt");
  const two = A.clean({ pots: [R.pots[1], Object.assign({}, R.pots[1], { id: "b2" })] }); ok(A.review(two, its, "2027-01", day("2027-03-02")).rows.every(x => x.why === "geteilt"), "Abgleich: gemeinsamer Posten wird nicht doppelt gezählt");
  // Kontostände
  const set = (it, d, value) => { VM.standLog(it, day(d)); it.value = value; it.date = d; };
  const zinsen = VM.savings(k, day("2027-02-02")).now - 1000, k1 = Object.assign({}, k); set(k1, "2027-02-02", 1600 + zinsen);
  v = row(rv("2027-01", "2027-02-03", [k1]), "c"); ok(zinsen > 3 && k1.stands.length === 1 && v.have === 600 && v.src === "konto" && v.move.months === 1, "Abgleich: Einzahlung aus zwei Kontoständen, ohne Zinsen", v);
  ok(row(rv("2027-02", "2027-02-03", [k1]), "c").have === null, "Abgleich: der Monat des neuen Stands bleibt offen");
  const k2 = Object.assign({}, k); set(k2, "2027-02-02", 2200); v = row(rv("2027-01", "2027-02-03", [k2]), "c"); ok(v.have === null && Math.abs(v.move.amount - 1200) < 5, "Abgleich: unpassender Kontostand wird gezeigt, nicht gedeutet", v);
  const k3 = Object.assign({}, k, { rate: 0 }); set(k3, "2027-02-28", 2200); ok(["2027-01", "2027-02"].every(m => row(rv(m, "2027-03-02", [k3]), "c").have === 600), "Abgleich: ein Stand für zwei Monate");
  set(k3, "2027-02-28", 2300); ok(k3.stands.length === 1 && VM.stands(k3, day("2027-03-02")).map(x => x.value).join() === "1000,2300", "Kontostand: Korrektur am selben Tag ersetzt", k3.stands);

  const mg = A.merge({ pots: [{ id: "a", name: "meins" }] }, D); ok(mg.pots.length === 3 && mg.pots[0].name === "meins" && mg.budget.length === 2, "Sicherung ergänzen: eigene Töpfe bleiben");
}

// ---------------------------------------------------------------- Freigrenze und Marktdaten
{
  const L = BN.ledger, DE = { country: "DE", freigrenze: 1000 };
  ok(L.freigrenze(DE, 2023) === 600 && L.freigrenze(DE, 2024) === 1000, "Freigrenze: 600 € bis 2023, 1.000 € seit 2024");
  ok(L.freigrenze({ country: "DE", freigrenze: 800 }, 2023) === 800, "Freigrenze: eigener Wert gilt für alle Jahre");
  const MM = ctx.BN_MARKET, keep = MM.weekly;
  MM.weekly = keep.slice(0, -1).concat([keep[keep.length - 1].slice(0, 2).concat([null], keep[keep.length - 1].slice(3))]);
  const now = BN.market.weekly().slice(-1)[0];
  ok(now.mvrv === null, "Markt: fehlender MVRV bleibt leer statt 0", now);
  MM.weekly = keep;
}

// ---------------------------------------------------------------- Notfallordner
{
  const N = BN.notfall, S = N.secret, seed = "abandon ability able about above absent absorb abstract absurd abuse access accident";
  ok(S(seed) && S("1. Abandon\n2. Ability\n3. Able\n4. About\n5. Above") && S("Wörter: " + seed.replace(/ /g, ", ")), "Seed-Wörter erkannt, auch nummeriert");
  ok(S("L" + "a".repeat(51)) && S("xprv9" + "s".repeat(100)) && S("ab12".repeat(16)), "private Schlüssel erkannt");
  ok(S("PIN: 4711") && S("die Pin ist 123456") && S("Passwort: hunter2!"), "PIN und Passwort erkannt");
  ok(["Die PIN liegt im Tresor", "Passwort: liegt im Tresor", "DE89 3704 0044 0532 0130 00", "der zettel liegt oben rechts hinter der blauen mappe neben dem alten ordner", "0171 1234567, Arm und Hand, Wolf Gold", "PIN-Brief von 2024", ""].every(x => S(x) === null), "normale Angaben erlaubt");

  const empty = N.clean(null), items = [{ id: "k", type: "konto", name: "Girokonto", value: 1234 }, { id: "h", type: "immobilie", name: "Haus" }];
  const ws = d => N.wallets(d, [{ id: "c", name: "Cold Wallet", kind: "hardware" }, { id: "leer", name: "Alt", kind: "app" }], { c: 0.5, leer: 0 }, 0);
  const cx = d => ({ items, wallets: ws(d), types: BN.vermoegen.TYPES, kinds: BN.ledger.KINDS, today: "2026-12-23", value: () => "WERT", btc: () => "MENGE" });
  ok(ws(empty).length === 1 && N.wallets(empty, [], {}, 2)[0].btc === 2 && !N.wallets(empty, [], {}, 0).length, "Wallets: nur mit Bestand");
  ok(N.gaps(empty, cx(empty)).length === 9, "leerer Ordner: alles offen", N.gaps(empty, cx(empty)));
  const full = N.clean({ person: { name: "Erika Muster" }, contacts: [{ id: "1", role: "Familie", name: "Max", phone: "1" }], docs: { testament: { place: "Notar" }, vollmacht: { none: true }, patient: { place: "Ordner" } },
    assets: { k: { where: "Bank" }, h: { place: "Regal" } }, wallets: { c: { device: "Schublade", byHand: true } }, digital: { pwmanager: "Tresor" } });
  ok(!N.gaps(full, cx(full)).length, "vollständig: nichts offen", N.gaps(full, cx(full)));
  const r = N.report(full, cx(full)), txt = JSON.stringify(r), line = (s, l) => r.sections.find(x => x.title === s).rows[0].lines.find(x => x[0] === l);
  ok(line("Bitcoin", "Wiederherstellung")[1] === null && line("Wichtige Dokumente", "Vorsorgevollmacht")[1] === "Gibt es nicht.", "Ausdruck: Linie für Handschrift, fehlendes Dokument benannt");
  ok(!/WERT|MENGE/.test(txt) && /WERT.*|MENGE/.test(JSON.stringify(N.report(Object.assign({}, full, { amounts: true }), cx(full)))), "Beträge nur auf Wunsch");
  ok(!N.stale({ checked: "2026-01-01" }, "2026-12-23") && N.stale({ checked: "2025-12-01" }, "2026-12-23"), "nach einem Jahr wieder prüfen");

  const str = u => Array.from(u, c => String.fromCharCode(c)).join(""), p = str(N.pdf(r)), P = BN.pdf;
  ok(p.startsWith("%PDF-1.4") && p.endsWith("%%EOF\n") && p.includes("(Notfallordner von Erika Muster)"), "PDF: Kopf, Titel, Ende");
  const at = +/startxref\n(\d+)/.exec(p)[1], offs = [...p.slice(at).matchAll(/(\d{10}) 00000 n/g)].map(x => +x[1]);
  ok(p.slice(at, at + 4) === "xref" && offs.every((o, i) => p.slice(o).startsWith((i + 1) + " 0 obj")), "PDF: Verweistabelle stimmt");
  ok(P.bytes("ä€„ł\u2060ć").join() === "228,128,132,108,99" && P.wrap("eins zwei\n" + "x".repeat(80), 10, 60).every(l => P.width(l, 10) <= 60), "PDF: Umlaute und Umbruch");
  const long = N.clean(Object.assign({}, full, { letter: "Lange Zeile mit Text. ".repeat(400) }));
  ok(+/Count (\d+)/.exec(str(N.pdf(N.report(long, cx(long)))))[1] > 2, "PDF: langer Brief läuft über mehrere Seiten");
}

// Geladene Beispielbuchungen zählen nicht zu den eigenen Daten
{
  const L = BN.ledger, old = BN.store, own = { id: "k1", type: "buy", date: "2024-01-02", wallet: "w1", btc: 0.1, fiat: 4000, cur: "EUR" }, demo = Object.assign({}, own, { id: "demo-k1", wallet: "demo-ex", source: "demo" });
  let txs = [own, demo]; BN.store = { get: (k, d) => k === "purchases" ? txs : d, set() {} };
  ok(L.store.txs().length === 2 && L.store.ownTxs().map(t => t.id).join() === "k1" && BN.vermoegen.btcInfo({}).btc === 0.1, "Beispielbuchungen zählen nicht zum Vermögen");
  txs = [demo]; ok(BN.vermoegen.btcInfo({ btcManual: 0.3 }).btc === 0.3, "nur Beispielbuchungen: der Bestand von Hand gilt");
  BN.store = old;
}

// ---------------------------------------------------------------- ETF-Steuer in Sparplan, Altersvorsorge-Vergleich und Ausblick
{
  const D = o => BN.calc.dca.run(Object.assign({ rate: 0, etf: 10000, etfSave: 100, etfReturn: 6, spReturn: 6, years: 10 }, o)), a = D({}), b = D({ taxEtf: 18.5 }), g = a.etf.value - 22000;
  near(b.etf.value, a.etf.value - 0.185 * g, 1e-9, "DCA: Steuer nur auf den Gewinn"); near(b.sp.value, b.etf.value, 1e-9, "DCA: S&P-Vergleich ebenso nach Steuer"); near(b.total.value, b.valueEnd + b.etf.value, 1e-12, "DCA: Summe nach Steuer");
  ok(D({ etfReturn: -5, taxEtf: 18.5 }).etf.tax === 0, "DCA: keine Steuer auf Verlust");
  const C = o => BN.analysis.compare(Object.assign({ paths: ["btc", "etf", "gold", "mix"], rate: 300, start: 5000, years: 20 }, o)), p = (r, id) => r.paths.find(x => x.id === id), c0 = C({}), c1 = C({ taxEtf: 18.5 });
  near(p(c1, "etf").final, p(c0, "etf").final - 0.185 * (p(c0, "etf").final - 77000), 1e-9, "Vergleich: ETF nach Steuer"); ok(p(c1, "gold").final === p(c0, "gold").final && p(c1, "btc").final === p(c0, "btc").final && p(c1, "mix").final < p(c0, "mix").final, "Vergleich: andere Wege unverändert, Mix anteilig");
  const T = new Date("2026-12-22T00:00:00Z"), it = { id: "e", type: "etf", value: 10000, date: "2026-12-22" }, P = t => BN.prognose.run({ items: [it] }, { btc: 0, months: 120, etfReturn: 6, etfTax: t, btcSave: 0, fx: () => 1 }, T), l = r => r[r.length - 1].by.etf;
  near(l(P(18.5)), l(P(0)) - 0.185 * (l(P(0)) - 10000), 1e-9, "Ausblick: Steuer auf Gewinne ab heute"); ok(P(18.5)[0].by.etf === P(0)[0].by.etf, "Ausblick: heutiger Wert unverändert");
}

// ---------------------------------------------------------------- Haltefrist: ohne sie kosten Käufe ab 2027 immer Steuer, der heutige Bestand nicht
{
  const T = 0.26375, off = { hold: false }, D = o => BN.calc.dca.run(Object.assign({ rate: 500, startBtc: 1, startYear: 2027, years: 10, spOn: false }, o)), d0 = D({}), d1 = D(off);
  near(d0.valueEnd - d1.valueEnd, T * (d0.boughtBtc * d0.endPrice - d0.invested), 1e-6, "Haltefrist DCA: Steuer nur auf neue Käufe"); ok(d1.btc === d0.btc && D({ rate: 0, startBtc: 1, hold: false }).valueEnd === D({ rate: 0, startBtc: 1 }).valueEnd, "Haltefrist DCA: Bestand bleibt frei");
  const H = o => BN.calc.haushalt.run(Object.assign({ btc: 1, btcSave: 0, etf: 0, etfSave: 0, rent: 0, pension1: 0, need: 3000, retireAge: 50 }, o)).totals.wealthEnd;
  ok(H(off) === H({}) && H({ btc: 0.05, btcSave: 1500, need: 1500, hold: false }) < H({ btc: 0.05, btcSave: 1500, need: 1500 }), "Haltefrist Haushaltsplan", [H({}), H(off)]);
  const F = o => BN.calc.fire.run(Object.assign({ calcMode: "exit", exitMode: "fixed", exitYear: 2037, btc: 1, saveRate: 0, needMonthly: 3000 }, o));
  ok(F(off).endValue === F({}).endValue && F(off).totals.tax === 0, "Haltefrist FIRE: Bestand bleibt frei"); const f0 = F({ btc: 0, saveRate: 3000, needMonthly: 1000 }), f1 = F({ btc: 0, saveRate: 3000, needMonthly: 1000, hold: false });
  ok(f1.totals.tax > f0.totals.tax && f1.endBtc < f0.endBtc, "Haltefrist FIRE: neue Käufe kosten Steuer", [f0.totals.tax, f1.totals.tax]);
  ok(BN.calc.fire.run({ btc: 0, needMonthly: 2000, hold: false }).needRate > BN.calc.fire.run({ btc: 0, needMonthly: 2000 }).needRate, "Haltefrist FIRE: höhere Sparrate, nicht aus dem Speicher");
  ok(F({ tax: "AT", taxRate: 27.5, hold: false }).endValue === F({ tax: "AT", taxRate: 27.5 }).endValue, "Haltefrist: andere Länder unberührt");
  const E = o => BN.calc.entnahme.run(Object.assign({ btc: 1, startYear: 2035, need: 30000 }, o)); ok(E(off).totals.tax === 0 && E(off).totals.btcLeft === E({}).totals.btcLeft, "Haltefrist Entnahme: Bestand bleibt auch bei spätem Start frei");
  const lots = () => [{ btc: 0.2, k: 2026, c: 40000 }, { btc: 0.1, k: 2039, c: 50000 }, { btc: 1, k: 2030, c: 50000 }], nt = k => (k > 2026 ? T : 0), P = 100000;
  for (const N of [5000, 20000, 27000, 32000, 60000]) { const s = BN.calc.entnahme.sellFor(N, lots(), P, 2040, "DE", 0.4, 1000, nt), g = Math.max(0, s.gross - 20000) * 0.5; near(s.net, N, 1e-6, "Haltefrist Verkauf netto " + N); near(s.tax, T * g, 1e-6, "Haltefrist Verkauf Steuer " + N); }
  { const s = BN.calc.entnahme.sellFor(30000, [{ btc: 0.1, k: 2026, c: 50000 }, { btc: 1, k: 2027, c: 50000 }], P, 2027, "DE", 0.4, 1000, nt); near(s.net, 30000, 1e-6, "Haltefrist: alte und neue Regel zusammen"); near(s.tax, 0.4 * 5000 + T * (s.gross - 10000) * 0.5, 1e-6, "Haltefrist: beide Steuern"); }
  const C = o => BN.analysis.compare(Object.assign({ paths: ["btc"], rate: 300, start: 5000, years: 10 }, o)).btc.final; ok(C(off) < C({}) && BN.analysis.compare({ paths: ["btc"], rate: 0, start: 5000, years: 10, hold: false }).btc.final === BN.analysis.compare({ paths: ["btc"], rate: 0, start: 5000, years: 10 }).btc.final, "Haltefrist Vergleich");
  const Q = o => { const r = BN.prognose.run({ items: [] }, Object.assign({ btc: 1, months: 60, btcReturn: 8, btcSave: 100, fx: () => 1 }, o), new Date("2026-12-22T00:00:00Z")); return r[r.length - 1].btc; };
  ok(Q(off).own < Q({}).own && Q({ btcSave: 0, hold: false }).own === Q({ btcSave: 0 }).own && Q(off).flat === Q({}).flat, "Haltefrist Ausblick: nur Gewinne aus neuen Käufen", [Q({}), Q(off)]);
}

// ---------------------------------------------------------------- „Hält der Plan?“
{
  const P = BN.planhalt, H = BN.calc.haushalt, cy = m.currentYear(), base = Object.assign({}, H.DEFAULTS, { birthYear: 1985, age: 41, btc: 0.5, btcSave: 200, retireAge: 55, need: 3500, planAge: 90, rent: 0 });
  const rows = P.rows(base), by = id => rows.find(x => x.id === id), plan = rows.filter(x => x.plan);
  ok(rows.map(x => x.id).join() === "cycle,median,floor,own8,own4,own0,none", "Hält der Plan: Zeilen", rows.map(x => x.id));
  ok(plan.length === 1 && plan[0].id === "cycle", "Hält der Plan: genau eine Zeile ist der Plan");
  for (const I of [base, { ...base, model: "floor", fromToday: true }, { ...base, model: "own", ownReturn: 6 }, { ...base, custom: { factor: 0.8 } }, { ...base, model: "own", custom: { factor: 0.8 } }, { ...base, partner: true, partnerBirthYear: 1981, partnerBtc: 0.1, pension2: 900 }]) {
    const p = P.rows(I).filter(x => x.plan), r = H.run(I);
    ok(p.length === 1 && p[0].ok === r.ok && p[0].endReal === r.totals.wealthEndReal && (p[0].reach == null || p[0].reach === r.reachYear), "Hält der Plan: Zeile des Plans wie das Ergebnis", p);
  }
  ok(P.rows({ ...base, model: "own", ownReturn: 6 }).map(x => x.id).join().includes("own8,own6,own4,own0"), "Hält der Plan: eigene Rendite einsortiert");
  const o = H.run(P.noBtc(base)); ok(by("none").ok === o.ok && by("none").perYear === null, "Hält der Plan: ohne Bitcoin");
  ok(by("own8").perYear === 8 && by("own0").perYear === 0, "Hält der Plan: feste Rendite unverändert angezeigt");
  const n = P.needed(base), at = x => H.run({ ...base, model: "own", ownReturn: x }).ok;
  ok(n > P.LOW && n < P.HIGH && at(n) && !at(n - 0.1), "Hält der Plan: nötige Rendite ist die Grenze", n);
  ok(P.needed({ ...base, need: 1e7 }) === null && P.needed({ ...base, need: 0 }) === P.LOW, "Hält der Plan: Grenzen der Suche");
  ok(P.rows({ ...base, need: 1e7 }).every(x => !x.ok && x.reach === null && x.gapReal > 0), "Hält der Plan: reicht nicht einmal zum Start");
  { // Unteres Band reicht trotz kleinerer Durchschnittsrendite: Der Satz dazu nennt die Rendite der ersten Jahre
    const fm = BN.fmt, I = { ...base, birthYear: 1978, btc: 2, btcSave: 0, etf: 150000, etfSave: 500, retireAge: 56, need: 8000 }; BN.fmt = { num: (v, d) => v.toFixed(d) };
    const l = P.rows(I), x = l.find(r => r.id === "floor"), k = P.needed(I), t = P.whyLess(l, k, H.run(I).retireYear), early = m.perYear(cy + 8, { model: "floor" });
    ok(x.ok && x.perYear < k && early > k && t.includes("Unteres Band") && t.includes(early.toFixed(1)) && t.includes(k > 0 ? x.perYear.toFixed(1) : "?"), "Hält der Plan: Erklärung bei kleinerer Durchschnittsrendite", [x.ok, x.perYear, k, early, t]);
    ok(P.whyLess(l, 5, cy + 10) === "" && P.whyLess(l, null, cy + 10) === "", "Hält der Plan: sonst keine Erklärung"); BN.fmt = fm;
  }
  { // Nötige Rendite mit Schwankungen: dieselbe Grenze wie beim direkten Auszählen, auch beim Umschichten nach Bedarf
    const N = 300, all = (I, k = 100) => { const s = P.shaky(I, N); let g = 0; while (s.step(k)) if (++g > 1e4) throw new Error("endlos"); return s.res; };
    const share = (I, r) => { const W = BN.sim.strict(H.run(I).endYear - cy); let c = 0; for (let p = 0; p < N; p++) if (H.run(I, BN.sim.steadyOverride(W, p, r), BN.sim.pathEtf(W, p)).ok) c++; return c / N; };
    for (const I of [base, { ...base, btcShift: "need" }]) {
      const x = all(I);
      ok(share(I, x.rate) >= P.GOAL && share(I, x.rate - 0.1) < P.GOAL, "Mit Schwankungen: nötige Rendite ist die Grenze", [x, share(I, x.rate), share(I, x.rate - 0.1)]);
      ok(x.calm === P.needed(I) && Math.abs(x.calmRate - share(I, x.calm)) < 1e-12 && x.calmRate < P.GOAL && x.rate > x.calm, "Mit Schwankungen: Quote bei der gleichmäßigen Rendite", x);
      ok(JSON.stringify(all(I, 7)) === JSON.stringify(x), "Mit Schwankungen: unabhängig von der Schrittgröße");
    }
    const no = all({ ...base, need: 1e7 }), any = all({ ...base, need: 0 }); ok(no.rate === null && no.calmRate === null && any.rate === P.LOW, "Mit Schwankungen: Grenzen der Suche", [no, any]);
    const W = BN.sim.strict(30), v = Array.from({ length: 4000 }, (_, p) => BN.sim.steadyOverride(W, p, 10)[cy + 20]).sort((a, b) => a - b)[2000];
    near(v, m.priceUSD(cy + 20, { model: "own", own: 10 }), 0.05, "Mit Schwankungen: in der Mitte liegt der gleichmäßige Anstieg");
    const fm = BN.fmt; BN.fmt = { num: (x, d) => x.toFixed(d) }; const T = (rate, calm, calmRate) => P.shakyText({}, { rate, calm, calmRate });
    ok(T(20.2, 15.5, 0.42).includes("rund 20\u00a0%") && T(20.2, 15.5, 0.42).includes("nur 42\u00a0%") && T(null, null, null).includes("nicht in 80") && T(0.2, -1, 0.7).includes("so bleibt wie heute") && T(-3, -6, 0.6).includes("höchstens 3\u00a0%") && T(P.LOW, P.LOW, 1).includes("stark fällt"), "Mit Schwankungen: Sätze"); BN.fmt = fm;
  }
  { // Was wäre wenn: Rendite und Schwankung probeweise ändern
    const W = BN.waswaere, S = BN.sim, N = 400, own = { ...base, model: "own", ownReturn: 14 }, all = (I, X, n = N, ms = 50) => { const j = W.job("haushalt", I, X, n); let g = 0; while (j.step(ms)) if (++g > 1e4) throw new Error("endlos"); return j.res; };
    const p = W.planned("haushalt", own); ok(p.btc === 14 && p.btcVol === 60 && p.etf === 5 && p.etfVol === 17, "Was wäre wenn: Werte des Plans", p);
    near(W.planned("haushalt", base).btc, m.perYear(H.run(base).endYear, base), 0.01, "Was wäre wenn: Kursmodell im Schnitt");
    ok(JSON.stringify(W.changes("haushalt", own, { btc: 14, btcVol: 80, etf: null })) === '{"btcVol":80}', "Was wäre wenn: nur echte Abweichungen zählen");
    const same = all(own, {}); ok(JSON.stringify(all(own, { btc: 14, btcVol: 60, etf: 5, etfVol: 17 })) === JSON.stringify(same) && JSON.stringify(all(own, {}, N, 0)) === JSON.stringify(same), "Was wäre wenn: Werte des Plans ergeben den Plan, egal in welchen Schritten", same);
    const P40 = S.strict(H.run(own).endYear - cy); let c = 0; for (let i = 0; i < N; i++) if (H.run(own, S.steadyOverride(P40, i, 14), S.pathEtf(P40, i)).ok) c++; ok(c / N === same.rate, "Was wäre wenn: wie die nötige Rendite gezählt", [c / N, same.rate]);
    for (const I of [own, base, { ...own, need: 9000 }]) { const r = H.run(I), z = all(I, { btcVol: 0, etfVol: 0 }); ok(z.rate === (r.ok ? 1 : 0) && z.calmOk === r.ok && z.cells[2] === (r.reachYear < r.retireYear ? null : r.reachYear), "Was wäre wenn: ohne Schwankung wie der Plan", z); near(z.cells[3], r.totals.wealthEndReal, 1e-6, "Was wäre wenn: Endvermögen ohne Schwankung"); }
    const sd = v => { const t = S.trendOf(P40, { model: "own", own: 0 }), l = []; for (let i = 0; i < 4000; i++) l.push(Math.log(S.shakenOverride(P40, i, t, v)[cy + 1] / t[1])); return Math.sqrt(l.reduce((a, x) => a + x * x, 0) / l.length); };
    near(sd(60), 0.6, 0.1, "Was wäre wenn: 60 % Schwankung im ersten Jahr"); near(sd(30), sd(60) / 2, 1e-6, "Was wäre wenn: halbe Schwankung");
    near(Math.log(S.pathEtf(P40, 3, 34)[cy + 5]), 2 * Math.log(S.pathEtf(P40, 3)[cy + 5]), 1e-6, "Was wäre wenn: doppelte ETF-Schwankung"); ok(S.pathEtf(P40, 3, 0)[cy + 5] === 1 && S.pathEtf(P40, 3, 34).bond[cy + 5] === S.pathEtf(P40, 3).bond[cy + 5], "Was wäre wenn: ETFs ohne Schwankung, Anleihen bleiben");
    const hi = all(own, { btc: 25 }), lo = all(own, { btc: 5 }), et = all({ ...own, etf: 500000 }, { etf: 1 }); ok(hi.rate > same.rate && lo.rate < same.rate && hi.cells[3] > lo.cells[3] && et.rate <= all({ ...own, etf: 500000 }, {}).rate, "Was wäre wenn: mehr Rendite hilft", [hi, same, lo]);
    ok(own.ownReturn === 14 && own.etfReturn === 5 && own.etfVol === undefined, "Was wäre wenn: der Plan bleibt unverändert");
    const fm = BN.fmt; BN.fmt = { num: (x, d) => x.toFixed(d) }; const T = (C, a, b) => W.verdict("haushalt", {}, C, { rate: a }, { rate: b });
    ok(T({ btc: 10, btcVol: 80 }, 0.74, 0.61).includes("Mit 10\u00a0% Rendite und 80\u00a0% Schwankung bei Bitcoin reicht dein Geld in 61\u00a0% der Verläufe statt in 74") && T({ etf: -2.5 }, 0.74, 0.73).includes("−2.5\u00a0% Rendite bei ETFs") && T({ etf: 3 }, 0.74, 0.73).includes("etwa so oft"), "Was wäre wenn: Sätze", T({ btc: 10, btcVol: 80 }, 0.74, 0.61)); BN.fmt = fm;
    // Die übrigen Rechner
    const run = (id, I, X) => { const J = W.SPECS[id].plan ? W.SPECS[id].plan(I, BN.calc[id].run(I)) : I, j = W.job(id, J, X, N); while (j.step(50)); return j.res; };
    const all4 = { fire: { age: 41, btc: 0.3, etf: 50000, etfSave: 200 }, entnahme: { btc: 1, need: 40000 }, bbd: { btc: 2, income: 30000 }, dca: { rate: 300, etfSave: 200 } };
    for (const id of Object.keys(all4)) {
      const I = Object.assign({}, BN.calc[id].DEFAULTS, all4[id], { model: "own", ownReturn: 12 }), r = BN.calc[id].run(I), z = run(id, I, { btcVol: 0, etfVol: 0 }), k = W.SPECS[id].rows.findIndex(x => x.calm), rows = W.SPECS[id].rows;
      ok(z.rate === (r.ok ? 1 : 0) && z.calmOk === r.ok, "Was wäre wenn " + id + ": ohne Schwankung wie der Plan", [z, r.ok]);
      const v = rows[k].of(r); ok(v === z.cells[k] || Math.abs(v - z.cells[k]) <= 1e-6 * Math.abs(v), "Was wäre wenn " + id + ": Zeile ohne Schwankung", [v, z.cells[k]]);
      const a = run(id, I, { btc: 2 }), c = run(id, I, { btc: 30 }); ok(a.rate < c.rate, "Was wäre wenn " + id + ": mehr Rendite hilft", [a, c]);
      ok(rows.length === c.cells.length && c.cells.every(x => x == null || !Number.isNaN(x)), "Was wäre wenn " + id + ": alle Zeilen gefüllt", c);
      ok(W.fields(id, I).length === (id === "fire" || id === "dca" ? 4 : 2), "Was wäre wenn " + id + ": passende Regler");
    }
    const fi = Object.assign({}, BN.calc.fire.DEFAULTS, all4.fire), fr = BN.calc.fire.run(fi), fj = W.SPECS.fire.plan(fi, fr), f2 = BN.calc.fire.run({ ...fj, ownReturn: 3, model: "own" }); ok(f2.saveRate === fr.saveRate && f2.exitYear === fr.exitYear && BN.calc.fire.run(fj).endValue === fr.endValue, "Was wäre wenn FIRE: Sparrate und Ausstieg bleiben");
    ok(W.fields("haushalt", { ...base, btc: 0, btcSave: 0 }).map(x => x.id).join() === "etf,etfVol" && W.SPECS.dca.plan({}, { endInPast: true }) === null, "Was wäre wenn: ohne Bitcoin nur ETF-Regler, Rückblick ohne");
  }
  ok(!P.hasBtc({ btc: 0, btcSave: 0, partner: false, partnerBtc: 1 }) && P.hasBtc({ btc: 0, btcSave: 0, partner: true, partnerBtc: 1 }), "Hält der Plan: Bitcoin des Partners zählt nur mit Partner");
}

// ---------------------------------------------------------------- Zufallstest
{
  const S = BN.sim, q = (P, a, k, x) => Array.from({ length: P.N }, (_, p) => a[p * P.W + k]).sort((u, v) => u - v)[Math.floor(x * P.N)], cy = m.currentYear(), old = m.PL.floor;
  const low = P => Math.min(...Array.from({ length: P.N }, (_, p) => P.usd[p * P.W + 10])) / m.fairUSD(m.jan1(cy + 10));
  m.setFloor(0.3); near(low(S.paths(11, 2000)), 0.3, 1e-4, "Zufallstest: kein Kurs unter dem Band");
  m.setFloor(0.15); near(low(S.paths(11, 2000)), 0.15, 1e-4, "Zufallstest: geänderter Faktor fürs Band wirkt sofort");
  const a = S.strict(40, 4000); m.setFloor(0.3); ok(S.strict(40, 4000) === a, "Strenger Test: hängt nicht vom Band ab"); m.setFloor(old);
  ok(low(a) < 0.05 && a.usd.every(x => x > 0), "Strenger Test: Kurse weit unter dem Band", low(a));
  ok(q(a, a.usd, 30, 0.5) < 0.6 * q(S.paths(40, 4000), S.paths(40, 4000).usd, 30, 0.5), "Strenger Test: Bitcoin wächst im Mittel langsamer");
  const e = Array.from(a.etf, Math.log), mean = e.reduce((x, y) => x + y, 0) / e.length, sd = Math.sqrt(e.reduce((x, y) => x + (y - mean) ** 2, 0) / e.length);
  ok(Math.abs(mean) < 0.003 && sd > 0.15 && sd < 0.18, "Strenger Test: ETF schwankt um die eingetragene Rendite", [mean, sd]);
  ok(q(a, a.etf, 5, 0.01) < 0.7 && e.every(x => x > Math.log(0.399)), "Strenger Test: ETF-Einbrüche über 30 %", q(a, a.etf, 5, 0.01));
  // Der ETF-Faktor je Jahr wirkt in jedem Rechner genau auf die Rendite dieses Jahres, ein Faktor 1 ändert nichts
  const none = {}, all1 = {}, crash = {}; for (let y = cy; y < cy + 90; y++) all1[y] = 1; crash[cy + 3] = 0.6;
  const H = { btc: 0, btcSave: 0, etf: 100000, etfSave: 0, etfReturn: 5, other: 0, rent: 0, pension1: 0, need: 0, age: 40, retireAge: 60, planAge: 70, partner: false };
  const F = { calcMode: "exit", exitMode: "fixed", exitYear: cy + 20, age: 40, endAge: 70, btc: 0, saveRate: 0, etf: 100000, etfSave: 0, needMonthly: 0, etfReturn: 5 }, D = { rate: 0, etf: 100000, etfSave: 0, etfReturn: 5, years: 10, startYear: cy + 1 };
  for (const [n, run, v] of [["Haushaltsplan", x => BN.calc.haushalt.run(H, none, x), r => r.totals.wealthEnd], ["Haushaltsplan im Ruhestand", x => BN.calc.haushalt.run({ ...H, retireAge: 41 }, none, x), r => r.totals.wealthEnd],
    ["FIRE", x => BN.calc.fire.run(F, none, x), r => r.endValue], ["Sparplan", x => BN.calc.dca.run(D, none, x), r => r.etf.value]]) {
    const base = v(run()); near(v(run(all1)), base, 1e-12, n + ": ETF-Faktor 1 ändert nichts"); near(v(run(crash)), base * 0.6, 1e-9, n + ": ETF-Einbruch um 40 % in einem Jahr");
  }
  const n = []; const res = S.run(5, (ov, etf) => { n.push(etf); return { ok: ov[cy + 5] > 0 }; }, { N: 50 }); ok(res.rate === 1 && n.every(x => x === null), "Zufallstest um das Power Law: ETF ohne Schwankung");
  S.run(5, (ov, etf) => { n.push(etf); return { ok: true }; }, { N: 50, strict: true }); ok(n.length === 100 && n[99][cy + 5] > 0 && n[99][cy] > 0, "Strenger Test: jeder Verlauf hat ETF-Werte für jedes Jahr");
}

{ // Vergleich: ETF-Rendite pro Jahr wie im Sparplan-Rechner
  const v = BN.analysis.ratePath(100, 20, 7, null, 0)[19].value, g = Math.pow(1.07, 1 / 12);
  near(v, 100 * g * (Math.pow(1.07, 20) - 1) / (g - 1), 1e-9, "Altersvorsorge-Vergleich: 7 % im Jahr sind 7 %");
}

{ // Haushaltsplan: Immobilie verkaufen und zur Miete wohnen
  const H = BN.calc.haushalt, cy = m.currentYear(), X = cy + 10, at = (r, y) => r.rows.find(x => x.year === y), ym = m.D.today.toISOString().slice(0, 7);
  const b = { age: 41, retireAge: 51, planAge: 70, btc: 0, btcSave: 0, etf: 500000, etfSave: 0, etfReturn: 0, other: 0, rent: 0, pension1: 0, need: 1000, inflation: 0, loans: [] };
  const s = { sellHome: true, homeValue: 400000, homeGrowth: 0, sellCost: 5, homeRent: 1000, homeRentRise: 0 }, R = o => H.run(Object.assign({}, b, o));
  const loan = [{ id: "a", name: "Haus", balance: 240000, date: ym, rate: 0, payment: 1000, extras: [] }, { id: "b", name: "Auto", balance: 240000, date: ym, rate: 0, payment: 500, extras: [] }];
  const same = (x, y) => JSON.stringify(x.rows) === JSON.stringify(y.rows);
  ok(same(R({}), R({ ...s, sellHome: false })) && same(R({}), R({ ...s, homeValue: 0 })) && R({}).sale === null, "Verkauf: ausgeschaltet oder ohne Wert ändert sich nichts");
  let r = R(s); ok(r.sale.year === X && r.sale.net === 380000, "Verkauf: zum Ruhestand, Erlös nach Kosten", r.sale);
  near(r.totals.wealthEnd, 500000 + 380000 - r.rows.filter(x => x.retired).length * 24000, 1e-9, "Verkauf: Erlös und Miete im Endvermögen"); near(r.wealthRetire, 880000, 1e-9, "Verkauf: Vermögen zum Ruhestand mit Erlös");
  ok(R({ ...s, retireAge: 53 }).sale.year === X + 2 && R({ ...s, sellWhen: "year", sellYear: cy + 90 }).sale === null && R({ ...s, sellWhen: "year", sellYear: cy - 3 }).sale.year === cy + 1, "Verkauf: Jahr wandert mit, zu spät zählt nicht, vergangen wird nächstes Jahr");
  near(at(R({ ...s, homeCost: 200 }), X).need, 12 * 1800, 1e-9, "Verkauf: Eigentümerkosten fallen weg");
  near(at(R({ ...s, homeRentRise: 3 }), X + 2).homeRent, 12000 * Math.pow(1.03, 12), 1e-9, "Verkauf: Miete steigt mit eigenem Satz"); near(R({ ...s, homeGrowth: 2 }).sale.value, 400000 * Math.pow(1.02, 10), 1e-9, "Verkauf: Wertänderung bis zum Verkauf");
  // Kredite: nur der zugeordnete wird abgelöst, danach keine Rate mehr
  const owe = (o, y) => BN.kredit.retire({ ...b, ...o }, y, X + 19).list.find(x => x.it.id === "a").bal, d = owe({ loans: loan }, X);
  r = R({ ...s, loans: loan, homeLoans: ["a"] }); near(r.sale.debt, d, 1e-9, "Verkauf: Restschuld geht vom Erlös ab"); ok(r.sale.names.join() === "Haus" && at(r, X).loan === 6000 && r.loan.list.length === 1 && r.loan.sold, "Verkauf: nur der zugeordnete Kredit", [r.sale, at(r, X).loan]);
  ok(R({ ...s, loans: loan }).sale.names.length === 2 && at(R({ ...s, loans: loan }), X).loan === 0, "Verkauf: ohne Zuordnung alle Kredite"); near(R({ ...s, loans: loan, homeLoans: ["a"], loanMode: "off" }).sale.debt, d, 1e-9, "Verkauf: Restschuld zählt auch ohne Kreditraten im Plan");
  // Zinsloser Kredit: Zahlungen vor und mit dem Verkauf ergeben zusammen immer die Restschuld zum Ruhestand
  r = R({ ...s, sellWhen: "year", sellYear: X + 3, loans: loan, homeLoans: ["a"] }); near(r.sale.debt + [0, 1, 2].reduce((a, i) => a + at(r, X + i).loan - 6000, 0), d, 1e-9, "Verkauf im Ruhestand: Rate bis dahin, dann Ablösung"); near(r.loan.list.find(x => x.it.id === "a").pay, d, 1e-9, "Verkauf im Ruhestand: Überblick der Kredite");
  ok(R({ ...s, sellWhen: "year", sellYear: X + 3, loans: loan, loanMode: "payoff" }).sale.debt === 0 && at(R({ ...s, loans: loan, loanMode: "payoff" }), X).loan === 0, "Verkauf: nichts doppelt ablösen");
  // Verkauf vor dem Ruhestand: Miete gegen weggefallene Rate
  const early = { ...s, sellWhen: "year", sellYear: cy + 3, loans: loan, homeLoans: ["a"] }, y3 = cy + 3; r = R({ ...early, homeRent: 1500 });
  near(at(r, y3).wealth, 500000 + r.sale.net - 6000, 1e-9, "Verkauf vor dem Ruhestand: teurere Miete aus dem Vermögen"); near(at(R({ ...early, homeRent: 700 }), y3).wealth, 500000 + r.sale.net + 3600, 1e-9, "Verkauf vor dem Ruhestand: frei gewordenes Geld wird angelegt");
  r = R({ ...s, homeValue: 100000, loans: loan, homeLoans: ["a"] }); ok(r.sale.net < 0 && Math.abs(at(r, X).wealth - (500000 + r.sale.net - 24000 - 6000)) < 1e-6, "Verkauf: Restschuld über dem Erlös kommt aus dem Vermögen", r.sale);
  r = R({ ...s, sellTo: "other", otherReturn: 0 }); near(at(r, X).othValue, 380000, 1e-9, "Verkauf: Erlös in weitere Anlagen"); r = R({ ...s, sellTo: "btc" }); near(at(r, X).btc * at(r, X).price, 380000, 1e-9, "Verkauf: Erlös in Bitcoin");
  ok(BN.planhalt.hasBtc({ ...b, ...s, sellTo: "btc" }) && H.run(BN.planhalt.noBtc({ ...b, ...s, sellTo: "btc" })).rows.every(x => x.btc === 0), "Verkauf: „ganz ohne Bitcoin“ legt den Erlös in ETFs an");
  // Knappe Jahre: Ein sicherer Erlös, der noch kommt, zählt mit
  const cut = o => R({ ...s, etf: 150000, cutPct: 20, sellWhen: "year", sellYear: X + 3, homeRent: 500, ...o }); ok(cut({}).totals.cutYears === 0 && cut({ homeValue: 1000 }).totals.cutYears > 0, "Verkauf: knappe Jahre kennen den künftigen Erlös", [cut({}).totals.cutYears]);
  // Vorfälligkeitsentschädigung und Rücklage fürs Haus
  const net = (o, x) => R({ ...s, homeLoans: ["a"], loans: [Object.assign({}, loan[0], x)], ...o }).sale.net, n0 = net({}, { fixEnd: X + "-06" });
  near(net({ sellPenalty: 9000 }, { fixEnd: X + "-06" }), n0 - 9000, 1e-9, "Vorfälligkeit: zählt bei laufender Zinsbindung"); near(net({ sellPenalty: 9000 }, { fixEnd: X - 1 + "-12" }), n0, 1e-9, "Vorfälligkeit: nicht nach der Zinsbindung"); ok(R({ ...s, sellPenalty: 9000 }).sale.net === 380000, "Vorfälligkeit: nicht ohne Kredit");
  near(R({ ...s, homeFund: 20000 }).sale.net, 400000, 1e-9, "Rücklage: wird beim Verkauf frei"); near(at(R({ ...early, homeFundSave: 400 }), X - 1).wealth - at(R(early), X - 1).wealth, 4800 * (X - y3), 1e-9, "Rücklage: Rate geht bis zum Ruhestand in ETFs");
  near(R({ ...s, homeFundSave: 400 }).totals.wealthEnd, R(s).totals.wealthEnd, 1e-9, "Rücklage: Rate zählt im Ruhestand nicht");
  { const D = BN.anlageplan.clean({ pots: [{ id: "1", name: "Haus", use: "ausgabe", item: "x", rates: [{ id: "r", from: "2027-01", to: null, amount: 400 }] }, { id: "2", use: "kredit", item: "y", rates: [{ id: "q", from: "2027-01", to: null, amount: 600 }] }] }), f = BN.anlageplan.spendPots(D, [{ id: "x", type: "konto", value: 5000, date: "2026-12-29" }, { id: "y", type: "konto", value: 900, date: "2026-12-29" }], new Date("2026-12-29T00:00:00Z"));
    ok(f.have === 5000 && f.rate === 400 && f.names.join() === "Haus" && BN.anlageplan.spendPots(BN.anlageplan.clean(null), [], new Date()) === null, "Rücklage: nur Töpfe für spätere Ausgaben", f); }
  // Vergleich mit dem Behalten und höchste Miete
  const I = { ...b, ...s, etf: 300000, loans: loan, homeLoans: ["a"] }, c = BN.hausverkauf.compare(I), k = H.run({ ...I, sellHome: false }), left = BN.kredit.retire(k.input, X, k.endYear).left;
  near(c.keep.total, k.totals.wealthEndReal + 400000 - left, 1e-9, "Verkaufen oder behalten: Immobilie zählt beim Behalten"); ok(BN.hausverkauf.compare(b) === null, "Verkaufen oder behalten: nur mit Verkauf");
  const J = { ...b, ...s }, mr = BN.hausverkauf.maxRent(J); ok(H.run({ ...J, homeRent: mr }).ok && !H.run({ ...J, homeRent: mr + 10 }).ok, "Höchste Miete ist die Grenze", mr); ok(BN.hausverkauf.maxRent({ ...J, need: 1e6 }) === null, "Höchste Miete: reicht nie");
  // Angaben aus dem Gesamtvermögen
  const T = new Date("2026-12-29T00:00:00Z"), items = [{ id: "v", type: "immobilie", value: 900000, date: "2026-12", rent: 800 }, { id: "h", type: "immobilie", name: "Haus", value: 500000, date: "2026-12", growth: 0 }, { id: "k", type: "kredit", linkTo: "h", balance: 1000, payment: 10, date: "2026-12" }, { id: "l", type: "kredit", linkTo: "v", balance: 1000, payment: 10, date: "2026-12" }];
  const hm = BN.vermoegen.homeForCalc({ items }, T); ok(hm.value === 500000 && hm.growth === null && hm.loans.join() === "k", "Verkauf: selbst bewohnte Immobilie mit ihrem Kredit", hm);
  ok(BN.vermoegen.homeForCalc({ items: items.slice(0, 1) }, T) === null && BN.vermoegen.homeForCalc({ items: [items[1]] }, T).loans === null, "Verkauf: keine eigene Immobilie, kein zugeordneter Kredit");
}

console.log(fails ? fails + " von " + count + " Prüfungen fehlgeschlagen" : count + " Prüfungen, 0 Fehler");
process.exit(fails ? 1 : 0);
