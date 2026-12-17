import { env } from "cloudflare:workers";
import {
  evictDurableObject,
  runDurableObjectAlarm,
  runInDurableObject,
} from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type { AuctionRoom } from "../src/auction";
import worker from "../src/index";
import type { ServerMessage } from "../src/types";
import { call, newRoom, startRoom } from "./helpers";

describe("Durable Object 併發與狀態", () => {
  it("同時送出的相同金額只會有一筆成功", async () => {
    const stub = newRoom();
    await startRoom(stub);

    const results = await Promise.all(
      Array.from({ length: 12 }, (_, index) =>
        call(stub, "/bid", { nickname: `搶標者${index}`, amount: 1_100 }),
      ),
    );

    expect(results.filter((result) => result.data.ok)).toHaveLength(1);
    const state = await call(stub, "/state");
    expect(state.data.state.bids).toHaveLength(1);
    expect(state.data.state.currentPrice).toBe(1_100);
    expect(state.data.state.leader).toMatch(/^搶標者/);
  });

  it("大量競態出價後，價格與紀錄保持一致且不會互蓋", async () => {
    const stub = newRoom();
    await startRoom(stub);

    const attempts = Array.from({ length: 40 }, (_, index) =>
      call(stub, "/bid", {
        nickname: `玩家${index}`,
        amount: 1_100 + index * 100,
      }),
    );
    const results = await Promise.all(attempts);
    expect(results.some((result) => result.data.ok)).toBe(true);

    const state = (await call(stub, "/state")).data.state;
    expect(state.bids.length).toBeGreaterThan(0);
    expect(state.bids.length).toBeLessThanOrEqual(40);

    for (let index = 1; index < state.bids.length; index += 1) {
      const previous = state.bids[index - 1];
      const current = state.bids[index];
      expect(current.amount).toBeGreaterThanOrEqual(previous.amount + 100);
    }

    expect(state.currentPrice).toBe(state.bids[state.bids.length - 1].amount);
    expect(state.leader).toBe(state.bids[state.bids.length - 1].nickname);
    expect(new Set(state.bids.map((bid) => bid.amount)).size).toBe(state.bids.length);
  });

  it("狀態在 Durable Object 重建後仍然保留", async () => {
    const stub = newRoom();
    await startRoom(stub);
    await call(stub, "/bid", { nickname: "持久化", amount: 1_100 });

    await evictDurableObject(stub);

    const state = (await call(stub, "/state")).data.state;
    expect(state.phase).toBe("live");
    expect(state.bids).toHaveLength(1);
    expect(state.leader).toBe("持久化");
  });

  it("倒數結束時 alarm 會將狀態標記為 ended", async () => {
    const stub = newRoom();
    await startRoom(stub, { durationSeconds: 60 });

    await runInDurableObject(stub, async (instance: AuctionRoom) => {
      instance.engine.state.endsAt = Date.now() - 1_000;
    });

    expect(await runDurableObjectAlarm(stub)).toBe(true);
    const state = (await call(stub, "/state")).data.state;
    expect(state.phase).toBe("ended");
    expect(state.endedAt).not.toBeNull();
  });

  it("抽獎端點只從實際出價者中選出 winner", async () => {
    const stub = newRoom();
    await startRoom(stub);
    await call(stub, "/bid", { nickname: "甲", amount: 1_100 });
    await call(stub, "/bid", { nickname: "乙", amount: 1_200 });
    await call(stub, "/bid", { nickname: "甲", amount: 1_300 });

    const result = await call(stub, "/draw");
    expect(result.data.ok).toBe(true);
    expect(result.data.draw?.participants).toEqual(["甲", "乙"]);
    expect(["甲", "乙"]).toContain(result.data.draw?.winner);
    expect((await call(stub, "/state")).data.state.draw?.winner).toBe(
      result.data.draw?.winner,
    );
  });

  it("WebSocket 會廣播新的出價", async () => {
    const stub = newRoom();
    await startRoom(stub);

    const response = await stub.fetch("https://room.test/ws", {
      headers: {
        Upgrade: "websocket",
        "Sec-WebSocket-Key": "dGhlIHNhbXBsZSBub25jZQ==",
        "Sec-WebSocket-Version": "13",
      },
    });
    expect(response.status).toBe(101);
    const socket = response.webSocket;
    expect(socket).not.toBeNull();
    socket!.accept();

    const broadcast = new Promise<ServerMessage>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("未收到出價廣播")), 3_000);
      socket!.addEventListener("message", (event) => {
        const message = JSON.parse((event as MessageEvent).data as string) as ServerMessage;
        if (message.type === "bid") {
          clearTimeout(timer);
          resolve(message);
        }
      });
    });

    await call(stub, "/bid", { nickname: "即時觀眾", amount: 1_100 });
    const message = await broadcast;
    expect(message.type).toBe("bid");
    if (message.type === "bid") {
      expect(message.bid.nickname).toBe("即時觀眾");
      expect(message.state.currentPrice).toBe(1_100);
    }
    socket!.close();
  });
});

describe("Worker 路由", () => {
  it("把 /api/* 導向 Durable Object 並附上 CORS 標頭", async () => {
    const response = await worker.fetch(new Request("https://example.com/api/state"), env);
    expect(response.status).toBe(200);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*");
    const body = (await response.json()) as { ok: boolean; state: { phase: string } };
    expect(body.ok).toBe(true);
    expect(["idle", "live", "ended"]).toContain(body.state.phase);
    expect(env.AUCTION_ROOM).toBeDefined();
  });
});

describe("Admin PIN 驗證", () => {
  it("未帶 PIN 或 PIN 錯誤 時回傳 401", async () => {
    const stub = newRoom();
    // 先設定狀態讓 /api/state 也能被存取
    await call(stub, "/configure", {
      itemName: "測試",
      startingPrice: 100,
      minIncrement: 10,
      durationSeconds: 60,
    });
    await call(stub, "/start");

    // 未帶 PIN 叫 /api/configure 應該被擋住
    const resp1 = await call(stub, "/api/configure", {
      itemName: "未授權",
      startingPrice: 50,
      minIncrement: 5,
      durationSeconds: 30,
    });
    expect(resp1.status).toBe(401);

    // 帶錯誤的 PIN 應該也被擋住
    const resp2 = await call(stub, "/api/configure", {
      itemName: "錯誤 PIN",
      startingPrice: 50,
      minIncrement: 5,
      durationSeconds: 30,
    }, { adminPin: "wrong-pin" });
    expect(resp2.status).toBe(401);
  });

  it("帶正確 PIN 時可正常操作", async () => {
    const stub = newRoom();
    const correctPin = "1234";

    // 帶正確 PIN 可以設定並啟動
    const configured = await call(stub, "/api/configure", {
      itemName: "PIN 驗證測試",
      startingPrice: 2000,
      minIncrement: 200,
      durationSeconds: 120,
    }, { adminPin: correctPin });
    expect(configured.status).toBe(200);
    expect(configured.data.ok).toBe(true);

    const started = await call(stub, "/api/start", undefined, { adminPin: correctPin });
    expect(started.status).toBe(200);
    expect(started.data.ok).toBe(true);

    // 確認狀態已更新
    const state = await call(stub, "/api/state");
    expect(state.status).toBe(200);
    expect(state.data.state.phase).toBe("live");
    expect(state.data.state.config?.itemName).toBe("PIN 驗證測試");
  });
});
