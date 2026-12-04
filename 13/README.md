# 我看懂了 Lean 的「證明」：以 `lean-minilib` 為例

> 一句話總結：**Lean 的證明，是一個型別剛好等於該命題的程式；由 kernel 逐條規則檢查，通過了就代表「這個命題能從公理與定義推導出來」。**
> 它證明的不是「看起來對」，而是「在這個形式系統裡，沒有任何一步可以賴掉」。

這份筆記整理我看 `ooo/lean-minilib` 之後理解的幾件事：

- Lean 到底在證明「什麼」？
- 為什麼「編譯通過」就能算「證明完畢」？
- `lean-minilib` 又額外做了哪些事，讓「通過」真的可信？
- 這個「完畢」的精確邊界在哪裡（它依賴什麼、不保證什麼）？

---

## 1. 先講結論：Lean 在證明的是「型別」

Lean 建立在依賴型別理論上，核心想法是 **Curry–Howard 對應**：

| 邏輯世界 | Lean 世界 |
|---|---|
| 命題（proposition） | 型別（type） |
| 證明（proof） | 該型別的項（term） |
| 「P 可證」 | 「存在一個 `t : P`」 |
| P ⇒ Q 的證明 | 一個函數 `P → Q` |
| P ∧ Q 的證明 | 一對 `(hp : P, hq : Q)` |
| P ↔ Q 的證明 | 一對互推的函數 |

所以 `theorem` 不是「宣告某句話是真的」，而是「**要求你交出一個項，它的型別就是那句話**」。

看 `lean-minilib/Minilib/Logic.lean:46`：

```lean
theorem and_comm {p q : Prop} : p ∧ q ↔ q ∧ p :=
  ⟨fun h => ⟨h.right, h.left⟩, fun h => ⟨h.right, h.left⟩⟩
```

那個 `↔` 的型別是 `(p ∧ q → q ∧ p) ∧ (q ∧ p → p ∧ q)`。
右邊的 `⟨..., ...⟩` 就是「一對函數」：

- 給 `h : p ∧ q`，回傳 `⟨h.right, h.left⟩ : q ∧ p`；
- 反方向同理。

**證明 `A ↔ B`，就是真的寫出兩個方向的轉換函數。** 不是寫「顯然成立」。

`by` 區塊（例如 `cassini` 的 `by induction ...`）只是「產生這個項的腳本」；elaborator 會把它展開成一個真正的項，再交給 kernel。

---

## 2. 為什麼「型別檢查通過」就等於「證明完畢」？

關鍵在於：**Lean 的 kernel 是唯一裁判。**

流程大致是：

```
原始碼  →(elaborator/tactic) 產生證明項 t
        →(kernel) 檢查 t 的型別是否真的是 P
        → 通過：P 被證明
        → 不通過：編譯錯誤
```

這件事之所以能稱為「證明」，是因為 kernel 實作的是一套**形式推導系統**。當 kernel 接受 `t : P`，數學上的意思是：

> 從公理、定義與已證定理出發，用系統允許的推論規則，
> 存在一條有限長的推導，最後得到 `P`。

換句話說，**證明的本質是「可被機械檢查的推導」，而不是「說服人類的論述」。**

這帶來兩個很重要的結果：

1. **tactic 不必被信任。** `simp`、`omega`、`grind`、`decide` 就算有 bug，最壞情況是「產生錯的項」，kernel 會擋下來。裁判不是 tactic。
2. **AI 也不必被信任。** AI 可以幫你猜證明、寫 tactic、解釋思路，但「是否證明完畢」只由 kernel 決定。AI 講得再順，`lake build` 不過就是沒證完。

---

## 3. 光「編譯通過」還不夠：`lean-minilib` 的三道防線

`lake build` 通過只代表「所有項都型別正確」。但如果程式裡混了 `sorry`，或偷偷加了公理，型別檢查照樣會過。`lean-minilib` 於是把「可信度」明文化：

### 防線一：不准 `sorry`

`sorry` 會被 Lean 換成 `sorryAx`，本質上就是「先假設這題會證」。這種東西若混進來，整個「已證明」就破功。
`lean-minilib` 的 CI 會掃描所有常數，出現 `sorryAx` 直接失敗。

### 防線二：公理白名單（`scripts/AxiomAudit.lean`）

`AxiomAudit.lean` 對 `Minilib` 命名空間下的**每一個**定理、定義、實例、結構，用 `collectAxioms` 算出它依賴哪些公理，然後比對白名單：

```lean
def allowedAxioms : List Name :=
  [``propext, ``Quot.sound, ``Classical.choice,
   `Minilib.em, `Minilib.Real, `Minilib.instLinearOrderedFieldReal, `Minilib.completeness]
```

白名單以外（或 `sorryAx`）就報錯。所以「這條定理沒有偷用別的公理」是**被機器逐一檢查過的**，不是口頭承諾。

