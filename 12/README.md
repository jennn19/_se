# 從 LLM API 到 Agent：初學者學習筆記

> 寫給「現在甚麼都不懂」的人。不需要懂機器學習、線性代數，也不需要買 GPU。
> 只要會一點點程式（函式、陣列、物件）就能跟著做。

這份 README 是**索引頁**。完整內容已整理成 9 章獨立筆記，每章都有「核心觀念／範例說明／重點總結」與可直接執行的程式碼。

---

## 學習地圖

```text
你寫 Prompt → LLM API → 文字答案
                  ├→ JSON → 程式能用的資料
                  ├→ messages → 有上下文的對話
                  ├→ 串流 → 一邊生成一邊顯示
                  └→ Tool Calling → 工具 → 結果 → 再問（Agent）
                                      ├→ 記憶與 RAG
                                      ├→ 規劃與多 Agent
                                      └→ 安全、成本與評估
```

一句話版：

> **LLM 只會「說」，Agent 會「做」。**
> API 是一次性問答；Agent 是「行動 → 觀察 → 再行動」的迴圈。

---

## 章節索引

| 章節 | 筆記檔案 | 你會學到 |
| --- | --- | --- |
| 01 | [01-llm-api.md](01-llm-api.md) | LLM／API／Prompt／Agent 的差別、第一次呼叫、六個關鍵參數 |
| 02 | [02-prompt-與結構化輸出.md](02-prompt-與結構化輸出.md) | 三種角色、好 Prompt 六格子、溫度、few-shot、JSON Schema、自我修復 |
| 03 | [03-對話與串流.md](03-對話與串流.md) | `messages` 陣列、context window、摘要、SSE 串流 |
| 04 | [04-工具呼叫.md](04-工具呼叫.md) | 工具定義、六步驟流程、`tool_calls`、`tool_call_id` |
| 05 | [05-agent-迴圈.md](05-agent-迴圈.md) | ReAct、三種煞車、trace、最小 Agent 程式碼 |
| 06 | [06-記憶與rag.md](06-記憶與rag.md) | 長期記憶、embedding、切段、檢索、RAG 除錯 |
| 07 | [07-規劃與多agent.md](07-規劃與多agent.md) | Plan-and-Execute、Reflection、角色分工、何時不要用多 Agent |
| 08 | [08-安全與可靠性.md](08-安全與可靠性.md) | Prompt injection、成本、重試、冪等、20 題評估 |
| 09 | [09-完整實作與附錄.md](09-完整實作與附錄.md) | 剩食食譜 Agent、學習路線、練習、名詞表、錯誤速查、十條守則 |

---

## 建議學習順序

| 階段 | 時間 | 做甚麼 | 對應章節 |
| --- | --- | --- | --- |
| 1 | 1–2 天 | 呼叫 API、改 Prompt、印出 `usage` | 01、02 |
| 2 | 2–3 天 | 結構化輸出＋多輪對話＋串流 | 02、03 |
| 3 | 3–5 天 | 工具呼叫 → 自己寫迴圈 → 加 trace | 04、05 |
| 4 | 1 週 | RAG 或長期記憶，二選一先做 | 06 |
| 5 | 持續 | 評估集、成本控制、安全檢查、監控 | 07、08、09 |

學法只有三句話：**先抄，再改，最後自己寫**；每一步都親眼看見輸出；建立自己的 20 題測試集，每次改動都重跑。

---

## 十條守則

1. 規則放 `system`，輸入放 `user`，歷史放 `assistant`。
2. 把「不知道時怎麼辦」寫進 Prompt。
3. 給程式用的輸出一定要驗證，不要只信任「它是 JSON」。
4. API 無記憶，對話要靠 `messages` 自己帶。
5. 工具呼叫後，assistant 訊息與每則 tool 結果都要放回陣列。
6. 工具的 `description` 就是提示詞，寫清楚何時用、何時不要用。
7. 每個 Agent 迴圈都要有 `maxSteps` 與 trace。
8. 效果不好先查檢索與 Prompt，再考慮換模型。
9. 外部資料一律視為不可信，破壞性動作要人工確認。
10. 準備 20 題測試集，每次改動都重跑。

---

## 最小 Agent 模板

```text
messages = [system, user]
for step in 1..maxSteps:
    msg = callLLM(messages, tools)
    if msg has no tool_calls: return msg.content
    messages.push(msg)
    for each call:
        result = execute(allowed(call))
        messages.push({ role: "tool", tool_call_id: call.id, content: JSON(result) })
return "已達上限"
```

---

## 常見錯誤速查

| 現象 | 最可能原因 |
| --- | --- |
| `401 Unauthorized` | API key 錯或沒帶 |
| `429 Too Many Requests` | 超過速率或額度 |
| `tool_call_id` 報錯 | 忘了放回 assistant 訊息 |
| JSON 解析失敗 | 模型加了說明文字或 code fence |
| RAG 答非所問 | 檢索到錯段落 |

完整表格與除錯方式見 [09-完整實作與附錄.md](09-完整實作與附錄.md)。

---

## 檔案結構

```text
12/
├─ README.md                         本索引頁
├─ 01-llm-api.md
├─ 02-prompt-與結構化輸出.md
├─ 03-對話與串流.md
├─ 04-工具呼叫.md
├─ 05-agent-迴圈.md
├─ 06-記憶與rag.md
├─ 07-規劃與多agent.md
├─ 08-安全與可靠性.md
└─ 09-完整實作與附錄.md
```

---

## Git 狀態

本資料夾已執行 `git init`，但尚未 `git add` 或 `git commit`；所有檔案目前都是 Untracked。

**接下來：把第 09 章的範例改成你自己的領域，然後跑 20 次。那就是真正的開始。**
