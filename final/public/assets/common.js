const moneyFormatter = new Intl.NumberFormat("zh-TW", { maximumFractionDigits: 0 });
const API_BASE = (typeof window !== "undefined" && window.AUCTION_API_BASE) || "";

export const byId = (id) => document.getElementById(id);

export function money(value) {
  return moneyFormatter.format(Number(value) || 0);
}

export function clock(ms) {
  const total = Math.max(0, Math.ceil((Number(ms) || 0) / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export function timestamp(value) {
  if (!value) return "--:--:--";
  return new Date(value).toLocaleTimeString("zh-TW", { hour12: false });
}

export const PHASE_LABEL = {
  idle: "待開始",
  live: "競拍中",
  ended: "已結束",
};

export async function api(path, payload, options = {}) {
  const init =
    payload === undefined
      ? { method: "GET" }
      : {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(payload),
        };
  // 添加管理員 PIN 欄位 (如果有提供)
  if (options.adminPin) {
    init.headers["X-Admin-Pin"] = options.adminPin;
  }
  const response = await fetch(`${API_BASE}${path}`, init);
  try {
    const data = await response.json();
    if (data && typeof data === "object" && !Array.isArray(data)) {
      return { ...data, status: response.status };
    }
    return data;
  } catch {
    return { ok: false, status: response.status, message: `伺服器回應異常 (${response.status})` };
  }
}

export function connectSocket(onMessage, onStatus) {
  let socket = null;
  let retryTimer = null;
  let closed = false;
  let apiOk = false;
  let pollTimer = null;

  function emitStatus() {
    const wsOpen = socket && socket.readyState === WebSocket.OPEN;
    const online = wsOpen || apiOk;
    onStatus?.(online ? "online" : "offline");
  }

  function open() {
    if (closed) return;
    const origin = API_BASE ? new URL(API_BASE) : location;
    const protocol = origin.protocol === "https:" ? "wss:" : "ws:";
    try {
      socket = new WebSocket(`${protocol}//${origin.host}/ws`);
    } catch {
      emitStatus();
      if (!closed) {
        clearTimeout(retryTimer);
        retryTimer = setTimeout(open, 2000);
      }
      return;
    }

    socket.addEventListener("open", () => emitStatus());
    socket.addEventListener("message", (event) => {
      try {
        onMessage(JSON.parse(event.data));
      } catch {
        /* ignore malformed messages */
      }
    });
    socket.addEventListener("close", () => {
      emitStatus();
      socket = null;
      if (!closed) {
        clearTimeout(retryTimer);
        retryTimer = setTimeout(open, 2000);
      }
    });
    socket.addEventListener("error", () => {
      try { socket?.close(); } catch { /* ignore */ }
    });
  }

  async function pollApi() {
    if (closed) return;
    try {
      const r = await api("/api/state");
      apiOk = !!(r && r.ok);
    } catch {
      apiOk = false;
    }
    emitStatus();
  }

  open();
  pollApi();
  pollTimer = setInterval(pollApi, 1000);

  return {
    send(payload) {
      if (!socket || socket.readyState !== WebSocket.OPEN) {
        throw new Error("即時連線尚未就緒，請稍後再試");
      }
      socket.send(JSON.stringify(payload));
    },
    close() {
      closed = true;
      clearTimeout(retryTimer);
      if (pollTimer) clearInterval(pollTimer);
      try { socket?.close(); } catch { /* ignore */ }
    },
  };
}

export function renderFeed(element, bids, limit = 12) {
  element.replaceChildren();
  const visible = (bids ?? []).slice(-limit).reverse();
  if (visible.length === 0) {
    const empty = document.createElement("div");
    empty.className = "feed-empty";
    empty.textContent = "尚無出價紀錄";
    element.append(empty);
    return;
  }

  visible.forEach((bid, index) => {
    const row = document.createElement("div");
    row.className = index === 0 ? "feed-item top" : "feed-item";

    const left = document.createElement("span");
    const time = document.createElement("span");
    time.className = "hint";
    time.textContent = ` ${timestamp(bid.at)}`;
    left.append(document.createTextNode(bid.nickname), time);

    const amount = document.createElement("span");
    amount.className = "amount";
    amount.textContent = money(bid.amount);

    row.append(left, amount);
    element.append(row);
  });
}
