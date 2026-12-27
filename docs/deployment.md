# 啟動與部署

## 用 Docker 看展示版

從儲存庫根目錄執行。需要支援 BuildKit 的 Docker 與 Docker Compose v2。第一次啟動會下載相依套件並建立資料庫。

```sh
docker compose up --build -d
docker compose logs --tail 20
```

在 [localhost:3000](http://localhost:3000/) 選「進入示範版」。瀏覽器透過同一個主機連到網頁和 API。若連接埠已占用，請先在同一個 shell 設定 `export KEEL_PORT=3400`，再改開 3400。

- 預設僅監聽本機。若本機 HTTPS 預覽代理會改寫 Host，啟動前可將 `KEEL_PREVIEW_HOST` 指定為預覽網域，不含協定和路徑。此選項預設關閉，在 Fly 上無效。
- PostgreSQL 每次啟動都會重新初始化。啟動過程中網頁還不能使用，等到 `/health` 回傳 `ok` 再登入。關閉時執行 `docker compose down`。
- 請勿掛載正式資料庫、上傳備份、提供外部金鑰或將此映像當作私人交易系統。初始化程式只使用容器內的新目錄。
- 在 `frontend` 執行 `npm ci --ignore-scripts` 與 `npm run dev` 可直接查看台股 ETF 展示版。原產品的可寫入測試資料另由 `npm run dev:reference` 啟動，僅供本機回歸測試。

## 驗證

使用 Node.js 24、npm、.NET 10 SDK、Bash、OpenSSL、Docker 和 Chromium。請從儲存庫根目錄執行。

```sh
cd frontend
npm ci --ignore-scripts --no-fund
npm run lint -- --max-warnings=0
npm test -- --maxWorkers=2 --testTimeout=30000
npx playwright install chromium
npm run test:e2e -- --workers=2
cd ..
bash scripts/test-backend.sh
```

後端測試會建立一次性的資料庫，只綁定 loopback 的隨機連接埠，結束後移除。測試主機會確認資料庫名稱、位址與初始狀態。這個主機包含可寫入流程，請勿對外提供。

若已啟動全新的展示容器，可接著跑以下三項。測試固定連到本機，使用實際登入與資料庫，無需任何雲端帳密。整套會使用單一來源一分鐘內的六次登入配額，短時間重跑可能收到 429。

```sh
node scripts/check-demo.mjs
bash scripts/check-roles.sh
node frontend/scripts/check-portfolio.mjs
```

已安裝系統 Chromium 時可以設定 `CHROMIUM_PATH`。設定 `KEEL_CAPTURE` 為一個空目錄會另存桌機和手機的畫面。

## 靜態展示

一般開發與建置直接讀取儲存庫內的[虛構資料](../frontend/showcase/data.json)，不需要啟動 Docker。

```sh
cd frontend
npm ci --ignore-scripts
npm run build
npm run preview
```

輸出目錄為 `frontend/dist-showcase`。Dockerfile 使用獨立的 `npm run build:api`，由同源 API 提供資料。

### 從全端版重新產生樣本

只有調整種子資料時才需要以下步驟。請從儲存庫根目錄執行。

[線上版](https://keel-portfolio.pingchi-f.chatgpt.site/)將公開資料打包成靜態檔。請在剛啟動的本機展示容器上執行。資料擷取會再使用一次登入額度。輸出在 `frontend/dist-showcase`，使用根路徑和雜湊導覽，重新整理子頁無需伺服器轉址。

```sh
node frontend/showcase/capture.mjs
node frontend/showcase/check.mjs
node frontend/showcase/build.mjs
cd frontend
npx --no-install vitest run --config showcase/vitest.config.mjs
cd ..
```

擷取只接受 loopback 上的展示服務，登入權杖留在程序記憶體。程式檢查帳戶、六檔 ETF、筆記與筆數，將日期固定對齊同一週，讓 CI 每次都可比對重新產生的 JSON。建置輸出不納入 Git。載入頁面時，60 週的投入日期以訪客當地最近的平日為最後一筆，每次往前推七天，維持筆記與買進批次的關係。示範日期未扣除交易所休市日。所有樣本都可公開下載。

[靜態版整合測試](../frontend/showcase/app.test.mjs)在 jsdom 載入 React 入口，走過六個分頁、搜尋及試算，並驗證過程中沒有發出 API 請求。

## Fly.io 獨立站

[fly.toml](../fly.toml) 使用東京 nrt、單一 shared-cpu-1x、512 MB、閒置停機和請求喚醒。機器下限為零。只開放 HTTP 服務，由邊緣強制 HTTPS。使用共用 IPv4 與 IPv6，不需要專屬 IPv4、Volume、遠端建置機或外部資料庫。以本機 Docker 建置，請使用 Linux amd64 環境或已支援建置此平台的電腦。

### Windows 本機啟動部署

已在本機登入 Fly CLI 且 Docker Desktop 使用 Linux 容器時，從[完整專案壓縮檔](https://github.com/Chi19961122/keel-portfolio/archive/refs/heads/main.zip)解壓縮後，雙擊根目錄的 [deploy-fly.cmd](../deploy-fly.cmd)。啟動會直接使用本機的 Fly 登入，在 personal 組織新建一個隨機名稱的展示站並開始按量計費。請先確認可接受費用。

[PowerShell 腳本](../scripts/deploy-fly.ps1)在同一資料夾保存不含憑證的 `.keel-portfolio-fly-app`。重複執行只顯示原站名。若建置失敗，請保留站名檔，依視窗中的提示確認該站，避免在不同資料夾重複建立站台。若電腦限制執行下載的腳本，請先檢視原始碼並遵循系統管理政策。

### Bash

首次部署會建立新的 App，並使用與 App 同名的[獨立私有網路](https://fly.io/docs/networking/custom-private-networks/)。名稱需全球唯一，請先在 Fly 選定有權限且可接受費用的組織。名稱已存在時會停止。請將以下範例中的 `keel-portfolio-my-demo` 換成自己的新名稱。

```sh
flyctl auth login
export FLY_ORG=personal
bash scripts/deploy-fly.sh create keel-portfolio-my-demo
```

已有**自己的展示站**時才使用更新模式。指令會立即替換單機，訪客可能暫時無法存取，用戶端需要重新登入。不要將部署權杖放入儲存庫、命令列歷史或公開議題。

```sh
bash scripts/deploy-fly.sh update keel-portfolio-my-demo
flyctl machines list -a keel-portfolio-my-demo
flyctl checks list -a keel-portfolio-my-demo
flyctl ips list -a keel-portfolio-my-demo
```

核對只有一台機器、區域是 nrt、健康檢查正常，並在新瀏覽器開啟站台，檢查登入與報表。倉庫的測試不會自動部署。若要回復版本，從前一個通過驗證的提交執行同一個更新指令。重建只會產生範例資料。

## 用量與緊急停用

Fly.io 按用量計費。以 2026 年 12 月查到的[官方定價](https://fly.io/docs/about/pricing/)估算，東京 512 MB 機器連續運行三十天的運算費約 US$4.83。若每日只運行一小時，運算費約 US$0.20。未包含停機時的根檔案系統、網路傳輸、稅費或組織原有計價差異。實際金額以 Fly 帳單為準。

- 到 Fly Dashboard 查看組織的當月用量與預估，並對照 App 的請求數及流量。不要設定高頻的外部健康檢查，這會反覆喚醒機器。
- [應用程式限制](../SECURITY.md)可以降低成本風險，無法保證帳單上限。遇到大量 429，先檢查來源、傳輸量、記憶體與機器數，不要直接擴容。
- 若必須停止公開服務，先核對 App 名稱。單純停止機器可能因下一次請求而自動喚醒。以下指令會**移除該展示站的機器及暫存資料**，只適用這個可重建的範例。檢查 CLI 顯示的異動後再確認。要恢復時重新部署。

```sh
flyctl status -a keel-portfolio-my-demo
flyctl scale count 0 -a keel-portfolio-my-demo
```

可參考 [Fly Proxy 的自動啟停設定](https://fly.io/docs/reference/configuration/)及 [fly scale count](https://fly.io/docs/flyctl/scale-count/)。
