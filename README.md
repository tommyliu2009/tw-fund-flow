# 台股資金脈動 (tw-fund-flow)

用證交所、期交所和中央銀行的公開資料，每天整理台股的資金動向，做成靜態儀表板。

**網站：** https://tommyliu2009.github.io/tw-fund-flow/

## 內容

- **總覽**：資金溫度計（外資、投信、期貨部位、匯率的百分位綜合）、指數與法人資金、區間累計
- **法人籌碼**：連續買賣超、買賣超強度 z 分數與異常日、土洋對作、外資現貨＋期貨綜合部位
- **槓桿與期貨**：融資餘額、券資比、去槓桿日、台指期三大法人淨未平倉
- **匯率與總經**：匯率對照外資累計、20 日滾動相關、M1B/M2、存放款、房貸、外匯存底、CPI，以及「M1B/M2 黃金交叉」回測
- **研究室**：分位數分析、領先落後相關、事件研究、門檻檢驗、多因子迴歸（Newey-West），會自動產生摘要
- **台股 ETF**：台灣50（0050）、正2（00631L）、反1（00632R）走勢與槓桿追蹤效率（β、波動耗損、追蹤誤差），規模前 10 大台股 ETF 的規模、溢折價、區間報酬與每日申購贖回淨額（`data/etf.json`；申贖資料只有當日快照，自 2026-12-07 起逐日累積）
- **每日明細**：可以分頁瀏覽，也可以下載 CSV

分析程式放在 `assets/analytics.js`，是純函式，不碰網頁元素，可以直接用 Node 載入測試。

## 架構

```
scripts/fetch.py      Python 抓資料（只用 requests），結果寫入 data/*.json
data/                 daily.json、macro.json、etf.json、meta.json
index.html, assets/   純前端頁面，圖表用 ECharts（cdnjs）
.github/workflows/    GitHub Actions：每天定時抓資料、commit，再部署到 GitHub Pages
```

排程（台灣時間，週一到週五）：16:40 抓指數、法人、期貨和匯率；22:10 再跑一次，補上晚間才公布的融資融券餘額。

目前由本機的 Windows 工作排程器執行 `scripts/local-update.ps1`，工作名稱是 `tw-fund-flow update`。它會抓資料、commit 並推送，推送後 GitHub Pages 會自動重建，紀錄寫在 `logs/` 資料夾。電腦在排程時間沒開機的話，下次開機後會補跑。GitHub Actions 的 workflow 目前停用，帳號能使用 Actions 後可以改回雲端排程。

## 在本機執行

```bash
pip install -r requirements.txt
python scripts/fetch.py --since 2026-01-01   # 第一次執行：回補歷史資料
python scripts/fetch.py                      # 平常執行：只抓新資料
python -m http.server 8765                   # 打開 http://127.0.0.1:8765
```

## 統計口徑

- 外陸資不含外資自營商。外資自營商的金額已經算在自營商裡，這和證交所合計數的算法相同。
- 「非三大法人」是三大法人合計的剩餘數，包含自然人、一般法人和政府相關基金，**不等於散戶**。
- 融資融券以次一交易日報表的「前日餘額」為準，程式會自動回補前一天的數字。
- 央行統計資料庫的更新通常比央行新聞稿晚幾天。
- 買賣超是成交金額的差額，不是資金的匯入匯出。

## 免責聲明

本站只做資料整理與研究用途，**不構成任何投資建議**。

## 更新排程（2026-12-11 起）
每日更新改由 Grok Bot 的雲端盒子執行（`box_update.sh`，邏輯在盒子的 `/workspace/moneyflow-sites/update_site.sh`），Windows 工作排程請停用。
