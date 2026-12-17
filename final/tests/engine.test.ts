import { describe, expect, it } from "vitest";
import { AuctionEngine } from "../src/engine";

const T0 = 1_700_000_000_000;

function startedEngine(durationSeconds = 90) {
  const engine = new AuctionEngine();
  const configured = engine.configure({
    itemName: "限量模型",
    startingPrice: 1_000,
    minIncrement: 100,
    durationSeconds,
  });
  expect(configured.ok).toBe(true);
  engine.start(T0);
  return engine;
}

describe("AuctionEngine 競拍規則", () => {
  it("拒絕低於目前最高價 + 最低加價幅度的出價", () => {
    const engine = startedEngine();

    const atStart = engine.placeBid({ nickname: "A", amount: 1_000 }, T0 + 1);
    expect(atStart.ok).toBe(false);
    expect(atStart.reason).toBe("BID_TOO_LOW");

    const first = engine.placeBid({ nickname: "A", amount: 1_100 }, T0 + 2);
    expect(first.ok).toBe(true);
    expect(engine.minimumBid()).toBe(1_200);

    const tooLow = engine.placeBid({ nickname: "B", amount: 1_150 }, T0 + 3);
    expect(tooLow.ok).toBe(false);
    expect(tooLow.reason).toBe("BID_TOO_LOW");
    expect(engine.getState().currentPrice).toBe(1_100);
    expect(engine.getState().leader).toBe("A");

    const valid = engine.placeBid({ nickname: "B", amount: 1_200 }, T0 + 4);
    expect(valid.ok).toBe(true);
    expect(engine.getState().leader).toBe("B");
    expect(engine.getState().bids).toHaveLength(2);
  });

  it("拒絕倒數結束後的逾時出價", () => {
    const engine = startedEngine(30);
    const endsAt = engine.getState().endsAt;
    expect(endsAt).toBe(T0 + 30_000);

    const late = engine.placeBid({ nickname: "遲到者", amount: 5_000 }, endsAt!);
    expect(late.ok).toBe(false);
    expect(late.reason).toBe("AUCTION_ENDED");
    expect(engine.getState().phase).toBe("ended");
    expect(engine.getState().bids).toHaveLength(0);
  });

  it("最後 5 秒出價自動延長 5 秒（防壓秒）", () => {
    const engine = startedEngine(90);
    const originalEnd = engine.getState().endsAt!;

    const first = engine.placeBid({ nickname: "壓秒王", amount: 1_100 }, originalEnd - 4_000);
    expect(first.ok).toBe(true);
    expect(engine.getState().endsAt).toBe(originalEnd + 5_000);
    expect(engine.getState().extensions).toBe(1);

    const second = engine.placeBid({ nickname: "再壓一次", amount: 1_200 }, originalEnd + 1_000);
    expect(second.ok).toBe(true);
    expect(engine.getState().endsAt).toBe(originalEnd + 10_000);
    expect(engine.getState().extensions).toBe(2);
  });

  it("在倒數 5 秒之外出價不延長時間", () => {
    const engine = startedEngine(90);
    const originalEnd = engine.getState().endsAt!;
    engine.placeBid({ nickname: "早鳥", amount: 1_100 }, originalEnd - 10_000);
    expect(engine.getState().endsAt).toBe(originalEnd);
    expect(engine.getState().extensions).toBe(0);
  });

  it("拒絕無效暱稱與無效金額", () => {
    const engine = startedEngine();
    expect(engine.placeBid({ nickname: "   ", amount: 1_100 }, T0 + 1).reason).toBe(
      "INVALID_NICKNAME",
    );
    expect(engine.placeBid({ nickname: "A", amount: -5 }, T0 + 1).reason).toBe(
      "INVALID_AMOUNT",
    );
    expect(engine.placeBid({ nickname: "A", amount: Number.NaN }, T0 + 1).reason).toBe(
      "INVALID_AMOUNT",
    );
    expect(engine.getState().bids).toHaveLength(0);
  });
});

describe("AuctionEngine 結標邏輯", () => {
  it("由本輪最高價領先者得標，候選名單只含本輪出價者且重複只算一次", () => {
    const engine = startedEngine();
    engine.placeBid({ nickname: "小明", amount: 1_100 }, T0 + 1);
    engine.placeBid({ nickname: "小美", amount: 1_200 }, T0 + 2);
    engine.placeBid({ nickname: "小明", amount: 1_300 }, T0 + 3);
    engine.placeBid({ nickname: "阿華", amount: 1_400 }, T0 + 4);

    const result = engine.close(T0 + 5);
    expect(result.ok).toBe(true);
    expect(result.state.draw?.participants).toEqual(["小明", "小美", "阿華"]);
    expect(result.state.draw?.winner).toBe("阿華");
    expect(result.state.draw?.amount).toBe(1_400);
    expect(result.state.phase).toBe("ended");
    expect(result.state.endsAt).toBe(T0 + 5);
    expect(engine.placeBid({ nickname: "晚到", amount: 1_500 }, T0 + 6).reason).toBe("NOT_STARTED");
  });

  it("沒有人出價時顯示本輪無人出價", () => {
    const engine = startedEngine();
    const result = engine.close(T0 + 1);
    expect(result.ok).toBe(true);
    expect(result.state.draw?.winner).toBe("本輪無人出價");
    expect(result.state.draw?.amount).toBe(0);
    expect(result.state.draw?.participants).toEqual([]);
  });
});
