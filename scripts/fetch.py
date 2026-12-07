"""Fetch Taiwan market fund-flow data from official public sources.

Writes:
  data/daily.json  - one record per TWSE trading day
  data/macro.json  - monthly central-bank money & credit series
  data/meta.json   - update timestamps and source notes

Usage:
  python scripts/fetch.py                # incremental update
  python scripts/fetch.py --since 2026-01-01   # backfill from a date
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import re
import sys
import time
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
DAILY = DATA / "daily.json"
MACRO = DATA / "macro.json"
META = DATA / "meta.json"

TZ = dt.timezone(dt.timedelta(hours=8))
UA = {"User-Agent": "Mozilla/5.0 (compatible; tw-fund-flow/1.0; open-data dashboard)"}
TWSE_SLEEP = 2.5  # TWSE throttles rapid requests

session = requests.Session()
session.headers.update(UA)


def log(*a):
    print(*a, file=sys.stderr, flush=True)


def num(s: str) -> float | None:
    s = str(s).strip().replace(",", "")
    if s in ("", "-", "--", "X"):
        return None
    try:
        return float(s)
    except ValueError:
        return None


def get_json(url: str, params=None, retries: int = 3):
    for i in range(retries):
        try:
            r = session.get(url, params=params, timeout=30)
            r.raise_for_status()
            return json.loads(r.content.decode("utf-8-sig"))
        except Exception as e:  # noqa: BLE001
            log(f"  retry {i + 1}/{retries} {url}: {e}")
            time.sleep(5 * (i + 1))
    raise RuntimeError(f"failed: {url} {params}")


def roc_to_iso(s: str) -> str:
    y, m, d = s.split("/")
    return f"{int(y) + 1911:04d}-{int(m):02d}-{int(d):02d}"


# ---------------------------------------------------------------- TWSE ----

def twse_month_index(year: int, month: int) -> list[dict]:
    """Trading days with index close, change and turnover (億元)."""
    j = get_json(
        "https://www.twse.com.tw/rwd/zh/afterTrading/FMTQIK",
        {"date": f"{year}{month:02d}01", "response": "json"},
    )
    time.sleep(TWSE_SLEEP)
    if j.get("stat") != "OK":
        return []
    out = []
    for row in j.get("data", []):
        close, chg = num(row[4]), num(row[5])
        prev = close - chg if close is not None and chg is not None else None
        out.append({
            "d": roc_to_iso(row[0]),
            "close": close,
            "chg_pct": round(chg / prev * 100, 2) if prev else None,
            "turnover": round(num(row[2]) / 1e8, 1),
        })
    return out


def twse_institutional(day: str) -> dict | None:
    """三大法人買賣差額 (億元). Foreign excludes foreign dealers (counted in dealers)."""
    j = get_json(
        "https://www.twse.com.tw/rwd/zh/fund/BFI82U",
        {"type": "day", "dayDate": day.replace("-", ""), "response": "json"},
    )
    time.sleep(TWSE_SLEEP)
    if j.get("stat") != "OK":
        return None
    rows = {r[0]: num(r[3]) or 0.0 for r in j["data"]}
    dealer = sum(v for k, v in rows.items() if k.startswith("自營商"))
    trust = sum(v for k, v in rows.items() if k.startswith("投信"))
    foreign = sum(v for k, v in rows.items() if k.startswith("外資及陸資"))
    f, t, dl = (round(x / 1e8, 1) for x in (foreign, trust, dealer))
    return {"f": f, "t": t, "dl": dl, "other": round(-(f + t + dl), 1)}


def twse_margin(day: str) -> dict | None:
    """信用交易統計: 融資金額(億元), 融券(交易單位). Also returns prior-day balances."""
    j = get_json(
        "https://www.twse.com.tw/rwd/zh/marginTrading/MI_MARGN",
        {"date": day.replace("-", ""), "selectType": "MS", "response": "json"},
    )
    time.sleep(TWSE_SLEEP)
    if j.get("stat") != "OK" or not j.get("tables"):
        return None
    rows = {r[0]: r for r in j["tables"][0]["data"]}
    amt = rows.get("融資金額(仟元)")
    short = rows.get("融券(交易單位)")
    units = rows.get("融資(交易單位)")
    if not amt or not short or not units:
        return None
    return {
        "margin": round(num(amt[5]) / 1e5, 1),
        "short": int(num(short[5])),
        "margin_units": int(num(units[5])),
        "prev_margin_units": int(num(units[4])),
        "prev_margin": round(num(amt[4]) / 1e5, 1),
        "prev_short": int(num(short[4])),
    }


# -------------------------------------------------------------- TAIFEX ----

def taifex_txf_oi(start: str, end: str) -> dict[str, dict]:
    """臺股期貨 三大法人 未平倉口數淨額, keyed by ISO date."""
    r = session.post(
        "https://www.taifex.com.tw/cht/3/futContractsDateDown",
        data={"queryStartDate": start.replace("-", "/"),
              "queryEndDate": end.replace("-", "/"), "commodityId": "TXF"},
        timeout=60,
    )
    r.raise_for_status()
    text = r.content.decode("big5", errors="replace")
    out: dict[str, dict] = {}
    key = {"外資": "fut_f", "投信": "fut_t", "自營商": "fut_dl"}
    for line in text.splitlines()[1:]:
        c = [x.strip() for x in line.split(",")]
        k = next((v for p, v in key.items() if len(c) >= 14 and c[2].startswith(p)), None)
        if not k or num(c[13]) is None:
            continue
        d = c[0].replace("/", "-")
        out.setdefault(d, {})[k] = int(num(c[13]))
    time.sleep(1)
    return out


# ------------------------------------------------------------- CBC FX ----

def cbc_fx_recent() -> dict[str, float]:
    """央行 新台幣對美元銀行間收盤匯率 — latest ~60 business days (HTML table)."""
    r = session.get("https://www.cbc.gov.tw/tw/lp-645-1-1-60.html", timeout=30)
    r.raise_for_status()
    html = r.text
    out = {}
    for m in re.finditer(r"(\d{4}/\d{2}/\d{2}).{0,400}?data-th=\"NTD/USD\"><span>([\d.]+)</span>", html, re.S):
        out[m.group(1).replace("/", "-")] = float(m.group(2))
    return out


def cbc_cpx(name: str) -> dict:
    j = get_json(f"https://cpx.cbc.gov.tw/API/DataAPI/Get?FileName={name}")
    return j


def cbc_fx_history() -> dict[str, float]:
    j = cbc_cpx("BP01D01")
    out = {}
    for row in j["data"]["dataSets"]:
        if row[0] >= "20250101" and num(row[1]):
            d = row[0]
            out[f"{d[:4]}-{d[4:6]}-{d[6:]}"] = num(row[1])
    return out


def cpx_columns(j: dict) -> list[str]:
    """Flatten px structure (Table1 outermost) into column labels."""
    tables = [[x["data"].strip() for x in v] for v in j["data"]["structure"].values()]
    cols = [""]
    for t in tables:
        cols = [f"{c}|{x}" if c else x for c in cols for x in t]
    return cols


def cpx_series(name: str, wanted: dict[str, str], since: str = "2023M01") -> tuple[dict, str]:
    j = cbc_cpx(name)
    cols = cpx_columns(j)
    idx = {}
    for key, label in wanted.items():
        hits = [i for i, c in enumerate(cols) if c == label]
        if not hits:
            raise RuntimeError(f"{name}: column not found {label!r}; have {cols[:12]}")
        idx[key] = hits[0] + 1  # +1 for period column
    out: dict[str, dict] = {}
    for row in j["data"]["dataSets"]:
        if row[0] < since:
            continue
        out[row[0]] = {k: num(row[i]) for k, i in idx.items()}
    return out, j["meta"].get("units", "")


def fetch_macro() -> dict:
    series: dict[str, dict] = {}
    units = {}
    parts = [
        ("EF01M01", {
            "m1b": "貨幣總計數-M1B|日平均|金額", "m1b_yoy": "貨幣總計數-M1B|日平均|年增率",
            "m2": "貨幣總計數-M2|日平均|金額", "m2_yoy": "貨幣總計數-M2|日平均|年增率",
        }),
        ("EF03M01", {"deposits": "貨幣機構存款-合計|期底餘額", "deposits_yoy": "貨幣機構存款-合計|年增率"}),
        ("EF35M01", {"loans": "放款-計|原始值"}),
        ("EF99M01", {"mortgage": "消費者貸款-購置住宅貸款|原始值", "construction": "建築貸款|原始值"}),
        ("EF07M01", {"twii": "股票市場股價指數(民國５５年=１００)(１９６６=１００）",
                     "fx_reserve": "外匯存底(百萬美元)", "cpi_yoy": "消費者物價指數年增率"}),
    ]
    for name, wanted in parts:
        try:
            s, u = cpx_series(name, wanted, since="2010M01")
        except RuntimeError as e:
            log(f"  {name}: {e}")
            raise
        units[name] = u
        # normalise everything to 億元 (EF35/EF99 are published in 百萬元)
        if name in ("EF35M01", "EF99M01") and "百萬" in u:
            for vals in s.values():
                for k in vals:
                    if not k.endswith("_yoy") and vals[k] is not None:
                        vals[k] = round(vals[k] / 100, 1)
        for m, vals in s.items():
            series.setdefault(m, {}).update(vals)
    months = sorted(series)
    return {"units": units, "rows": [{"m": m, **series[m]} for m in months]}


# ----------------------------------------------------------------- ETF ----

ETF = DATA / "etf.json"
ETF_FIXED = ["0050", "00631L", "00632R"]  # 台灣50、正2、反1 always tracked
ETF_TOP = 10
ETF_SINCE = "2026-01-01"


def etf_snapshot() -> tuple[str | None, list[dict]]:
    """TWSE MIS all-ETF file: units outstanding, est. NAV, price, premium.

    k == "1" marks ETFs whose holdings are domestic stocks (incl. leveraged/inverse).
    """
    j = get_json("https://mis.twse.com.tw/stock/data/all_etf.txt")
    rows, day = [], None
    for g in j.get("a1", []):
        for x in g.get("msgArray", []):
            units, nav, prev_nav, px = num(x.get("c")), num(x.get("f")), num(x.get("h")), num(x.get("e"))
            nav = nav or prev_nav
            if not units or not nav:
                continue
            d = str(x.get("i", ""))
            if len(d) == 8:
                day = max(day or "", f"{d[:4]}-{d[4:6]}-{d[6:]}")
            chg = num(x.get("d")) or 0.0
            rows.append({
                "code": x["a"].strip(), "name": re.sub(r"[（(].*$", "", x["b"]).strip(),
                "domestic": str(x.get("k")) == "1",
                "units": int(units), "units_chg": int(chg),
                "nav": nav, "price": px, "prem": num(x.get("g")),
                "size": round(units * nav / 1e8, 1),           # 億元
                "flow": round(chg * nav / 1e8, 2),             # 申購(+)/贖回(−) 估計，億元
            })
    return day, rows


def twse_stock_month(code: str, year: int, month: int) -> list[list]:
    """[date, close, value(億元)] for one security-month (TWSE listed only)."""
    j = get_json(
        "https://www.twse.com.tw/rwd/zh/afterTrading/STOCK_DAY",
        {"date": f"{year}{month:02d}01", "stockNo": code, "response": "json"},
    )
    time.sleep(TWSE_SLEEP)
    if j.get("stat") != "OK":
        return []
    out = []
    for row in j.get("data", []):
        close = num(row[6])
        if close is None:
            continue
        out.append([roc_to_iso(row[0]), close, round((num(row[2]) or 0) / 1e8, 2)])
    return out


def update_etf(today: dt.date, errors: list[str]):
    etf = load(ETF, {})
    hist: dict[str, list] = etf.get("hist", {})
    flows: dict[str, dict] = etf.get("flows", {})

    day, snap = etf_snapshot()
    dom = sorted((r for r in snap if r["domestic"]), key=lambda r: -r["size"])
    plain = [r for r in dom if not r["code"].endswith(("L", "R"))]
    top = [r["code"] for r in plain[:ETF_TOP]]
    codes = list(dict.fromkeys(ETF_FIXED + top))
    by = {r["code"]: r for r in snap}

    # daily creations/redemptions history (forward only: the source is a live snapshot)
    if day:
        flows[day] = {c: [by[c]["units"], by[c]["units_chg"], by[c]["nav"]] for c in codes if c in by}

    # price history: backfill new codes from ETF_SINCE, otherwise refresh the last 2 months
    for c in codes:
        rows = {r[0]: r for r in hist.get(c, [])}
        start = dt.date.fromisoformat(ETF_SINCE) if not rows else today - dt.timedelta(days=35)
        try:
            for y, m in month_iter(start, today):
                for r in twse_stock_month(c, y, m):
                    rows[r[0]] = r
        except RuntimeError as e:
            errors.append(f"etf {c}: {e}")
        hist[c] = [rows[d] for d in sorted(rows)]
        log(f"  etf {c}: {len(hist[c])} days")

    etf.update({
        "updated": dt.datetime.now(TZ).isoformat(timespec="minutes"),
        "snap_date": day,
        "codes": codes,
        "fixed": ETF_FIXED,
        "rank": [{k: v for k, v in r.items() if k != "domestic"} for r in plain[:20]],
        "lev": [{k: v for k, v in r.items() if k != "domestic"} for r in dom if r["code"].endswith(("L", "R"))],
        "hist": {c: hist[c] for c in codes if hist.get(c)},
        "flows": {d: flows[d] for d in sorted(flows)[-260:]},
    })
    save(ETF, etf)


# --------------------------------------------------------------- main ----

def load(path: Path, default):
    if path.exists():
        return json.loads(path.read_text(encoding="utf-8"))
    return default


def save(path: Path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def month_iter(start: dt.date, end: dt.date):
    y, m = start.year, start.month
    while (y, m) <= (end.year, end.month):
        yield y, m
        y, m = (y + 1, 1) if m == 12 else (y, m + 1)


def macro_only():
    meta = load(META, {})
    macro = fetch_macro()
    save(MACRO, macro)
    meta["macro_updated"] = dt.datetime.now(TZ).isoformat(timespec="minutes")
    meta["macro_latest"] = macro["rows"][-1]["m"]
    save(META, meta)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--since", help="backfill start date YYYY-MM-DD")
    ap.add_argument("--skip-macro", action="store_true")
    ap.add_argument("--macro-only", action="store_true")
    ap.add_argument("--skip-etf", action="store_true")
    ap.add_argument("--etf-only", action="store_true")
    args = ap.parse_args()
    if args.macro_only:
        macro_only()
        return
    if args.etf_only:
        errs: list[str] = []
        update_etf(dt.datetime.now(TZ).date(), errs)
        meta = load(META, {})
        meta["etf_updated"] = dt.datetime.now(TZ).isoformat(timespec="minutes")
        save(META, meta)
        for e in errs:
            log("  ERR", e)
        return

    now = dt.datetime.now(TZ)
    today = now.date()
    records = {r["d"]: r for r in load(DAILY, [])}
    meta = load(META, {})
    errors = []

    if args.since:
        start = dt.date.fromisoformat(args.since)
    elif records:
        start = dt.date.fromisoformat(max(records)) - dt.timedelta(days=10)
    else:
        start = dt.date(today.year, 1, 1)

    # 1) trading calendar + index + turnover
    log(f"index months from {start}")
    for y, m in month_iter(start, today):
        for row in twse_month_index(y, m):
            if row["d"] >= start.isoformat():
                records.setdefault(row["d"], {"d": row["d"]}).update(row)

    days = sorted(d for d in records if d >= start.isoformat())

    # 2) institutional + margin per day (only where missing, plus last 3 days refresh)
    recent = set(days[-3:])
    for d in days:
        r = records[d]
        if "f" not in r or d in recent:
            try:
                inst = twse_institutional(d)
                if inst:
                    r.update(inst)
            except RuntimeError as e:
                errors.append(str(e))
        if "margin_units" not in r or d in recent:
            try:
                mg = twse_margin(d)
                if mg:
                    r["margin"], r["short"], r["margin_units"] = mg["margin"], mg["short"], mg["margin_units"]
                    # TWSE says the next day's "前日餘額" is the authoritative balance
                    prev = max((x for x in records if x < d), default=None)
                    if prev and "margin" in records[prev]:
                        records[prev]["margin"] = mg["prev_margin"]
                        records[prev]["short"] = mg["prev_short"]
                        records[prev]["margin_units"] = mg["prev_margin_units"]
            except RuntimeError as e:
                errors.append(str(e))
        log(f"  {d} {'ok' if 'f' in r else 'missing'}")
        if days.index(d) % 15 == 14:  # checkpoint so a long backfill can resume
            save(DAILY, [records[x] for x in sorted(records)])

    # 3) futures open interest (monthly chunks)
    # TAIFEX returns an HTML error page if the end date has no data yet
    last_day = dt.date.fromisoformat(max(records)) if records else today
    for y, m in month_iter(start, last_day):
        a = max(dt.date(y, m, 1), start)
        b = min((dt.date(y + (m == 12), m % 12 + 1, 1) - dt.timedelta(days=1)), last_day)
        if b < a:
            continue
        try:
            for d, v in taifex_txf_oi(a.isoformat(), b.isoformat()).items():
                if d in records:
                    records[d].update(v)
        except Exception as e:  # noqa: BLE001
            errors.append(f"taifex {y}-{m}: {e}")

    # 4) FX
    fx = {}
    try:
        if args.since or not any("fx" in r for r in records.values()):
            fx.update(cbc_fx_history())
    except Exception as e:  # noqa: BLE001
        errors.append(f"cbc fx history: {e}")
    try:
        fx.update(cbc_fx_recent())
    except Exception as e:  # noqa: BLE001
        errors.append(f"cbc fx recent: {e}")
    for d, v in fx.items():
        if d in records:
            records[d]["fx"] = v

    save(DAILY, [records[d] for d in sorted(records)])
    meta["daily_updated"] = now.isoformat(timespec="minutes")
    meta["last_trading_day"] = max(records) if records else None

    # 5) macro
    if not args.skip_macro:
        try:
            macro = fetch_macro()
            save(MACRO, macro)
            meta["macro_updated"] = now.isoformat(timespec="minutes")
            meta["macro_latest"] = macro["rows"][-1]["m"] if macro["rows"] else None
        except Exception as e:  # noqa: BLE001
            errors.append(f"macro: {e}")

    # 6) Taiwan-equity ETFs
    if not args.skip_etf:
        try:
            update_etf(today, errors)
            meta["etf_updated"] = dt.datetime.now(TZ).isoformat(timespec="minutes")
        except Exception as e:  # noqa: BLE001
            errors.append(f"etf: {e}")

    meta["errors"] = errors[-20:]
    save(META, meta)
    log(f"done: {len(records)} days, {len(errors)} errors")
    for e in errors:
        log("  ERR", e)
    # fail the job only if nothing at all could be fetched for the latest day
    if records and "f" not in records[max(records)] and errors:
        sys.exit(1)


if __name__ == "__main__":
    main()
