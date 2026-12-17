import {
  api,
  byId,
  clock,
  connectSocket,
  money,
  PHASE_LABEL,
  renderFeed,
} from "./common.js";

let state = null;
let autoShownWinnerKey = "";
const urlParams = new URLSearchParams(location.search);
const isKiosk = urlParams.get("kiosk") === "1";

const statusDot = byId("socket-status");
const timerElement = byId("timer");
const progressBar = byId("progress-bar");
const qrCodeBox = byId("qr-code");
const fullscreenBtn = byId("fullscreen-btn");

let isFullscreen = false;
let lastRenderState = null;

function safeSetText(id, text) {
  const el = byId(id);
  if (el) el.textContent = text;
}

function setKioskMode(enabled) {
  const topbar = document.querySelector(".topbar");
  const qrCard = byId("qr-card");
  const priceDisplay = byId("price");
  const leaderLine = byId("leader-line");
  if (enabled) {
    if (topbar) topbar.style.display = "none";
    if (qrCard) {
      qrCard.style.flexBasis = "300px";
      qrCard.style.width = "300px";
    }
    if (priceDisplay) priceDisplay.style.fontSize = "clamp(80px, 18vw, 200px)";
    if (leaderLine) leaderLine.style.fontSize = "clamp(24px, 4vw, 48px)";
    if (timerElement) timerElement.style.fontSize = "clamp(40px, 10vw, 100px)";
    if (progressBar) {
      progressBar.style.height = "24px";
      progressBar.style.marginTop = "16px";
    }
    const sh = byId("stage-hint");
    if (sh) sh.style.display = "none";
    if (qrCodeBox) {
      qrCodeBox.style.width = "200px";
      qrCodeBox.style.height = "200px";
      qrCodeBox.style.padding = "0";
      qrCodeBox.style.margin = "24px auto 16px";
      qrCodeBox.style.overflow = "hidden";
      qrCodeBox.style.display = "flex";
      qrCodeBox.style.alignItems = "center";
      qrCodeBox.style.justifyContent = "center";
    }
    const iname = byId("item-name");
    if (iname) iname.style.display = "none";
    const pb = byId("phase-badge");
    if (pb) pb.style.display = "none";
  } else {
    if (topbar) topbar.style.display = "";
    if (qrCard) {
      qrCard.style.flexBasis = "";
      qrCard.style.width = "";
    }
    if (priceDisplay) priceDisplay.style.fontSize = "";
    if (leaderLine) leaderLine.style.fontSize = "";
    if (timerElement) timerElement.style.fontSize = "";
    if (progressBar) {
      progressBar.style.height = "";
      progressBar.style.marginTop = "";
    }
    const sh = byId("stage-hint");
    if (sh) sh.style.display = "";
    if (qrCodeBox) {
      qrCodeBox.style.width = "200px";
      qrCodeBox.style.height = "200px";
      qrCodeBox.style.padding = "0";
      qrCodeBox.style.margin = "24px auto 16px";
      qrCodeBox.style.overflow = "hidden";
      qrCodeBox.style.display = "flex";
      qrCodeBox.style.alignItems = "center";
      qrCodeBox.style.justifyContent = "center";
    }
    const iname = byId("item-name");
    if (iname) iname.style.display = "";
    const pb = byId("phase-badge");
    if (pb) pb.style.display = "";
  }
}

if (isKiosk) setKioskMode(true);

function render(nextState) {
  if (!nextState || typeof nextState !== "object") return;
  state = nextState;
  lastRenderState = nextState;

  const itemNameEl = byId("item-name");
  if (itemNameEl) itemNameEl.textContent = state.config?.itemName ?? "等待品項設定";
  const priceEl = byId("price");
  if (priceEl) priceEl.textContent = money(state.currentPrice);
  safeSetText("leader", state.leader ?? "--");
  safeSetText("bid-count", `(${(state.bids || []).length})`);
  const participants = new Set((state.bids || []).map((bid) => bid.nickname));
  safeSetText("participants", String(participants.size));
  safeSetText("extensions", String(state.extensions ?? 0));
  safeSetText("winner", state.draw?.winner ?? "尚未結標");
  safeSetText("winner-amount", state.draw ? money(state.draw.amount) : "--");

  const badge = byId("phase-badge");
  if (badge) {
    badge.textContent = PHASE_LABEL[state.phase] ?? state.phase;
    badge.className = `badge ${state.phase || "idle"}`;
  }

  const hintEl = byId("stage-hint");
  if (hintEl) {
    if (state.phase === "live") {
      hintEl.textContent = "倒數最後 5 秒如有新出價，將自動延長 5 秒。";
    } else if (state.phase === "ended") {
      hintEl.textContent = "競拍已結標，得標結果如下。";
    } else {
      hintEl.textContent = "等待管理後台開始競拍";
    }
  }

  const feedEl = byId("bid-feed");
  if (feedEl) renderFeed(feedEl, state.bids || [], 14);

  renderQr();
  maybePlayWinner(state);
}

function tick() {
  if (state && state.phase === "live" && state.endsAt) {
    const remaining = Number(state.endsAt) - Date.now();
    if (timerElement) {
      timerElement.textContent = clock(remaining);
      timerElement.classList.toggle("urgent", remaining <= 5000);
    }
    const start = state.startedAt ? Number(state.startedAt) : Date.now();
    const total = Math.max(1, Number(state.endsAt) - start);
    if (progressBar) {
      progressBar.style.width = `${Math.max(0, Math.min(100, (remaining / total) * 100))}%`;
    }
  } else {
    if (timerElement) {
      timerElement.textContent = "00:00";
      timerElement.classList.remove("urgent");
    }
    if (progressBar) {
      progressBar.style.width = state && state.phase === "idle" ? "100%" : "0%";
    }
  }
  requestAnimationFrame(tick);
}

