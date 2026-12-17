import {
  api,
  byId,
  clock,
  connectSocket,
  money,
  PHASE_LABEL,
  timestamp,
} from "./common.js";

const toast = byId("toast");
const statusDot = byId("socket-status");
const loginErrorEl = byId("login-error");
const btnLogout = byId("btn-logout");
const changePwdMsg = byId("change-password-msg");

const legacyPin = sessionStorage.getItem("admin-pin");
if (legacyPin && !sessionStorage.getItem("adminPin")) {
  sessionStorage.setItem("adminPin", legacyPin);
}
sessionStorage.removeItem("admin-pin");

function resetAdminForm() {
  ["itemName", "startingPrice", "minIncrement", "durationSeconds", "old-password", "new-password"].forEach((id) => {
    const input = byId(id);
    if (input) input.value = "";
  });
  setChangePwdMsg("");
}

function notify(message, kind = "") {
  toast.textContent = message;
  toast.className = `toast ${kind}`;
}

function setLoginError(message) {
  if (loginErrorEl) loginErrorEl.textContent = message || "";
}

function setChangePwdMsg(message, isError = false) {
  if (!changePwdMsg) return;
  changePwdMsg.textContent = message || "";
  changePwdMsg.style.color = isError ? "#b91c1c" : "#0f766e";
}

function showAdminUI(visible) {
  showScreen("login-screen", !visible);
  showScreen("admin-screen", visible);
  if (btnLogout) btnLogout.style.display = visible ? "" : "none";
}

function showScreen(id, visible) {
  const screen = byId(id);
  if (!screen) return;
  screen.style.display = visible ? "" : "none";
}

function applyState(state) {
  const phase = byId("state-phase");
  phase.textContent = PHASE_LABEL[state.phase] ?? state.phase;
  phase.className = `badge ${state.phase}`;

  byId("state-item").textContent = state.config?.itemName ?? "尚未設定";
  byId("state-price").textContent = money(state.currentPrice);
  byId("state-leader").textContent = state.leader ?? "--";
  byId("state-bidders").textContent = `${new Set(state.bids.map((bid) => bid.nickname)).size} / ${state.bids.length}`;
  byId("state-minimum").textContent = state.phase === "live" && state.config
    ? money(state.currentPrice + state.config.minIncrement)
    : "--";
  byId("state-end").textContent = state.endsAt ? timestamp(state.endsAt) : "--";
  byId("state-extensions").textContent = String(state.extensions ?? 0);
  byId("state-winner").textContent = state.draw?.winner ?? "尚未開獎";
  byId("state-version").textContent = String(state.version ?? 0);
}

async function refresh() {
  try {
    const result = await api("/api/state");
    if (result.ok) applyState(result.state);
  } catch {
    notify("無法連線到伺服器", "error");
  }
}

connectSocket(
  (message) => {
    if (message.state) applyState(message.state);
    if (message.type === "draw") {
      notify(`開獎完成，中獎者：${message.draw.winner}`, "success");
    }
  },
  (status) => {
    statusDot.classList.toggle("online", status === "online");
    statusDot.textContent = status === "online" ? "即時連線" : "重新連線中";
    if (status === "online") refresh();
  },
);

async function tryAutoLogin() {
  const pin = sessionStorage.getItem("adminPin");
  if (!pin) {
    showAdminUI(false);
    return;
  }
  try {
    const res = await api("/api/admin/login", { pin }, { adminPin: pin });
    if (res && res.ok === true) {
      showAdminUI(true);
      await refresh();
      notify("已登入", "success");
    } else {
      sessionStorage.removeItem("adminPin");
      showAdminUI(false);
    }
  } catch {
    sessionStorage.removeItem("adminPin");
    showAdminUI(false);
  }
}

tryAutoLogin();

document.getElementById("btn-login")?.addEventListener("click", async () => {
  const pinInput = byId("admin-pin");
  const pin = pinInput.value.trim();
  setLoginError("");

  if (!pin) {
    setLoginError("請輸入 PIN 碼");
    return;
  }

  try {
    const verifyResponse = await api("/api/admin/login", { pin }, { adminPin: pin });

    if (verifyResponse && verifyResponse.ok) {
      sessionStorage.setItem("adminPin", pin);
      showAdminUI(true);
      await refresh();
      notify("登入成功", "success");
    } else {
      const errMsg = verifyResponse && verifyResponse.error ? verifyResponse.error : "密碼錯誤";
      setLoginError(errMsg);
      sessionStorage.removeItem("adminPin");
    }
  } catch (err) {
    setLoginError(`錯誤: ${err instanceof Error ? err.message : err}`);
  }
});

btnLogout?.addEventListener("click", () => {
  sessionStorage.removeItem("adminPin");
  showAdminUI(false);
  notify("已登出", "");
});

// 統一的 auth 錯誤處理：清除 session 並回到登入畫面
function makeAuthHandler(operationName) {
  return async function(errorResponse) {
    // 若回傳 401，視為未驗證，清除登入狀態
    if (errorResponse.status === 401) {
      sessionStorage.removeItem("adminPin");
      showScreen("login-screen", true);
      showScreen("admin-screen", false);
      notify(`${operationName} 需要管理員驗證，請重新登入`, "error");
    }
  };
}