### 防線三：可重現的建置與迴歸測試

- `lake build` 建置函式庫與 `Examples/`。
- `Examples/` 裡的 `example` 同時是迴歸測試：編譯通過，就代表那些範例命題都成立。
- CI 另外檢查「定理總覽與原始碼同步」與可讀性預算。

再加上 Lean 本身提供的保證：

- **終止性檢查**：遞迴定義必須結構遞迴或通過終止性證明，不會有無限迴圈的「證明」。
- **嚴格正性**：歸納型別不得自我否定的方式定義，避免造出矛盾。
- **proof irrelevance**：`Prop` 的證明不帶計算內容，兩個同命題的證明在型別上是等價的，這讓邏輯推理乾淨。

---

## 4. 拆三個真的證明來看

### 4.1 邏輯：`and_comm`（`Minilib/Logic.lean:46`）

```lean
theorem and_comm {p q : Prop} : p ∧ q ↔ q ∧ p :=
  ⟨fun h => ⟨h.right, h.left⟩, fun h => ⟨h.right, h.left⟩⟩
```

對應的證明思路：

- `↔` = 兩個方向。
- `h : p ∧ q` 裡有 `h.left : p`、`h.right : q`。
- 把它們交換就是 `q ∧ p`。

這裡沒有任何「假設」，`p`、`q` 是任意命題，所以是**對所有命題都成立的定理**。這正是「命題即型別」的直接體現。

### 4.2 歸納：`cassini`（`Minilib/Fibonacci.lean:29`）

```lean
theorem cassini (n : Nat) :
    (fib n : Int) * fib (n + 2) - fib (n + 1) * fib (n + 1) = (-1) ^ (n + 1) := by
  induction n with
  | zero => decide
  | succ n ih =>
    rw [fib_add_two (n + 1), fib_add_two n] at *
    rw [Int.pow_succ]; push_cast at *; grind
```

對應的證明思路：

- 這是 Cassini 恆等式 `F(n)F(n+2) − F(n+1)² = (−1)ⁿ⁺¹`。
- `induction n`：對自然數 `n` 做數學歸納法。
- 基底 `n = 0`：`decide` 直接算出兩邊相等。
- 歸納步：假設 `ih`（`n` 的情形成立），用 `fib` 的遞迴定義 `F(n+2) = F(n) + F(n+1)` 展開，代數化簡後 `grind` 收尾。

注意這裡的「歸納法」不是哲學宣告，而是 Lean 內建 `Nat` 的**歸納子**（recursor）。`peano_induction`（`Logic.lean:169`）其實就是 `Nat.rec`——Peano 歸納公理由 `Nat` 這個歸納型別直接實現，kernel 保證，不需額外公理。

### 4.3 數論 + 實數：`sqrt_irrational`（`Minilib/SqrtIrrational.lean:47`）

核心引理（`:20`）：

```lean
theorem sq_of_mul_self_eq {x y n : Nat} (hy : y ≠ 0) (h : x * x = n * (y * y)) : ∃ r, n = r * r := by
  ...
```

意思：若 `x² = n·y²` 且 `y ≠ 0`，則 `n` 是完全平方。
證明策略是約去 `g = gcd(x, y)`，得到互質的 `a, b` 滿足 `a² = n·b²`；因為 `b² ∣ a²` 又 `gcd(a², b²) = 1`，所以 `b = 1`，於是 `n = a²`。

接著 `sqrt_irrational` 把它抬到實數：

```lean
theorem sqrt_irrational {n x y : Nat} (hy : y ≠ 0)
    (h : natCast x * Field.inv (natCast y) = sqrt (natCast n)) :
    ∃ r, n = r * r := by
  ...
```

若 `x/y = √n`，把兩邊平方、用 `natCast_inj` 拉回自然數，再套上面的引理，就得到「`n` 是完全平方」。取逆否：**非完全平方數的平方根是無理數。**

這個例子說明：一個「感覺是分析／代數」的命題，最後是被化成**自然數上的整除與互質**，每一步都由 kernel 檢查。

---

## 5. 「證明完畢」的精確意思：它其實是「相對於公理」

這裡必須誠實。Lean 證完 `P`，精確的意思是：

> 在 `P` 所依賴的公理與定義之下，`P` 可被推導。

而不是「`P` 是宇宙真理」。`lean-minilib` 把這點寫得很清楚，它的公理只有四條：

| 公理 | 內容 | 為什麼需要 |
|---|---|---|
| `Minilib.em` | 排中律 `p ∨ ¬ p` | 經典邏輯 |
| `Minilib.Real` | 實數型別存在 | 直接公理化實數，不從有理數構造 |
| `Minilib.instLinearOrderedFieldReal` | 實數是線性有序域 | 加減乘除與大小關係 |
| `Minilib.completeness` | Dedekind 完備性 | 最小上界性質（極限、√、微積分都要它） |

