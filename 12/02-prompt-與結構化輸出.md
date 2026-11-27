# 02　Prompt 與結構化輸出

> 索引：[README.md](README.md)

## 核心觀念

### 三種角色

| role | 用途 | 誰寫的 |
| --- | --- | --- |
| `system` | 身份、規則、輸出格式，優先權最高 | 開發者 |
| `user` | 使用者本次輸入 | 使用者 |
| `assistant` | 模型之前的回答 | 模型 |

把規則寫在 `user` 裡，使用者一句話就能蓋掉它；**規則要放 `system`**。

### 好 Prompt 的六個格子

1. **角色**：你是誰。
2. **任務**：要做甚麼。
3. **輸入**：資料放哪裡。
4. **限制**：不能做甚麼，尤其是「資料不足時怎麼辦」。
5. **輸出格式**：要甚麼樣子。
6. **範例**：一兩個「輸入 → 輸出」示範（few-shot）。

模型模仿形容詞的能力不如模仿範例，所以與其解釋「好的摘要」，不如給示範。模型「聽不懂」時，通常是指令裡留了太多要它猜的空間。

### 溫度與任務

| 任務 | 建議 temperature |
| --- | --- |
| 抽取、分類、總結、判讀 JSON | 0 – 0.2 |
| 客服問答、教學解釋 | 0.3 – 0.5 |
| 文案、腦力激盪、故事 | 0.7 – 1.0 |

Prompt 要當程式管理：集中存放、固定測試輸入、改完就重跑（回歸測試）。換模型之前先改 Prompt。

### 結構化輸出三層

| 做法 | 說明 | 適合 |
| --- | --- | --- |
| Prompt 請求 | 寫「只輸出 JSON」 | 練習 |
| JSON mode | `response_format: { type: "json_object" }` | 一般應用 |
| JSON Schema 約束 | 指定 `json_schema`，連型別都限制 | 正式產品 |

即使做了第三層仍要驗證：「合法 JSON」不代表「正確欄位」。失敗時用 self-repair：

```text
請求 JSON → 解析 → 失敗 → 把錯誤連同原文再問一次 → 再解析 → 真的失敗才回報
```

同時保留 `raw` 原文當備援，避免功能整個死掉。

## 範例說明

壞 Prompt：`幫我寫個食譜。`

好 Prompt：

```text
system:
你是五星級主廚，擅長用冰箱剩食快速做晚餐。
規則：
- 每道菜 20 分鐘內完成
- 只用提供的食材與鹽、油、醬油
- 不確定的食材不要編造，改寫「可省略」
輸出：JSON，格式 { "name": string, "time": string, "steps": string[] }
只輸出 JSON，不要加說明文字。

user:
食材：高麗菜、紅蘿蔔、雞蛋。兩人份。
```

JSON Schema ＋ 驗證 ＋ 自我修復：

```javascript
const schema = {
  name: "recipe",
  strict: true,
  schema: {
    type: "object",
    properties: {
      name: { type: "string" },
      time: { type: "string" },
      steps: { type: "array", items: { type: "string" } }
    },
    required: ["name", "time", "steps"],
    additionalProperties: false
  }
};

const body = {
  model: "gpt-4o-mini",
  temperature: 0,
  response_format: { type: "json_schema", json_schema: schema },
  messages: [{ role: "user", content: "食材：高麗菜、雞蛋，15 分鐘內。" }]
};

function parseRecipe(text) {
  const obj = JSON.parse(text);
  if (typeof obj.name !== "string" || !Array.isArray(obj.steps)) {
    throw new Error("欄位不符合預期");
  }
  return obj;
}

let recipe;
try {
  recipe = parseRecipe(raw);
} catch (error) {
  const retry = await fetch("https://api.openai.com/v1/chat/completions", {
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
        { role: "system", content: "上一次回傳無法解析。請只輸出符合格式的 JSON。" },
        { role: "user", content: text }
      ]
    })
  });
  recipe = parseRecipe((await retry.json()).choices[0].message.content);
}
```

固定測試集的概念：

```javascript
const cases = [
  { input: "登入按下去沒有反應", expected: "bug" },
  { input: "能不能支援深色模式？", expected: "feature" }
];

for (const test of cases) {
  const actual = await classify(test.input, systemPrompt);
  console.log(test.input, actual === test.expected ? "PASS" : "FAIL");
}
```

## 重點總結

- 規則放 `system`，輸入放 `user`，歷史放 `assistant`。
- 六格子：角色、任務、輸入、限制、輸出格式、範例。
- 一定要寫「資料不足時怎麼辦」，例如「不要編造，改寫可省略」。
- 抽取/分類用低溫度，創作用高溫度；few-shot 用示範取代形容詞。
- Prompt 當程式管理：集中存放、固定測試、改完重跑。
- 給程式用的輸出要 JSON；三層做法：Prompt → JSON mode → JSON Schema。
- 合法 JSON 仍要驗證欄位；解析失敗就 self-repair，並保留 `raw`。