// 開始競拍
byId("btn-start")?.addEventListener("click", async () => {
  const itemName = byId("itemName").value.trim();
  const startingPrice = Number(byId("startingPrice").value);
  const minIncrement = Number(byId("minIncrement").value);
  const durationSeconds = Number(byId("durationSeconds").value);

  if (!itemName || !Number.isFinite(startingPrice) ||
      !Number.isFinite(minIncrement) || !Number.isFinite(durationSeconds)) {
    notify("請完整填寫品項設定", "error");
    return;
  }

  try {
    byId("btn-start").disabled = true;
    const pin = sessionStorage.getItem("adminPin") || "";
    const configured = await api("/api/configure", {
      itemName,
      startingPrice,
      minIncrement,
      durationSeconds,
    }, { adminPin: pin });
    if (!configured || configured.ok !== true) {
      console.error("configure failed", configured);
      const msg = configured?.message ?? configured?.error ?? "未知錯誤";
      notify(`設定失敗：${msg}`, "error");
      if (configured?.status === 401) {
        makeAuthHandler("設定品項")();
      }
      return;
    }
    notify(`已設定「${configured.message ?? itemName}」`, "success");

    const started = await api("/api/start", {}, { adminPin: pin });
    if (!started || started.ok !== true) {
      console.error("start failed", started);
      const msg = started?.message ?? started?.error ?? "未知錯誤";
      notify(`開始競拍失敗：${msg}`, "error");
      if (started?.status === 401) {
        makeAuthHandler("開始競拍")();
      }
      return;
    }
    notify(`競拍開始，倒數 ${clock((started.state?.config?.durationSeconds ?? 0) * 1000)}`, "success");
    if (started.state) applyState(started.state);
  } catch (err) {
    console.error(err);
    notify(`錯誤：${err instanceof Error ? err.message : String(err)}`, "error");
  } finally {
    byId("btn-start").disabled = false;
  }
});

// 提早結束並結標
byId("btn-draw")?.addEventListener("click", async () => {
  const pin = sessionStorage.getItem("adminPin") || "";
  let responseStatus = "";
  try {
    const response = await fetch("/api/close", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Admin-Pin": pin,
      },
      body: JSON.stringify({}),
    });
    responseStatus = String(response.status);
    let rawText = "";
    let result = {};
    try {
      rawText = await response.text();
      result = rawText ? JSON.parse(rawText) : {};
    } catch {
      result = { error: rawText || `伺服器回應異常 (${response.status})` };
    }

    if (!response.ok || result.ok !== true) {
      const msg = result.error || result.message || rawText || "未知錯誤";
      console.error("close failed", response.status, result);
      notify(`結標失敗：HTTP ${response.status} ${msg}`, "error");
      if (response.status === 401) makeAuthHandler("結標")();
      return;
    }

    if (result.state) applyState(result.state);
    await refresh();
    notify(result.message || "已結標", "success");
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    notify(`結標失敗：HTTP ${responseStatus || "無回應"} ${msg}`, "error");
  }
});

// 重置
byId("btn-reset")?.addEventListener("click", async () => {
  const pin = sessionStorage.getItem("adminPin") || "";
  let responseStatus = "";
  try {
    const response = await fetch("/api/reset", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Admin-Pin": pin,
      },
      body: JSON.stringify({}),
    });
    responseStatus = String(response.status);
    let rawText = "";
    let result = {};
    try {
      rawText = await response.text();
      result = rawText ? JSON.parse(rawText) : {};
    } catch {
      result = { error: rawText || `伺服器回應異常 (${response.status})` };
    }

    if (!response.ok || result.ok !== true) {
      const msg = result.error || result.message || rawText || "未知錯誤";
      console.error("reset failed", response.status, result);
      notify(`重置失敗：HTTP ${response.status} ${msg}`, "error");
      if (response.status === 401) {
        makeAuthHandler("重置")();
      }
      return;
    }

    if (result.state) applyState(result.state);
    await refresh();
    resetAdminForm();
    notify("已重置", "success");
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    notify(`重置失敗：HTTP ${responseStatus || "無回應"} ${msg}`, "error");
  }
});

byId("btn-change-password")?.addEventListener("click", async () => {
  const oldPin = (byId("old-password")?.value || "").trim();
  const newPin = (byId("new-password")?.value || "").trim();
  setChangePwdMsg("");
  if (!oldPin || !newPin) {
    setChangePwdMsg("請輸入目前密碼與新密碼", true);
    return;
  }
  try {
    const pin = sessionStorage.getItem("adminPin") || oldPin;
    const res = await api("/api/admin/change-password", { pin: oldPin, newPin }, { adminPin: pin });
    if (res && res.ok === true) {
      sessionStorage.setItem("adminPin", newPin);
      setChangePwdMsg("密碼已更新", false);
      notify("密碼已更新", "success");
      const op = byId("old-password"); if (op) op.value = "";
      const np = byId("new-password"); if (np) np.value = "";
    } else {
      setChangePwdMsg(res?.error || res?.message || "更新失敗", true);
      if (res?.status === 401) {
        sessionStorage.removeItem("adminPin");
        showAdminUI(false);
      }
    }
  } catch (err) {
    setChangePwdMsg(`錯誤: ${err instanceof Error ? err.message : err}`, true);
  }
});