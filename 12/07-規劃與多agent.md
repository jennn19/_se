# 07　規劃與多 Agent

> 索引：[README.md](README.md)

## 核心觀念

### 三種任務模式

| 模式 | 適合 | 缺點 |
| --- | --- | --- |
| ReAct（邊走邊想，第 05 章） | 步驟不確定、需即查即做 | 容易走偏 |
| Plan-and-Execute | 步驟清楚、可預期 | 計畫一錯就全錯 |
| Reflection（自我批評） | 成品品質重要 | 多花一倍錢與時間 |

```text
使用者目標 → 模型產出計畫（JSON 步驟）→ 逐步執行 → 檢查結果 → 不夠好就修正再跑
```

**初學者請先做 ReAct。** 每加一層，成本與延遲都上升。計畫要用 JSON 固定格式，程式才能逐步執行。Reflection 用「另一個角色視角」批評，比「再檢查一次」有效。

### 多 Agent 協作

```text
                  ┌─ 資料蒐集 Agent
管理者 Agent ─────┼─ 分析 Agent
                  └─ 撰寫 Agent
                        ↓
                  管理者彙整成最終答案
```

三個設計重點：

- **上下文隔離**：每個 Agent 只看自己需要的資料，更專注也省 token。
- **交接格式**：Agent 之間用 JSON 傳遞，不要用自由文字。
- **誰決定結束**：一定要有明確的管理者，否則 Agent 互相踢皮球。

> 大多數應用不需要多 Agent。先把單一 Agent 做好。

代價是錯誤會累積、除錯要看好幾份 log、同一件事被想很多次。適合的場合是任務真的能平行、角色工具完全不同，或需要互相制衡（Generate 一個、Critic 一個）。所有 Agent 共用 trace id，才能串起整個流程。

## 範例說明

規劃與批評：

```javascript
async function makePlan(goal) {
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
        { role: "system", content: "把目標拆成最多 5 個可執行步驟。只輸出 JSON：{\"steps\": string[]}" },
        { role: "user", content: goal }
      ]
    })
  });
  return JSON.parse((await res.json()).choices[0].message.content).steps;
}

async function critique(draft) {
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${process.env.OPENAI_API_KEY}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model: "gpt-4o-mini",
      messages: [
        { role: "system", content: "你是最嚴格的審稿人。列出草稿的 3 個具體問題；沒問題就回「通過」。" },
        { role: "user", content: draft }
      ]
    })
  });
  return (await res.json()).choices[0].message.content;
}
```

分工與彙整：

```javascript
async function worker(role, task, tools) {
  const messages = [
    { role: "system", content: role },
    { role: "user", content: JSON.stringify(task) }
  ];
  return callLLM(messages, tools);
}

async function orchestrator(goal) {
  const plan = await makePlan(goal);
  const results = await Promise.all(
    plan.map(step => worker(
      "你是研究助理，只回傳結構化結論：{\"finding\": string, \"source\": string}。",
      step,
      []
    ))
  );
  const merged = results.map(r => r.content ?? "").join("\n");
  return callLLM([
    { role: "system", content: "你是主編。根據助理的發現寫最終回答，標註不確定的地方。" },
    { role: "user", content: `目標：${goal}\n\n助理發現：\n${merged}` }
  ]);
}
```

## 重點總結

- 三種模式：ReAct（邊走邊想）、Plan-and-Execute（先 plan 後做）、Reflection（做完再批改）。
- 簡單任務加規劃只是多花錢；先跑通最簡單版本。
- 計畫用 JSON 固定格式， Reflection 用不同角色視角批評。
- 多 Agent = 角色分工＋上下文隔離＋JSON 交接＋明確管理者。
- 適合平行或互相制衡的任務；不適合當裝飾。
- 成本高、除錯難、錯誤會累積；先做單一 Agent，遇到瓶頸再拆。
- 共用 trace id，才知道錯在哪一步。
