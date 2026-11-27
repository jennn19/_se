# 06　記憶與 RAG

> 索引：[README.md](README.md)

## 核心觀念

### 三種記憶

| 類型 | 放哪裡 | 生命週期 | 例子 |
| --- | --- | --- | --- |
| 短期記憶 | `messages` 陣列 | 本次對話 | 上一句話 |
| 長期記憶 | 資料庫／KV／向量庫 | 跨工作階段 | 使用者偏好 |
| 工作記憶 | 目前 Prompt 裡的摘要 | 本次任務 | 目前的計畫與進度 |

最簡單的長期記憶設計：

```text
對話結束 → 請模型抽出「值得記住的事實」→ 存進 KV
下次對話 → 取出相關事實 → 放進 system prompt
```

存放格式用「主詞＋事實」短句，例如「使用者不吃辣」，不要存整段對話。

風險：記錯的事實會一直跟著使用者，要有「忘記這件事」的功能；個資能不存就不存；記憶要標註來源與時間，避免舊偏好蓋掉新偏好。

### RAG 檢索增強生成

模型的知識有截止日期，也不知道你的檔案。與其重新訓練，不如先查資料再回答：

```text
[離線]
檔案 → 切成小段(chunk) → 每段轉成向量(embedding) → 存進向量庫

[線上]
問題 → 轉成向量 → 找出最像的 k 段 → 組進 prompt → 模型回答（附出處）
```

- **chunk**：常見 300–800 token，重疊 50–100 token。太長稀釋重點，太短失去上下文。
- **embedding**：把文字變成一串數字；意思相近，向量也相近。
- **相似度**：常用餘弦相似度，越接近 1 越像。

八成的 RAG 問題是**檢索**問題，不是生成問題。效果不好時依序檢查：切段是否切斷重點 → top-k 裡有沒有答案 → 是否混入無關內容 → prompt 有沒有要求「不知道就說不知道」 → 是否要加 rerank（先取 20 段再重排取 3 段）。

## 範例說明

長期記憶：

```javascript
async function extractFacts(messages) {
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${process.env.OPENAI_API_KEY}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model: "gpt-4o-mini",
      temperature: 0,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: "抽出值得長期記住的事實，回 JSON：{\"facts\": string[]}。沒有就回空陣列。" },
        { role: "user", content: JSON.stringify(messages) }
      ]
    })
  });
  return JSON.parse((await res.json()).choices[0].message.content).facts ?? [];
}

async function loadMemory(env, userId) {
  const raw = await env.MEMORY_KV.get(userId);
  return raw ? JSON.parse(raw) : [];
}

async function saveMemory(env, userId, messages) {
  const existing = await loadMemory(env, userId);
  const fresh = await extractFacts(messages);
  const merged = [...new Set([...existing, ...fresh])];
  await env.MEMORY_KV.put(userId, JSON.stringify(merged.slice(-50)));
}

async function buildSystemPrompt(env, userId) {
  const facts = await loadMemory(env, userId);
  const memoryBlock = facts.length
    ? `關於使用者的已知事實：\n${facts.map(f => `- ${f}`).join("\n")}`
    : "";
  return `你是個人助理。${memoryBlock}\n利用上述事實，但不要編造未列出的偏好。`;
}
```

RAG 檢索：

```javascript
async function embed(text) {
  const res = await fetch("https://api.openai.com/v1/embeddings", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${process.env.OPENAI_API_KEY}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ model: "text-embedding-3-small", input: text })
  });
  return (await res.json()).data[0].embedding;
}

function cosine(a, b) {
  let dot = 0, normA = 0, normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

async function retrieve(question, documents, topK = 3) {
  const qVector = await embed(question);
  return documents
    .map(doc => ({ ...doc, score: cosine(qVector, doc.vector) }))
    .sort((x, y) => y.score - x.score)
    .slice(0, topK);
}

const hits = await retrieve(question, documents);
const context = hits.map((hit, i) => `[${i + 1}] ${hit.text}`).join("\n\n");

const systemPrompt = `只根據以下資料回答。資料沒提到就說「我不知道」，不要猜。
回答時用 [1] [2] 標註出處。

資料：
${context}`;
```

## 重點總結

- 短期記憶是 `messages`，長期記憶是自己存的資料。
- 長期記憶存「事實短句」，不要存整段對話。
- 流程：抽出事實 → 存 KV → 下次放進 system prompt。
- 要有清除與更正機制；個資能不存就不存。
- RAG = 先檢索你的資料，再把資料放進 prompt。
- 管線：切段 → embedding → 存向量 → 檢索 → 生成。
- chunk 常見 300–800 token 並重疊一點；太長太短都不好。
- Prompt 要規定「沒資料就說不知道」，並要求標註出處。
- 效果不好先查檢索結果，不要急著換模型。
