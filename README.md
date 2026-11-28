# 台股資金脈動 (tw-fund-flow)

用證交所、期交所和中央銀行的公開資料，每天整理台股的資金動向，做成靜態儀表板。

**網站：** https://tommyliu2009.github.io/tw-fund-flow/

## 內容

- **市場總覽**：加權指數、成交值，以及外陸資、投信、自營商和非三大法人的每日與累計買賣超
- **槓桿與期貨**：融資餘額、融券、台指期三大法人淨未平倉、美元兌新台幣匯率
- **貨幣與信用**：M1B、M2 年增率，貨幣機構存款與放款，購置住宅貸款與建築貸款
- **訊號檢驗**：比較法人近 5 日淨買賣超占成交值的比例和之後 5 或 20 日的報酬，同時列出重疊與不重疊樣本，並附 t 值
- **每日明細**：可以分頁瀏覽，也可以下載 CSV

## 架構

```
scripts/fetch.py      Python 抓資料（只用 requests），結果寫入 data/*.json
data/                 daily.json、macro.json、meta.json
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