另外，Lean 本身與 `grind` 等工具會用到三條標準公理：`propext`、`Quot.sound`、`Classical.choice`。這些都在 `AxiomAudit` 的白名單裡。

所以更完整的說法是：

> **標準三條 + minilib 四條 = 你在使用 `lean-minilib` 時實際接受的假設集合。**
> 其餘一切（連 `√2` 是無理數、微積分基本定理、代數基本定理）都是從這裡推出來的。

這有兩個推論：

1. **公理若矛盾，什麼都能證。**（爆炸原理）所以「公理少、公理透明」不是潔癖，而是可信度的來源。`lean-minilib` 用 CI 稽核把這件事變成可檢查的。
2. **形式化的落差。** Lean 證的是你寫下的形式命題。如果形式命題沒有忠實表達你心裡那句話，你會「證對了，但證錯東西」。這是形式化真正的難點：**先把話說精確**，再談證明。

---

## 6. 那 AI 在這裡的角色是什麼？

AI 能做的事很多：

- 把自然語言定理翻成 Lean 命題；
- 建議用哪個 tactic（`induction`、`rw`、`grind`、`omega`、`decide`）；
- 解釋某段證明的思路；
- 幫忙補 `simp` 清單、找漏掉的假設。

但 AI **不是裁判**。在 Lean 的工作流裡：

```
AI 的建議  →  你貼進 .lean 檔  →  lake build
                              →  通過：才算數
                              →  失敗：回去改
```

`lean-minilib` 甚至把「自動化」也放進這個框架：`decide`、`omega`、`grind`、`simp` 都是「搜尋證明」的工具，它們產出的仍然是普通的證明項，**最後仍要 kernel 點頭**。所以「AI 說證好了」和「已證明」之間，差的正是那一行 `lake build`。

---

## 7. 我怎麼自己驗證

在 `ooo/lean-minilib` 下：

```powershell
lake build
lake env lean scripts/AxiomAudit.lean
```

第一行建置全部；第二行做公理稽核，正常會看到類似：

```
公理稽核：檢查 ... 條定理＋... 個定義／實例／結構
✔ 無 sorryAx、無白名單外公理
```

想看某條定理依賴什麼公理，用：

```lean
#print axioms Minilib.NumberTheory.cassini
#check Minilib.and_comm
#print Minilib.NumberTheory.fib
```

想練手，從這幾個開始（都在 `Minilib/Logic.lean` 附近）：

```lean
example (p : Prop) : p → p := fun hp => hp
example (p q : Prop) : p ∧ q → q := fun h => h.right
example (p : Prop) : p ∨ ¬ p := Minilib.em p
```

---

## 8. 我認為最值得帶走的三件事

1. **證明的本質是「可被機械檢查的推導」**，不是「講得很有道理」。
   Lean 把「說服人」換成「通過 kernel」。
2. **「完成」是相對於一組明列的公理與一個可信的 kernel。**
   `lean-minilib` 的價值不只在於證了很多定理，更在於它把「用了哪些假設」攤在陽光下，並用 CI 強制執行。
3. **形式化把「我以為」變成「檢查得到的」。**
   代價是你必須精確說出你要證什麼；好處是，一旦通過，就沒有人（包括 AI）能靠口才把它說回去。

---

## 附錄：名詞速查

| 名詞 | 意思 |
|---|---|
| `Prop` | 命題的型別；`P : Prop` 表示 `P` 是一句話 |
| term | 項；型別為 `P` 的項就是 `P` 的證明 |
| `axiom` | 直接假設、不證的出發點 |
| `theorem` / `lemma` | 有名字的已證命題（本質就是項） |
| tactic | 產生證明項的腳本，如 `induction`、`rw`、`simp`、`grind` |
| `sorry` | 佔位符，會變成 `sorryAx`；等於「先假設這題會證」 |
| kernel | Lean 的信任核心，負責型別檢查 |
| `rfl` | 以定義相等（definitional equality）收尾 |
| `decide` | 用可判定性與計算把命題算成 `True` |
| `omega` / `grind` | 算術／等式不等式的自動證明搜尋，產出仍受 kernel 檢查 |
| `#print axioms` | 顯示某定理依賴哪些公理 |

### 信任鏈（由上到下，越下面越基礎）

```
你的判斷 / CI
   ↓  lake build 通過
elaborator + tactics（不必要信任，錯了 kernel 會擋）
   ↓  產生證明項
Lean kernel（真正要信任的裁判）
   ↓
Lean 工具鏈與硬體
```

> 所以「Lean 證明完畢」的完整翻譯是：
> **在「相信 kernel 正確、工具鏈正確、且接受那幾條公理」的前提下，這個命題必然成立。**
> 這個前提不是零，但它很小、很明確，而且可以逐條稽核——這正是它比「我覺得對」強的地方。
