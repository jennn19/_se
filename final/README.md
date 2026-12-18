# 即時多人競拍與結標展示台

以 **Cloudflare Workers + TypeScript + Durable Objects** 實作的單房間競拍展示台。後端用一個 Durable Object 序列化所有出價、保存房間狀態與管理員 PIN，並透過 WebSocket 廣播；前端是純靜態 HTML/CSS/JS，放在 `public/`。

## 功能

- `/admin`：管理員登入、設定品名/起標價/最低加價幅度/倒數秒數、開始競拍、提早結束並結標、重置、變更管理員密碼。
- `/stage`：每輪獨立 QR Code、即時倒數條、最高價、領先者、出價紀錄、得標資訊；結標後播放「恭喜得標」卡片彈跳發光與彩帶粒子動畫，可手動關閉，同一輪只自動彈出一次。
- `/bid`：手機掃碼後輸入並鎖定本輪暱稱，使用 +1/+2/+5/+10 階或自訂金額出價，即時顯示領先、超越與失敗原因。

## 競拍規則

- 第一筆最低出價為 `目前最高價 + 最低加價幅度`。
- 倒數最後 5 秒內有新出價會自動延長 5 秒。
- 管理後台「提早結束並結標」或倒數自然歸零時，立即把狀態設為 `ended`、剩餘時間歸零，並拒絕後續出價。
- 得標者固定為本輪最高價領先者 `state.leader`；若無人出價則顯示「本輪無人出價」。不再隨機抽人。
- 每次「開始競拍」或「重置」都會產生新的 `roundId`，並清空 `bids`、`leader`、`draw` 與參與者名單，避免跨輪殘留。
- 重置會清空品項設定與所有競拍資料；不會保留上一輪品項。

## 房間、輪次與暱稱鎖定

- Worker 只有一個房間：`main-room`，由 `env.AUCTION_ROOM` 綁定。
- `/stage` 的 QR Code 指向 `${origin}/bid`，有 `roundId` 時附帶 `?round=<roundId>`；網址上的 `round` 優先，否則使用 `/api/state` 回傳的 `state.roundId`。
- 瀏覽器在 `localStorage.auction_client_id` 保存一組永久 `clientId`（不存在時用 `crypto.randomUUID()` 產生）。
- 暱稱依輪次存放在 `localStorage.auction_nick_${roundId}`。一旦按下「儲存」且非空白，該輪輸入框與儲存按鈕即鎖定；重新整理同一輪網址仍維持鎖定。
- 新一輪因 key 不同會自動清空並解鎖，允許重新輸入；未儲存暱稱前按出價會提示先輸入並鎖定。
- 每次出價 JSON body 帶 `clientId` 與目前 `roundId`。Durable Object 在 `ctx.storage` 以 `clientNickMap:<roundId>` 維護 `clientId -> nickname` 對應表；同一輪同一 `clientId` 改暱稱會回 `409 Conflict`。
- 觀眾出價 `/api/bid`、讀取狀態 `/api/state` 與 WebSocket `/ws` 不需管理員 PIN。

## 管理員 PIN

- 預設 PIN 為 `1234`。可在 `/admin` 的「更改管理員密碼」修改，修改後存入 Durable Object。
- Worker 變數 `ADMIN_PIN` 可作為尚未變更前的初始 PIN；Durable Object 內已儲存的 PIN 優先。
- `/admin` 登入後把 PIN 存在 `sessionStorage.adminPin`。管理端 API 需在 header 帶 `X-Admin-Pin`。

## 檔案結構

```
.
├── src/
│   ├── index.ts        # Worker 路由：靜態頁面、/api/*、/ws、CORS、管理員驗證
│   ├── types.ts        # 共用型別（含 roundId、DrawResult.amount）
│   ├── engine.ts       # 純競拍狀態機：設定、開始、出價、結標、重置
│   ├── auction.ts      # Durable Object：序列化、持久化、Alarm、WS 廣播、clientId 對應表
│   └── env.d.ts        # Cloudflare.Env 型別擴充
├── public/
│   ├── index.html
│   ├── admin/index.html
│   ├── stage/index.html
│   ├── bid/index.html
│   └── assets/         # style.css、stage.css、bid.css、common.js、admin.js、stage.js、bid.js、qrcode.js
├── tests/
│   ├── helpers.ts
│   ├── engine.test.ts         # 無效加價、逾時、防壓秒、結標得標者
│   └── durable-object.test.ts # 併發競態、持久化、Alarm、WebSocket、路由與 PIN
├── scripts/
│   ├── simulate-bids.mjs       # Node 多人同時搶標
│   └── simulate-bids.sh        # curl 版
├── wrangler.toml               # 本機 / 部署用（含 Assets 綁定）
├── wrangler.test.toml          # 測試用（不含 Assets）
├── vitest.config.ts
├── Dockerfile
├── docker-compose.yml
└── .github/workflows/ci.yml
```

