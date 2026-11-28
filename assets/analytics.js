/* 台股資金脈動 — analysis engine (pure functions, no DOM).
   Loaded in the browser as window.TFA; also usable from Node for tests (module.exports). */
(function (root) {
  "use strict";

  // ---------------- basic statistics ----------------
  const isNum = (v) => typeof v === "number" && isFinite(v);
  const mean = (xs) => { const v = xs.filter(isNum); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN; };
  function sd(xs) {
    const v = xs.filter(isNum); if (v.length < 2) return NaN;
    const m = mean(v); return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length - 1));
  }
  function corr(x, y) {
    const p = []; for (let i = 0; i < x.length; i++) if (isNum(x[i]) && isNum(y[i])) p.push([x[i], y[i]]);
    if (p.length < 3) return { r: NaN, n: p.length };
    const mx = mean(p.map((q) => q[0])), my = mean(p.map((q) => q[1]));
    let sxy = 0, sxx = 0, syy = 0;
    for (const [a, b] of p) { sxy += (a - mx) * (b - my); sxx += (a - mx) ** 2; syy += (b - my) ** 2; }
    return { r: sxx && syy ? sxy / Math.sqrt(sxx * syy) : NaN, n: p.length };
  }
  function tStat(xs) { const v = xs.filter(isNum); const s = sd(v); return v.length > 1 && s > 0 ? mean(v) / (s / Math.sqrt(v.length)) : NaN; }
  function summary(xs) {
    const v = xs.filter(isNum);
    return { n: v.length, mean: mean(v), hit: v.length ? v.filter((x) => x > 0).length / v.length : NaN, t: tStat(v) };
  }
  /** Welch two-sample t for difference in means. */
  function welch(a, b) {
    const x = a.filter(isNum), y = b.filter(isNum);
    if (x.length < 2 || y.length < 2) return NaN;
    const se = Math.sqrt(sd(x) ** 2 / x.length + sd(y) ** 2 / y.length);
    return se > 0 ? (mean(x) - mean(y)) / se : NaN;
  }
  /** Percentile rank (0–1) of value v within array (ties count half). */
  function pctRank(arr, v) {
    const a = arr.filter(isNum); if (!a.length || !isNum(v)) return NaN;
    let lo = 0, eq = 0; for (const x of a) { if (x < v) lo++; else if (x === v) eq++; }
    return (lo + eq / 2) / a.length;
  }

  // ---------------- series helpers ----------------
  function rollingSum(arr, n) {
    const out = new Array(arr.length).fill(null);
    for (let i = n - 1; i < arr.length; i++) {
      let s = 0, ok = true;
      for (let j = i - n + 1; j <= i; j++) { if (!isNum(arr[j])) { ok = false; break; } s += arr[j]; }
      out[i] = ok ? s : null;
    }
    return out;
  }
  /** z-score of x[i] against the previous n observations (no look-ahead). */
  function trailingZ(arr, n) {
    const out = new Array(arr.length).fill(null);
    for (let i = n; i < arr.length; i++) {
      const w = arr.slice(i - n, i), m = mean(w), s = sd(w);
      out[i] = isNum(arr[i]) && s > 0 ? (arr[i] - m) / s : null;
    }
    return out;
  }
  /** Percentile of x[i] within the trailing window [i-n+1, i] (needs minObs). */
  function trailingPct(arr, n, minObs) {
    const out = new Array(arr.length).fill(null);
    for (let i = 0; i < arr.length; i++) {
      const w = arr.slice(Math.max(0, i - n + 1), i + 1).filter(isNum);
      out[i] = w.length >= minObs && isNum(arr[i]) ? pctRank(w, arr[i]) : null;
    }
    return out;
  }
  const pctChange = (arr, k) => arr.map((v, i) => (i >= k && isNum(v) && isNum(arr[i - k]) && arr[i - k] ? v / arr[i - k] - 1 : null));
  const diff = (arr, k) => arr.map((v, i) => (i >= k && isNum(v) && isNum(arr[i - k]) ? v - arr[i - k] : null));

  /** Flow series for an investor group key: f | t | dl | other | inst */
  const flowOf = (r, who) => (who === "inst" ? r.f + r.t + r.dl : r[who]);

  /** Prepare common derived arrays from daily rows. */
  function derive(rows) {
    const close = rows.map((r) => r.close);
    const ret = close.map((c, i) => (i ? c / close[i - 1] - 1 : null));
    const turnover = rows.map((r) => r.turnover);
    return { close, ret, turnover, n: rows.length };
  }

  /** Forward return entering at close[i+1], holding h days (signal known after close i). */
  function fwdRet(close, i, h) {
    const a = close[i + 1], b = close[i + 1 + h];
    return isNum(a) && isNum(b) ? b / a - 1 : null;
  }

  /** k-day net flow ÷ k-day turnover. */
  function flowRatio(rows, who, k) {
    const f = rollingSum(rows.map((r) => flowOf(r, who)), k);
    const t = rollingSum(rows.map((r) => r.turnover), k);
    return f.map((v, i) => (isNum(v) && isNum(t[i]) && t[i] ? v / t[i] : null));
  }

  // ---------------- descriptive methods ----------------
  /** Current consecutive buy/sell streak per group. */
  function streak(rows, who) {
    const v = rows.map((r) => flowOf(r, who));
    if (!v.length) return null;
    const sign = Math.sign(v.at(-1));
    let len = 0, sum = 0;
    for (let i = v.length - 1; i >= 0 && Math.sign(v[i]) === sign && sign !== 0; i--) { len++; sum += v[i]; }
    return { sign, len, sum };
  }

  /** Days where foreign and trust trade in opposite directions (土洋對作). */
  function divergence(rows) {
    const opp = rows.filter((r) => r.f * r.t < 0);
    return {
      n: rows.length, opposite: opp.length,
      tBuyFSell: opp.filter((r) => r.t > 0).length,
      fBuyTSell: opp.filter((r) => r.f > 0).length,
    };
  }

  /** Large-flow anomalies: daily flow ratio z-score vs trailing 60 days. */
  function anomalies(rows, who, win = 60, th = 2) {
    const ratio = rows.map((r) => (r.turnover ? flowOf(r, who) / r.turnover : null));
    const z = trailingZ(ratio, win);
    return { ratio, z, events: rows.map((r, i) => ({ i, d: r.d, z: z[i], ratio: ratio[i], flow: flowOf(r, who) })).filter((e) => isNum(e.z) && Math.abs(e.z) >= th) };
  }

  /** Foreign combined exposure: cumulative cash net buy + futures OI notional (億元). TXF = 200 TWD/point. */
  function foreignCombined(rows) {
    let cum = 0;
    return rows.map((r) => {
      cum += r.f || 0;
      const fut = isNum(r.fut_f) ? (r.fut_f * r.close * 200) / 1e8 : null;
      return { d: r.d, cash: cum, fut, total: isNum(fut) ? cum + fut : null };
    });
  }

  /** Deleveraging days: index falls and margin balance drops ≥ th (fraction). */
  function deleverage(rows, th = 0.015) {
    const out = [];
    for (let i = 1; i < rows.length; i++) {
      const a = rows[i - 1].margin, b = rows[i].margin;
      if (!isNum(a) || !isNum(b)) continue;
      const chg = b / a - 1;
      if (chg <= -th && rows[i].chg_pct < 0) out.push({ d: rows[i].d, chg, idx: rows[i].chg_pct / 100, i });
    }
    return out;
  }

  /** 券資比 = short units / margin units. */
  const shortMarginRatio = (rows) => rows.map((r) => (isNum(r.short) && isNum(r.margin_units) && r.margin_units ? r.short / r.margin_units : null));

  /** Rolling correlation between two arrays over window n. */
  function rollingCorr(x, y, n) {
    return x.map((_, i) => (i >= n - 1 ? corr(x.slice(i - n + 1, i + 1), y.slice(i - n + 1, i + 1)).r : null));
  }

  /**
   * Fund-flow thermometer (0–100). Each component's percentile within its trailing
   * 120-day window (min 40 obs); no look-ahead. Higher = stronger inflow.
   */
  function thermometer(rows, win = 120, minObs = 40) {
    const fx = rows.map((r) => r.fx ?? null);
    const comps = [
      { k: "f20", name: "外資 20 日淨買超／成交值", v: flowRatio(rows, "f", 20) },
      { k: "t20", name: "投信 20 日淨買超／成交值", v: flowRatio(rows, "t", 20) },
      { k: "fut", name: "外資台指期淨未平倉", v: rows.map((r) => r.fut_f ?? null) },
      { k: "twd", name: "新台幣 20 日升值幅度", v: pctChange(fx, 20).map((x) => (isNum(x) ? -x : null)) },
    ];
    comps.forEach((c) => (c.p = trailingPct(c.v, win, minObs)));
    const score = rows.map((_, i) => {
      const ps = comps.map((c) => c.p[i]);
      return ps.every(isNum) ? mean(ps) * 100 : null;
    });
    const lev = trailingPct(pctChange(rows.map((r) => r.margin ?? null), 20), win, minObs).map((p) => (isNum(p) ? p * 100 : null));
    return { comps, score, leverage: lev };
  }

  // ---------------- research methods ----------------
  /** Quintile analysis of k-day flow ratio vs forward h-day return. */
  function quintiles(rows, who, k, h, nq = 5) {
    const { close } = derive(rows);
    const ratio = flowRatio(rows, who, k);
    const obs = [];
    for (let i = 0; i < rows.length; i++) { const r = fwdRet(close, i, h); if (isNum(ratio[i]) && isNum(r)) obs.push({ s: ratio[i], r }); }
    obs.sort((a, b) => a.s - b.s);
    const groups = [];
    for (let q = 0; q < nq; q++) {
      const g = obs.slice(Math.floor((q * obs.length) / nq), Math.floor(((q + 1) * obs.length) / nq));
      groups.push({ q: q + 1, n: g.length, sLo: g[0]?.s, sHi: g.at(-1)?.s, sMean: mean(g.map((o) => o.s)), ...summary(g.map((o) => o.r)) });
    }
    const top = obs.slice(Math.floor(((nq - 1) * obs.length) / nq)).map((o) => o.r);
    const bot = obs.slice(0, Math.floor(obs.length / nq)).map((o) => o.r);
    const rank = corr(obs.map((_, i) => i), obs.map((o) => o.r));
    return { groups, spread: mean(top) - mean(bot), spreadT: welch(top, bot), n: obs.length, rankCorr: rank.r };
  }

  /** Cross-correlation corr(flowRatio_t, ret_{t+k}) for k in [-L, L]. */
  function leadLag(rows, who, L = 10) {
    const { ret } = derive(rows);
    const x = rows.map((r) => (r.turnover ? flowOf(r, who) / r.turnover : null));
    const out = [];
    for (let k = -L; k <= L; k++) {
      const xs = [], ys = [];
      for (let t = 0; t < rows.length; t++) { const j = t + k; if (j >= 0 && j < rows.length) { xs.push(x[t]); ys.push(ret[j]); } }
      const c = corr(xs, ys);
      out.push({ k, r: c.r, n: c.n, band: 1.96 / Math.sqrt(c.n) });
    }
    return out;
  }

  /** Event study around large-flow days (|z| ≥ th vs trailing 60d), de-clustered by `gap` days. */
  function eventStudy(rows, who, th = 2, pre = 5, post = 10, gap = 5) {
    const { close } = derive(rows);
    const { z } = anomalies(rows, who, 60, th);
    const pick = (sign) => {
      const ev = []; let last = -Infinity;
      for (let i = 0; i < rows.length; i++) {
        if (!isNum(z[i]) || Math.sign(z[i]) !== sign || Math.abs(z[i]) < th) continue;
        if (i - last < gap) continue;
        last = i; ev.push(i);
      }
      const path = [];
      for (let tau = -pre; tau <= post; tau++) {
        const xs = ev.map((i) => (i + tau >= 0 && i + tau < close.length ? close[i + tau] / close[i] - 1 : null));
        path.push({ tau, mean: mean(xs), n: xs.filter(isNum).length });
      }
      const post5 = ev.map((i) => (i + 5 < close.length ? close[i + 5] / close[i] - 1 : null));
      return { events: ev.map((i) => rows[i].d), path, post5: summary(post5) };
    };
    return { buy: pick(1), sell: pick(-1) };
  }

  /** Threshold test (k-day flow ratio ≥ th), overlapping and non-overlapping samples. */
  function threshold(rows, who, th, h, k = 5) {
    const { close } = derive(rows);
    const ratio = flowRatio(rows, who, k);
    const obs = [];
    for (let i = 0; i < rows.length; i++) { const r = fwdRet(close, i, h); if (isNum(ratio[i]) && isNum(r)) obs.push({ i, s: ratio[i], r }); }
    const nonOverlap = (list) => { const out = []; let next = -1; for (const o of list) if (o.i >= next) { out.push(o); next = o.i + h; } return out; };
    return [
      { key: "buy", sel: (o) => o.s >= th },
      { key: "sell", sel: (o) => o.s <= -th },
      { key: "all", sel: () => true },
    ].map((g) => { const a = obs.filter(g.sel); return { key: g.key, all: summary(a.map((o) => o.r)), nov: summary(nonOverlap(a).map((o) => o.r)) }; });
  }

  // ----- OLS with Newey-West standard errors -----
  function inv(M) {
    const n = M.length, A = M.map((r, i) => [...r, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))]);
    for (let c = 0; c < n; c++) {
      let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
      if (Math.abs(A[p][c]) < 1e-12) return null;
      [A[c], A[p]] = [A[p], A[c]];
      const d = A[c][c]; for (let j = 0; j < 2 * n; j++) A[c][j] /= d;
      for (let r = 0; r < n; r++) if (r !== c) { const f = A[r][c]; for (let j = 0; j < 2 * n; j++) A[r][j] -= f * A[c][j]; }
    }
    return A.map((r) => r.slice(n));
  }
  function ols(X, y, nwLag) {
    const n = X.length, p = X[0].length;
    const XtX = Array.from({ length: p }, (_, a) => Array.from({ length: p }, (_, b) => X.reduce((s, r) => s + r[a] * r[b], 0)));
    const XtXi = inv(XtX); if (!XtXi) return null;
    const Xty = Array.from({ length: p }, (_, a) => X.reduce((s, r, i) => s + r[a] * y[i], 0));
    const beta = XtXi.map((row) => row.reduce((s, v, j) => s + v * Xty[j], 0));
    const e = y.map((yi, i) => yi - X[i].reduce((s, v, j) => s + v * beta[j], 0));
    const S = Array.from({ length: p }, () => new Array(p).fill(0));
    for (let l = 0; l <= nwLag; l++) {
      const w = l === 0 ? 1 : 1 - l / (nwLag + 1);
      for (let t = l; t < n; t++) for (let a = 0; a < p; a++) for (let b = 0; b < p; b++) {
        const v = X[t][a] * e[t] * X[t - l][b] * e[t - l];
        S[a][b] += l === 0 ? v : w * (v + X[t - l][a] * e[t - l] * X[t][b] * e[t]);
      }
    }
    const V = XtXi.map((r) => S[0].map((_, j) => r.reduce((s, v, k) => s + v * S[k].reduce((ss, sv, m) => ss + sv * XtXi[m][j], 0), 0)));
    const se = V.map((r, i) => Math.sqrt(Math.max(r[i], 0)));
    const ym = mean(y), sst = y.reduce((s, v) => s + (v - ym) ** 2, 0), sse = e.reduce((s, v) => s + v * v, 0);
    return { beta, se, t: beta.map((b, i) => b / se[i]), r2: 1 - sse / sst, n };
  }

  /** Multi-factor regression of forward h-day return (%) on standardized 5-day factors. */
  function regression(rows, h) {
    const { close } = derive(rows);
    const fac = [
      { k: "f5", name: "外資 5 日淨買超／成交值", v: flowRatio(rows, "f", 5) },
      { k: "t5", name: "投信 5 日淨買超／成交值", v: flowRatio(rows, "t", 5) },
      { k: "fut5", name: "外資台指期淨未平倉 5 日變化", v: diff(rows.map((r) => r.fut_f ?? null), 5) },
      { k: "mg5", name: "融資餘額 5 日變化率", v: pctChange(rows.map((r) => r.margin ?? null), 5) },
      { k: "fx5", name: "美元兌台幣 5 日變化率", v: pctChange(rows.map((r) => r.fx ?? null), 5) },
      { k: "mom5", name: "指數過去 5 日報酬（對照）", v: pctChange(close, 5) },
    ];
    const idx = [];
    for (let i = 0; i < rows.length; i++) if (fac.every((f) => isNum(f.v[i])) && isNum(fwdRet(close, i, h))) idx.push(i);
    if (idx.length < 30) return null;
    const stats = fac.map((f) => { const xs = idx.map((i) => f.v[i]); return { m: mean(xs), s: sd(xs) }; });
    const X = idx.map((i) => [1, ...fac.map((f, j) => (f.v[i] - stats[j].m) / stats[j].s)]);
    const y = idx.map((i) => fwdRet(close, i, h) * 100);
    const res = ols(X, y, h);
    if (!res) return null;
    return { ...res, factors: fac.map((f, j) => ({ k: f.k, name: f.name, beta: res.beta[j + 1], t: res.t[j + 1] })), intercept: res.beta[0] };
  }

  /** Monthly regime test: M1B − M2 yoy gap sign vs next-month index return (central-bank monthly index). */
  function moneyRegime(macroRows) {
    const m = macroRows.filter((r) => isNum(r.m1b_yoy) && isNum(r.m2_yoy) && isNum(r.twii));
    const pos = [], neg = [];
    for (let i = 0; i + 1 < m.length; i++) {
      const r = m[i + 1].twii / m[i].twii - 1;
      (m[i].m1b_yoy - m[i].m2_yoy > 0 ? pos : neg).push(r);
    }
    const all = pos.concat(neg);
    return { pos: summary(pos), neg: summary(neg), all: summary(all), diffT: welch(pos, neg), from: m[0]?.m, to: m.at(-1)?.m };
  }

  const TFA = {
    isNum, mean, sd, corr, tStat, summary, welch, pctRank, rollingSum, trailingZ, trailingPct, pctChange, diff,
    flowOf, derive, fwdRet, flowRatio, streak, divergence, anomalies, foreignCombined, deleverage, shortMarginRatio,
    rollingCorr, thermometer, quintiles, leadLag, eventStudy, threshold, ols, regression, moneyRegime,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = TFA;
  else root.TFA = TFA;
})(typeof window !== "undefined" ? window : globalThis);
