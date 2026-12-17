import {
  createInitialState,
  type AuctionConfig,
  type AuctionState,
  type Bid,
  type BidResult,
  type BidRejectReason,
  type ActionResult,
  type DrawActionResult,
  type DrawResult,
} from "./types";

export const EXTENSION_WINDOW_MS = 5_000;
export const EXTENSION_MS = 5_000;

function makeId(now: number): string {
  const random =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2);
  return `${now.toString(36)}-${random}`;
}

function reject(
  reason: BidRejectReason,
  message: string,
  state: AuctionState,
): BidResult {
  return { ok: false, reason, message, state };
}

export class AuctionEngine {
  state: AuctionState;

  constructor(state?: AuctionState) {
    this.state = state ?? createInitialState();
  }

  static fromJSON(value: unknown): AuctionEngine {
    if (!value || typeof value !== "object") return new AuctionEngine();
    const stored = value as Partial<AuctionState>;
    const base = createInitialState();
    return new AuctionEngine({
      ...base,
      ...stored,
      bids: Array.isArray(stored.bids) ? stored.bids : [],
      version: typeof stored.version === "number" ? stored.version : 0,
    });
  }

  getState(): AuctionState {
    return this.state;
  }

  configure(input: Record<string, unknown>): ActionResult {
    const itemName = typeof input.itemName === "string" ? input.itemName.trim() : "";
    const startingPrice = Number(input.startingPrice);
    const minIncrement = Number(input.minIncrement);
    const durationSeconds = Number(input.durationSeconds);

    if (!itemName) return { ok: false, message: "請輸入品名", state: this.state };
    if (itemName.length > 80) {
      return { ok: false, message: "品名不可超過 80 字", state: this.state };
    }
    if (!Number.isFinite(startingPrice) || startingPrice < 0) {
      return { ok: false, message: "起標價必須是非負數", state: this.state };
    }
    if (!Number.isFinite(minIncrement) || minIncrement <= 0) {
      return { ok: false, message: "最低加價幅度必須大於 0", state: this.state };
    }
    if (!Number.isFinite(durationSeconds) || durationSeconds <= 0 || durationSeconds > 86_400) {
      return { ok: false, message: "倒數秒數必須介於 1 到 86400 之間", state: this.state };
    }

    const config: AuctionConfig = {
      itemName,
      startingPrice,
      minIncrement,
      durationSeconds,
    };
    this.state = {
      ...createInitialState(),
      config,
      currentPrice: startingPrice,
      version: this.state.version + 1,
    };
    return { ok: true, message: `已設定「${itemName}」`, state: this.state };
  }

  start(now = Date.now()): ActionResult {
    const config = this.state.config;
    if (!config) {
      return { ok: false, message: "請先設定拍賣品項", state: this.state };
    }
    this.state = {
      ...this.state,
      phase: "live",
      currentPrice: config.startingPrice,
      leader: null,
      bids: [],
      endsAt: now + config.durationSeconds * 1_000,
      startedAt: now,
      endedAt: null,
      draw: null,
      extensions: 0,
      version: this.state.version + 1,
      roundId: makeId(now),
    };
    return { ok: true, message: "競拍已開始", state: this.state };
  }

  minimumBid(): number {
    return this.state.currentPrice + (this.state.config?.minIncrement ?? 0);
  }

  placeBid(input: Record<string, unknown>, now = Date.now()): BidResult {
    const state = this.state;
    if (state.phase !== "live") {
      return reject("NOT_STARTED", "競拍尚未開始", state);
    }
    if (state.endsAt === null || now >= state.endsAt) {
      this.finish(now);
      return reject("AUCTION_ENDED", "出價逾時，競拍已結束", this.state);
    }

    const nickname = typeof input.nickname === "string" ? input.nickname.trim() : "";
    if (!nickname) {
      return reject("INVALID_NICKNAME", "請輸入暱稱", state);
    }
    if (nickname.length > 24) {
      return reject("INVALID_NICKNAME", "暱稱不可超過 24 字", state);
    }

    const amount = Number(input.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      return reject("INVALID_AMOUNT", "出價金額無效", state);
    }
    const minimum = this.minimumBid();
    if (amount < minimum) {
      return reject("BID_TOO_LOW", `出價太低，至少需 ${minimum}`, state);
    }

    const bid: Bid = { id: makeId(now), nickname, amount, at: now };
    let endsAt = state.endsAt;
    let extensions = state.extensions;
    if (state.endsAt - now <= EXTENSION_WINDOW_MS) {
      endsAt = state.endsAt + EXTENSION_MS;
      extensions += 1;
    }

    this.state = {
      ...state,
      currentPrice: amount,
      leader: nickname,
      bids: [...state.bids, bid],
      endsAt,
      extensions,
      version: state.version + 1,
    };
    return { ok: true, message: "出價成功，目前領先！", bid, state: this.state };
  }

  private settle(now: number): DrawResult {
    const state = this.state;
    const participants = [
      ...new Set(
        state.bids
          .map((bid) => String(bid.nickname || "").trim())
          .filter(Boolean),
      ),
    ];
    const winner =
      participants.length > 0
        ? String(state.leader || "").trim() || participants[participants.length - 1]
        : "本輪無人出價";
    return {
      winner,
      participants,
      amount: participants.length > 0 ? state.currentPrice : 0,
      at: now,
    };
  }

  finish(now = Date.now()): boolean {
    if (this.state.phase !== "live") return false;
    const draw = this.settle(now);
    this.state = {
      ...this.state,
      phase: "ended",
      endsAt: now,
      endedAt: now,
      draw,
      version: this.state.version + 1,
    };
    return true;
  }

  close(now = Date.now()): ActionResult {
    if (this.state.phase === "ended") {
      return {
        ok: true,
        message: this.state.draw?.winner === "本輪無人出價"
          ? "本輪無人出價"
          : `已結標，得標者：${this.state.draw?.winner ?? "--"}`,
        state: this.state,
      };
    }
    if (this.state.phase !== "live") {
      return { ok: false, message: "目前沒有進行中的競拍", state: this.state };
    }
    this.finish(now);
    return {
      ok: true,
      message: this.state.draw?.winner === "本輪無人出價"
        ? "本輪無人出價"
        : `已結標，得標者：${this.state.draw?.winner ?? "--"}`,
      state: this.state,
    };
  }

  draw(_rng: () => number = Math.random, now = Date.now()): DrawActionResult {
    const result = this.close(now);
    return {
      ok: result.ok,
      message: result.message,
      draw: result.ok ? this.state.draw : null,
      state: result.state,
    };
  }

  reset(): ActionResult {
    this.state = {
      ...createInitialState(),
      version: this.state.version + 1,
      roundId: makeId(Date.now()),
    };
    return { ok: true, message: "已重置", state: this.state };
  }
}
