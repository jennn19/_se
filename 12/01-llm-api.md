# 01　LLM API 入門

> 索引：[README.md](README.md)

## 核心觀念

### 四個名字先分開

| 名稱 | 它是甚麼 | 白話比喻 |
| --- | --- | --- |
| LLM | 擅長預測下一個字的程式 | 博學但沒有手腳、沒有記憶的大腦 |
| LLM API | 用網路送文字進去、拿回應出來的接口 | 點餐窗口 |
| Prompt | 你送給模型的指令 | 菜單上的備註 |
| Agent | LLM ＋工具＋記憶＋目標＋迴圈 | 大腦＋手腳＋筆記本 |

> **LLM 只會「說」，Agent 會「做」。**
> API 是一次性問答；Agent 是「重複問、動手做、看結果、再問」的迴圈。

整本書的路線：

```text
你寫 Prompt → LLM API → 文字答案
                  ├→ JSON → 程式能用的資料
                  ├→ messages → 有上下文的對話
                  ├→ 串流 → 一邊生成一邊顯示
                  └→ Tool Calling → 工具 → 結果 → 再問（Agent）
```

### API 呼叫的四個部分

| 部分 | 內容 |
| --- | --- |
| 網址 endpoint | `https://api.openai.com/v1/chat/completions` |
| 方法 | 幾乎都是 `POST` |
| 標頭 headers | `Authorization: Bearer ...`、`Content-Type: application/json` |
| 主體 body | `{ "model": "...", "messages": [...] }` |

回傳答案通常在 `choices[0].message.content`；Cloudflare Workers AI 常見是 `response`，欄位名稱不同是初學者最常踩的坑。

### 六個必懂參數

| 參數 | 意義 | 常用值 |
| --- | --- | --- |
| `model` | 用哪個模型；越強越貴越慢 | 練習用小模型即可 |
| `messages` | 對話陣列，每則有 `role` 與 `content` | 至少一則 `user` |
| `token` | 計費與長度單位，不是字數 | 英文約 4 字母 ≈ 1 token；中文粗估 1–2 字 |
| `temperature` | 控制隨機性 | 抽資料 0–0.2；問答 0.3–0.5；創作 0.7–1 |
| `max_tokens` | 生成上限 | 依任務設限 |
| context window | 一次能看多少 token（含輸入輸出） | 對話越長越容易超出 |

API 是**無狀態**的：它不記得上一句，記憶要自己帶（第 03 章）。API key 只能放伺服器，前端只能呼叫你自己的後端。

## 範例說明

PowerShell 用 `curl.exe`（`curl` 是 `Invoke-WebRequest` 的別名）：

```powershell
curl.exe https://api.openai.com/v1/chat/completions `
  -H "Authorization: Bearer $env:OPENAI_API_KEY" `
  -H "Content-Type: application/json" `
  -d '{\"model\":\"gpt-4o-mini\",\"messages\":[{\"role\":\"user\",\"content\":\"用一句話解釋 API\"}]}'
```

JavaScript（Node.js 18+）：

```javascript
const response = await fetch("https://api.openai.com/v1/chat/completions", {
  method: "POST",
  headers: {
    "Authorization": `Bearer ${process.env.OPENAI_API_KEY}`,
    "Content-Type": "application/json"
  },
  body: JSON.stringify({
    model: "gpt-4o-mini",
    messages: [{ role: "user", content: "用一句話解釋 API" }],
    temperature: 0,
    max_tokens: 100
  })
});

const data = await response.json();

if (!response.ok) {
  throw new Error(`API 錯誤 ${response.status}: ${JSON.stringify(data)}`);
}

console.log(data.choices[0].message.content);
console.log(data.usage);
```

Cloudflare Worker 版本不用自己管金鑰：

```javascript
export default {
  async fetch(request, env) {
    const result = await env.AI.run("@cf/zai-org/glm-4.7-flash", {
      messages: [{ role: "user", content: "用一句話解釋 API" }]
    });
    return Response.json({ reply: result.response });
  }
};
```

成本粗估：`(輸入 token × 單價 + 輸出 token × 單價) / 1,000,000`，資料來自 `usage`。

## 重點總結

- LLM 是大腦、API 是窗口、Prompt 是工作單、Agent 是大腦＋手腳＋迴圈。
- 一次性問答不等於 Agent；Agent 核心是「行動 → 觀察 → 再行動」。
- 呼叫 API = `POST` + headers + JSON body；先檢查 `response.ok`。
- 答案通常在 `choices[0].message.content`，但不同供應商欄位不同，先印完整回應。
- 六個必懂名詞：`model`、`messages`、`token`、`temperature`、`max_tokens`、context window。
- 要穩定用低溫度，要創意用高溫度；`max_tokens` 同時是安全帶與成本開關。
- API key 放環境變數或 secret，永遠不要放前端。
- 你只需要做四件事：講清楚、給資料、給工具、設停止條件。
