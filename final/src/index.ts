import { AuctionRoom } from "./auction";

export { AuctionRoom };

type Env = Cloudflare.Env;

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "content-type, X-Admin-Pin",
};

const PAGE_ROUTES: Record<string, string> = {
  "/": "/index.html",
  "/admin": "/admin/index.html",
  "/stage": "/stage/index.html",
  "/bid": "/bid/index.html",
};

function withCors(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [k, v] of Object.entries(CORS_HEADERS)) headers.set(k, v);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

async function getStoredAdminPinFromStub(stub: any, env: Env): Promise<string> {
  try {
    const result = await stub.fetch(new Request("https://room.test/api/admin/get-pin", {
      method: "GET",
    }));
    const data: any = await result.json();
    if (data && data.adminPin) return String(data.adminPin).trim();
  } catch { /* ignored */ }
  return String((env as any).ADMIN_PIN || "1234").trim();
}

function checkAdminAuth(request: Request, storedPin: string): { ok: boolean; error?: string } {
  const pinHeader = request.headers.get("X-Admin-Pin") || "";
  const trimmedHeader = pinHeader.trim();
  const trimmedStored = storedPin.trim();
  if (trimmedHeader === trimmedStored) {
    return { ok: true };
  }
  return { ok: false, error: "密碼錯誤" };
}

// === /api/admin/login：驗證 PIN（優先 Header，fallback JSON body）===
async function handleAdminLogin(request: Request, stub: any, env: Env): Promise<Response> {
  let pin = request.headers.get("X-Admin-Pin") || "";
  pin = pin.trim();

  if (!pin) {
    try {
      const body = await request.text();
      if (body && body.trim()) {
        try {
          const payload: any = JSON.parse(body);
          pin = (payload?.pin || "").trim();
        } catch {
          // ignore json error
        }
      }
    } catch {
      // ignore read error
    }
  }

  if (!pin) {
    return new Response(JSON.stringify({ error: "密碼錯誤" }), {
      status: 401,
      headers: { "Content-Type": "application/json; charset=utf-8" },
    });
  }

  const storedPin = await getStoredAdminPinFromStub(stub, env);
  if (pin === storedPin) {
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { "Content-Type": "application/json; charset=utf-8" },
    });
  }
  return new Response(JSON.stringify({ error: "密碼錯誤" }), {
    status: 401,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

async function handleAdminChangePassword(request: Request, stub: any, env: Env): Promise<Response> {
  const body = await request.text();
  let payload: any;
  try {
    payload = JSON.parse(body || "{}");
  } catch {
    return new Response(JSON.stringify({ error: "invalid json" }), {
      status: 400,
      headers: { "Content-Type": "application/json; charset=utf-8" },
    });
  }
  const storedPin = await getStoredAdminPinFromStub(stub, env);
  const headerPin = (request.headers.get("X-Admin-Pin") || "").trim();
  const bodyOldPin = (payload?.pin || "").trim();
  const oldPin = headerPin || bodyOldPin;
  if (oldPin !== storedPin) {
    return new Response(JSON.stringify({ error: "原密碼錯誤" }), {
      status: 401,
      headers: { "Content-Type": "application/json; charset=utf-8" },
    });
  }
  const newPin = (payload?.newPin || "").trim();
  if (!newPin) {
    return new Response(JSON.stringify({ error: "新密碼不可為空" }), {
      status: 400,
      headers: { "Content-Type": "application/json; charset=utf-8" },
    });
  }
  try {
    await stub.fetch(new Request("https://room.test/api/admin/put-pin", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ newPin }),
    }));
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { "Content-Type": "application/json; charset=utf-8" },
    });
  } catch {
    return new Response(JSON.stringify({ error: "寫入失敗" }), {
      status: 500,
      headers: { "Content-Type": "application/json; charset=utf-8" },
    });
  }
}

// === 所有管理操作 API 的統一驗證入口 ===
function isPublicAuctionRoute(request: Request, path: string): boolean {
  if (path === "/api/state" && request.method === "GET") return true;
  if (path === "/api/bid" && request.method === "POST") return true;
  if (path === "/ws") return true;
  return false;
}

async function verifyAdminPinFromRequest(request: Request, stub: any, env: Env): Promise<{ ok: boolean; error?: string }> {
  if (isPublicAuctionRoute(request, new URL(request.url).pathname)) {
    return { ok: true };
  }
  const storedPin = await getStoredAdminPinFromStub(stub, env);
  return checkAdminAuth(request, storedPin);
}

async function applyAdminAuth(request: Request, stub: any, env: Env): Promise<Response | null> {
  const authResult = await verifyAdminPinFromRequest(request, stub, env);
  if (!authResult.ok) {
    return new Response(JSON.stringify({ error: authResult.error || "未授權" }), {
      status: 401,
      headers: { "Content-Type": "application/json; charset=utf-8" },
    });
  }
  return null;
}

// === 從 env.AUCTION_ROOM 獲取 stub 的輔助函式 ===
function getStubFromEnv(env: Env): any {
  const id = env.AUCTION_ROOM.idFromName("main-room");
  return env.AUCTION_ROOM.get(id);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === "/api/admin/login") {
      return handleAdminLogin(request, getStubFromEnv(env), env);
    }
    if (path === "/api/admin/change-password") {
      return handleAdminChangePassword(request, getStubFromEnv(env), env);
    }

    // === 權限驗證：檢查所有 /api/ 端點 (除了 /api/state) ===
    if (path === "/ws" || path.startsWith("/api/")) {
      if (request.method === "OPTIONS") {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
      }

      // 檢查 admin PIN 權限
      const authResult = await applyAdminAuth(request, getStubFromEnv(env), env);
      if (authResult) return authResult;

      const id = env.AUCTION_ROOM.idFromName("main-room");
      const stub = env.AUCTION_ROOM.get(id);
      const target = new URL(request.url);
      target.pathname = path === "/ws" ? "/ws" : path.slice("/api".length);

      const init: RequestInit = {
        method: request.method,
        headers: request.headers,
      };
      if (!["GET", "HEAD"].includes(request.method)) {
        init.body = await request.text();
      }
      const response = await stub.fetch(new Request(target.toString(), init));

      if (path === "/ws") return response;
      return withCors(response);
    }

    if (!env.ASSETS) {
      return new Response("Static assets are not configured", { status: 503 });
    }
    const assetPath = PAGE_ROUTES[path] ?? path;
    const assetUrl = new URL(assetPath, request.url);
    return env.ASSETS.fetch(
      new Request(assetUrl.toString(), { method: "GET", headers: request.headers }),
    );
  },
};