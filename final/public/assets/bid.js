import {
  api,
  byId,
  clock,
  connectSocket,
  money,
  PHASE_LABEL,
  renderFeed,
  timestamp,
} from "./common.js";

const CLIENT_ID_KEY = "auction_client_id";
const urlRoundId = new URLSearchParams(window.location.search).get("round")?.trim() || "";

let state = null;
let roundId = "";
let lockedNickname = "";

const statusDot = byId("socket-status");
const nicknameInput = byId("nickname");
const saveButton = byId("save-nickname");
const lockedLabel = byId("nickname-locked");

function getClientId() {
  let id = localStorage.getItem(CLIENT_ID_KEY)?.trim() || "";
  if (!id) {
    id =
      typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    localStorage.setItem(CLIENT_ID_KEY, id);
  }
  return id;
}

const clientId = getClientId();

function nicknameKey(id) {
  return `auction_nick_${id || "__current__"}`;
}

function currentRoundId() {
  return roundId || (state?.roundId ? String(state.roundId) : "");
}

function currentNickname() {
  return lockedNickname || nicknameInput.value.trim();
}

function setFeedback(message, kind = "") {
  const feedback = byId("feedback");
  feedback.textContent = message;
  feedback.className = `feedback ${kind}`;
}

function updateLockUi() {
  if (lockedNickname) {
    nicknameInput.value = lockedNickname;
    nicknameInput.disabled = true;
    nicknameInput.readOnly = true;
    saveButton.disabled = true;
    saveButton.hidden = true;
    lockedLabel.textContent = `本輪已鎖定暱稱：${lockedNickname}`;
    lockedLabel.hidden = false;
  } else {
    nicknameInput.disabled = false;
    nicknameInput.readOnly = false;
    saveButton.disabled = false;
    saveButton.hidden = false;
    lockedLabel.textContent = "";
    lockedLabel.hidden = true;
  }
}

function lockNickname(value) {
  lockedNickname = value;
  updateLockUi();
}

function unlockNickname() {
  lockedNickname = "";
  nicknameInput.value = "";
  updateLockUi();
}

function applyRound(nextRoundId) {
  const normalized = String(nextRoundId || "").trim();
  if (normalized === roundId) {
    const saved = localStorage.getItem(nicknameKey(roundId))?.trim() || "";
    if (saved) lockNickname(saved);
    return;
  }
  roundId = normalized;
  const saved = localStorage.getItem(nicknameKey(roundId))?.trim() || "";
  if (saved) lockNickname(saved);
  else unlockNickname();
}

function saveNickname() {
  if (lockedNickname) return lockedNickname;
  const value = nicknameInput.value.trim();
  if (!value) return "";
  localStorage.setItem(nicknameKey(roundId), value);
  lockNickname(value);
  return value;
}

const socket = connectSocket(onMessage, onStatus);

function render(nextState) {
  state = nextState;
  if (!urlRoundId && state?.roundId) applyRound(String(state.roundId));
  else applyRound(urlRoundId);

  byId("item-name").textContent = state.config?.itemName ?? "等待品項設定";
  byId("price").textContent = money(state.currentPrice);
  byId("minimum").textContent =
    state.phase === "live" && state.config
      ? money(state.currentPrice + state.config.minIncrement)
      : "--";

  const badge = byId("phase-badge");
  badge.textContent = PHASE_LABEL[state.phase] ?? state.phase;
  badge.className = `badge ${state.phase}`;
  renderFeed(byId("bid-feed"), state.bids, 8);
}

function tick() {
  if (state?.phase === "live" && state.endsAt) {
    const remaining = state.endsAt - Date.now();
    byId("timer").textContent = `剩餘 ${clock(remaining)}`;
    byId("timer").classList.toggle("urgent", remaining <= 5_000);
  } else {
    byId("timer").textContent = "剩餘 00:00";
    byId("timer").classList.remove("urgent");
  }
}

function onStatus(status) {
  statusDot.classList.toggle("online", status === "online");
  statusDot.textContent = status === "online" ? "即時連線" : "重新連線中";
  if (status === "online") refresh();
}

function onMessage(message) {
  if (message.state) render(message.state);

  if (message.type === "bid") {
    const me = currentNickname();
    if (me && message.bid.nickname === me) {
      setFeedback(`你領先了！${money(message.bid.amount)} 元（${timestamp(message.bid.at)}）`, "ok");
    } else {
      setFeedback(`已被 ${message.bid.nickname} 超越，快加價！`, "warn");
    }
  }

  if (message.type === "end") setFeedback("競拍已結束", "warn");
}

async function placeBid(amount) {
  if (!lockedNickname) {
    setFeedback(
      nicknameInput.value.trim()
        ? "請先按下「儲存」鎖定本輪暱稱"
        : "請先輸入並鎖定本輪暱稱",
      "warn",
    );
    nicknameInput.focus();
    return;
  }
  if (!Number.isFinite(amount) || amount <= 0) {
    setFeedback("請輸入有效的出價金額", "warn");
    return;
  }

  setFeedback("送出出價中…");
  try {
    const result = await api("/api/bid", {
      nickname: lockedNickname,
      bidder: lockedNickname,
      name: lockedNickname,
      amount,
      price: amount,
      clientId,
      roundId: currentRoundId(),
    });

    if (!result) {
      setFeedback("出價失敗：無回應", "warn");
      return;
    }
    if (result.ok) {
      setFeedback(result.message || `出價成功，目前領先！${money(amount)} 元`, "ok");
    } else {
      const code = result.status != null ? `HTTP ${result.status} ` : "";
      const msg = result.message || result.error || "出價失敗";
      setFeedback(`出價失敗：${code}${msg}`, "warn");
    }
    if (result.state) render(result.state);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    setFeedback(`出價失敗：${msg}`, "warn");
  }
}

function quickBid(steps) {
  if (!state?.config) {
    setFeedback("競拍尚未設定", "warn");
    return;
  }
  placeBid(state.currentPrice + state.config.minIncrement * steps);
}

saveButton.addEventListener("click", () => {
  const saved = saveNickname();
  if (saved) setFeedback(`本輪暱稱已鎖定：${saved}`);
  else setFeedback("請先輸入暱稱", "warn");
});
byId("bid-min").addEventListener("click", () => quickBid(1));
byId("bid-double").addEventListener("click", () => quickBid(2));
byId("bid-five").addEventListener("click", () => quickBid(5));
byId("bid-ten").addEventListener("click", () => quickBid(10));
byId("bid-custom").addEventListener("click", () => {
  placeBid(Number(byId("custom-amount").value));
});

async function refresh() {
  try {
    const result = await api("/api/state");
    if (result.ok) render(result.state);
  } catch {
    /* keep last known state */
  }
}

applyRound(urlRoundId);
setInterval(tick, 200);
setInterval(refresh, 6_000);
tick();
refresh();
