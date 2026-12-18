# htl-portfolio - 現代軟體工程期末統整

<<<<<<< HEAD
連結 http://127.0.0.1:8787/
=======
>>>>>>> 0688bb4 (上傳)

## 學期概況

- **課程**：現代軟體工程 (115 學年上學期)
- **老師**：陳鍾誠
- **學校**：金門大學資訊工程系
- **學生**：陳宥蓁

## 期末專案：即時多人競拍與結標展示台

### 專案說明

以 **Cloudflare Workers + TypeScript + Durable Objects** 實作的單房間競拍展示台。後端用一個 Durable Object 序列化所有出價、保存房間狀態與管理員 PIN，並透過 WebSocket 廣播；前端是純靜態 HTML/CSS/JS，放在 `public/`。

### 核心功能

- **管理後台** (`/admin`)：登入、設定品名/起標價/最低加價幅度/倒數秒數、開始競拍、提早結束並結標、重置、變更管理員密碼
- **投影主控台** (`/stage`)：每輪獨立 QR Code、即時倒數條、最高價、領先者、出價紀錄、得標資訊；結標後播放「恭喜得標」卡片彈跳發光與彩帶粒子動畫
- **手機出價** (`/bid`)：掃碼輸入並鎖定本輪暱稱，使用 +1/+2/+5/+10 階或自訂金額出價，即時顯示領先、超越與失敗原因

### 競拍規則

- 第一筆最低出價為 `目前最高價 + 最低加價幅度`
- 倒數最後 5 秒內有新出價會自動延長 5 秒
- 管理後台「提早結束並結標」或倒數自然歸零時，立即把狀態設為 `ended`、剩餘時間歸零，並拒絕後續出價
- 得標者為本輪最高價領先者；若無人出價則顯示「本輪無人出價」
- 每次「開始競拍」或「重置」都會產生新的 `roundId`，清空跨輪殘留資料

### 技術架構

- **後端**：Cloudflare Workers、Durable Objects、WebSocket 廣播
- **前端**：純靜態 HTML/CSS/JS
- **測試**：Vitest + Miniflare（真實 Durable Object binding）
- **Docker**：`docker compose up --build dev` 啟動開發環境

### 專案結構

```
final/
├── src/
│   ├── index.ts        # Worker 路由
│   ├── types.ts        # 共用型別
│   ├── engine.ts       # 競拍狀態機
│   ├── auction.ts      # Durable Object
│   └── env.d.ts        # TypeScript 擴充
├── public/
│   ├── index.html
│   ├── admin/index.html
│   ├── stage/index.html
│   ├── bid/index.html
│   └── assets/
├── tests/
│   ├── engine.test.ts
│   └── durable-object.test.ts
├── scripts/
│   ├── simulate-bids.mjs
│   └── simulate-bids.sh
├── wrangler.toml
├── vitest.config.ts
├── Dockerfile
└── docker-compose.yml
```

### 快速開始

```bash
# 安裝依賴
npm install

# 本機開發（監聽 http://127.0.0.1:8787）
npm run dev

# Docker 開發環境
docker compose up --build dev

# 執行測試
npm run typecheck
npm test
```

### 部署

```bash
npx wrangler login
npm run deploy
```

部署後網域：`https://auction-live-stage.fridge-recipe-master.workers.dev`

### 學期其他專案

| 週次 | 專案 | 連結 |
|------|------|------|
| 01 | curl 基礎操作 | [curl01](curl01) |
| 03 | 有價值專案 | [03](03) |
| 04 | git flow | [git04](git04) |
| 06 | Docker 專案 | [docker06](docker06) |
| 08 | 有價值專案 | [08](08) |
| 09 | Cloudflare 網站專案 | [09](09) |
| 10 | 即時多人競拍 | [10](10) |
| 12 | LLM 與 Agent | [12](12) |

### 授權

MIT License - 詳見 LICENSE 檔案

### 連結

- GitHub: https://github.com/jennn19/_se
- 期末專案部署: https://auction-live-stage.fridge-recipe-master.workers.dev
