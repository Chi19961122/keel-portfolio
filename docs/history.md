# 09 開發歷程

Keel 在 2026 年 7 月首次部署。**「這篇筆記究竟屬於哪一次決策？」** 七月先解決不同月份的筆記互相覆蓋，十月又發現，即使日期正確，也可能把同一天的兩次決策混在一起。

以下連結指向目前的實作與測試。公開站提供唯讀操作，寫入、匯入與 MCP 確認流程可在[獨立測試環境](../scripts/test-backend.sh)驗證。

## 2026 年 7 月 7 日｜兩個月的同一天，筆記可能互相覆蓋

最初日記只記「當月第幾天」。同一帳戶、同一商品在不同月份的 3 號寫筆記，資料庫會把它們當成同一篇。[日期遷移](../backend/src/Chi.TradeLog.Repositories/Migrations/Migration0010_JournalEntryDate.cs)把完整年月日納入唯一鍵。[月曆測試](../frontend/src/lib/metrics.test.ts)把兩個月份的交易混在一起，檢查切換月份後只會加總當月的資料。

## 2026 年 7 月 28 日｜把交易損益和帳戶現金流分開

交易獲利時，帳戶可能還沒有出金。早期兩個畫面都用「淨損益」，很難看出數字為何對不上。改版後，交易報表加總每筆損益，資金帳本另用「淨現金流」表示出金合計減去投入費用。

[帳本計算](../frontend/src/lib/funding.ts)以整數分加總，最後才轉回顯示單位。[測試](../frontend/src/lib/funding.test.ts)刻意讓兩筆費用剛好等於一筆出金，確認淨現金流精確歸零。

## 2026 年 10 月 25 日｜同一天、同一標的、兩次決策

原本每個帳戶以「商品＋日期」共用一篇筆記。上午和下午各有一筆紀錄時，兩次決策的理由和心得會混在一起。改成每篇筆記綁定一筆交易後，即使修正交易日期，筆記也跟著原交易走。

舊筆記沒有足夠資訊判斷它指的是哪一筆。遷移時只在同一使用者、帳戶、商品與日期內比對，選擇 ID 最小的一筆承接，避免複製後重複計入分析。找不到對應交易的筆記另存保留。

[遷移程式](../backend/src/Chi.TradeLog.Repositories/Journal/TradeJournalBackfill.cs)會核對筆數與內容，[PostgreSQL 測試](../backend/tests/Chi.TradeLog.Tests/Integration/TradeJournalBackfillTests.cs)涵蓋多筆候選、無法配對與不同使用者的資料隔離。

## 2026 年 11 月 15 日｜送出失敗時，先保住表單

先前表單一送出就關閉。假如請求失敗，使用者既不知道有沒有存成，也得重新輸入。現在由伺服器回覆成功後才關窗，失敗時在原表單說明原因並保留輸入。[交易表單測試](../frontend/src/pages/tradeLog/AddEditTradeModal.test.tsx)模擬斷線、伺服器錯誤與重試成功。這項保護只涵蓋仍開著的表單，重新整理頁面仍可能失去輸入。

## 2026 年 12 月｜如果已經入帳，只是回應沒送到呢？

保留表單讓人可以再按一次儲存，但伺服器可能早已寫入成功。直接比對金額和日期也不可靠，因為使用者有時確實想記兩筆相同的帳目。

因此每次開啟新增表單或匯入批次，都會產生一個[請求識別碼](../frontend/src/lib/writeId.ts)。收不到回應時，[帳本前端](../frontend/src/features/transactions/useTransactionMutations.ts)先重新查詢，不自動重送。在同一張表單手動重試時，沿用原識別碼。

[後端的冪等寫入](../backend/src/Chi.TradeLog.Repositories/Data/LedgerWrite.cs)把資料與回執放在同一筆 PostgreSQL 交易中。同一位使用者以同一識別碼重送相同內容，可以取回原結果。若改了內容，或單筆紀錄已被修改或刪除，就回覆衝突。[整合測試](../backend/tests/Chi.TradeLog.Tests/Integration/DatabaseBackedLedgerTests.Writes.cs)同時送出多個相同請求，確認只新增一筆交易，也驗證帳目重送、整批匯入與刻意新增相同交易的情境。

## 2026 年 12 月｜滑過日期時，筆記應該跟著換嗎？

