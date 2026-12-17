import { DurableObject } from "cloudflare:workers";
import { AuctionEngine } from "./engine";
import type { Bid, BidResult, ClientMessage, ServerMessage } from "./types";

const STATE_KEY = "auction-state";
const ADMIN_PIN_STORAGE_KEY = "adminPin";
const CLIENT_NICK_KEY_PREFIX = "clientNickMap:";

type ClientNickMap = Record<string, string>;

type BidRegistration = {
  ok: boolean;
  status: number;
  error?: string;
  clientId?: string;
  nickname?: string;
  roundId?: string;
  map?: ClientNickMap;
};

type BidSubmission = {
  result: BidResult;
  status: number;
  errorOnly: boolean;
};

export class AuctionRoom extends DurableObject<Cloudflare.Env> {
  engine = new AuctionEngine();
  private loaded = false;
  private queue: Promise<unknown> = Promise.resolve();
  private sockets = new Set<WebSocket>();
  private adminPin = "";

  private async ensureLoaded(): Promise<void> {
    if (this.loaded) return;
    const storedState = await this.ctx.storage.get<unknown>(STATE_KEY);
    if (storedState) this.engine = AuctionEngine.fromJSON(storedState);
    const stored = await this.ctx.storage.get<string>(ADMIN_PIN_STORAGE_KEY);
    if (stored) this.adminPin = stored.trim();
    this.loaded = true;
  }

  private async persist(): Promise<void> {
    await this.ctx.storage.put(STATE_KEY, this.engine.getState());
    if (this.adminPin) {
      await this.ctx.storage.put(ADMIN_PIN_STORAGE_KEY, this.adminPin);
    }
  }

  private async syncAlarm(): Promise<void> {
    const state = this.engine.getState();
    if (state.phase === "live" && state.endsAt !== null) {
      await this.ctx.storage.setAlarm(state.endsAt);
    } else {
      await this.ctx.storage.deleteAlarm();
    }
  }