## 本機啟動

需要 Node.js 20+（建議 22）。

```bash
npm install
npm run dev
```

Wrangler 預設監聽 <https://auction-live-stage.fridge-recipe-master.workers.dev/>：

- 首頁：<https://auction-live-stage.fridge-recipe-master.workers.dev/>
- 管理後台：<https://auction-live-stage.fridge-recipe-master.workers.dev/admin>
- 投影主控台：<https://auction-live-stage.fridge-recipe-master.workers.dev/stage>
- 手機出價：<https://auction-live-stage.fridge-recipe-master.workers.dev/bid>

操作流程：先在 `/admin` 登入並按「開始競拍」→ 打開 `/stage` 投影 → 手機掃 QR Code 進入 `/bid` 儲存暱稱並出價 → 倒數歸零或管理後台按「提早結束並結標」→ `/stage` 播放「恭喜得標」動畫。

> 同一時間只有一個房間（名稱 `main-room`）。重新「開始競拍」或「重置」會清除前一輪的出價紀錄並產生新 `roundId`。

### API

| 方法 | 路徑 | 驗證 | 說明 |
| --- | --- | --- | --- |
| GET | `/api/state` | 公開 | 取得目前房間狀態 |
| POST | `/api/admin/login` | `{ pin }` | 管理員登入 |
| POST | `/api/admin/change-password` | `X-Admin-Pin` + `{ pin, newPin }` | 變更管理員 PIN |
| POST | `/api/configure` | `X-Admin-Pin` | `{ itemName, startingPrice, minIncrement, durationSeconds }` |
| POST | `/api/start` | `X-Admin-Pin` | 開始新一輪競拍 |
| POST | `/api/bid` | 公開 | `{ nickname, amount, clientId, roundId }`；亦接受 `bidder`/`name`、`price` 別名 |
| POST | `/api/close` | `X-Admin-Pin` | 提早結束並結標，回傳最終狀態 |
| POST | `/api/draw` | `X-Admin-Pin` | `/api/close` 的相容別名，另附 `draw` 欄位 |
| POST | `/api/reset` | `X-Admin-Pin` | 重置房間（清空全部競拍資料並產生新 `roundId`） |
| WS | `/ws` | 公開 | 即時廣播 `hello / state / bid / draw / end / bid-result` |

`draw` 物件包含 `{ winner, participants, amount, at }`；`winner` 為本輪最高價領先者或「本輪無人出價」，`amount` 為最終得標金額。

## 模擬多人搶標

先啟動 `npm run dev`，再另開終端機：

```bash
npm run simulate -- --bidders 20 --duration 60 --draw
```

參數：`--url`、`--item`、`--start`、`--increment`、`--duration`、`--bidders`、`--draw`、`--same`（所有人出相同金額，可觀察只有一筆成功）。`--draw` 會呼叫相容端點 `/api/draw`，等價於提早結標。

curl 版：

```bash
sh scripts/simulate-bids.sh http://127.0.0.1:8787 12
```

## 測試

```bash
npm run typecheck
npm test
```

測試在 Workers runtime（Miniflare）內執行，直接使用真的 Durable Object binding，涵蓋：無效加價、逾時、防壓秒延長、結標得標者、12 筆同額併發只成功一筆、40 筆競態後價格一致、重建後持久化、Alarm 結標、WebSocket 廣播與 Worker 路由/CORS。

## Docker

```bash
docker compose up --build dev      # 啟動本機開發環境（127.0.0.1:8787）
docker compose run --rm test       # 在容器內執行 typecheck + tests
```

## 部署到 Cloudflare

推薦一次部署 Worker + 靜態資源（Assets）：

```bash
npx wrangler login
npm run deploy
```

目前部署網域：<https://auction-live-stage.fridge-recipe-master.workers.dev>

部署後到 Worker 網域的 `/admin`、`/stage`、`/bid` 即可使用。

若要把 `public/` 單獨部署到 Cloudflare Pages，把整份靜態檔案上傳即可；因為 API 與 WebSocket 在另一個 origin，需在三個頁面的 `<head>` 把

```html
<script>window.AUCTION_API_BASE = "";</script>
```

改成 Worker 網址，例如 `window.AUCTION_API_BASE = "https://auction-live-stage.<你的帳號>.workers.dev";`。Worker 已開啟 CORS（含 `X-Admin-Pin`），可支援跨域 `/api/*` 與 `/ws`。`/stage` 的 QR Code 會指向前端頁面本身的 `/bid?round=<roundId>`。