手機上拖動首頁日輪，手指會經過好幾天。若每經過一天就切換編輯器，很容易失去原本正在寫的內容。[日輪元件](../frontend/src/components/SolDial/SolDial.tsx)將預覽和選取分開，拖動時先看數字，放開才切換日期。[互動測試](../frontend/e2e/sol.spec.ts)先輸入文字，再拖動、取消、換日並返回，檢查日期和原稿是否一致。

## 2026 年 12 月｜AI 預覽過的內容，確認時可能已經變了

假設 AI 提議補上一段筆記，使用者在另一個視窗先改了原文。沿用先前的確認就可能蓋掉新內容。我選擇讓 AI 在筆記空白時直接新增，修改已有內容時先讓使用者看過差異。[MCP 寫入服務](../backend/src/Chi.TradeLog.Services/AiWrites/AiWriteService.cs)在確認時重新核對目標、原文與提議內容。

[確認流程測試](../backend/tests/Chi.TradeLog.Tests/Mcp/AiWriteServiceTests.cs)會在預覽後改動原文、換一筆交易或讓確認碼過期，檢查舊確認碼無法寫入。這套流程可在測試環境驗證，公開站未開放 MCP。

## 2026 年 12 月 27 日｜公開展示與寫入測試分開

讓每位訪客各自寫入一份資料，可以直接試用完整流程，也得維護訪客隔離、資料清理與用量限制。這次展示採用一組公開帳密，讓面試官可以切換虛構帳戶、核對報表與閱讀筆記。想試算不同預算能買幾股時，結果只留在自己的瀏覽器。

[線上版](https://keel-portfolio.pingchi-f.chatgpt.site/)將虛構資料[打包成快照](../frontend/showcase/capture.mjs)，查詢都在瀏覽器完成。訪客反覆查詢不會喚醒計費中的伺服器。要看完整的前後端互動，可以用 Docker 啟動同一套畫面與 .NET API。這個版本只註冊[必要的 API](../backend/src/Chi.TradeLog.Api/Portfolio/PortfolioActions.cs)，網站連線使用[只有查詢權限的 PostgreSQL 角色](../deploy/roles.sql)。寫入流程保留在獨立測試主機。

[端點測試](../backend/tests/Chi.TradeLog.Tests/Portfolio/PortfolioEndpointTests.cs)直接送出修改請求，確認伺服器會拒絕。[示範資料測試](../backend/tests/Chi.TradeLog.Tests/Integration/PortfolioSeedTests.cs)依每筆買價、股數、費用和示意參考價重算未實現損益。

## 2026 年 12 月 27 日｜同一筆買進，在日曆和資產配置回答兩個問題

把公開版的使用情境改為台股 ETF 定期投入後，日輪需要回答「我那天投入多少」，資產配置則回答「這些股數目前值多少」。若用同一個損益欄位畫兩張圖，改變參考價就會連帶改寫過去的投入紀錄。

例如，分別用 NT$65 和 NT$60 各買 100 股，每筆手續費 NT$1。日曆保留兩筆投入 NT$6,501 與 NT$6,001，持有 200 股的平均成本是 NT$62.51。參考價設為 NT$68.50 時，估計市值 NT$13,700，未實現損益 NT$1,198。這也是展示站導覽使用的例子。

[日曆](../frontend/src/features/kpi/etfCalendar.ts)只累計含費成本，[資產配置](../frontend/src/pages/reports/Allocation.tsx)依各檔參考市值計算占比。為了沿用原有的唯讀 API 契約，展示資料的 `exit` 欄位裝的是固定示意參考價，`closedAt` 和 `holdingMinutes` 維持空值。這個模型只支援全數持有的買進批次，未處理分批賣出或配息入帳。

[計算測試](../frontend/src/lib/etf.test.ts)用不同股數檢查加權平均，並保留跨年時沒投入的月份。[日曆測試](../frontend/src/features/kpi/etfCalendar.test.ts)改動參考價，驗證投入曲線維持不變。[展示站測試](../frontend/showcase/app.test.mjs)則停用 API，從導覽一路操作到試算、搜尋和配置切換。

## 開發時如何與 AI 協作

這次整理公開版，我先決定展示範圍與資料使用限制，再由多個 AI 代理分工檢查相依性、修改前後端程式、設計虛構資料、撰寫及執行測試。例如，負責建庫的代理在隔離的 PostgreSQL 容器重跑初始化，確認不會重複建立示範資料，並模擬在已有資料的情況下強制重跑，驗證程序會拒絕覆寫。
