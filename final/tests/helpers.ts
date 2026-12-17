import { env, } from "cloudflare:workers";
import type { Bid, DrawResult, AuctionState, BidRejectReason } from "../src/types";

export interface ApiResponse {
  ok: boolean;
  message?: string;
  reason?: BidRejectReason;
  state: AuctionState;
  bid?: Bid;
  draw?: DrawResult;
}

export function newRoom(): DurableObjectStub {
  const id = env.AUCTION_ROOM.idFromName(`room-${crypto.randomUUID()}`);
  return env.AUCTION_ROOM.get(id);
}

export async function call(
  stub: DurableObjectStub,
  path: string,
  body?: unknown,
  options: { adminPin?: string } = {},
): Promise<{ status: number; data: ApiResponse }> {
  const isRead = path === "/state";
  const response = await stub.fetch(`https://room.test${path}`, {
    method: isRead ? "GET" : "POST",
    headers: {
      ...(isRead ? undefined : { "content-type": "application/json" }),
      ...(options.adminPin ? { "X-Admin-Pin": options.adminPin } : {}),
    },
    body: isRead ? undefined : JSON.stringify(body ?? {}),
  });
  return { status: response.status, data: (await response.json()) as ApiResponse };
}

export async function callWithPin(
  stub: DurableObjectStub,
  path: string,
  body: unknown,
  pin: string,
): Promise<{ status: number; data: ApiResponse }> {
  return call(stub, path, body, { adminPin: pin });
}

export async function startRoom(
  stub: DurableObjectStub,
  options: {
    itemName?: string;
    startingPrice?: number;
    minIncrement?: number;
    durationSeconds?: number;
    adminPin?: string;
  } = {},
): Promise<ApiResponse> {
  const pin = options.adminPin ?? "";
  const configured = await call(stub, "/configure", {
    itemName: options.itemName ?? "測試品項",
    startingPrice: options.startingPrice ?? 1_000,
    minIncrement: options.minIncrement ?? 100,
    durationSeconds: options.durationSeconds ?? 60,
  }, { adminPin: pin });
  if (!configured.data.ok) throw new Error(configured.data.message);
  const started = await call(stub, "/start", undefined, { adminPin: pin });
  if (!started.data.ok) throw new Error(started.data.message);
  return started.data;
}