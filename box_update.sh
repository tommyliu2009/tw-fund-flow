#!/usr/bin/env bash
# tw-fund-flow 每日更新（盒子版，取代 Windows 工作排程）；共用邏輯見 /workspace/moneyflow-sites/update_site.sh
exec /workspace/moneyflow-sites/update_site.sh tw-fund-flow https://stock.moneyflow.tw/data/meta.json