  private serialize<T>(work: () => Promise<T>): Promise<T> {
    const result = this.queue.then(work, work);
    this.queue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  private json(payload: unknown, status = 200): Response {
    return new Response(JSON.stringify(payload), {
      status,
      headers: { "content-type": "application/json; charset=utf-8" },
    });
  }

  private async readBody(request: Request): Promise<Record<string, unknown>> {
    try {
      const value: unknown = await request.json();
      return value && typeof value === "object"
        ? (value as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }

  private clientNickKey(roundId: string): string {
    return `${CLIENT_NICK_KEY_PREFIX}${roundId}`;
  }

  private async loadClientNickMap(roundId: string): Promise<ClientNickMap> {
    const stored = await this.ctx.storage.get<ClientNickMap>(this.clientNickKey(roundId));
    return stored && typeof stored === "object" && !Array.isArray(stored) ? stored : {};
  }

  private async saveClientNickMap(roundId: string, map: ClientNickMap): Promise<void> {
    await this.ctx.storage.put(this.clientNickKey(roundId), map);
  }

  private async resolveBidder(
    body: Record<string, unknown>,
    state: AuctionStateSnapshot,
  ): Promise<BidRegistration> {
    const nicknameRaw =
      (typeof body.nickname === "string" && body.nickname) ||
      (typeof body.bidder === "string" && body.bidder) ||
      (typeof body.name === "string" && body.name) ||
      "";
    const nickname = String(nicknameRaw).trim();
    const clientId =
      (typeof body.clientId === "string" ? body.clientId.trim() : "") || nickname;
    const roundIdIn = typeof body.roundId === "string" ? body.roundId.trim() : "";
    const roundId = roundIdIn || state.roundId || "__current__";

    if (!nickname) {
      return { ok: false, status: 400, error: "請輸入暱稱" };
    }
    if (state.roundId && roundIdIn && roundIdIn !== state.roundId) {
      return { ok: false, status: 409, error: "場次不符，請重新整理頁面" };
    }

    const map = await this.loadClientNickMap(roundId);
    const existing = map[clientId];
    if (existing && existing !== nickname) {
      return {
        ok: false,
        status: 409,
        error: "本輪已鎖定暱稱，下一輪新 QR Code 才能更改",
      };
    }

    return { ok: true, status: 200, clientId, nickname, roundId, map };
  }

  private async submitBid(body: Record<string, unknown>): Promise<BidSubmission> {
    const before = this.engine.getState();
    const registration = await this.resolveBidder(body, before);
    if (
      !registration.ok ||
      !registration.clientId ||
      !registration.nickname ||
      !registration.roundId ||
      !registration.map
    ) {
      return {
        result: {
          ok: false,
          message: registration.error || "出價失敗",
          state: before,
        },
        status: registration.status,
        errorOnly: true,
      };
    }

    const result = this.engine.placeBid(
      {
        ...body,
        nickname: registration.nickname,
        amount: body.amount ?? body.price,
      },
      Date.now(),
    );
    const after = this.engine.getState();

    if (result.ok && result.bid) {
      registration.map[registration.clientId] = registration.nickname;
      await this.saveClientNickMap(registration.roundId, registration.map);
      await this.persist();
      await this.syncAlarm();
      this.broadcast({ type: "bid", bid: result.bid, state: after });
    } else if (before.phase === "live" && after.phase === "ended") {
      await this.persist();
      await this.syncAlarm();
      if (after.draw) {
        this.broadcast({ type: "draw", draw: after.draw, state: after });
      } else {
        this.broadcast({ type: "end", state: after });
      }
    }

    return { result, status: result.ok ? 200 : 400, errorOnly: false };
  }

  private broadcast(message: ServerMessage): void {
    const payload = JSON.stringify(message);
    for (const socket of [...this.sockets]) {
      try {
        socket.send(payload);
      } catch {
        this.sockets.delete(socket);
      }
    }
  }

  async fetch(request: Request): Promise<Response> {
    const rawPath = new URL(request.url).pathname;
    const isApiPath = rawPath.startsWith("/api/");
    const path = isApiPath ? rawPath.slice(4) : rawPath;
    const publicApiPaths = new Set([
      "/state",
      "/bid",
      "/admin/get-pin",
      "/admin/put-pin",
      "/admin/login",
      "/admin/change-password",
    ]);
    const requiresAdminPin = isApiPath && !publicApiPaths.has(path);

    if (request.headers.get("Upgrade")?.toLowerCase() === "websocket") {
      return await this.openSocket();
    }

    return this.serialize(async () => {
      await this.ensureLoaded();
      const method = request.method;
      const defaultPin = String((this.env as any).ADMIN_PIN || "1234").trim();

      if (path === "/admin/get-pin" && method === "GET") {
        return this.json({ adminPin: this.adminPin || defaultPin });
      }
      if (path === "/admin/put-pin" && method === "POST") {
        const body = await this.readBody(request);
        const newPin = String((body as any)?.newPin || "").trim();
        if (!newPin) return this.json({ ok: false, error: "empty newPin" }, 400);
        await this.ctx.storage.put(ADMIN_PIN_STORAGE_KEY, newPin);
        this.adminPin = newPin;
        await this.persist();
        return this.json({ ok: true });
      }
      if (path === "/admin/login") {
        const body = await this.readBody(request);
        const pin = String((body as any)?.pin || "").trim();
        const stored = await this.ctx.storage.get<string>(ADMIN_PIN_STORAGE_KEY);
        const initialPin = (stored || defaultPin).trim();
        if (pin && pin === initialPin) {
          return this.json({ ok: true });
        }
        return this.json({ ok: false, error: "密碼錯誤" }, 401);
      }
      if (path === "/admin/change-password") {
        const body = await this.readBody(request);
        const oldPin = String((body as any)?.pin || "").trim();
        const newPin = String((body as any)?.newPin || "").trim();
        const stored = await this.ctx.storage.get<string>(ADMIN_PIN_STORAGE_KEY);
        const currentPin = (stored || defaultPin).trim();
        if (oldPin !== currentPin) {
          return this.json({ ok: false, error: "原密碼錯誤" }, 401);
        }
        if (!newPin) {
          return this.json({ ok: false, error: "新密碼不可為空" }, 400);
        }
        await this.ctx.storage.put(ADMIN_PIN_STORAGE_KEY, newPin);
        this.adminPin = newPin;
        await this.persist();
        return this.json({ ok: true });
      }

      if (path === "/state" && (method === "GET" || method === "POST")) {
        return this.json({ ok: true, state: this.engine.getState() });
      }

      if (method !== "POST") {
        return this.json({ ok: false, error: "不支援此請求方法" }, 405);
      }

      const body = await this.readBody(request);

      if (path === "/bid") {
        const submission = await this.submitBid(body);
        if (submission.errorOnly) {
          return this.json({ error: submission.result.message }, submission.status);
        }
        return this.json(submission.result, submission.status);
      }

      if (requiresAdminPin) {
        const pinHeader = request.headers.get("X-Admin-Pin") || "";
        const storedPin = await this.ctx.storage.get<string>(ADMIN_PIN_STORAGE_KEY);
        const currentAdminPin = (storedPin || defaultPin).trim();
        if (pinHeader.trim() !== currentAdminPin) {
          return this.json({ ok: false, error: "未授權，需要管理員 PIN" }, 401);
        }
      }

      if (path === "/configure") {
        try {
          const result = this.engine.configure(body);
          if (result.ok) {
            await this.persist();
            await this.syncAlarm();
            this.broadcast({ type: "state", state: result.state });
          }
          return this.json(result, result.ok ? 200 : 400);
        } catch (err: any) {
          return this.json({ ok: false, error: err?.message || String(err) }, 500);
        }
      }

      if (path === "/start") {
        try {
          const result = this.engine.start();
          if (result.ok) {
            await this.persist();
            await this.syncAlarm();
            this.broadcast({ type: "state", state: result.state });
          }
          return this.json(result, result.ok ? 200 : 400);
        } catch (err: any) {
          return this.json({ ok: false, error: err?.message || String(err) }, 500);
        }
      }

      if (path === "/close" || path === "/draw") {
        try {
          const beforePhase = this.engine.getState().phase;
          const result = this.engine.close();
          if (result.ok) {
            await this.persist();
            await this.syncAlarm();
            if (beforePhase !== "ended" && result.state.draw) {
              this.broadcast({ type: "draw", draw: result.state.draw, state: result.state });
            }
          }
          const payload = path === "/draw" && result.state.draw
            ? { ...result, draw: result.state.draw }
            : result;
          return this.json(payload, result.ok ? 200 : 400);
        } catch (err: any) {
          return this.json({ ok: false, error: err?.message || String(err) }, 500);
        }
      }

      if (path === "/reset") {
        const result = this.engine.reset();
        await this.persist();
        await this.syncAlarm();
        this.broadcast({ type: "state", state: result.state });
        return this.json(result);
      }

      return this.json({ ok: false, error: "找不到此端點" }, 404);
    });
  }

  async alarm(): Promise<void> {
    await this.serialize(async () => {
      await this.ensureLoaded();
      const now = Date.now();
      const state = this.engine.getState();
      if (state.phase !== "live" || state.endsAt === null) return;
      if (now < state.endsAt) {
        await this.ctx.storage.setAlarm(state.endsAt);
        return;
      }
      if (this.engine.finish(now)) {
        await this.persist();
        await this.syncAlarm();
        const ended = this.engine.getState();
        if (ended.draw) {
          this.broadcast({ type: "draw", draw: ended.draw, state: ended });
        } else {
          this.broadcast({ type: "end", state: ended });
        }
      }
    });
  }

  private async openSocket(): Promise<Response> {
    await this.ensureLoaded();
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    this.ctx.acceptWebSocket(server);
    this.sockets.add(server);
    server.send(
      JSON.stringify({ type: "hello", state: this.engine.getState() } satisfies ServerMessage),
    );
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer): Promise<void> {
    let raw: string;
    if (typeof message === "string") {
      raw = message;
    } else {
      raw = new TextDecoder().decode(message);
    }

    let data: ClientMessage;
    try {
      data = JSON.parse(raw) as ClientMessage;
    } catch {
      return;
    }

    if (data.kind === "ping") {
      socket.send(JSON.stringify({ type: "state", state: this.engine.getState() }));
      return;
    }
    if (data.kind !== "bid") return;

    const submission = await this.serialize(async () => {
      await this.ensureLoaded();
      return await this.submitBid(data);
    });

    socket.send(
      JSON.stringify({
        type: "bid-result",
        ok: submission.result.ok,
        message: submission.result.message,
        reason: submission.result.reason,
        requestId: data.requestId,
        state: submission.result.state,
      } satisfies ServerMessage),
    );
  }

  async webSocketClose(socket: WebSocket): Promise<void> {
    this.sockets.delete(socket);
  }

  async webSocketError(socket: WebSocket): Promise<void> {
    this.sockets.delete(socket);
  }
}

type AuctionStateSnapshot = {
  phase: string;
  roundId?: string | null;
};
