# 05　Agent 迴圈

> 索引：[README.md](README.md)

## 核心觀念

把工具呼叫的六步驟放進 `for` 迴圈，就寫出一個 Agent 了。

業界叫 **ReAct**：Reason（思考）→ Act（行動）→ Observe（觀察）→ 重複。技術上不必真的叫模型輸出「思考」，只要：

1. 讓它決定呼叫工具（行動）。
2. 你把結果放回（觀察）。
3. 它再決定下一步（重複）。

### 三個煞車

| 煞車 | 為什麼 |
| --- | --- |
| `maxSteps` | 防止無限迴圈燒錢 |
| 工具白名單 | 防止呼叫不該呼叫的東西 |
| 結束條件 | 沒有 `tool_calls` 就停 |

### trace 是必須的

每一步都要記錄：第幾步、用了甚麼工具、參數、回傳結果。**沒有 trace 的 Agent 除錯非常痛苦。** 正式產品可以把 trace 存到監控系統；所有平行 Agent 要共用 trace id（第 07 章）。

## 範例說明

```javascript
const TOOLS = {
  add: (a, b) => a + b,
  get_time: () => new Date().toLocaleString("zh-TW", { timeZone: "Asia/Taipei" })
};

const toolDefinitions = [
  {
    type: "function",
    function: {
      name: "add",
      description: "計算兩數相加。",
      parameters: {
        type: "object",
        properties: { a: { type: "number" }, b: { type: "number" } },
        required: ["a", "b"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "get_time",
      description: "取得台北目前的時間。使用者問現在幾點時使用。",
      parameters: { type: "object", properties: {} }
    }
  }
];

async function callLLM(messages) {
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${process.env.OPENAI_API_KEY}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ model: "gpt-4o-mini", temperature: 0, messages, tools: toolDefinitions })
  });
  if (!res.ok) throw new Error(await res.text());
  return (await res.json()).choices[0].message;
}

async function runAgent(question, maxSteps = 5) {
  const messages = [
    { role: "system", content: "需要算術或時間時請用工具，不要自己猜。" },
    { role: "user", content: question }
  ];
  const trace = [];

  for (let step = 1; step <= maxSteps; step++) {
    const message = await callLLM(messages);
    const calls = message.tool_calls ?? [];

    if (!calls.length) {
      trace.push({ step, type: "final", content: message.content });
      return { answer: message.content, trace };
    }

    messages.push(message);

    for (const call of calls) {
      const fn = TOOLS[call.function.name];
      let result;
      if (!fn) {
        result = { error: `未知工具：${call.function.name}` };
      } else {
        try {
          result = { value: fn(...Object.values(JSON.parse(call.function.arguments))) };
        } catch (error) {
          result = { error: error.message };
        }
      }
      trace.push({ step, tool: call.function.name, result });
      messages.push({
        role: "tool",
        tool_call_id: call.id,
        content: JSON.stringify(result)
      });
    }
  }

  return { answer: "已達步驟上限，請縮小問題。", trace };
}

console.log(await runAgent("(12 + 8) * 3 是多少？現在台北幾點？"));
```

模型一次回傳多個獨立呼叫時，可以把迴圈改成 `Promise.all`，再依原順序放回結果。

## 重點總結

- Agent = Tool Calling + `for/while` 迴圈 + 停止條件，沒有神祕技術。
- ReAct = 行動 → 觀察 → 再行動；模型提工具，你回結果。
- 三個煞車必備：`maxSteps`、工具白名單、無 tool_calls 即結束。
- assistant 的 tool_calls 訊息與每則 tool 結果都要放回 messages。
- 工具出錯要把錯誤回給模型，不要只丟給使用者。
- 每一步都記 trace，否則出錯只能猜。
- 獨立的多個工具呼叫可平行執行，節省等待時間。
