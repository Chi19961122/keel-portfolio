# Keel · 期貨交易日誌

**同一套策略，為什麼有些日子會偏離計畫？** Keel 把逐筆損益、進出場理由與當下的情緒放回同一天，讓交易者能從週報回到一筆具體決策。

**[開啟線上示範](https://keel-portfolio.pingchi-f.chatgpt.site/)** · [開發歷程](docs/history.md) · [安全設計](SECURITY.md) · [啟動及部署](docs/deployment.md) · [English](docs/english.md)

[![Keel 桌面版，月曆日輪、累計損益和每日覆盤](docs/screenshots/dashboard.png)](https://keel-portfolio.pingchi-f.chatgpt.site/)

## 01 先試一趟覆盤

線上示範採用完整展示站產生的虛構資料快照。瀏覽、搜尋、繪圖與試算都在瀏覽器完成，沒有交易 API 或遠端寫入。要檢視真正的登入、限流和資料庫權限，請啟動下方的 Docker 版本。

按「進入示範版」即可登入。共用帳號為 `demo@keel.example`，密碼為 `KeelDemo2026!`。這組帳密刻意公開，只能讀取虛構資料。請勿輸入個人資料。

1. 在 **儀表板** 轉動日期，先看某一天的盈虧，再從 **日曆** 進入當日明細。
2. 在 **筆記** 搜尋「回測」或「追價」，核對同一天兩筆交易各自的理由與心情。
3. 開啟 **分析報表**，從週損益找到錯誤成本。切換 Atlas 和 Orbit 帳戶，觀察交易範圍如何改變。
4. 在 **交易** 開啟計算機，調整口數與價差。試算只在瀏覽器進行，關閉後不會修改共用紀錄。

## 02 本機啟動

需要 Docker 和 Docker Compose v2。從專案根目錄執行以下指令，再開啟 [localhost:3000](http://localhost:3000/)。

```sh
docker compose up --build
```

不需要設定資料庫密碼、雲端金鑰或匯入交易檔。每次容器啟動，都會依當下的台北日期生成兩個帳戶、160 筆交易、22 篇逐筆筆記與 10 篇每日總結。停止時用 `docker compose down`。

## 03 從一個問題追到程式碼

| 產品問題 | 設計選擇 | 可重現的證據 |
| --- | --- | --- |
| 同一商品一天交易兩次，筆記應該屬於誰？ | [逐筆關聯和舊資料遷移](backend/src/Chi.TradeLog.Repositories/Journal/TradeJournalBackfill.cs) | [多筆候選、跨使用者與無法配對的測試](backend/tests/Chi.TradeLog.Tests/Integration/TradeJournalBackfillTests.cs) |
| 網路斷線後重送，怎樣避免重複入帳？ | [在同一資料庫交易中保存請求識別碼與結果](backend/src/Chi.TradeLog.Repositories/Data/LedgerWrite.cs) | [並行與重試測試](backend/tests/Chi.TradeLog.Tests/Integration/DatabaseBackedLedgerTests.Writes.cs) |
| AI 預覽後，使用者又改過原文怎麼辦？ | [寫入前重新核對目標、原文與提議內容](backend/src/Chi.TradeLog.Services/AiWrites/AiWriteService.cs) | [失效確認及衝突測試](backend/tests/Chi.TradeLog.Tests/Mcp/AiWriteServiceTests.cs) |
| 訪客直接呼叫 API 能改資料嗎？ | [控制器開放清單](backend/src/Chi.TradeLog.Api/Portfolio/PortfolioActions.cs)與[唯讀資料庫角色](deploy/roles.sql) | [公開站端點測試](backend/tests/Chi.TradeLog.Tests/Portfolio/PortfolioEndpointTests.cs) |

## 04 完整版架構

以下是可部署到 Fly.io 的版本。線上靜態版另有[獨立建置入口](frontend/showcase/build.mjs)，兩個版本共用 React 畫面及計算邏輯。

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

兩個版本都保留儀表板、交易、日曆、筆記、報表、顯示偏好和本機試算。畫面支援繁中、英文、深色模式和手機導覽。範例筆記採繁體中文。

原產品的交易寫入、CSV 匯入、資金帳本、帳號管理、MCP 與 OAuth 行為可在原始碼和獨立測試主機中檢視。公開網站沒有註冊這些路由。測試主機不會打包進部署映像。

<p align="center">
  <img src="docs/screenshots/phone-dashboard.png" alt="手機的月度總覽" width="30%">
  <img src="docs/screenshots/phone-trades.png" alt="手機的逐筆交易" width="30%">
  <img src="docs/screenshots/phone-reports.png" alt="手機的分析報表" width="30%">
</p>

## 06 資安與用量

示範密碼只作為操作入口。完整部署的服務端仍逐層檢查路由、身分、帳戶範圍及資料庫權限。登入、查詢、並行數與下載量各自設限。無排隊名額，超額回傳 `429` 和 `Retry-After`。詳見[威脅、測試和殘餘風險](SECURITY.md)。

Fly.io 設定採用單機展示環境。閒置可停機，喚醒時可能需要等候並重新登入。應用程式配額無法阻止所有分散式阻斷服務攻擊，也無法提供帳單硬上限。

## 07 如何驗證

| 命令 | 驗證範圍 |
| --- | --- |
| `bash scripts/test-backend.sh` | .NET 10、獨立 PostgreSQL、路由、角色、資料遷移及重送行為。要求沒有略過的測試 |
| 在 `frontend` 執行 `npm ci && npm test` | 元件、損益計算、語言、日期和前後端筆記清理規則 |
| 在 `frontend` 執行 `npx playwright install chromium && npm run test:e2e` | 原產品操作流程，資料由本機模擬 |
| `node scripts/check-demo.mjs && bash scripts/check-roles.sh` | 已啟動的展示容器，使用真實 API 和 PostgreSQL 權限 |
| `node frontend/scripts/check-portfolio.mjs` | 已啟動的展示容器，以桌機繁中及手機英文登入、切分頁、試算和重整 |

瀏覽器測試需先安裝前端相依套件和 Chromium。容器驗證請在剛啟動的本機實例上執行，避免重複測試觸發登入限制。更多環境需求見[操作說明](docs/deployment.md)。

## 08 公開版和原產品的關係

這份作品集從持續開發的私人產品獨立整理。公開 Git 歷史從這次整理開始，沒有帶入原始儲存庫中的個人設定、實際交易或歷史提交。內容依 [GPLv3](LICENSE) 釋出，字型另見 [Geist 授權](frontend/public/Geist-LICENSE.txt)。

## 09 開發歷程

七月曾用「當月第幾天」當筆記的鍵，跨月後才發現兩個月的 3 號會互相覆蓋。修成完整日期，十月又碰到同一天、同商品的兩筆交易需要分開檢討。這促使資料模型改成逐筆關聯，也留下了舊筆記無法準確配對時該如何處理的問題。

**[閱讀開發歷程，包含失敗案例、取捨和 AI 協作方式 →](docs/history.md)**
