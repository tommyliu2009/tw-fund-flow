/* 台股資金脈動 — UI. Data: data/daily.json, data/macro.json, data/meta.json. Analysis: assets/analytics.js (window.TFA) */
(() => {
  "use strict";
  const A = window.TFA;

  const S = {
    daily: [], macro: null, meta: {}, thermo: null,
    range: "3M", flowMode: "daily", page: 0,
    series: { f: true, t: true, dl: true, other: false },
    charts: {},
  };
  const SERIES = [
    { k: "f", name: "外陸資", color: "--s-f" },
    { k: "t", name: "投信", color: "--s-t" },
    { k: "dl", name: "自營商", color: "--s-dl" },
    { k: "other", name: "非三大法人", color: "--s-o" },
  ];
  const WHO = { f: "外陸資", t: "投信", dl: "自營商", inst: "三大法人合計", other: "非三大法人" };
  const PAGE = 20;
  const $ = (s) => document.querySelector(s);
  const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
  const isNum = (v) => typeof v === "number" && isFinite(v);

  // ---------- formatting ----------
  const nf = (d) => new Intl.NumberFormat("zh-TW", { minimumFractionDigits: d, maximumFractionDigits: d });
  const f0 = nf(0), f1 = nf(1), f2 = nf(2), f3 = nf(3);
  const signed = (v, fmt = f1) => (!isNum(v) ? "–" : (v > 0 ? "+" : "") + fmt.format(v));
  const cls = (v) => (v > 0 ? "pos" : v < 0 ? "neg" : "");
  const yi = (v) => (!isNum(v) ? "–" : Math.abs(v) >= 10000 ? signed(v / 10000, f2) + " 兆" : signed(v) + " 億");
  const pct = (v, d = 2) => (!isNum(v) ? "–" : signed(v * 100, nf(d)) + "%");
  const tf = (v) => (!isNum(v) ? "–" : f2.format(v));
  const slash = (d) => d.replaceAll("-", "/");
  const sigTag = (n, t) => (n < 20 ? `<span class="tag muted">樣本不足</span>` : Math.abs(t) >= 2 ? `<span class="tag hot">|t| ≥ 2</span>` : `<span class="tag">不顯著</span>`);

  // ---------- data ----------
  async function load() {
    const get = (p) => fetch(p, { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null));
    const [daily, macro, meta] = await Promise.all([get("data/daily.json"), get("data/macro.json"), get("data/meta.json")]);
    S.daily = (daily || []).filter((r) => r.close != null && r.f != null);
    S.macro = macro; S.meta = meta || {};
    S.thermo = A.thermometer(S.daily);
  }

  /** Index range [from, to) into S.daily for the selected period. */
  function rangeIdx() {
    const rows = S.daily;
    if (!rows.length) return [0, 0];
    if (S.range === "ALL") return [0, rows.length];
    const last = rows.at(-1).d;
    let from;
    if (S.range === "YTD") from = `${last.slice(0, 4)}-01-01`;
    else { const d = new Date(last); d.setMonth(d.getMonth() - { "1M": 1, "3M": 3, "6M": 6 }[S.range]); from = d.toISOString().slice(0, 10); }
    const i = rows.findIndex((r) => r.d > from);
    return [i < 0 ? 0 : i, rows.length];
  }
  const rangeRows = () => S.daily.slice(...rangeIdx());

  // ---------- KPIs ----------
  const kpi = (k, v, d, vc = "") => `<div class="kpi"><div class="k">${k}</div><div class="v ${vc}">${v}</div><div class="d">${d}</div></div>`;
  function renderKpis() {
    const r = S.daily.at(-1), p = S.daily.at(-2);
    if (!r) { $("#kpis").innerHTML = kpi("資料", "尚無資料", ""); return; }
    const smr = A.shortMarginRatio([r])[0];
    $("#kpis").innerHTML = [
      kpi("加權指數", f2.format(r.close), `<span class="${cls(r.chg_pct)}">${signed(r.chg_pct, f2)}%</span>・成交 ${f0.format(r.turnover)} 億`),
      kpi("外陸資買賣超", yi(r.f), `占成交值 ${pct(r.f / r.turnover)}`, cls(r.f)),
      kpi("投信買賣超", yi(r.t), `占成交值 ${pct(r.t / r.turnover)}`, cls(r.t)),
      kpi("自營商買賣超", yi(r.dl), "自行買賣＋避險", cls(r.dl)),
      kpi("非三大法人", yi(r.other), "剩餘數，非散戶實測", cls(r.other)),
      kpi("外資台指期", isNum(r.fut_f) ? signed(r.fut_f, f0) + " 口" : "–", isNum(r.fut_f) && isNum(p?.fut_f) ? `單日 ${signed(r.fut_f - p.fut_f, f0)} 口` : "淨未平倉", cls(r.fut_f)),
      kpi("融資餘額", isNum(r.margin) ? f1.format(r.margin) + " 億" : "–", isNum(r.margin) && isNum(p?.margin) ? `單日 ${signed(r.margin - p.margin)} 億` : ""),
      kpi("券資比", isNum(smr) ? f2.format(smr * 100) + "%" : "–", "融券 ÷ 融資張數"),
      kpi("美元兌新台幣", isNum(r.fx) ? f3.format(r.fx) : "–", "央行銀行間收盤"),
    ].join("");
  }

  // ---------- charts ----------
  function chart(id) {
    const el = document.getElementById(id);
    if (!S.charts[id]) S.charts[id] = echarts.init(el, null, { renderer: "canvas" });
    return S.charts[id];
  }
  const axisLabel = (fmt) => ({ color: css("--muted"), fontSize: 11, formatter: fmt });
  function baseOpt() {
    const ink = css("--ink"), muted = css("--muted"), line = css("--line");
    return {
      textStyle: { fontFamily: getComputedStyle(document.body).fontFamily, color: ink },
      tooltip: { trigger: "axis", confine: true, backgroundColor: css("--card"), borderColor: line, textStyle: { color: ink, fontSize: 12 }, axisPointer: { type: "line", lineStyle: { color: muted } } },
      grid: { left: 8, right: 8, top: 16, bottom: 8, containLabel: true },
      xAxis: { type: "category", axisLine: { lineStyle: { color: line } }, axisTick: { show: false }, axisLabel: axisLabel((v) => String(v).slice(5).replace("-", "/")) },
      yAxis: { type: "value", scale: true, splitLine: { lineStyle: { color: line } }, axisLabel: axisLabel() },
    };
  }
  const legend = () => ({ top: 0, right: 0, textStyle: { color: css("--muted"), fontSize: 12 }, itemWidth: 12, itemHeight: 8 });
  const line = (name, data, color, extra = {}) => ({ name, type: "line", data, symbol: "none", lineStyle: { width: 2, color: css(color) }, itemStyle: { color: css(color) }, ...extra });
  const axisFmt = (v) => (Math.abs(v) >= 10000 ? f1.format(v / 10000) + "兆" : f0.format(v));
  const zeroLine = () => ({ silent: true, symbol: "none", data: [{ yAxis: 0 }], lineStyle: { color: css("--muted"), type: "dashed" }, label: { show: false } });

  // ----- overview -----
  function renderThermo() {
    const T = S.thermo, i = S.daily.length - 1;
    const score = T.score[i], lev = T.leverage[i];
    const label = (s) => (!isNum(s) ? "資料不足" : s >= 70 ? "資金偏強" : s >= 55 ? "略偏流入" : s > 45 ? "中性" : s > 30 ? "略偏流出" : "資金偏弱");
    const bar = (name, p, col) => `<div class="tm-row"><span>${name}</span><div class="tm-bar"><i style="width:${isNum(p) ? p * 100 : 0}%;background:${col}"></i></div><b>${isNum(p) ? f0.format(p * 100) : "–"}</b></div>`;
    $("#thermo").innerHTML =
      `<div class="tm-head"><div class="tm-score ${isNum(score) && score >= 50 ? "pos" : "neg"}">${isNum(score) ? f0.format(score) : "–"}</div><div><div class="tm-label">${label(score)}</div><div class="note">槓桿熱度 ${isNum(lev) ? f0.format(lev) : "–"}（融資 20 日增幅百分位）</div></div></div>` +
      `<div class="tm-scale"><i style="left:${isNum(score) ? score : 50}%"></i></div>` +
      T.comps.map((c) => bar(c.name, c.p[i], css("--accent"))).join("");
    const [a, b] = rangeIdx();
    const rows = S.daily.slice(a, b);
    const o = baseOpt();
    o.xAxis.data = rows.map((r) => r.d);
    o.yAxis = [
      { type: "value", min: 0, max: 100, splitLine: { lineStyle: { color: css("--line") } }, axisLabel: axisLabel() },
      { type: "value", scale: true, splitLine: { show: false }, axisLabel: axisLabel((v) => f0.format(v)) },
    ];
    o.legend = legend(); o.grid.top = 28;
    o.series = [
      line("溫度計", T.score.slice(a, b).map((v) => (isNum(v) ? +v.toFixed(1) : null)), "--accent", { areaStyle: { color: css("--accent-soft"), opacity: 0.7 }, markLine: { silent: true, symbol: "none", data: [{ yAxis: 50 }], lineStyle: { color: css("--muted"), type: "dashed" }, label: { show: false } } }),
      line("加權指數", rows.map((r) => r.close), "--s-idx", { yAxisIndex: 1, lineStyle: { width: 1.5, color: css("--s-idx") } }),
    ];
    chart("chartThermo").setOption(o, true);
  }

  function renderFlow() {
    const rows = rangeRows();
    const dates = rows.map((r) => r.d);
    const o = baseOpt();
    const cum = S.flowMode === "cum";
    const acc = {};
    const val = (r, k) => (cum ? (acc[k] = (acc[k] || 0) + (r[k] || 0)) : r[k]);
    const bars = SERIES.filter((s) => S.series[s.k]).map((s) => {
      const data = rows.map((r) => +(val(r, s.k) ?? 0).toFixed(1));
      return cum
        ? { ...line(s.name, data, s.color), xAxisIndex: 1, yAxisIndex: 1 }
        : { name: s.name, type: "bar", stack: "flow", xAxisIndex: 1, yAxisIndex: 1, data, itemStyle: { color: css(s.color) }, barMaxWidth: 14 };
    });
    o.grid = [{ left: 8, right: 8, top: 12, height: "46%", containLabel: true }, { left: 8, right: 8, top: "60%", bottom: 8, containLabel: true }];
    o.xAxis = [{ ...o.xAxis, gridIndex: 0, data: dates, axisLabel: { show: false } }, { ...o.xAxis, gridIndex: 1, data: dates }];
    const ln = css("--line");
    o.yAxis = [
      { gridIndex: 0, type: "value", scale: true, splitLine: { lineStyle: { color: ln } }, axisLabel: axisLabel((v) => f0.format(v)) },
      { gridIndex: 1, type: "value", splitLine: { lineStyle: { color: ln } }, axisLabel: axisLabel(axisFmt) },
    ];
    o.axisPointer = { link: [{ xAxisIndex: "all" }] };
    o.tooltip.valueFormatter = (v) => (v == null ? "–" : f1.format(v));
    o.series = [line("加權指數", rows.map((r) => r.close), "--s-idx", { areaStyle: { color: css("--accent-soft"), opacity: 0.6 } }), ...bars];
    chart("chartFlow").setOption(o, true);
    $("#rangeLabel").textContent = rows.length ? `${slash(dates[0])} 至 ${slash(dates.at(-1))}・${rows.length} 個交易日・億元` : "";
  }

  const renderSeriesToggle = () => ($("#flowSeries").innerHTML = SERIES.map((s) => `<button data-k="${s.k}" class="${S.series[s.k] ? "" : "off"}"><i style="background:${css(s.color)}"></i>${s.name}</button>`).join(""));

  function renderInterval() {
    const rows = rangeRows();
    if (!rows.length) { $("#interval").innerHTML = ""; return; }
    const first = rows[0], last = rows.at(-1);
    const idx = (last.close / (first.close / (1 + (first.chg_pct || 0) / 100)) - 1) * 100;
    const turn = rows.reduce((a, r) => a + (r.turnover || 0), 0);
    const sums = SERIES.map((s) => ({ ...s, v: rows.reduce((a, r) => a + (r[s.k] || 0), 0) }));
    const max = Math.max(...sums.map((s) => Math.abs(s.v)), 1);
    const fFirst = rows.find((r) => isNum(r.fut_f));
    const futChg = isNum(last.fut_f) && fFirst ? last.fut_f - fFirst.fut_f : null;
    const mFirst = rows.find((r) => isNum(r.margin));
    const mChg = isNum(last.margin) && mFirst ? last.margin / mFirst.margin - 1 : null;
    $("#interval").innerHTML =
      `<div class="row"><span>加權指數區間漲跌</span><b class="${cls(idx)}">${signed(idx, f2)}%</b></div>` +
      sums.map((s) => `<div class="row" style="display:block"><div class="row-in"><span><i style="background:${css(s.color)}"></i>${s.name}</span><b class="${cls(s.v)}">${yi(s.v)}<small>${pct(s.v / turn, 1)}</small></b></div><div class="bar"><div style="position:absolute;top:0;bottom:0;${s.v >= 0 ? "left:50%" : "right:50%"};width:${(Math.abs(s.v) / max) * 50}%;background:${css(s.color)}"></div></div></div>`).join("") +
      (isNum(futChg) ? `<div class="row"><span>外資台指期淨未平倉變化</span><b class="${cls(futChg)}">${signed(futChg, f0)} 口</b></div>` : "") +
      (isNum(mChg) ? `<div class="row"><span>融資餘額變化</span><b class="${cls(mChg)}">${pct(mChg, 1)}</b></div>` : "") +
      `<div class="row"><span>區間成交值合計</span><b>${yi(turn).replace("+", "")}</b></div>`;
  }

  // ----- chips -----
  function renderChips() {
    const rows = S.daily;
    $("#streaks").innerHTML = `<thead><tr><th>法人</th><th>方向</th><th>連續天數</th><th>累計金額</th><th>近 20 日買超天數</th></tr></thead><tbody>` +
      ["f", "t", "dl", "other"].map((k) => {
        const s = A.streak(rows, k);
        const buys20 = rows.slice(-20).filter((r) => A.flowOf(r, k) > 0).length;
        return `<tr><td>${WHO[k]}</td><td class="${s.sign > 0 ? "pos" : "neg"}">${s.sign > 0 ? "買超" : "賣超"}</td><td>${s.len} 天</td><td class="${cls(s.sum)}">${yi(s.sum)}</td><td>${buys20} / 20</td></tr>`;
      }).join("") + "</tbody>";
    const rr = rangeRows(), dv = A.divergence(rr);
    $("#diverge").innerHTML = `<b>土洋對作</b>：所選期間 ${dv.n} 個交易日中，外資與投信方向相反 <b>${dv.opposite}</b> 天（${f0.format((dv.opposite / Math.max(dv.n, 1)) * 100)}%）；其中投信買、外資賣 ${dv.tBuyFSell} 天，外資買、投信賣 ${dv.fBuyTSell} 天。`;
    renderAnom();
    renderCombined();
  }

  function renderAnom() {
    const who = $("#anomWho").value;
    const [a, b] = rangeIdx();
    const an = A.anomalies(S.daily, who);
    const rows = S.daily.slice(a, b);
    const z = an.z.slice(a, b);
    const o = baseOpt();
    o.xAxis.data = rows.map((r) => r.d);
    o.yAxis.scale = false;
    o.tooltip.valueFormatter = (v) => tf(v);
    o.series = [{
      name: "z 分數", type: "bar", barMaxWidth: 8,
      data: z.map((v) => ({ value: isNum(v) ? +v.toFixed(2) : null, itemStyle: { color: !isNum(v) ? css("--s-o") : Math.abs(v) >= 2 ? (v > 0 ? css("--up") : css("--down")) : css("--s-o") } })),
      markLine: { silent: true, symbol: "none", data: [{ yAxis: 2 }, { yAxis: -2 }], lineStyle: { color: css("--muted"), type: "dashed" }, label: { show: false } },
    }];
    chart("chartZ").setOption(o, true);
    const ev = an.events.filter((e) => e.i >= a).slice(-8).reverse();
    $("#anomList").innerHTML = ev.length
      ? ev.map((e) => `<span class="chip ${e.z > 0 ? "pos" : "neg"}">${slash(e.d).slice(5)}・${yi(e.flow)}・z ${signed(e.z, f1)}</span>`).join("")
      : `<span class="note">所選期間沒有異常日</span>`;
  }

  function renderCombined() {
    const rows = rangeRows();
    const c = A.foreignCombined(rows);
    const o = baseOpt();
    o.xAxis.data = rows.map((r) => r.d);
    o.yAxis.scale = false;
    o.yAxis.axisLabel.formatter = axisFmt;
    o.legend = legend(); o.grid.top = 28;
    o.tooltip.valueFormatter = (v) => (v == null ? "–" : f0.format(v) + " 億");
    o.series = [
      { ...line("現貨累計", c.map((x) => +x.cash.toFixed(1)), "--s-f"), markLine: zeroLine() },
      line("期貨淨部位市值", c.map((x) => (isNum(x.fut) ? +x.fut.toFixed(1) : null)), "--s-t"),
      line("合計", c.map((x) => (isNum(x.total) ? +x.total.toFixed(1) : null)), "--ink", { lineStyle: { width: 2.5, color: css("--ink") } }),
    ];
    chart("chartCombined").setOption(o, true);
  }

  // ----- leverage -----
  function renderMargin() {
    const rows = rangeRows();
    const o = baseOpt();
    o.xAxis.data = rows.map((r) => r.d);
    o.yAxis = [
      { ...o.yAxis, axisLabel: axisLabel((v) => f0.format(v)) },
      { type: "value", scale: true, splitLine: { show: false }, axisLabel: axisLabel((v) => f1.format(v * 100) + "%") },
    ];
    o.legend = legend(); o.grid.top = 28;
    const smr = A.shortMarginRatio(rows);
    o.series = [
      line("融資餘額(億)", rows.map((r) => r.margin ?? null), "--up", { tooltip: { valueFormatter: (v) => f1.format(v) + " 億" } }),
      { name: "券資比", type: "bar", yAxisIndex: 1, data: smr.map((v) => (isNum(v) ? +v.toFixed(4) : null)), itemStyle: { color: css("--s-o"), opacity: 0.45 }, barMaxWidth: 10, tooltip: { valueFormatter: (v) => f2.format(v * 100) + "%" } },
    ];
    chart("chartMargin").setOption(o, true);

    const [a] = rangeIdx();
    const dl = A.deleverage(S.daily).filter((x) => x.i >= a).reverse();
    $("#delev").innerHTML = dl.length
      ? dl.map((x) => `<span class="chip neg">${slash(x.d).slice(5)}・融資 ${pct(x.chg, 1)}・指數 ${pct(x.idx, 1)}</span>`).join("")
      : `<span class="note">所選期間沒有去槓桿日</span>`;
  }

  function renderFut() {
    const rows = rangeRows();
    const o = baseOpt();
    o.xAxis.data = rows.map((r) => r.d);
    o.yAxis.scale = false;
    o.yAxis.axisLabel.formatter = (v) => f0.format(v / 1000) + "k";
    o.legend = legend(); o.grid.top = 28;
    o.tooltip.valueFormatter = (v) => (v == null ? "–" : f0.format(v) + " 口");
    o.series = [{ n: "外資", k: "fut_f", c: "--s-f" }, { n: "投信", k: "fut_t", c: "--s-t" }, { n: "自營商", k: "fut_dl", c: "--s-dl" }]
      .map((s) => line(s.n, rows.map((r) => r[s.k] ?? null), s.c));
    o.series[0].markLine = zeroLine();
    chart("chartFut").setOption(o, true);
  }

  // ----- fx & macro -----
  function renderFx() {
    const rows = rangeRows();
    let cum = 0;
    const o = baseOpt();
    o.xAxis.data = rows.map((r) => r.d);
    o.yAxis = [
      { ...o.yAxis, axisLabel: axisLabel((v) => f2.format(v)) },
      { type: "value", scale: true, splitLine: { show: false }, axisLabel: axisLabel(axisFmt) },
    ];
    o.legend = legend(); o.grid.top = 28;
    o.series = [
      line("USD/TWD", rows.map((r) => r.fx ?? null), "--accent", { tooltip: { valueFormatter: (v) => f3.format(v) } }),
      line("外資累計(億)", rows.map((r) => +(cum += r.f || 0).toFixed(1)), "--s-f", { yAxisIndex: 1, tooltip: { valueFormatter: (v) => f0.format(v) } }),
    ];
    chart("chartFx").setOption(o, true);

    const [a, b] = rangeIdx();
    const all = S.daily, D = A.derive(all);
    const fxChg = A.pctChange(all.map((r) => r.fx ?? null), 1);
    const f = all.map((r) => r.f);
    const c1 = A.rollingCorr(f, D.ret, 20).slice(a, b), c2 = A.rollingCorr(f, fxChg, 20).slice(a, b);
    const o2 = baseOpt();
    o2.xAxis.data = all.slice(a, b).map((r) => r.d);
    o2.yAxis = { ...o2.yAxis, min: -1, max: 1, scale: false };
    o2.legend = legend(); o2.grid.top = 28;
    o2.tooltip.valueFormatter = (v) => tf(v);
    o2.series = [
      { ...line("外資 vs 指數報酬", c1.map((v) => (isNum(v) ? +v.toFixed(3) : null)), "--up"), markLine: zeroLine() },
      line("外資 vs 匯率變化", c2.map((v) => (isNum(v) ? +v.toFixed(3) : null)), "--accent"),
    ];
    chart("chartRollCorr").setOption(o2, true);
  }

  function renderMacro() {
    const m = S.macro?.rows || [];
    if (!m.length) { $("#macroKpis").innerHTML = kpi("央行資料", "暫無", ""); return; }
    const has = (k) => m.filter((r) => isNum(r[k]));
    const lastOf = (k) => has(k).at(-1) || {}, prevOf = (k) => has(k).at(-2) || {};
    const last = lastOf("m1b_yoy"), prev = prevOf("m1b_yoy");
    const ym = (s) => (s ? `${s.slice(0, 4)} 年 ${+s.slice(5)} 月` : "");
    $("#macroSub").textContent = `日資料：證交所、央行匯率・月資料：央行統計資料庫（最新 ${ym(last.m)}）`;
    const pp = (a, b) => (isNum(a) && isNum(b) ? `較前月 ${signed(a - b, f2)} 個百分點` : "");
    const chg = (a, b) => (isNum(a) && b ? `較前月 ${signed((a / b - 1) * 100, f2)}%` : "");
    const zhao = (v) => (!isNum(v) ? "–" : f2.format(v / 10000) + " 兆");
    const gap = last.m1b_yoy - last.m2_yoy;
    const fr = lastOf("fx_reserve"), frp = prevOf("fx_reserve"), cpi = lastOf("cpi_yoy");
    $("#macroKpis").innerHTML = [
      kpi("M1B 年增率", f2.format(last.m1b_yoy) + "%", pp(last.m1b_yoy, prev.m1b_yoy)),
      kpi("M2 年增率", f2.format(last.m2_yoy) + "%", pp(last.m2_yoy, prev.m2_yoy)),
      kpi("M1B − M2", signed(gap, f2) + " pp", gap >= 0 ? "黃金交叉（M1B ≥ M2）" : "死亡交叉（M1B < M2）", cls(gap)),
      kpi("貨幣機構存款", zhao(lastOf("deposits").deposits), isNum(lastOf("deposits_yoy").deposits_yoy) ? `年增 ${f2.format(lastOf("deposits_yoy").deposits_yoy)}%` : ""),
      kpi("全體貨幣機構放款", zhao(lastOf("loans").loans), chg(lastOf("loans").loans, prevOf("loans").loans)),
      kpi("購置住宅貸款", zhao(lastOf("mortgage").mortgage), chg(lastOf("mortgage").mortgage, prevOf("mortgage").mortgage)),
      kpi("外匯存底", isNum(fr.fx_reserve) ? f0.format(fr.fx_reserve / 100) + " 億美元" : "–", chg(fr.fx_reserve, frp.fx_reserve)),
      kpi("CPI 年增率", isNum(cpi.cpi_yoy) ? f2.format(cpi.cpi_yoy) + "%" : "–", ym(cpi.m)),
    ].join("");

    const tail = m.filter((r) => r.m >= "2018M01");
    const mx = (o) => { o.xAxis.data = tail.map((r) => r.m); o.xAxis.axisLabel.formatter = (v) => v.replace("M", "/"); o.legend = legend(); o.grid.top = 28; return o; };
    const o = mx(baseOpt());
    o.yAxis.axisLabel.formatter = (v) => v + "%";
    o.tooltip.valueFormatter = (v) => tf(v) + "%";
    o.series = [line("M1B", tail.map((r) => r.m1b_yoy ?? null), "--up"), line("M2", tail.map((r) => r.m2_yoy ?? null), "--s-f")];
    chart("chartMoney").setOption(o, true);

    const o2 = mx(baseOpt());
    o2.yAxis = [{ ...o2.yAxis, axisLabel: axisLabel((v) => f1.format(v)) }, { type: "value", scale: true, splitLine: { show: false }, axisLabel: axisLabel((v) => f1.format(v)) }];
    o2.tooltip.valueFormatter = (v) => tf(v) + " 兆";
    o2.series = [
      line("購置住宅貸款", tail.map((r) => (isNum(r.mortgage) ? r.mortgage / 10000 : null)), "--s-t"),
      line("建築貸款（右軸）", tail.map((r) => (isNum(r.construction) ? r.construction / 10000 : null)), "--s-dl", { yAxisIndex: 1 }),
    ];
    chart("chartLoans").setOption(o2, true);

    const g = A.moneyRegime(m);
    if (!g.all.n) { $("#regime").innerHTML = ""; $("#regimeNote").textContent = "尚無月股價指數資料"; return; }
    $("#regimeNote").textContent = `${ym(g.from)} 至 ${ym(g.to)}，依當月 M1B 與 M2 年增率的關係分組，看下個月股價指數的報酬`;
    const row = (label, s) => `<tr><td>${label}</td><td>${s.n}</td><td class="${cls(s.mean)}">${pct(s.mean)}</td><td>${isNum(s.hit) ? f0.format(s.hit * 100) + "%" : "–"}</td><td>${tf(s.t)}</td></tr>`;
    $("#regime").innerHTML = `<thead><tr><th>當月狀態</th><th>月數</th><th>下月平均報酬</th><th>上漲比例</th><th>t 值</th></tr></thead><tbody>` +
      row("黃金交叉（M1B &gt; M2）", g.pos) + row("死亡交叉（M1B ≤ M2）", g.neg) + row("全部月份", g.all) + "</tbody>";
    $("#regimeFoot").innerHTML = `兩組差異的 Welch t 值 = <b>${tf(g.diffT)}</b>${Math.abs(g.diffT) >= 2 ? "，差異在統計上顯著。" : "，差異未達統計顯著。"}股價指數採央行月資料。`;
  }

  // ----- research lab -----
  function renderLab() {
    const who = $("#labWho").value, h = +$("#labH").value, rows = S.daily;
    const findings = [];

    // ① quintiles
    const q = A.quintiles(rows, who, 5, h);
    const o = baseOpt();
    o.xAxis = { ...o.xAxis, data: q.groups.map((g) => `Q${g.q}`), axisLabel: axisLabel() };
    o.yAxis.scale = false;
    o.yAxis.axisLabel.formatter = (v) => f1.format(v) + "%";
    o.tooltip = { ...o.tooltip, trigger: "item", formatter: (p) => `Q${p.dataIndex + 1}：平均 ${f2.format(p.value)}%` };
    o.series = [{ type: "bar", barMaxWidth: 36, data: q.groups.map((g) => ({ value: +(g.mean * 100).toFixed(3), itemStyle: { color: g.mean >= 0 ? css("--up") : css("--down") } })) }];
    chart("chartQuint").setOption(o, true);
    $("#quint").innerHTML = `<thead><tr><th>組別</th><th>訊號區間</th><th>樣本</th><th>平均報酬</th><th>上漲比例</th></tr></thead><tbody>` +
      q.groups.map((g) => `<tr><td>Q${g.q}${g.q === 1 ? "（最賣）" : g.q === 5 ? "（最買）" : ""}</td><td>${pct(g.sLo, 1)} ~ ${pct(g.sHi, 1)}</td><td>${g.n}</td><td class="${cls(g.mean)}">${pct(g.mean)}</td><td>${f0.format(g.hit * 100)}%</td></tr>`).join("") +
      `<tr class="sum"><td colspan="3">Q5 − Q1 差距</td><td class="${cls(q.spread)}">${pct(q.spread)}</td><td>t ${tf(q.spreadT)}</td></tr></tbody>`;
    findings.push(`分位數：最買組比最賣組 ${q.spread >= 0 ? "多" : "少"} ${f2.format(Math.abs(q.spread * 100))} 個百分點（t ${tf(q.spreadT)}），${Math.abs(q.spreadT) >= 2 ? "差異顯著" : "差異不顯著"}。`);

    // ② lead-lag
    const ll = A.leadLag(rows, who, 10);
    const o2 = baseOpt();
    o2.xAxis = { ...o2.xAxis, data: ll.map((x) => x.k), axisLabel: axisLabel((v) => v) , name: "k（日）", nameLocation: "middle", nameGap: 22, nameTextStyle: { color: css("--muted"), fontSize: 11 } };
    o2.yAxis = { ...o2.yAxis, scale: false };
    o2.grid.bottom = 26;
    o2.tooltip = { ...o2.tooltip, trigger: "item", formatter: (p) => `k = ${ll[p.dataIndex].k}：r = ${tf(ll[p.dataIndex].r)}` };
    const band = ll[10].band;
    o2.series = [{
      type: "bar", barMaxWidth: 14,
      data: ll.map((x) => ({ value: +x.r.toFixed(3), itemStyle: { color: Math.abs(x.r) >= x.band ? (x.k < 0 ? css("--s-t") : x.k > 0 ? css("--up") : css("--s-f")) : css("--s-o") } })),
      markLine: { silent: true, symbol: "none", data: [{ yAxis: band }, { yAxis: -band }], lineStyle: { color: css("--muted"), type: "dashed" }, label: { show: false } },
    }];
    chart("chartLag").setOption(o2, true);
    const leadSig = ll.filter((x) => x.k > 0 && Math.abs(x.r) >= x.band).map((x) => x.k);
    const lagSig = ll.filter((x) => x.k < 0 && Math.abs(x.r) >= x.band).map((x) => x.k);
    findings.push(`領先落後：同日相關 ${tf(ll[10].r)}；${lagSig.length ? `k = ${lagSig.join(", ")} 顯著，顯示資金傾向<b>追隨</b>過去漲跌` : "資金不明顯追隨過去漲跌"}；${leadSig.length ? `k = ${leadSig.join(", ")} 顯著，可能有領先性（留意多重比較）` : "看不到資金領先股價的證據"}。`);

    // ③ event study
    const es = A.eventStudy(rows, who, 1.5);
    const o3 = baseOpt();
    o3.xAxis = { ...o3.xAxis, data: es.buy.path.map((p) => p.tau), axisLabel: axisLabel((v) => v), name: "相對事件日（交易日）", nameLocation: "middle", nameGap: 22, nameTextStyle: { color: css("--muted"), fontSize: 11 } };
    o3.grid.bottom = 26; o3.grid.top = 28; o3.legend = legend();
    o3.yAxis.axisLabel.formatter = (v) => f1.format(v * 100) + "%";
    o3.tooltip.valueFormatter = (v) => (isNum(v) ? signed(v * 100, f2) + "%" : "–");
    o3.series = [
      { ...line(`大買日（${es.buy.events.length}）`, es.buy.path.map((p) => (isNum(p.mean) ? +p.mean.toFixed(5) : null)), "--up", { symbol: "circle", symbolSize: 4 }), markLine: { silent: true, symbol: "none", data: [{ xAxis: "0" }, { yAxis: 0 }], lineStyle: { color: css("--muted"), type: "dashed" }, label: { show: false } } },
      line(`大賣日（${es.sell.events.length}）`, es.sell.path.map((p) => (isNum(p.mean) ? +p.mean.toFixed(5) : null)), "--down", { symbol: "circle", symbolSize: 4 }),
    ];
    chart("chartEvent").setOption(o3, true);
    $("#eventFoot").innerHTML = `事件後 5 日平均報酬：大買日 <b class="${cls(es.buy.post5.mean)}">${pct(es.buy.post5.mean)}</b>（n=${es.buy.post5.n}，t ${tf(es.buy.post5.t)}），大賣日 <b class="${cls(es.sell.post5.mean)}">${pct(es.sell.post5.mean)}</b>（n=${es.sell.post5.n}，t ${tf(es.sell.post5.t)}）。事件少時平均值很容易被單一事件左右。`;
    findings.push(`事件研究：大買日後 5 日平均 ${pct(es.buy.post5.mean)}、大賣日後 ${pct(es.sell.post5.mean)}（各 ${es.buy.post5.n}、${es.sell.post5.n} 次）。`);

    // ④ threshold
    renderThreshold();

    // ⑤ regression
    const reg = A.regression(rows, h);
    if (reg) {
      const fs = reg.factors;
      const o5 = baseOpt();
      o5.grid.left = 8; o5.grid.right = 24;
      o5.yAxis = { type: "category", data: fs.map((x) => x.name), inverse: true, axisLabel: axisLabel(), axisLine: { lineStyle: { color: css("--line") } }, axisTick: { show: false } };
      o5.xAxis = { type: "value", splitLine: { lineStyle: { color: css("--line") } }, axisLabel: axisLabel() , name: "t 值", nameLocation: "middle", nameGap: 22, nameTextStyle: { color: css("--muted"), fontSize: 11 } };
      o5.grid.bottom = 26;
      o5.tooltip = { ...o5.tooltip, trigger: "item", formatter: (p) => `${fs[p.dataIndex].name}<br>t = ${tf(fs[p.dataIndex].t)}` };
      o5.series = [{ type: "bar", barMaxWidth: 16, data: fs.map((x) => ({ value: +x.t.toFixed(2), itemStyle: { color: Math.abs(x.t) >= 2 ? (x.t > 0 ? css("--up") : css("--down")) : css("--s-o") } })),
        markLine: { silent: true, symbol: "none", data: [{ xAxis: 2 }, { xAxis: -2 }], lineStyle: { color: css("--muted"), type: "dashed" }, label: { show: false } } }];
      chart("chartReg").setOption(o5, true);
      $("#regTable").innerHTML = `<thead><tr><th>因子（標準化）</th><th>係數（pp）</th><th>t 值</th><th></th></tr></thead><tbody>` +
        fs.map((x) => `<tr><td>${x.name}</td><td class="${cls(x.beta)}">${signed(x.beta, f2)}</td><td>${tf(x.t)}</td><td>${sigTag(reg.n, x.t)}</td></tr>`).join("") +
        `<tr class="sum"><td>R²・樣本數</td><td colspan="3">${f1.format(reg.r2 * 100)}%・${reg.n} 天（報酬重疊，Newey-West 延遲 ${h} 期）</td></tr></tbody>`;
      const sig = fs.filter((x) => Math.abs(x.t) >= 2);
      findings.push(`多因子迴歸（${h} 日）：${sig.length ? sig.map((x) => `${x.name}（t ${tf(x.t)}）`).join("、") + " 達 |t| ≥ 2" : "沒有任何因子達 |t| ≥ 2"}，R² ${f1.format(reg.r2 * 100)}%。`);
    } else {
      $("#regTable").innerHTML = `<tbody><tr><td>樣本不足，無法估計</td></tr></tbody>`;
    }

    $("#labSummary").innerHTML = `<b>重點摘要（${WHO[who]}、持有 ${h} 日，${slash(rows[0].d)}–${slash(rows.at(-1).d)}，${rows.length} 個交易日）</b><ul>${findings.map((x) => `<li>${x}</li>`).join("")}</ul><p class="note">樣本短、檢驗組合多，任何單一「顯著」結果都可能是巧合，請搭配其他方法與更長期資料判讀。</p>`;
  }

  function renderThreshold() {
    const who = $("#labWho").value, h = +$("#labH").value, th = +$("#sigTh").value;
    const res = A.threshold(S.daily, who, th, h);
    const label = { buy: `淨買超 ≥ ${th * 100}%`, sell: `淨賣超 ≥ ${th * 100}%`, all: "全部（基準）" };
    $("#sigTable").innerHTML = `<thead><tr><th>條件</th><th>樣本</th><th>平均</th><th>上漲</th><th>不重疊樣本</th><th>平均</th><th>t 值</th><th></th></tr></thead><tbody>` +
      res.map((g) => `<tr><td>${label[g.key]}</td><td>${g.all.n}</td><td class="${cls(g.all.mean)}">${pct(g.all.mean)}</td><td>${g.all.n ? f0.format(g.all.hit * 100) + "%" : "–"}</td><td>${g.nov.n}</td><td class="${cls(g.nov.mean)}">${pct(g.nov.mean)}</td><td>${tf(g.nov.t)}</td><td>${g.nov.n ? sigTag(g.nov.n, g.nov.t) : ""}</td></tr>`).join("") + "</tbody>";
  }

  // ---------- table ----------
  const COLS = [
    ["d", "日期", (v) => slash(v)], ["close", "加權收盤", (v) => f2.format(v)], ["chg_pct", "漲跌", (v) => signed(v, f2) + "%", true],
    ["turnover", "成交值", (v) => f0.format(v)], ["f", "外陸資", signed, true], ["t", "投信", signed, true], ["dl", "自營商", signed, true],
    ["other", "非三大法人", signed, true], ["fut_f", "外資台指期", (v) => signed(v, f0), true], ["margin", "融資餘額", (v) => f1.format(v)],
    ["margin_units", "融資(張)", (v) => f0.format(v)], ["short", "融券(張)", (v) => f0.format(v)], ["fx", "USD/TWD", (v) => f3.format(v)],
  ];
  function renderTable() {
    const rows = rangeRows().slice().reverse();
    const pages = Math.max(1, Math.ceil(rows.length / PAGE));
    S.page = Math.min(S.page, pages - 1);
    const view = rows.slice(S.page * PAGE, S.page * PAGE + PAGE);
    $("#dataTable").innerHTML = `<thead><tr>${COLS.map((c) => `<th>${c[1]}</th>`).join("")}</tr></thead><tbody>` +
      view.map((r) => `<tr>${COLS.map(([k, , fmt, colored]) => `<td class="${colored ? cls(r[k]) : ""}">${r[k] == null ? "–" : fmt(r[k])}</td>`).join("")}</tr>`).join("") + "</tbody>";
    $("#page").textContent = `${S.page + 1} / ${pages}`;
    $("#prev").disabled = S.page === 0;
    $("#next").disabled = S.page >= pages - 1;
    $("#tableSub").textContent = `${rows.length} 個交易日・金額單位億元・期貨單位口`;
  }
  function downloadCsv() {
    const rows = rangeRows();
    const head = COLS.map((c) => c[1]).join(",");
    const body = rows.map((r) => COLS.map(([k]) => r[k] ?? "").join(",")).join("\n");
    const blob = new Blob(["﻿" + head + "\n" + body], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `tw-fund-flow_${rows[0]?.d || ""}_${rows.at(-1)?.d || ""}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  function renderMeta() {
    const last = S.daily.at(-1)?.d;
    const upd = S.meta.daily_updated ? S.meta.daily_updated.replace("T", " ").slice(5, 16).replace("-", "/") : "";
    $("#stamp").innerHTML = last ? `資料至 <b>${slash(last)}</b>${upd ? `・更新 ${upd}` : ""}` : "尚無資料";
    if (S.daily.length) $("#coverage").textContent = `涵蓋 ${slash(S.daily[0].d)} 至 ${slash(last)}・${S.daily.length} 個交易日`;
  }

  // ---------- wiring ----------
  function safe(fn) { try { fn(); } catch (e) { console.error(fn.name, e); } }
  function renderRange() { [renderThermo, renderFlow, renderInterval, renderChips, renderMargin, renderFut, renderFx, renderTable].forEach(safe); }
  function renderAll() { [renderMeta, renderKpis, renderSeriesToggle, renderRange, renderMacro, renderLab].forEach(safe); }

  function bind() {
    const segment = (id, key, after) => $(id).addEventListener("click", (e) => {
      const b = e.target.closest("button"); if (!b) return;
      S[key] = b.dataset[key === "range" ? "r" : "m"];
      [...$(id).children].forEach((x) => x.classList.toggle("on", x === b));
      after();
    });
    segment("#range", "range", () => { S.page = 0; renderRange(); });
    segment("#flowMode", "flowMode", () => safe(renderFlow));
    $("#flowSeries").addEventListener("click", (e) => {
      const b = e.target.closest("button"); if (!b) return;
      S.series[b.dataset.k] = !S.series[b.dataset.k];
      renderSeriesToggle(); safe(renderFlow);
    });
    $("#anomWho").addEventListener("change", () => safe(renderAnom));
    ["#labWho", "#labH"].forEach((s) => $(s).addEventListener("change", () => safe(renderLab)));
    $("#sigTh").addEventListener("change", () => safe(renderThreshold));
    $("#prev").addEventListener("click", () => { S.page--; renderTable(); });
    $("#next").addEventListener("click", () => { S.page++; renderTable(); });
    $("#csv").addEventListener("click", downloadCsv);
    window.addEventListener("resize", () => Object.values(S.charts).forEach((c) => c.resize()));
    matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { renderSeriesToggle(); renderRange(); renderMacro(); renderLab(); });
  }

  async function init() {
    bind();
    try { await load(); } catch (e) { $("#stamp").textContent = "資料載入失敗"; console.error(e); return; }
    if (typeof echarts === "undefined") { $("#stamp").textContent = "圖表元件載入失敗"; safe(renderKpis); safe(renderTable); return; }
    renderAll();
  }
  document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", init) : init();
})();
