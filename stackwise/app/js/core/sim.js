/* Monte Carlo: 10.000 Kurspfade (Jahreswerte am 1.1.). Ohne DOM.
   Zwei Arten: um das Power Law (paths) und streng (strict), wo das Power Law nicht gelten muss und auch ETFs schwanken. */
(function (root) {
  var BN = root.BN = root.BN || {};
  var M = function () { return BN.model; };

  function rng(seed) { // mulberry32
    var a = seed >>> 0;
    return function () { a = (a + 0x6D2B79F5) >>> 0; var t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function normal(r) { var u = 1 - r(), v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
  function studentT(r, nu) { // skaliert auf Varianz 1
    var z = normal(r), c = 0; for (var i = 0; i < nu; i++) { var n = normal(r); c += n * n; }
    return z / Math.sqrt(c / nu) * Math.sqrt((nu - 2) / nu);
  }

  // Dasselbe für ν = 4, schneller: Die Summe von vier quadrierten Normalwerten ist genau −2·ln(u1·u2)
  function studentT4(r) { return normal(r) / Math.sqrt(-Math.log((1 - r()) * (1 - r()))); }

  // AR(1)-Kalibrierung: monatliche Abweichungen x = ln(P/Fair) seit 2013, hochgerechnet auf Jahresschritte
  function calibrate() {
    var m = M(), xs = [], dEnd = m.todayDay();
    for (var d = m.jan1(2013); d <= dEnd; d += 30.44) xs.push(Math.log(m.histUSD(d) / m.fairUSD(d)));
    var n = xs.length - 1; if (n < 24) return { phi: 0.4, sigma: 0.6, mu: 0 };
    var mu = xs.reduce(function (a, b) { return a + b; }, 0) / xs.length, sxx = 0, sxy = 0;
    for (var i = 0; i < n; i++) { sxx += (xs[i] - mu) * (xs[i] - mu); sxy += (xs[i] - mu) * (xs[i + 1] - mu); }
    var pm = Math.min(0.99, Math.max(0.5, sxy / sxx)), ss = 0;
    for (i = 0; i < n; i++) { var e = (xs[i + 1] - mu) - pm * (xs[i] - mu); ss += e * e; }
    var sm = Math.sqrt(ss / (n - 1));
    var phi = Math.pow(pm, 12), sigma = sm * Math.sqrt((1 - Math.pow(pm, 24)) / (1 - pm * pm));
    if (!isFinite(sigma) || sigma <= 0) { phi = 0.4; sigma = 0.6; }
    // Jahres-Sigma leicht gedämpft (Kalibrierung gegen Referenzszenarien)
    // Feste Jahresparameter: Mean-Reversion φ = 0,5, Streuung σ = 0,5 (Student-t, ν = 4).
    // Abgestimmt auf die Schwankung seit 2013 und auf Referenzszenarien (Zielkurs-Wahrscheinlichkeiten, BBD-Erfolgsquote).
    phi = 0.5; sigma = 0.5;
    return { phi: phi, sigma: sigma, mu: mu, monthlyPhi: pm, monthlySigma: sm };
  }

  var cache = null;
  /* Erzeugt N Pfade für Jahre cy..cy+H (Index 0 = aktuelles Jahr = Spot). Ergebnis gecacht (gleiche Pfade für alle Vergleiche). */
  function paths(H, N, seed) {
    N = N || 10000; H = Math.max(1, Math.min(80, H || 40)); seed = seed || 20261220;
    var m = M(), cy = m.currentYear();
    var key = [H, N, seed, cy, m.todayDay(), m.D.spot.USD, m.PL.floor, m.PL.cap].join("|");
    if (cache && cache.key === key) return cache;
    var cal = BN.sim.calibrate(), r = rng(seed), lo = Math.log(m.PL.floor), hi = Math.log(m.PL.cap);
    var W = H + 1, out = new Float32Array(N * W), fairY = [];
    for (var k = 0; k < W; k++) fairY.push(m.fairUSD(m.jan1(cy + k)));
    var x0 = Math.log(m.D.spot.USD / m.fairUSD(m.todayDay()));
    for (var p = 0; p < N; p++) {
      var x = x0, o = p * W; out[o] = m.D.spot.USD;
      for (k = 1; k < W; k++) {
        // Jeder Schritt = ein Jahr ab heute; Index k gilt als Jahreswert des Jahres (aktuelles Jahr + k)
        var ph = cal.phi, sg = cal.sigma;
        x = cal.mu + ph * (x - cal.mu) + sg * studentT(r, 4);
        if (x < lo) x = lo; else if (x > hi) x = hi;
        out[o + k] = fairY[k] * Math.exp(x);
      }
    }
    cache = { key: key, N: N, H: H, W: W, startYear: cy, usd: out, cal: cal };
    return cache;
  }
  /* Strenger Zufallstest: Das Power Law ist nur eine Möglichkeit. Je Verlauf
     - wächst der Fair Value ab heute mit einem Anteil g des Power Law, g gleichverteilt von 0 (gar nicht mehr) bis 1 (wie bisher),
     - liegt der Kurs beliebig tief, ohne unteres Band, und nähert sich dem Trend nur langsam (φ = 0,8 je Jahr, Streuung σ = 0,6),
     - schwankt der ETF: im Mittel die eingetragene Rendite, Streuung 17 % im Jahr mit seltenen Einbrüchen (Student-t, ν = 4), in Teilen
       zusammen mit Bitcoin (Korrelation 0,3),
     - schwanken Anleihen um 6 % im Jahr, unabhängig vom Rest. Tagesgeld schwankt nicht.
     Gewählte Annahmen, bewusst vorsichtiger als die Vergangenheit, keine Schätzung. etf[p·W + k] = Faktor auf die ETF-Rendite im Jahr cy + k. */
  var STRICT = { phi: 0.8, sigma: 0.6, etf: 0.17, rho: 0.3, min: 0.4, max: 1.6, bond: 0.06 };
  var strictCache = null;
  function strict(H, N, seed) {
    N = N || 10000; H = Math.max(1, Math.min(80, H || 40)); seed = seed || 20261228;
    var m = M(), cy = m.currentYear(), key = [H, N, seed, cy, m.todayDay(), m.D.spot.USD, m.PL.cap].join("|");
    if (strictCache && strictCache.key === key) return strictCache;
    var S = STRICT, mu = BN.sim.calibrate().mu, r = rng(seed), hi = Math.log(m.PL.cap), W = H + 1, usd = new Float32Array(N * W), etf = new Float32Array(N * W), shake = new Float32Array(N * W), trend = new Float32Array(N), bond = new Float32Array(N * W), rb = rng(seed + 1), grow = [], k;
    var f0 = Math.log(m.fairUSD(m.todayDay())), x0 = Math.log(m.D.spot.USD) - f0, own = Math.sqrt(1 - S.rho * S.rho);
    for (k = 0; k < W; k++) grow.push(Math.log(m.fairUSD(m.jan1(cy + k))) - f0);
    for (k = 0; k < N * W; k++) bond[k] = Math.exp(S.bond * normal(rb));   // eigener Zufall, damit die übrigen Verläufe gleich bleiben
    for (var p = 0; p < N; p++) {
      var g = trend[p] = r(), x = x0, s = 0, o = p * W; usd[o] = m.D.spot.USD;
      for (k = 1; k <= W; k++) {
        var tb = studentT4(r), te = S.rho * tb + own * studentT4(r);
        etf[o + k - 1] = Math.max(S.min, Math.min(S.max, Math.exp(S.etf * te)));   // der Schritt zum 1.1. des Jahres cy + k fällt in das Jahr davor
        if (k === W) break;
        x = Math.min(hi, mu + S.phi * (x - mu) + S.sigma * tb);
        shake[o + k] = s = S.phi * s + S.sigma * tb;
        usd[o + k] = Math.exp(f0 + g * grow[k] + x);
      }
    }
    strictCache = { key: key, N: N, H: H, W: W, startYear: cy, usd: usd, etf: etf, bond: bond, trend: trend, shake: shake };
    return strictCache;
  }
  // ETF-Faktoren des Pfads p je Jahr, null ohne Schwankung. bond darin = Faktoren für Anleihen. vol = andere Schwankung der ETFs in % im Jahr
  function pathEtf(P, p, vol) {
    if (!P.etf) return null;
    var o = {}, base = p * P.W, e = vol == null ? 1 : vol / 100 / STRICT.etf;
    for (var k = 0; k < P.W; k++) o[P.startYear + k] = e === 1 ? P.etf[base + k] : Math.pow(P.etf[base + k], e);
    if (P.bond) { o.bond = {}; for (k = 0; k < P.W; k++) o.bond[P.startYear + k] = P.bond[base + k]; }
    return o;
  }
  // Pfad p als Funktion jahr -> USD (für Rechner: opt.override)
  function pathOverride(P, p) {
    var o = {}, base = p * P.W;
    for (var k = 0; k < P.W; k++) o[P.startYear + k] = P.usd[base + k];
    return o;
  }
  /* Dieselben Schwankungen wie im strengen Verlauf p, aber mit festem Trend: Er steigt vom heutigen Kurs aus jedes Jahr um rate %.
     Die Hälfte der Kurse liegt also über diesem Trend, die Hälfte darunter. */
  function steadyOverride(P, p, rate) {
    var o = {}, base = p * P.W, m = M();
    for (var k = 0; k < P.W; k++) o[P.startYear + k] = m.D.spot.USD * (k ? m.ownFactor(rate, m.jan1(P.startYear + k) - m.todayDay()) * Math.exp(P.shake[base + k]) : 1);
    return o;
  }
  /* Dieselben Schwankungen um einen beliebigen Kursverlauf ohne Zufall: opt wie bei BN.model.priceUSD, vol = Schwankung von Bitcoin in % im Jahr.
     trendOf rechnet den Verlauf einmal aus, shakenOverride legt die Schwankungen des strengen Verlaufs p darum. Heute gilt immer der echte Kurs. */
  function trendOf(P, opt) { return Array.from({ length: P.W }, function (_, k) { return k ? M().priceUSD(P.startYear + k, opt) : M().D.spot.USD; }); }
  function shakenOverride(P, p, trend, vol) {
    var o = {}, base = p * P.W, e = vol / 100 / STRICT.sigma;
    for (var k = 0; k < P.W; k++) o[P.startYear + k] = trend[k] * Math.exp(e * P.shake[base + k]);
    return o;
  }
  function percentiles(P, qs) {
    qs = qs || [0.1, 0.25, 0.5, 0.75, 0.9];
    var res = qs.map(function () { return []; }), col = new Float32Array(P.N);
    for (var k = 0; k < P.W; k++) {
      for (var p = 0; p < P.N; p++) col[p] = P.usd[p * P.W + k];
      col.sort();
      qs.forEach(function (q, i) { res[i].push(col[Math.min(P.N - 1, Math.floor(q * P.N))]); });
    }
    return { years: Array.from({ length: P.W }, function (_, k) { return P.startYear + k; }), q: qs, v: res };
  }
  /* Bewertet einen Plan auf allen Pfaden.
     evalFn(override, etf) -> {ok:boolean, value:number[] (Wert je Jahr, optional)}; opts.strict = strenge Verläufe
     Ergebnis: Quote, Perzentile der value-Reihen, Beispielpfade. */
  function run(H, evalFn, opts) {
    opts = opts || {};
    var P = (opts.strict ? strict : paths)(H, opts.N, opts.seed), ok = 0, vals = [], finals = [], by = P.trend ? [0, 0, 0] : null, all = [0, 0, 0];
    for (var p = 0; p < P.N; p++) {
      var r = evalFn(pathOverride(P, p), pathEtf(P, p));
      if (r.ok) ok++;
      if (by) { var b = Math.min(2, Math.floor(P.trend[p] * 3)); all[b]++; if (r.ok) by[b]++; }
      if (r.value) { vals.push(r.value); finals.push({ p: vals.length - 1, v: r.value[r.value.length - 1] }); }
    }
    var out = { rate: ok / P.N, N: P.N, cal: P.cal };
    if (by) out.byTrend = by.map(function (n, i) { return all[i] ? n / all[i] : null; });   // Quote je Drittel: Bitcoin wächst kaum noch, etwa halb so stark, fast wie bisher
    if (vals.length) {
      var L = vals[0].length, q = [[], [], [], [], []], col = new Float64Array(vals.length);
      for (var k = 0; k < L; k++) {
        for (var i = 0; i < vals.length; i++) col[i] = vals[i][k];
        col.sort();
        [0.1, 0.25, 0.5, 0.75, 0.9].forEach(function (qq, j) { q[j].push(col[Math.floor(qq * (vals.length - 1))]); });
      }
      finals.sort(function (a, b) { return a.v - b.v; });
      out.q = q; out.good = vals[finals[Math.floor(0.9 * (finals.length - 1))].p]; out.bad = vals[finals[Math.floor(0.1 * (finals.length - 1))].p];
    }
    return out;
  }

  BN.sim = { rng: rng, calibrate: calibrate, paths: paths, strict: strict, STRICT: STRICT, pathEtf: pathEtf, pathOverride: pathOverride, steadyOverride: steadyOverride, trendOf: trendOf, shakenOverride: shakenOverride, percentiles: percentiles, run: run };
})(typeof window !== "undefined" ? window : globalThis);
