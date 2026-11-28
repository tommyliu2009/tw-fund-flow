/* 台股資金脈動 — static dashboard. Data: data/daily.json, data/macro.json, data/meta.json */
(() => {
  "use strict";

  const S = {
    daily: [], macro: null, meta: {},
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
  const PAGE = 20;
  const $ = (s) => document.querySelector(s);
  const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();

  // ---------- formatting ----------
  const nf = (d) => new Intl.NumberFormat("zh-TW", { minimumFractionDigits: d, maximumFractionDigits: d });
  const f0 = nf(0), f1 = nf(1), f2 = nf(2), f3 = nf(3);
  const signed = (v, fmt = f1) => (v == null ? "–" : (v > 0 ? "+" : "") + fmt.format(v));
  const cls = (v) => (v > 0 ? "pos" : v < 0 ? "neg" : "");
  const yi = (v) => (v == null ? "–" : Math.abs(v) >= 10000 ? signed(v / 10000, f2) + " 兆" : signed(v) + " 億");
  const slash = (d) => d.replaceAll("-", "/");

  // ---------- data ----------
  async function load() {
    const get = (p) => fetch(p, { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null));
    const [daily, macro, meta] = await Promise.all([get("data/daily.json"), get("data/macro.json"), get("data/meta.json")]);
    S.daily = (daily || []).filter((r) => r.close != null && r.f != null);
    S.macro = macro; S.meta = meta || {};
  }

  function rangeRows() {
    const rows = S.daily;
    if (!rows.length) return [];
    const last = rows[rows.length - 1].d;
    const end = new Date(last);
    let from;
    if (S.range === "ALL") return rows;
    if (S.range === "YTD") from = `${last.slice(0, 4)}-01-01`;
    else {
      const m = { "1M": 1, "3M": 3, "6M": 6 }[S.range];
      const d = new Date(end); d.setMonth(d.getMonth() - m);
      from = d.toISOString().slice(0, 10);
    }
    return rows.filter((r) => r.d > from);
  }

  // ---------- KPIs ----------
  function kpi(k, v, d, vc = "") {
    return `<div class="kpi"><div class="k">${k}</div><div class="v ${vc}">${v}</div><div class="d">${d}</div></div>`;
  }
  function renderKpis() {
    const r = S.daily.at(-1), p = S.daily.at(-2);
    if (!r) { $("#kpis").innerHTML = kpi("資料", "尚無資料", ""); return; }
    const fut = r.fut_f != null ? signed(r.fut_f, f0) + " 口" : "–";
    const futD = r.fut_f != null && p?.fut_f != null ? `單日 ${signed(r.fut_f - p.fut_f, f0)} 口` : "台指期淨未平倉";
    $("#kpis").innerHTML = [
      kpi("加權指數", f2.format(r.close), `<span class="${cls(r.chg_pct)}">${signed(r.chg_pct, f2)}%</span>・成交 ${f0.format(r.turnover)} 億`),
      kpi("外陸資買賣超", yi(r.f), "不含外資自營商", cls(r.f)),
      kpi("投信買賣超", yi(r.t), "本國投信基金", cls(r.t)),
      kpi("自營商買賣超", yi(r.dl), "自行買賣＋避險", cls(r.dl)),
      kpi("非三大法人", yi(r.other), "剩餘數，非散戶實測", cls(r.other)),
      kpi("外資台指期", fut, futD, cls(r.fut_f)),
      kpi("融資餘額", r.margin != null ? f1.format(r.margin) + " 億" : "–", p?.margin != null && r.margin != null ? `單日 ${signed(r.margin - p.margin)} 億` : ""),
      kpi("美元兌新台幣", r.fx != null ? f3.format(r.fx) : "–", "央行銀行間收盤"),
    ].join("");
  }

  // ---------- charts ----------
  function chart(id) {
    const el = document.getElementById(id);
    if (!S.charts[id]) S.charts[id] = echarts.init(el, null, { renderer: "canvas" });
    return S.charts[id];
  }
  function baseOpt() {
    const ink = css("--ink"), muted = css("--muted"), line = css("--line");
    return {
      textStyle: { fontFamily: getComputedStyle(document.body).fontFamily, color: ink },
      tooltip: { trigger: "axis", backgroundColor: css("--card"), borderColor: line, textStyle: { color: ink, fontSize: 12 }, axisPointer: { type: "line", lineStyle: { color: muted } } },
      grid: { left: 8, right: 8, top: 16, bottom: 8, containLabel: true },
      xAxis: { type: "category", axisLine: { lineStyle: { color: line } }, axisTick: { show: false }, axisLabel: { color: muted, fontSize: 11, formatter: (v) => v.slice(5).replace("-", "/") } },
      yAxis: { type: "value", scale: true, splitLine: { lineStyle: { color: line } }, axisLabel: { color: muted, fontSize: 11 } },
    };
  }
  const axisFmt = (v) => (Math.abs(v) >= 10000 ? f1.format(v / 10000) + "兆" : f0.format(v));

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
        ? { name: s.name, type: "line", xAxisIndex: 1, yAxisIndex: 1, data, symbol: "none", lineStyle: { width: 2, color: css(s.color) }, itemStyle: { color: css(s.color) } }
        : { name: s.name, type: "bar", stack: "flow", xAxisIndex: 1, yAxisIndex: 1, data, itemStyle: { color: css(s.color) }, barMaxWidth: 14 };
    });
    o.grid = [
      { left: 8, right: 8, top: 12, height: "46%", containLabel: true },
      { left: 8, right: 8, top: "60%", bottom: 8, containLabel: true },
    ];
    o.xAxis = [
      { ...o.xAxis, gridIndex: 0, data: dates, axisLabel: { show: false } },
      { ...o.xAxis, gridIndex: 1, data: dates },
    ];
    const muted = css("--muted"), line = css("--line");
    o.yAxis = [
      { gridIndex: 0, type: "value", scale: true, splitLine: { lineStyle: { color: line } }, axisLabel: { color: muted, fontSize: 11, formatter: (v) => f0.format(v) } },
      { gridIndex: 1, type: "value", splitLine: { lineStyle: { color: line } }, axisLabel: { color: muted, fontSize: 11, formatter: axisFmt } },
    ];
    o.axisPointer = { link: [{ xAxisIndex: "all" }] };
    o.tooltip.valueFormatter = (v) => (v == null ? "–" : f1.format(v));
    o.series = [
      { name: "加權指數", type: "line", data: rows.map((r) => r.close), symbol: "none", lineStyle: { width: 2, color: css("--s-idx") }, itemStyle: { color: css("--s-idx") }, areaStyle: { color: css("--accent-soft"), opacity: 0.6 } },
      ...bars,
    ];
    chart("chartFlow").setOption(o, true);
    $("#rangeLabel").textContent = rows.length ? `${slash(dates[0])} 至 ${slash(dates.at(-1))}・${rows.length} 個交易日・億元` : "";
  }

  function renderSeriesToggle() {
    $("#flowSeries").innerHTML = SERIES.map((s) => `<button data-k="${s.k}" class="${S.series[s.k] ? "" : "off"}"><i style="background:${css(s.color)}"></i>${s.name}</button>`).join("");
  }

  function renderInterval() {
    const rows = rangeRows();
    if (!rows.length) { $("#interval").innerHTML = ""; return; }
    const first = rows[0], last = rows.at(-1);
    const startClose = first.close / (1 + (first.chg_pct || 0) / 100);
    const idx = (last.close / startClose - 1) * 100;
    const sums = SERIES.map((s) => ({ ...s, v: rows.reduce((a, r) => a + (r[s.k] || 0), 0) }));
    const max = Math.max(...sums.map((s) => Math.abs(s.v)), 1);
    const futChg = last.fut_f != null && rows.find((r) => r.fut_f != null) ? last.fut_f - rows.find((r) => r.fut_f != null).fut_f : null;
    $("#interval").innerHTML =
      `<div class="row"><span>加權指數區間漲跌</span><b class="${cls(idx)}">${signed(idx, f2)}%</b></div>` +
      sums.map((s) => `<div class="row" style="display:block"><div style="display:flex;justify-content:space-between;align-items:baseline"><span><i style="background:${css(s.color)}"></i>${s.name}</span><b class="${cls(s.v)}">${yi(s.v)}</b></div><div class="bar"><div style="position:absolute;top:0;bottom:0;${s.v >= 0 ? "left:50%" : `right:50%`};width:${(Math.abs(s.v) / max) * 50}%;background:${css(s.color)}"></div></div></div>`).join("") +
      (futChg != null ? `<div class="row"><span>外資台指期淨未平倉變化</span><b class="${cls(futChg)}">${signed(futChg, f0)} 口</b></div>` : "") +
      `<div class="row"><span>區間成交值合計</span><b>${yi(rows.reduce((a, r) => a + (r.turnover || 0), 0)).replace("+", "")}</b></div>`;
  }

  function renderMargin() {
    const rows = rangeRows();
    const o = baseOpt();
    o.xAxis.data = rows.map((r) => r.d);
    const muted = css("--muted");
    o.yAxis = [
      { ...o.yAxis, axisLabel: { color: muted, fontSize: 11, formatter: (v) => f0.format(v) } },
      { type: "value", scale: true, splitLine: { show: false }, axisLabel: { color: muted, fontSize: 11, formatter: (v) => f0.format(v / 1000) + "k" } },
    ];
    o.legend = { top: 0, right: 0, textStyle: { color: muted, fontSize: 12 }, itemWidth: 12, itemHeight: 8 };
    o.grid.top = 28;
    o.series = [
      { name: "融資餘額(億)", type: "line", data: rows.map((r) => r.margin ?? null), symbol: "none", lineStyle: { width: 2, color: css("--up") }, itemStyle: { color: css("--up") } },
      { name: "融券(單位)", type: "bar", yAxisIndex: 1, data: rows.map((r) => r.short ?? null), itemStyle: { color: css("--s-o"), opacity: 0.45 }, barMaxWidth: 10 },
    ];
    chart("chartMargin").setOption(o, true);
  }

  function renderFut() {
    const rows = rangeRows();
    const o = baseOpt();
    o.xAxis.data = rows.map((r) => r.d);
    o.yAxis.scale = false;
    o.yAxis.axisLabel.formatter = (v) => f0.format(v / 1000) + "k";
    o.legend = { top: 0, right: 0, textStyle: { color: css("--muted"), fontSize: 12 }, itemWidth: 12, itemHeight: 8 };
    o.grid.top = 28;
    o.tooltip.valueFormatter = (v) => (v == null ? "–" : f0.format(v) + " 口");
    o.series = [
      { name: "外資", k: "fut_f", c: "--s-f" }, { name: "投信", k: "fut_t", c: "--s-t" }, { name: "自營商", k: "fut_dl", c: "--s-dl" },
    ].map((s) => ({ name: s.name, type: "line", data: rows.map((r) => r[s.k] ?? null), symbol: "none", lineStyle: { width: 2, color: css(s.c) }, itemStyle: { color: css(s.c) } }));
    o.series[0].markLine = { silent: true, symbol: "none", data: [{ yAxis: 0 }], lineStyle: { color: css("--muted"), type: "dashed" }, label: { show: false } };
    chart("chartFut").setOption(o, true);
  }

  function renderFx() {
    const rows = rangeRows().filter((r) => r.fx != null);
    const o = baseOpt();
    o.xAxis.data = rows.map((r) => r.d);
    o.yAxis.axisLabel.formatter = (v) => f2.format(v);
    o.tooltip.valueFormatter = (v) => f3.format(v);
    o.series = [{ name: "USD/TWD", type: "line", data: rows.map((r) => r.fx), symbol: "none", lineStyle: { width: 2, color: css("--accent") }, itemStyle: { color: css("--accent") } }];
    chart("chartFx").setOption(o, true);
  }

  // ---------- macro ----------
  function renderMacro() {
    const m = S.macro?.rows || [];
    if (!m.length) { $("#macroKpis").innerHTML = kpi("央行資料", "暫無", ""); return; }
    const last = m.at(-1), prev = m.at(-2) || {};
    const ym = (s) => `${s.slice(0, 4)} 年 ${+s.slice(5)} 月`;
    $("#macroSub").textContent = `中央銀行統計資料庫・最新 ${ym(last.m)}`;
    const pp = (a, b) => (a != null && b != null ? `較前月 ${signed(a - b, f2)} 個百分點` : "");
    const pct = (a, b) => (a != null && b ? `較前月 ${signed((a / b - 1) * 100, f2)}%` : "");
    const zhao = (v) => (v == null ? "–" : f2.format(v / 10000) + " 兆");
    const gap = last.m1b_yoy - last.m2_yoy;
    $("#macroKpis").innerHTML = [
      kpi("M1B 年增率", f2.format(last.m1b_yoy) + "%", pp(last.m1b_yoy, prev.m1b_yoy)),
      kpi("M2 年增率", f2.format(last.m2_yoy) + "%", pp(last.m2_yoy, prev.m2_yoy)),
      kpi("M1B − M2", signed(gap, f2) + " pp", gap >= 0 ? "黃金交叉（M1B ≥ M2）" : "死亡交叉（M1B < M2）", cls(gap)),
      kpi("貨幣機構存款", zhao(last.deposits), last.deposits_yoy != null ? `年增 ${f2.format(last.deposits_yoy)}%` : ""),
      kpi("全體貨幣機構放款", zhao(last.loans), pct(last.loans, prev.loans)),
      kpi("購置住宅貸款", zhao(last.mortgage), pct(last.mortgage, prev.mortgage)),
      kpi("建築貸款", zhao(last.construction), pct(last.construction, prev.construction)),
    ].join("");

    const tail = m.slice(-36);
    const o = baseOpt();
    o.xAxis.data = tail.map((r) => r.m);
    o.xAxis.axisLabel.formatter = (v) => v.replace("M", "/");
    o.yAxis.axisLabel.formatter = (v) => v + "%";
    o.legend = { top: 0, right: 0, textStyle: { color: css("--muted"), fontSize: 12 }, itemWidth: 12, itemHeight: 8 };
    o.grid.top = 28;
    o.tooltip.valueFormatter = (v) => f2.format(v) + "%";
    o.series = [
      { name: "M1B", type: "line", data: tail.map((r) => r.m1b_yoy), symbol: "none", lineStyle: { width: 2, color: css("--up") }, itemStyle: { color: css("--up") } },
      { name: "M2", type: "line", data: tail.map((r) => r.m2_yoy), symbol: "none", lineStyle: { width: 2, color: css("--s-f") }, itemStyle: { color: css("--s-f") } },
    ];
    chart("chartMoney").setOption(o, true);

    const o2 = baseOpt();
    o2.xAxis.data = tail.map((r) => r.m);
    o2.xAxis.axisLabel.formatter = (v) => v.replace("M", "/");
    o2.yAxis = [
      { ...o2.yAxis, axisLabel: { color: css("--muted"), fontSize: 11, formatter: (v) => f1.format(v) } },
      { type: "value", scale: true, splitLine: { show: false }, axisLabel: { color: css("--muted"), fontSize: 11, formatter: (v) => f1.format(v) } },
    ];
    o2.legend = o.legend; o2.grid.top = 28;
    o2.tooltip.valueFormatter = (v) => f2.format(v) + " 兆";
    o2.series = [
      { name: "購置住宅貸款", type: "line", data: tail.map((r) => r.mortgage != null ? r.mortgage / 10000 : null), symbol: "none", lineStyle: { width: 2, color: css("--s-t") }, itemStyle: { color: css("--s-t") } },
      { name: "建築貸款（右軸）", type: "line", yAxisIndex: 1, data: tail.map((r) => r.construction != null ? r.construction / 10000 : null), symbol: "none", lineStyle: { width: 2, color: css("--s-dl") }, itemStyle: { color: css("--s-dl") } },
    ];
    chart("chartLoans").setOption(o2, true);
  }

  // ---------- signal test ----------
  function stats(xs) {
    const n = xs.length;
    if (!n) return { n: 0 };
    const mean = xs.reduce((a, b) => a + b, 0) / n;
    const sd = n > 1 ? Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1)) : NaN;
    return { n, mean, hit: xs.filter((x) => x > 0).length / n, t: n > 1 && sd > 0 ? mean / (sd / Math.sqrt(n)) : NaN };
  }
  function renderSignal() {
    const who = $("#sigWho").value, th = +$("#sigTh").value / 100, h = +$("#sigH").value;
    const rows = S.daily;
    const flow = (r) => (who === "inst" ? r.f + r.t + r.dl : r[who]);
    const obs = [];
    for (let i = 4; i + 1 + h < rows.length; i++) {
      let fs = 0, ts = 0;
      for (let j = i - 4; j <= i; j++) { fs += flow(rows[j]); ts += rows[j].turnover; }
      const ratio = fs / ts;
      const ret = rows[i + 1 + h].close / rows[i + 1].close - 1; // enter at next close, hold h days
      obs.push({ i, ratio, ret });
    }
    const nonOverlap = (list) => { const out = []; let next = -1; for (const o of list) if (o.i >= next) { out.push(o); next = o.i + h; } return out; };
    const groups = [
      { label: `淨買超 ≥ ${th * 100}%`, sel: (o) => o.ratio >= th },
      { label: `淨賣超 ≥ ${th * 100}%`, sel: (o) => o.ratio <= -th },
      { label: "全部交易日（基準）", sel: () => true },
    ];
    const pctf = (v) => (v == null || isNaN(v) ? "–" : signed(v * 100, f2) + "%");
    const tf = (v) => (isNaN(v) ? "–" : f2.format(v));
    const flag = (n, t) => (n < 20 ? "樣本不足" : Math.abs(t) >= 2 ? "統計上顯著（|t|≥2）" : "不顯著");
    let html = `<thead><tr><th>條件</th><th>樣本（重疊）</th><th>平均報酬</th><th>上漲比例</th><th>樣本（不重疊）</th><th>平均報酬</th><th>t 值</th><th>判讀</th></tr></thead><tbody>`;
    for (const g of groups) {
      const all = obs.filter(g.sel), a = stats(all.map((o) => o.ret)), b = stats(nonOverlap(all).map((o) => o.ret));
      html += `<tr><td>${g.label}</td><td>${a.n}</td><td class="${cls(a.mean)}">${pctf(a.mean)}</td><td>${a.n ? f0.format(a.hit * 100) + "%" : "–"}</td><td>${b.n}</td><td class="${cls(b.mean)}">${pctf(b.mean)}</td><td>${tf(b.t)}</td><td class="flag">${b.n ? flag(b.n, b.t) : "–"}</td></tr>`;
    }
    $("#sigTable").innerHTML = html + "</tbody>";
    const span = rows.length ? `${slash(rows[0].d)}–${slash(rows.at(-1).d)}` : "";
    $("#sigNote").innerHTML = `樣本期間 ${span}。訊號 = 近 5 個交易日淨買賣超 ÷ 同期成交值，於當日收盤後可得；報酬由<strong>次一交易日收盤</strong>起算 ${h} 個交易日。「重疊」樣本相鄰觀測共用報酬區間、彼此不獨立，判讀請看「不重疊」欄與 t 值；未扣交易成本。樣本期間短且只涵蓋單一市場狀態，結果不足以推論因果。`;
  }

  // ---------- table ----------
  const COLS = [
    ["d", "日期", (v) => slash(v)], ["close", "加權收盤", (v) => f2.format(v)], ["chg_pct", "漲跌", (v) => signed(v, f2) + "%", true],
    ["turnover", "成交值", (v) => f0.format(v)], ["f", "外陸資", signed, true], ["t", "投信", signed, true], ["dl", "自營商", signed, true],
    ["other", "非三大法人", signed, true], ["fut_f", "外資台指期", (v) => signed(v, f0), true], ["margin", "融資餘額", (v) => f1.format(v)],
    ["short", "融券(單位)", (v) => f0.format(v)], ["fx", "USD/TWD", (v) => f3.format(v)],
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
  function renderRange() { renderFlow(); renderInterval(); renderMargin(); renderFut(); renderFx(); renderTable(); }
  function renderAll() { renderMeta(); renderKpis(); renderSeriesToggle(); renderRange(); renderMacro(); renderSignal(); }

  function bind() {
    $("#range").addEventListener("click", (e) => {
      const b = e.target.closest("button"); if (!b) return;
      S.range = b.dataset.r; S.page = 0;
      [...$("#range").children].forEach((x) => x.classList.toggle("on", x === b));
      renderRange();
    });
    $("#flowMode").addEventListener("click", (e) => {
      const b = e.target.closest("button"); if (!b) return;
      S.flowMode = b.dataset.m;
      [...$("#flowMode").children].forEach((x) => x.classList.toggle("on", x === b));
      renderFlow();
    });
    $("#flowSeries").addEventListener("click", (e) => {
      const b = e.target.closest("button"); if (!b) return;
      S.series[b.dataset.k] = !S.series[b.dataset.k];
      renderSeriesToggle(); renderFlow();
    });
    ["#sigWho", "#sigTh", "#sigH"].forEach((s) => $(s).addEventListener("change", renderSignal));
    $("#prev").addEventListener("click", () => { S.page--; renderTable(); });
    $("#next").addEventListener("click", () => { S.page++; renderTable(); });
    $("#csv").addEventListener("click", downloadCsv);
    window.addEventListener("resize", () => Object.values(S.charts).forEach((c) => c.resize()));
    matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { renderSeriesToggle(); renderRange(); renderMacro(); });
  }

  async function init() {
    bind();
    try { await load(); } catch (e) { $("#stamp").textContent = "資料載入失敗"; console.error(e); return; }
    if (typeof echarts === "undefined") { $("#stamp").textContent = "圖表元件載入失敗"; renderKpis(); renderTable(); renderSignal(); return; }
    renderAll();
  }
  document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", init) : init();
})();
