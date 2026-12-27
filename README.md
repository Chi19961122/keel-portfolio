# Keel · 台股 ETF 長期投資日誌

**每週都在買進，累積到今天，哪一檔 ETF 占比最高？** Keel 用日輪記下每次投入，用資產配置呈現累積結果。從一個月的投入金額，可以一路找到買進股數、含費成本與當時寫下的理由。

**[開啟線上示範](https://keel-portfolio.pingchi-f.chatgpt.site/)** · [開發歷程](docs/history.md) · [安全設計](SECURITY.md) · [啟動及部署](docs/deployment.md) · [English](docs/english.md)

[![Keel 桌面版，日輪與每月投入曲線](docs/screenshots/dashboard.png)](https://keel-portfolio.pingchi-f.chatgpt.site/)

## 01 兩分鐘看一份投資計畫

按「進入示範版」即可體驗，無需註冊或登入 ChatGPT。示範帳號 `demo@keel.example`、密碼 `KeelDemo2026!` 都已填好。六檔台股 ETF 的代號和名稱取自上市商品，價格、組合、投入紀錄與筆記均為虛構。沒有即時報價、下單或投資建議。

1. 在 **總覽** 轉動日輪，挑一天看投入金額。切到 **日曆**，查看當天各檔 ETF 的買進股數。
2. 在 **資產配置** 選 **0050**，看它占整體市值多少，再點月份長條找出那個月的投入日。
3. 在 **筆記** 搜尋「定期定額」，比較當日心得與單筆買進理由。試寫文字不會寫入共用資料。
4. 在 **買進紀錄** 開啟 **投入試算**。以 NT$10,000 預算、每股 NT$68.50 計算，計入 NT$1 手續費後可買 145 股，還剩 NT$66.50。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/reports-dark.png">
  <img src="docs/screenshots/reports.png" alt="各檔 ETF 市值占比與每月投入">
</picture>

[示範入口](docs/screenshots/login.png) · [投資筆記](docs/screenshots/journal.png) · [投入試算](docs/screenshots/simulator.png)

## 02 本機啟動

**只看畫面**，使用 Node.js 24。在 `frontend` 目錄執行 `npm ci --ignore-scripts` 和 `npm run dev`，即可開啟與線上版相同的唯讀示範。所有查詢和試算都在瀏覽器內完成，不需要 API 金鑰或資料庫。

**查看登入、API 限流與資料庫角色**，安裝 Docker 與 Docker Compose v2。在專案根目錄執行以下指令，再開啟 [localhost:3000](http://localhost:3000/)。

```sh
docker compose up --build
```

每次容器啟動，都會依台北日期產生 60 週、兩個組合、160 筆買進、22 篇逐筆筆記與 10 篇當日心得。停止時用 `docker compose down`。

## 03 從一個問題追到程式碼

| 產品問題 | 設計選擇 | 可重現的證據 |
| --- | --- | --- |
| 不同價格、不同股數的定期投入，成本怎麼算？ | [逐筆以分加總，再除以持有股數](frontend/src/lib/etf.ts) | [含費成本、加權平均與跨年缺月](frontend/src/lib/etf.test.ts) |
| 調整參考價會不會改寫過去的投入？ | [分離日曆投入與估值](frontend/src/features/kpi/etfCalendar.ts) | [日、週、月合計與價格變動](frontend/src/features/kpi/etfCalendar.test.ts) |
| 同一天分兩次買進，筆記應該屬於哪一筆？ | [逐筆關聯和舊資料遷移](backend/src/Chi.TradeLog.Repositories/Journal/TradeJournalBackfill.cs) | [多筆候選、跨使用者與無法配對的測試](backend/tests/Chi.TradeLog.Tests/Integration/TradeJournalBackfillTests.cs) |
| 網路斷線後重送，怎樣避免重複入帳？ | [在同一資料庫交易中保存請求識別碼與結果](backend/src/Chi.TradeLog.Repositories/Data/LedgerWrite.cs) | [並行與重試測試](backend/tests/Chi.TradeLog.Tests/Integration/DatabaseBackedLedgerTests.Writes.cs) |
| AI 預覽後，使用者又改過原文怎麼辦？ | [寫入前重新核對目標、原文與提議內容](backend/src/Chi.TradeLog.Services/AiWrites/AiWriteService.cs) | [失效確認及衝突測試](backend/tests/Chi.TradeLog.Tests/Mcp/AiWriteServiceTests.cs) |
| 訪客直接呼叫 API 能改資料嗎？ | [控制器開放清單](backend/src/Chi.TradeLog.Api/Portfolio/PortfolioActions.cs)與[唯讀資料庫角色](deploy/roles.sql) | [公開站端點測試](backend/tests/Chi.TradeLog.Tests/Portfolio/PortfolioEndpointTests.cs) |

## 04 全端架構

下圖是可選的 Fly.io 部署方式，Docker 本機執行時由瀏覽器直接連到 ASP.NET Core。線上靜態版另有[獨立建置入口](frontend/showcase/build.mjs)，兩個版本共用 React 畫面及計算邏輯。

```text
Browser  ·  React / TypeScript / TanStack Query
    │  HTTPS, same origin
    ▼
Fly Proxy  ────  one Machine, Tokyo
    │
    ▼
ASP.NET Core 10  ────  static assets + rate limits + JWT
    │
    ▼
Controllers  →  Services  →  Dapper repositories
    │  Unix socket / peer authentication
    ▼
PostgreSQL 17  ·  local, ephemeral, SELECT only
```

前端以 Vite 建置，ASP.NET Core 同時提供網頁和 API。後端透過[型別映射](backend/src/Chi.TradeLog.Api/Mapping/ApiMapper.cs)分離傳入參數、領域資料及對外回應。使用者身分從已驗證的權杖取得，每筆查詢仍核對資料歸屬。

## 05 展示範圍

「市值核心」組合有 0050、006208、00692，「股息組合」有 0056、00878、00713。可合併檢視或單獨切換。兩版共用繁中與英文介面、深色模式、手機導覽和顯示偏好。範例筆記採繁體中文。

所有股數都視為持有中。每筆投入成本為買價乘以股數，加上 NT$1 示意手續費。各檔市值採各自固定的示意參考價，未實現損益為市值減成本。簡單報酬率等於未實現損益除以成本，未年化，也未計入稅負和配息。筆記中的「配息再投入」只標示本次買進的資金來源。

原產品的交易寫入、CSV 匯入、資金帳本、帳號管理、MCP 與 OAuth 行為可在原始碼和獨立測試主機中檢視。公開網站沒有註冊這些路由。測試主機不會打包進部署映像。

<p align="center">
  <img src="docs/screenshots/phone-dashboard.png" alt="手機的月度總覽" width="30%">
  <img src="docs/screenshots/phone-trades.png" alt="手機的 ETF 買進紀錄" width="30%">
  <img src="docs/screenshots/phone-reports.png" alt="手機的市值占比" width="30%">
</p>

## 06 資安與用量

示範密碼只作為操作入口。完整部署的服務端仍逐層檢查路由、身分、帳戶範圍及資料庫權限。登入、查詢、並行數與下載量各自設限。無排隊名額，超額回傳 `429` 和 `Retry-After`。詳見[威脅、測試和殘餘風險](SECURITY.md)。

Fly.io 設定採用單機展示環境。閒置可停機，喚醒時可能需要等候並重新登入。應用程式配額無法阻止所有分散式阻斷服務攻擊，也無法提供帳單硬上限。

## 07 如何驗證

| 命令 | 驗證範圍 |
| --- | --- |
| `bash scripts/test-backend.sh` | .NET 10、獨立 PostgreSQL、路由、角色、資料遷移及重送行為。要求沒有略過的測試 |
| 在 `frontend` 執行 `npm ci && npm test` | 元件、ETF 成本與市值、語言、日期和前後端筆記清理規則 |
| 在 `frontend` 執行 `npm run build` 和 `npx vitest run --config showcase/vitest.config.mjs` | 核對六檔參考價、每週日期與筆記關聯，在停用 API 的環境完成互動 |
| 在 `frontend` 執行 `npx playwright install chromium && npm run test:e2e` | 原產品操作流程，資料由本機模擬 |
| `node scripts/check-demo.mjs && bash scripts/check-roles.sh` | 已啟動的展示容器，使用真實 API 和 PostgreSQL 權限 |
| `node frontend/scripts/check-portfolio.mjs` | 已啟動的展示容器，以桌機繁中及手機英文登入、切分頁、試算和重整 |

瀏覽器測試需先安裝前端相依套件和 Chromium。容器驗證請在剛啟動的本機實例上執行，避免重複測試觸發登入限制。更多環境需求見[操作說明](docs/deployment.md)。

## 08 公開版和原產品的關係

這份作品集從持續開發的私人產品獨立整理。公開 Git 歷史從這次整理開始，沒有帶入原始儲存庫中的個人設定、實際交易或歷史提交。內容依 [GPLv3](LICENSE) 釋出，字型另見 [Geist 授權](frontend/public/Geist-LICENSE.txt)。

## 09 開發歷程

七月，兩個月的 3 號會共用一篇筆記，於是把日期改成完整年月日。十月，同一天分兩次買進又需要兩篇筆記，於是讓筆記跟著每一筆紀錄。十二月整理 ETF 展示版時，再把「當天實際投入多少」和「如今這些股數值多少」分開計算。每次修改都有一個可以重現的案例。

**[閱讀開發歷程，包含失敗案例、取捨和 AI 協作方式 →](docs/history.md)**