function celebrate() {
  const card = byId("winner-card");
  if (!card) return;
  card.querySelectorAll(".confetti, .sparkle").forEach((node) => node.remove());
  card.classList.remove("celebrate");
  void card.offsetWidth;
  card.classList.add("celebrate");
  const colors = ["#ffd166", "#ff5d8f", "#3ddc97", "#5b8cff"];
  for (let index = 0; index < 32; index += 1) {
    const piece = document.createElement("span");
    piece.className = "confetti";
    piece.style.left = `${Math.random() * 100}%`;
    piece.style.background = colors[index % colors.length];
    piece.style.animationDelay = `${Math.random() * 0.45}s`;
    card.append(piece);
  }
  for (let index = 0; index < 18; index += 1) {
    const angle = (Math.PI * 2 * index) / 18;
    const distance = 140 + Math.random() * 160;
    const sparkle = document.createElement("span");
    sparkle.className = "sparkle";
    sparkle.style.background = colors[index % colors.length];
    sparkle.style.setProperty("--dx", `${Math.cos(angle) * distance}px`);
    sparkle.style.setProperty("--dy", `${Math.sin(angle) * distance}px`);
    sparkle.style.animationDelay = `${Math.random() * 0.3}s`;
    card.append(sparkle);
  }
}

function playWinner(draw) {
  const overlay = byId("winner-overlay");
  const name = byId("rolling-name");
  const amount = byId("winner-amount");
  if (!overlay || !name || !draw) return;
  name.classList.remove("rolling");
  name.textContent = draw.winner || "本輪無人出價";
  if (amount) amount.textContent = money(draw.amount ?? 0);
  overlay.classList.add("show");
  celebrate();
}

function maybePlayWinner(nextState) {
  if (!nextState || nextState.phase !== "ended" || !nextState.draw) return;
  const key = `${nextState.roundId || "no-round"}:${nextState.version || ""}:${nextState.draw.at || ""}`;
  if (key === autoShownWinnerKey) return;
  autoShownWinnerKey = key;
  playWinner(nextState.draw);
}

function renderQr() {
  const base = window.location.origin;
  let url = `${base}/bid`;
  if (state && state.roundId) url += `?round=${encodeURIComponent(state.roundId)}`;
  const bidLink = byId("bid-link");
  if (bidLink) {
    bidLink.href = url;
    bidLink.textContent = url;
  }
  const box = byId("qr-code");
  if (!box) return;
  box.style.width = "200px";
  box.style.height = "200px";
  box.style.display = "flex";
  box.style.alignItems = "center";
  box.style.justifyContent = "center";
  box.style.overflow = "hidden";
  box.style.background = "#fff";
  try {
    if (typeof window.qrcode === "function") {
      const qr = window.qrcode(0, "M");
      qr.addData(url);
      qr.make();
      box.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 0 });
      const svg = box.querySelector("svg");
      if (svg) {
        svg.setAttribute("width", "200");
        svg.setAttribute("height", "200");
        svg.style.width = "200px";
        svg.style.height = "200px";
        svg.style.display = "block";
      }
    } else {
      box.textContent = url;
    }
  } catch {
    box.textContent = url;
  }
}

function toggleFullscreen() {
  const topbar = document.querySelector(".topbar");
  if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen().catch(() => {});
    isFullscreen = true;
    if (fullscreenBtn) fullscreenBtn.textContent = "⊞";
    if (topbar) topbar.style.display = "none";
    const iname = byId("item-name");
    if (iname) iname.style.display = "none";
    const pb = byId("phase-badge");
    if (pb) pb.style.display = "none";
    if (qrCodeBox) {
      qrCodeBox.style.width = "200px";
      qrCodeBox.style.height = "200px";
    }
  } else {
    document.exitFullscreen().catch(() => {});
    isFullscreen = false;
    if (fullscreenBtn) fullscreenBtn.textContent = "🗖";
    if (topbar) topbar.style.display = "";
    const iname = byId("item-name");
    if (iname) iname.style.display = "";
    const pb = byId("phase-badge");
    if (pb) pb.style.display = "";
    setKioskMode(false);
  }
}

if (fullscreenBtn) {
  fullscreenBtn.addEventListener("click", toggleFullscreen);
}

document.addEventListener("fullscreenchange", () => {
  if (!document.fullscreenElement) {
    isFullscreen = false;
    if (fullscreenBtn) fullscreenBtn.textContent = "🗖";
    const topbar = document.querySelector(".topbar");
    if (topbar) topbar.style.display = "";
    const iname = byId("item-name");
    if (iname) iname.style.display = "";
    const pb = byId("phase-badge");
    if (pb) pb.style.display = "";
    setKioskMode(false);
  }
});

const closeOverlay = byId("close-overlay");
if (closeOverlay) {
  closeOverlay.addEventListener("click", () => {
    const ov = byId("winner-overlay");
    if (ov) ov.classList.remove("show");
    const card = byId("winner-card");
    if (card) card.classList.remove("celebrate");
  });
}

async function refresh() {
  try {
    const result = await api("/api/state");
    if (result && result.ok && result.state) {
      render(result.state);
    }
  } catch {
    // keep last known state
  }
}

connectSocket(
  (message) => {
    if (message && message.state) render(message.state);
  },
  (status) => {
    if (statusDot) {
      statusDot.classList.toggle("online", status === "online");
      statusDot.textContent = status === "online" ? "即時連線" : "重新連線中";
    }
    if (status === "online") refresh();
  },
);

renderQr();
tick();
refresh();
setInterval(refresh, 1000);
