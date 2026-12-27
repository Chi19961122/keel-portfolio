# 安全設計與限制

Keel 作品集假設任何人都知道展示帳密，也可以不經網頁直接發出請求。網站的安全目標是讓訪客只能看虛構資料、維持下一位訪客看到的內容，並限制公開流量的成本。此配置不適合存放真實帳戶或交易。

## 兩種執行方式

[線上示範](https://keel-portfolio.pingchi-f.chatgpt.site/)只提供靜態檔案。資料由[建置時的擷取程式](frontend/showcase/capture.mjs)從本機展示容器取得，先驗證示範身分、兩個組合與資料筆數，排除權杖和登入回應。[虛構樣本](frontend/showcase/data.json)已隨原始碼公開，CI 會用全新資料庫重建並比對。ETF 名稱與代號為公開資訊，價格、股數與筆記均為虛構。按鈕只切換瀏覽器中的展示狀態，沒有需要保密的內容。視圖直接讀取[本機資料模型](frontend/showcase/readModels.mjs)，沒有交易服務，也不會喚醒 Fly.io 機器。

以下的服務端防護適用於 Docker 和 Fly.io 部署。

## 從入口到資料庫

| 風險 | 防護與取捨 | 檢查方式 |
| --- | --- | --- |
| 私人資料誤上線 | [容器建置清單](.dockerignore)排除 Git、測試主機與本機設定。每次啟動只從遷移檔建立新的 PostgreSQL。種子資料與預期筆數不符就停止啟動。 | [資料一致性測試](backend/tests/Chi.TradeLog.Tests/Integration/PortfolioSeedTests.cs) |
| 直接呼叫修改功能 | 在 MVC 產生路由前只保留 [11 個動作](backend/src/Chi.TradeLog.Api/Portfolio/PortfolioActions.cs)。只允許登入和更新工作階段使用 POST。管理、註冊、匯入、檔案上傳、MCP、OAuth 和 Swagger 均未開放。 | [端點測試](backend/tests/Chi.TradeLog.Tests/Portfolio/PortfolioEndpointTests.cs) |
| 偽造身分或跨帳戶查詢 | [入口程式](backend/src/Chi.TradeLog.Api/Program.cs)驗證簽章、簽發者、受眾、效期、固定信箱與非管理員的示範身分。金鑰只存在當次程序中，權杖有效 30 分鐘，允許在有效期間更新。忽略「記住我」。 | [容器檢查](scripts/check-demo.mjs)驗證登入、權杖聲明、帳戶集合與 API 結果 |
| 跨站請求、注入與超大輸入 | [請求檢查](backend/src/Chi.TradeLog.Api/Portfolio/PortfolioRequests.cs)對瀏覽器 POST 比對來源，限制日期格式、查詢欄位與兩個允許的帳戶 ID。登入只收 JSON，本文最多 1 KiB，未知欄位拒絕。使用 [Dapper 參數](backend/src/Chi.TradeLog.Repositories/Trades/TradeRepository.cs)傳遞查詢值。 | 檢查不合法輸入、錯誤媒體類型、未登入請求和跨來源 POST |
| 筆記含非預期的 HTML | 前後端共用[清理案例](docs/sanitizer-vectors.json)。[回應標頭](backend/src/Chi.TradeLog.Api/Middleware/SecurityHeadersMiddleware.cs)限制腳本、樣式和網路連線只能同源，禁止嵌入其他網站，停用內容類型猜測。Fly 強制 HTTPS。 | 前後端單元測試與[真實瀏覽器檢查](frontend/scripts/check-portfolio.mjs) |
| 應用程式誤寫資料庫 | [啟動程序](deploy/start.sh)分開建庫與服務身分。PostgreSQL 僅用 [Unix socket 與 peer 驗證](deploy/pg_hba.conf)。[服務角色](deploy/roles.sql)只可讀八張應用程式表，無建立、暫存表或修改權限。最多六條連線，單次 SQL 限三秒。 | 在實際容器內執行 [check-roles.sh](scripts/check-roles.sh) |

登入資訊刻意公開，來源檢查也無法驗證非瀏覽器客戶端的身分。即使訪客直接使用展示權杖，路由、資料範圍與資料庫權限仍然生效。

在 HTTP 開始接收請求之前，[啟動檢查](backend/src/Chi.TradeLog.Api/Portfolio/PortfolioDatabaseWarmup.cs)使用實際連線池驗證唯讀角色、三秒 SQL 時限與唯一的示範身分。暫時性連線錯誤最多嘗試四次。啟動後的健康檢查不逐次查詢資料庫。

## 流量與費用

[流量限制](backend/src/Chi.TradeLog.Api/Portfolio/PortfolioTraffic.cs)先於驗證、資料庫及靜態資源執行。一般請求包含未知路徑與非預期方法。登入和買進清單也計入一般額度。健康檢查另有獨立額度。以下數值以一個程序計算，無等待佇列，額度不足時回傳空的 HTTP 429 和 `Retry-After`。

| 類別 | 每個來源每分鐘 | 全站每分鐘 | 全站同時處理 |
| --- | ---: | ---: | ---: |
| 一般請求 | 180 | 600 | 24 |
| 登入 | 6 | 24 | 2 |
| 買進清單 | 20 | 80 | 4 |
| 健康檢查 | 30 | 90 | 2 |
| 靜態檔案 | 16 MiB | 64 MiB | 共用一般額度 |

另有一個全站共用的 64 MiB 傳輸額度，每五分鐘補充 2 MiB，最高為 64 MiB。靜態檔以未壓縮的完整檔案大小預扣。通過授權的買進清單每次預扣 128 KiB，筆記 32 KiB，其餘 API 8 KiB。容器測試核對範例回應大小，擴充資料集時要一起檢查額度。

- Fly 環境只在所有對外服務都經 Fly Proxy 時使用單一有效的 `Fly-Client-IP`。本機使用連線位址。不使用客戶端傳來的 `X-Forwarded-For`。
- IPv4 依位址、IPv6 依 /64 分組，兩者各限制在 4,096 個雜湊分區。共用網路或落入相同分區的訪客可能共用額度。全站額度也可能令正常使用者暫時無法使用。
- 限制只在單一程序內有效，冷啟動會重設。拒絕回應、標頭和上游網路流量仍有成本。長時間持續請求可能令機器無法閒置。**應用程式無法保證抵擋所有 DDoS，也無法保證帳單上限。**
- 單機、閒置停機、無付費外部 API 和無持久磁碟可降低支出。異常時請依[部署說明](docs/deployment.md)檢查用量並暫停站台。

## 可重現的檢查

在本機用 [PortfolioTrafficTests](backend/tests/Chi.TradeLog.Tests/Portfolio/PortfolioTrafficTests.cs) 驗證來源、總量、並行、下載及健康檢查的額度。請勿在公開站做負載測試。建置與檢查命令列在 [README](README.md#07-如何驗證)。

依賴檢查涵蓋 npm、NuGet 直接與間接套件。Git 歷史使用 Gitleaks 檢查。CodeQL 設定涵蓋 C#、JavaScript / TypeScript 與 GitHub Actions。自動檢查有涵蓋範圍與版本限制，不能代替人工審查或保證沒有漏洞。

## 回報

若 GitHub 的 Security 分頁提供 **Report a vulnerability**，請使用私人回報。若未啟用，請先開一則只含聯絡需求的 issue。請勿公開任何權杖、個資、可重現未修正問題的內容或未遮蔽擷圖。

## 設計參考

- [OWASP API4 2023 · Unrestricted Resource Consumption](https://owasp.org/API-Security/editions/2023/en/0xa4-unrestricted-resource-consumption/)
- [OWASP · SQL Injection Prevention Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/SQL_Injection_Prevention_Cheat_Sheet.html)
- [Microsoft · ASP.NET Core 的速率限制](https://learn.microsoft.com/en-us/aspnet/core/performance/rate-limit?view=aspnetcore-10.0)
- [GitHub · Code scanning](https://docs.github.com/en/code-security/code-scanning/introduction-to-code-scanning/about-code-scanning)
- [Fly.io · Security](https://fly.io/docs/security/)、[代理標頭](https://fly.io/docs/networking/request-headers/)與[定價](https://fly.io/docs/about/pricing/)
