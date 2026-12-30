import * as THREE from "three";
import { MindARThree } from "mindar-image-three";

const params = new URLSearchParams(window.location.search);
const tankId = params.get("ho") || "1";
const isDebug = params.get("debug") === "1";

const el = (id) => document.getElementById(id);
const arContainer = el("arContainer");
const freezeCanvas = el("freezeCanvas");
const fallback2D = el("fallback2D");
const fallbackImg = el("fallbackImg");
const svgLayer = el("svgLayer");
const focusRing = el("focusRing");
const dotsLayer = el("dotsLayer");
const hudTop = el("hudTop");
const progressBadge = el("progressBadge");
const scanHint = el("scanHint");
const plantToast = el("plantToast");
const congratsModal = el("congratsModal");
const congratsDesc = el("congratsDesc");
const congratsTimerBar = el("congratsTimerBar");
const startScreen = el("startScreen");
const startBtn = el("startBtn");
const open2DStartBtn = el("open2DStartBtn");
const freezeBtn = el("freezeBtn");
const mode2DBtn = el("mode2DBtn");
const statusText = el("statusText");
const plantCard = el("plantCard");
const inAppWarning = el("inAppWarning");

// Chỉ dùng khi nhiều loài dùng chung 1 ảnh target rộng
const FOCUS_RADIUS_RATIO = 0.32;
const FOCUS_SWITCH_HYSTERESIS = 0.04;

// Thời gian hiển thị bảng chúc mừng giữa màn hình (3,8 giây)
const CONGRATS_DURATION_MS = 3800;

// Khóa cache theo phiên tải trang
const SESSION_CACHE_KEY = Date.now();

let tankData = null;
let items = [];
let selectedId = null;
let focusedId = null;
let lastToastPlantId = null;
let lastAlreadyToastTarget = null;
let mindarThree = null;
let isFrozen = false;
let is2DMode = false;
let arStarted = false;
let syncDebugUI = null;
let updateDebugPanelMode = null;
let lastFrameTime = performance.now();
let lastArFrameTime = performance.now();
let lastDotTapTime = 0;
let toastTimer = null;
let congratsTimer = null;
let congratsHideTimer = null;

let arScene = null;
let arCamera = null;
let arRenderer = null;
let frozenViewProjMatrix = null;
let frozenCRect = null;

const anchorsByIndex = new Map();
const discoveredIds = new Set();
const hiddenViewedIds = new Set();
let allDiscoveredNotified = false;

const tmpVec = new THREE.Vector3();
const SVG_NS = "http://www.w3.org/2000/svg";

function gentleVibrate(ms = 10) {
  try {
    if (!isDebug && navigator.vibrate) navigator.vibrate(ms);
  } catch {
    // Bỏ qua trên thiết bị không hỗ trợ
  }
}

function showToast(text, durationMs = 2400) {
  if (isDebug) return;
  clearTimeout(toastTimer);
  plantToast.textContent = text;
  plantToast.classList.add("is-visible");
  if (durationMs > 0) {
    toastTimer = setTimeout(() => {
      plantToast.classList.remove("is-visible");
    }, durationMs);
  }
}

function hideToast() {
  clearTimeout(toastTimer);
  plantToast.classList.remove("is-visible");
}

function showCongratsModal() {
  if (isDebug || !tankData) return;
  hideToast();
  scanHint.hidden = true;
  clearTimeout(congratsTimer);
  clearTimeout(congratsHideTimer);

  congratsDesc.textContent = `Bạn đã khám phá hết toàn bộ ${items.length} loài trong hồ ${tankData.title}.`;
  congratsModal.hidden = false;
  congratsTimerBar.classList.remove("is-running");
  void congratsModal.offsetWidth;
  congratsModal.classList.add("is-open");
  congratsTimerBar.classList.add("is-running");
  gentleVibrate(22);

  congratsTimer = setTimeout(() => {
    hideCongratsModal();
  }, CONGRATS_DURATION_MS);
}

function hideCongratsModal() {
  clearTimeout(congratsTimer);
  clearTimeout(congratsHideTimer);
  if (congratsModal.hidden) return;
  congratsModal.classList.remove("is-open");
  congratsTimerBar.classList.remove("is-running");
  congratsHideTimer = setTimeout(() => {
    congratsModal.hidden = true;
  }, 300);
}

congratsModal.addEventListener("click", hideCongratsModal);

function updateProgressBadge() {
  if (isDebug || items.length === 0) {
    progressBadge.hidden = true;
    return;
  }
  progressBadge.hidden = false;
  if (allDiscoveredNotified) {
    progressBadge.textContent = `${discoveredIds.size}/${items.length} · Xem lại`;
    progressBadge.classList.add("is-done");
  } else {
    progressBadge.textContent = `${discoveredIds.size}/${items.length} loài`;
    progressBadge.classList.remove("is-done");
  }
}

function resetDiscovery() {
  discoveredIds.clear();
  hiddenViewedIds.clear();
  allDiscoveredNotified = false;
  focusedId = null;
  lastToastPlantId = null;
  lastAlreadyToastTarget = null;
  hideCongratsModal();
  selectPlant(null);
  items.forEach((it) => {
    it.dotBtn.classList.remove("is-completed", "is-viewed");
  });
  updateProgressBadge();
  showToast("Đã làm mới · Bạn có thể khám phá lại từ đầu", 2200);
}

progressBadge.addEventListener("click", (e) => {
  e.stopPropagation();
  if (!isDebug && allDiscoveredNotified) resetDiscovery();
});

function isAnyTracking() {
  for (const st of anchorsByIndex.values()) {
    if (st.isTracking) return true;
  }
  return false;
}

function isAnyUnviewedTracking() {
  for (const st of anchorsByIndex.values()) {
    if (!st.isTracking) continue;
    const hasUnviewed = items.some(
      (it) => it.targetIndex === st.idx && (isDebug || !hiddenViewedIds.has(it.data.id))
    );
    if (hasUnviewed) return true;
  }
  return false;
}

function isItemHiddenCompleted(it) {
  return !isDebug && hiddenViewedIds.has(it.data.id) && it.data.id !== selectedId;
}

function updateDebugSubtitle() {
  if (!isDebug || !tankData) return;
  if (is2DMode) {
    el("tankSubtitle").textContent = "DEBUG 2D · Kéo x2d / y2d để đặt chấm chuẩn";
    return;
  }
  const active = [];
  for (const st of anchorsByIndex.values()) {
    if (isFrozen ? st.wasFrozenTracking : st.isTracking) {
      const names = items
        .filter((it) => it.targetIndex === st.idx)
        .map((it) => it.data.name)
        .join(", ");
      active.push(`#${st.idx} (${names})`);
    }
  }
  el("tankSubtitle").textContent =
    active.length > 0
      ? `DEBUG · Đang bắt: ${active.join(" | ")}`
      : "DEBUG · Chưa bắt được loài nào";
}

function projectFrozenItem(it) {
  const st = anchorsByIndex.get(it.targetIndex);
  if (!st || !st.frozenMatrix || !frozenViewProjMatrix || !frozenCRect) {
    return false;
  }
  tmpVec
    .set(Number(it.data.x) || 0, Number(it.data.y) || 0, Number(it.data.z) || 0)
    .applyMatrix4(st.frozenMatrix)
    .applyMatrix4(frozenViewProjMatrix);

  if (tmpVec.z >= -1 && tmpVec.z <= 1) {
    it.sx = frozenCRect.left + (tmpVec.x * 0.5 + 0.5) * frozenCRect.width;
    it.sy = frozenCRect.top + (-tmpVec.y * 0.5 + 0.5) * frozenCRect.height;
    return true;
  }
  return false;
}

// Giữ camera ở mức 720p HD + lấy nét liên tục để vừa nét vừa quét target nhanh gấp đôi 1080p
function installBalancedSharpCameraPatch() {
  if (
    window._arSharpCamPatched ||
    !navigator.mediaDevices ||
    !navigator.mediaDevices.getUserMedia
  ) {
    return;
  }
  window._arSharpCamPatched = true;
  const origGetUserMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);

  navigator.mediaDevices.getUserMedia = async (constraints) => {
    if (!constraints || !constraints.video || typeof constraints.video !== "object") {
      return origGetUserMedia(constraints);
    }

    const baseVideo = { ...constraints.video };
    const candidates = [
      { ...constraints, video: { ...baseVideo, width: { ideal: 1280 }, height: { ideal: 720 } } },
      constraints,
    ];

    let stream = null;
    let lastErr = null;
    for (const cand of candidates) {
      try {
        stream = await origGetUserMedia(cand);
        break;
      } catch (err) {
        lastErr = err;
        if (
          err &&
          (err.name === "NotAllowedError" ||
            err.name === "PermissionDeniedError" ||
            err.name === "NotFoundError")
        ) {
          throw err;
        }
      }
    }
    if (!stream) throw lastErr || new Error("Không mở được luồng camera.");

    try {
      const track = stream.getVideoTracks()[0];
      if (
        track &&
        typeof track.getCapabilities === "function" &&
        typeof track.applyConstraints === "function"
      ) {
        const caps = track.getCapabilities() || {};
        const adv = {};
        if (Array.isArray(caps.focusMode) && caps.focusMode.includes("continuous")) {
          adv.focusMode = "continuous";
        }
        if (Array.isArray(caps.exposureMode) && caps.exposureMode.includes("continuous")) {
          adv.exposureMode = "continuous";
        }
        if (Array.isArray(caps.whiteBalanceMode) && caps.whiteBalanceMode.includes("continuous")) {
          adv.whiteBalanceMode = "continuous";
        }
        if (Object.keys(adv).length > 0) {
          track.applyConstraints({ advanced: [adv] }).catch(() => {});
        }
      }
    } catch {
      // Bỏ qua trên thiết bị không hỗ trợ getCapabilities
    }

    return stream;
  };
}

// 1. Cảnh báo nếu mở trong Zalo / Facebook / Messenger
const isInApp = /Zalo|FBAN|FBAV|FB_IAB|Instagram|Line|TikTok|BytedanceWebview|MicroMessenger/i.test(
  navigator.userAgent || ""
);
if (isInApp) {
  inAppWarning.hidden = false;
  el("dismissWarnBtn").addEventListener("click", () => {
    inAppWarning.hidden = true;
  });
}

// 2. Tải dữ liệu hồ từ plants.json
async function initData() {
  try {
    const res = await fetch(`./plants.json?v=${SESSION_CACHE_KEY}`);
    if (!res.ok) throw new Error("HTTP " + res.status);
    const allData = await res.json();
    tankData = allData[tankId] || allData["1"];

    el("startTitle").textContent = tankData.title;
    el("tankTitle").textContent = tankData.title;
    el("tankSubtitle").textContent = tankData.subtitle;
    fallbackImg.src = tankData.photo2d;
    startBtn.disabled = false;

    buildOverlayElements();
    updateProgressBadge();
    if (isDebug) {
      setupDebugPanel();
      updateDebugSubtitle();
    }
    requestAnimationFrame(animateOverlay);
  } catch (err) {
    statusText.textContent = `Lỗi đọc file plants.json (${err.message}). Kiểm tra dấu phẩy hoặc dấu ngoặc.`;
    console.error(err);
  }
}

// 3. Tạo chấm thiết kế dot.png (vùng chạm 56px, phản hồi tức thì) và đường ziczac
function buildOverlayElements() {
  svgLayer.innerHTML = "";
  dotsLayer.innerHTML = "";
  const rawDot = tankData.dotImage || "./images/dot.png";
  const dotImgSrc = rawDot.includes("?") ? rawDot : `${rawDot}?v=${SESSION_CACHE_KEY}`;
  const dbgDotStatus = el("dbgDotStatus");
  if (dbgDotStatus) dbgDotStatus.hidden = true;

  items = tankData.plants.map((p) => {
    const targetIndex = Number.isInteger(p.targetIndex) ? p.targetIndex : 0;

    const lineEl = document.createElementNS(SVG_NS, "polyline");
    lineEl.setAttribute("class", "callout-line");
    lineEl.style.opacity = "0";

    const endDot = document.createElementNS(SVG_NS, "circle");
    endDot.setAttribute("class", "callout-end-dot");
    endDot.setAttribute("r", "2.6");
    endDot.style.opacity = "0";

    svgLayer.append(lineEl, endDot);

    const dotBtn = document.createElement("button");
    dotBtn.type = "button";
    dotBtn.className = "plant-dot";
    dotBtn.setAttribute("aria-label", p.name);

    const inner = document.createElement("span");
    inner.className = "dot-inner";

    const pulse = document.createElement("span");
    pulse.className = "dot-pulse";

    const fallback = document.createElement("span");
    fallback.className = "dot-fallback";
    fallback.hidden = true;

    const icon = document.createElement("img");
    icon.className = "dot-icon";
    icon.src = dotImgSrc;
    icon.alt = "";
    icon.decoding = "async";
    icon.onerror = () => {
      icon.hidden = true;
      fallback.hidden = false;
      if (isDebug && dbgDotStatus) {
        dbgDotStatus.hidden = false;
        dbgDotStatus.textContent = `Không tải được ${rawDot} (đang dùng chấm xanh dự phòng). Kiểm tra tên file chữ thường dot.png trong thư mục images/.`;
      }
    };

    inner.append(pulse, icon, fallback);
    dotBtn.appendChild(inner);

    if (isDebug) {
      const tag = document.createElement("span");
      tag.className = "dot-debug-tag";
      tag.textContent = `[#${targetIndex}] ${p.name}`;
      dotBtn.appendChild(tag);
    }

    dotBtn.addEventListener("pointerdown", (e) => {
      e.stopPropagation();
      e.preventDefault();
      if (!isDebug && hiddenViewedIds.has(p.id) && selectedId !== p.id) return;
      lastDotTapTime = performance.now();
      selectPlant(p.id);
    });
    dotBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      e.preventDefault();
    });

    dotsLayer.appendChild(dotBtn);

    return {
      data: p,
      targetIndex,
      node: new THREE.Object3D(),
      lineEl,
      endDot,
      dotBtn,
      sx: null,
      sy: null,
      openDir: (Number(p.x) || 0) >= 0 ? -1 : 1,
      strokeProgress: 0,
    };
  });

  setOverlayVisible(false);
}

function setOverlayVisible(visible) {
  svgLayer.classList.toggle("is-visible", visible);
  dotsLayer.classList.toggle("is-visible", visible);
  if (!visible && !isDebug) {
    focusRing.classList.remove("is-visible");
    if (selectedId !== null) selectPlant(null);
  }
}

// 4. Chạm chấm -> mở thẻ; đóng/chuyển thẻ -> dot đã xem biến mất
function selectPlant(id) {
  const prevId = selectedId;
  let nextId = null;
  if (id !== null) {
    nextId = !isDebug && selectedId === id ? null : id;
  }

  let justCompletedId = null;
  if (!isDebug && prevId && prevId !== nextId && discoveredIds.has(prevId)) {
    if (!hiddenViewedIds.has(prevId)) {
      hiddenViewedIds.add(prevId);
      justCompletedId = prevId;
    }
    const prevItem = items.find((it) => it.data.id === prevId);
    if (prevItem) {
      prevItem.strokeProgress = 0;
      prevItem.dotBtn.classList.add("is-completed");
      prevItem.dotBtn.classList.remove("is-active", "is-focused", "is-ambient", "is-dimmed");
      prevItem.lineEl.style.opacity = "0";
      prevItem.endDot.style.opacity = "0";
    }
    if (focusedId === prevId) focusedId = null;
    if (lastToastPlantId === prevId) lastToastPlantId = null;
  }

  selectedId = nextId;

  items.forEach((it) => {
    const isHidden = isItemHiddenCompleted(it);
    const active = it.data.id === selectedId;
    const dimmed = selectedId !== null && !active && !isHidden;
    it.dotBtn.classList.toggle("is-completed", isHidden);
    it.dotBtn.classList.toggle("is-active", active);
    it.dotBtn.classList.toggle("is-dimmed", dimmed);
  });

  if (isDebug) {
    if (syncDebugUI && selectedId) syncDebugUI(selectedId);
    return;
  }

  if (selectedId) {
    const item = items.find((it) => it.data.id === selectedId);
    const found = item.data;
    gentleVibrate(10);
    hideToast();

    if (item.sx !== null) {
      item.openDir = item.sx >= window.innerWidth / 2 ? -1 : 1;
    } else {
      item.openDir = (Number(found.x) || 0) >= 0 ? -1 : 1;
    }

    el("cardName").textContent = found.name;
    el("cardSci").textContent = found.scientific;
    el("cardNote").textContent = found.note;
    plantCard.classList.add("is-open");

    if (!discoveredIds.has(found.id)) {
      discoveredIds.add(found.id);
      item.dotBtn.classList.add("is-viewed");
      updateProgressBadge();
    }
  } else {
    plantCard.classList.remove("is-open");
    if (justCompletedId) {
      if (discoveredIds.size >= items.length && items.length > 0 && !allDiscoveredNotified) {
        allDiscoveredNotified = true;
        updateProgressBadge();
        showCongratsModal();
      } else if (discoveredIds.size < items.length) {
        showToast(
          isFrozen
            ? "Đã xem · Bấm Tiếp tục quét để lia sang cụm khác"
            : is2DMode
              ? "Đã xem · Chạm dot tiếp theo trên sơ đồ"
              : "Đã xem · Lia camera sang cụm cây khác nhé",
          2200
        );
      }
    }
  }
}

el("closeCard").addEventListener("click", (e) => {
  e.stopPropagation();
  selectPlant(null);
});

document.addEventListener("click", (e) => {
  if (isDebug || !selectedId) return;
  if (performance.now() - lastDotTapTime < 400) return;
  if (
    e.target.closest(
      ".plant-dot, #plantCard, #hudTop, #debugPanel, #startScreen, #inAppWarning, #congratsModal"
    )
  ) {
    return;
  }
  selectPlant(null);
});

// 5. Spotlight theo từng loài (tương thích mượt khi maxTrack: 2 bắt đồng thời 2 cụm kề nhau)
function updateFocusState(visibleReadyItems, vw, vh) {
  if (visibleReadyItems.length === 0) {
    focusedId = null;
    lastToastPlantId = null;
    focusRing.classList.remove("is-visible");
    return;
  }

  if (is2DMode || isDebug || isFrozen) {
    focusRing.classList.remove("is-visible");
    visibleReadyItems.forEach((it) => {
      it.dotBtn.classList.add("is-focused");
      it.dotBtn.classList.remove("is-ambient");
    });
    return;
  }

  // Chỉ có 1 loài chưa xem đang hiện
  if (visibleReadyItems.length === 1) {
    const it = visibleReadyItems[0];
    focusRing.classList.remove("is-visible");
    focusedId = it.data.id;
    it.dotBtn.classList.add("is-focused");
    it.dotBtn.classList.remove("is-ambient");

    if (focusedId !== lastToastPlantId && !selectedId && !hiddenViewedIds.has(focusedId)) {
      lastToastPlantId = focusedId;
      gentleVibrate(10);
      showToast(`${it.data.name} · Chạm chấm để xem`, 2600);
    }
    return;
  }

  // Nếu đang mở thẻ 1 loài -> ưu tiên giữ loài đó sáng
  if (selectedId) {
    focusRing.classList.remove("is-visible");
    const selItem = visibleReadyItems.find((it) => it.data.id === selectedId);
    if (
      selItem &&
      (selItem.sx < -20 || selItem.sx > vw + 20 || selItem.sy < -20 || selItem.sy > vh + 20)
    ) {
      selectPlant(null);
    }
    visibleReadyItems.forEach((it) => {
      const isSel = it.data.id === selectedId;
      it.dotBtn.classList.toggle("is-focused", isSel);
      it.dotBtn.classList.toggle("is-ambient", !isSel);
    });
    return;
  }

  const cx = vw / 2;
  const cy = vh / 2;
  const norm = Math.min(vw, vh);

  let best = null;
  let bestDist = Infinity;
  let currentItem = null;
  let currentDist = Infinity;

  visibleReadyItems.forEach((it) => {
    const d = Math.hypot(it.sx - cx, it.sy - cy) / norm;
    if (d < bestDist) {
      bestDist = d;
      best = it;
    }
    if (it.data.id === focusedId) {
      currentItem = it;
      currentDist = d;
    }
  });

  // Kiểm tra các dot hiện tại đến từ nhiều ảnh target riêng (1 loài = 1 ảnh) hay chung 1 ảnh rộng
  const uniqueTargetCount = new Set(visibleReadyItems.map((it) => it.targetIndex)).size;
  const isSeparateTargets = uniqueTargetCount === visibleReadyItems.length;

  let nextFocus = null;
  if (isSeparateTargets) {
    // 1 loài = 1 ảnh nhưng maxTrack=2 bắt cùng lúc 2 cụm kề nhau: luôn bật sáng cụm gần tâm nhất
    focusRing.classList.remove("is-visible");
    if (currentItem && bestDist + FOCUS_SWITCH_HYSTERESIS >= currentDist) {
      nextFocus = currentItem;
    } else {
      nextFocus = best;
    }
  } else {
    // Nhiều loài dùng chung 1 ảnh rộng: bật vòng ngắm tâm màn hình
    focusRing.classList.add("is-visible");
    if (
      currentItem &&
      currentDist <= FOCUS_RADIUS_RATIO + FOCUS_SWITCH_HYSTERESIS &&
      bestDist + FOCUS_SWITCH_HYSTERESIS >= currentDist
    ) {
      nextFocus = currentItem;
    } else if (best && bestDist <= FOCUS_RADIUS_RATIO) {
      nextFocus = best;
    }
  }

  const nextId = nextFocus ? nextFocus.data.id : null;
  focusedId = nextId;

  visibleReadyItems.forEach((it) => {
    const isFoc = it.data.id === nextId;
    it.dotBtn.classList.toggle("is-focused", isFoc);
    it.dotBtn.classList.toggle("is-ambient", !isFoc);
  });

  if (nextFocus && nextId !== lastToastPlantId && !hiddenViewedIds.has(nextId)) {
    lastToastPlantId = nextId;
    gentleVibrate(10);
    showToast(`${nextFocus.data.name} · Chạm chấm để xem`, 2400);
  } else if (!nextFocus) {
    lastToastPlantId = null;
  }
}

// 6. Vòng lặp 60fps: bung chấm nhanh & vẽ đường stroke ziczac 2 chiều
function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function updateStroke(it, dt, vw, vh, cardW, cardH) {
  const isActive = it.data.id === selectedId && !isDebug;
  const target = isActive ? 1 : 0;
  const speed = 1 / 0.20;

  if (it.strokeProgress < target) {
    it.strokeProgress = Math.min(target, it.strokeProgress + dt * speed);
  } else if (it.strokeProgress > target) {
    it.strokeProgress = Math.max(target, it.strokeProgress - dt * speed);
  }

  if (it.strokeProgress <= 0.005 || it.sx === null || it.sy === null) {
    it.lineEl.style.opacity = "0";
    it.endDot.style.opacity = "0";
    return;
  }

  const sx = it.sx;
  const sy = it.sy;
  const centerX = vw / 2;

  if (isActive) {
    if (sx > centerX + 45) it.openDir = -1;
    else if (sx < centerX - 45) it.openDir = 1;
  }

  const dir = it.openDir;
  const vDir = sy > vh * 0.58 ? -1 : 1;

  const p1x = sx + dir * 14;
  const p1y = sy + vDir * 12;
  const p2x = sx + dir * 25;
  const p2y = sy + vDir * 2;
  let p3x = sx + dir * 38;
  let p3y = sy + vDir * 18;
  let endX = sx + dir * 52;
  let endY = p3y;

  const idealCardX = dir === 1 ? endX : endX - cardW;
  const clampedCardX = clamp(idealCardX, 12, Math.max(12, vw - cardW - 12));
  const fitsBeside = Math.abs(idealCardX - clampedCardX) < 12;

  let cardX = clampedCardX;
  let cardY;

  if (fitsBeside) {
    cardY = clamp(endY - 22, 68, Math.max(68, vh - cardH - 16));
    endX = dir === 1 ? cardX : cardX + cardW;
    endY = clamp(p3y, cardY + 14, cardY + cardH - 14);
  } else {
    endX = clamp(sx + dir * 48, cardX + 18, cardX + cardW - 18);
    if (vDir > 0) {
      cardY = clamp(sy + 26, 68, Math.max(68, vh - cardH - 16));
      endY = cardY;
    } else {
      cardY = clamp(sy - 26 - cardH, 68, Math.max(68, vh - cardH - 16));
      endY = cardY + cardH;
    }
    p3x = sx + dir * 36;
    p3y = sy + vDir * 16;
  }

  if (isActive) {
    plantCard.style.transform = `translate3d(${cardX.toFixed(1)}px, ${cardY.toFixed(1)}px, 0)`;
  }

  const pts = [
    [sx, sy],
    [p1x, p1y],
    [p2x, p2y],
    [p3x, p3y],
    [endX, endY],
  ];

  let len = 0;
  for (let i = 1; i < pts.length; i++) {
    len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  }

  const eased = easeInOutCubic(it.strokeProgress);
  const pointsStr = pts.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");

  it.lineEl.setAttribute("points", pointsStr);
  it.lineEl.style.opacity = "1";
  it.lineEl.style.strokeDasharray = `${len}`;
  it.lineEl.style.strokeDashoffset = `${len * (1 - eased)}`;

  it.endDot.setAttribute("cx", endX.toFixed(1));
  it.endDot.setAttribute("cy", endY.toFixed(1));
  it.endDot.style.opacity = eased > 0.82 ? "1" : "0";
}

function animateOverlay(now) {
  const dt = Math.min(0.05, (now - lastFrameTime) / 1000);
  lastFrameTime = now;

  if (is2DMode && fallbackImg.complete && fallbackImg.naturalWidth > 0) {
    const r = fallbackImg.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) {
      items.forEach((it) => {
        it.sx = r.left + ((Number(it.data.x2d) || 0) / 100) * r.width;
        it.sy = r.top + ((Number(it.data.y2d) || 0) / 100) * r.height;
      });
    }
  }

  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const cardW = plantCard.offsetWidth || 205;
  const cardH = plantCard.offsetHeight || 110;

  const visibleReadyItems = [];
  items.forEach((it) => {
    const isHiddenDone = isItemHiddenCompleted(it);
    if (isHiddenDone) {
      it.dotBtn.classList.add("is-completed");
      it.dotBtn.classList.remove("is-focused", "is-ambient", "is-active", "is-dimmed");
      it.lineEl.style.opacity = "0";
      it.endDot.style.opacity = "0";
      return;
    }

    it.dotBtn.classList.remove("is-completed");
    if (it.sx !== null && it.sy !== null) {
      it.dotBtn.classList.add("is-ready");
      it.dotBtn.style.transform = `translate3d(${it.sx.toFixed(1)}px, ${it.sy.toFixed(1)}px, 0) translate(-50%, -50%)`;
      updateStroke(it, dt, vw, vh, cardW, cardH);
      visibleReadyItems.push(it);
    } else {
      it.dotBtn.classList.remove("is-ready", "is-focused", "is-ambient");
      it.lineEl.style.opacity = "0";
      it.endDot.style.opacity = "0";
    }
  });

  if (!is2DMode && !isFrozen && arStarted && !isDebug) {
    const shouldShowHint =
      visibleReadyItems.length === 0 && !allDiscoveredNotified && congratsModal.hidden;
    if (scanHint.hidden === shouldShowHint) scanHint.hidden = !shouldShowHint;
  }

  updateFocusState(visibleReadyItems, vw, vh);
  requestAnimationFrame(animateOverlay);
}

// 7. Khởi động Camera WebAR (quét song song maxTrack: 2, nhả cụm cũ nhanh, 720p mượt)
async function startAR() {
  if (!tankData) {
    statusText.textContent = "Chưa tải được dữ liệu plants.json.";
    return;
  }

  startBtn.disabled = true;
  arContainer.innerHTML = "";
  anchorsByIndex.clear();
  frozenViewProjMatrix = null;
  frozenCRect = null;

  try {
    statusText.textContent = "1/2 Đang kiểm tra file nhận diện (.mind)...";
    const targetUrl = `${tankData.target}?v=${SESSION_CACHE_KEY}`;
    try {
      const headRes = await fetch(targetUrl, { method: "HEAD" });
      if (headRes.status === 404) {
        throw new Error(`Không tìm thấy file "${tankData.target}" (404). Kiểm tra thư mục targets và tên file.`);
      }
    } catch (headErr) {
      if (headErr && headErr.message && headErr.message.includes("(404)")) {
        throw headErr;
      }
    }

    statusText.textContent = "2/2 Đang nạp file .mind & mở camera HD...";
    installBalancedSharpCameraPatch();

    mindarThree = new MindARThree({
      container: arContainer,
      imageTargetSrc: targetUrl,
      maxTrack: 2,          // Tiếp tục quét cụm mới ngay cả khi mép cụm cũ vẫn đang nằm trong cam
      uiLoading: "no",
      uiScanning: "no",
      uiError: "no",
      filterMinCF: 0.001,
      filterBeta: 0.01,
      warmupTolerance: 1,   // Khóa cụm mới tức thì
      missTolerance: 5,     // Nhả cụm cũ nhanh khi lia đi để chuyển cụm mượt
    });

    const { renderer, scene, camera } = mindarThree;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    arRenderer = renderer;
    arScene = scene;
    arCamera = camera;

    const uniqueIndices = [...new Set(items.map((it) => it.targetIndex))].sort((a, b) => a - b);
    if (uniqueIndices.length === 0) uniqueIndices.push(0);

    uniqueIndices.forEach((idx) => {
      const anchor = mindarThree.addAnchor(idx);
      const state = {
        idx,
        anchor,
        isTracking: false,
        frozenMatrix: null,
        wasFrozenTracking: false,
      };
      anchorsByIndex.set(idx, state);

      items
        .filter((it) => it.targetIndex === idx)
        .forEach((it) => {
          it.node.position.set(Number(it.data.x) || 0, Number(it.data.y) || 0, Number(it.data.z) || 0);
          anchor.group.add(it.node);
        });

      anchor.onTargetFound = () => {
        state.isTracking = true;
        updateDebugSubtitle();
        if (!isFrozen) {
          items.forEach((it) => {
            if (it.targetIndex === idx) {
              it.sx = null;
              it.sy = null;
            }
          });

          if (!is2DMode) {
            const hasUnviewed = items.some(
              (it) => it.targetIndex === idx && (isDebug || !hiddenViewedIds.has(it.data.id))
            );
            if (hasUnviewed) {
              scanHint.hidden = true;
              setOverlayVisible(true);
            } else if (
              !allDiscoveredNotified &&
              !isAnyUnviewedTracking() &&
              lastAlreadyToastTarget !== idx
            ) {
              lastAlreadyToastTarget = idx;
              showToast("Đã xem loài này rồi · Lia sang cụm cây khác nhé", 2000);
            }
          }

          if (isDebug) {
            const cur = items.find((i) => i.data.id === selectedId);
            if (!cur || cur.targetIndex !== idx) {
              const firstMatch = items.find((i) => i.targetIndex === idx);
              if (firstMatch) selectPlant(firstMatch.data.id);
            }
          }
        }
      };

      anchor.onTargetLost = () => {
        state.isTracking = false;
        updateDebugSubtitle();
        if (lastAlreadyToastTarget === idx) lastAlreadyToastTarget = null;
        if (!isFrozen && !is2DMode) {
          const sel = items.find((i) => i.data.id === selectedId);
          items.forEach((it) => {
            if (it.targetIndex === idx) {
              it.sx = null;
              it.sy = null;
              it.strokeProgress = 0;
              if (lastToastPlantId === it.data.id) lastToastPlantId = null;
              if (focusedId === it.data.id) focusedId = null;
            }
          });
          const closedSel = Boolean(sel && sel.targetIndex === idx && !isDebug);
          if (closedSel) {
            selectPlant(null);
          }
          if (!isAnyTracking()) {
            setOverlayVisible(false);
            scanHint.hidden = allDiscoveredNotified || !congratsModal.hidden;
            if (!closedSel) hideToast();
          }
        }
      };
    });

    await mindarThree.start();
    arStarted = true;
    startScreen.hidden = true;
    hudTop.hidden = false;
    scanHint.hidden = false;
    lastArFrameTime = performance.now();

    const forceFullResize = () => window.dispatchEvent(new Event("resize"));
    const vid = arContainer.querySelector("video");
    if (vid) {
      vid.setAttribute("playsinline", "");
      vid.addEventListener("loadedmetadata", forceFullResize, { once: true });
      vid.addEventListener("playing", forceFullResize, { once: true });
    }
    [150, 450, 900, 1600, 2400].forEach((ms) => setTimeout(forceFullResize, ms));
    if (!window._arViewportBound && window.visualViewport) {
      window._arViewportBound = true;
      window.visualViewport.addEventListener("resize", forceFullResize);
    }

    const deadzone = isDebug ? 0 : 1.2;

    renderer.setAnimationLoop(() => {
      const now = performance.now();
      const dtAr = clamp((now - lastArFrameTime) / 1000, 0.001, 0.05);
      lastArFrameTime = now;

      if (is2DMode) return;

      renderer.render(scene, camera);
      if (!isFrozen && isAnyTracking()) {
        scene.updateMatrixWorld(true);
        const cRect = renderer.domElement.getBoundingClientRect();

        items.forEach((it) => {
          const st = anchorsByIndex.get(it.targetIndex);
          if (!st || !st.isTracking) {
            it.sx = null;
            it.sy = null;
            return;
          }

          it.node.getWorldPosition(tmpVec);
          tmpVec.project(camera);
          if (tmpVec.z < -1 || tmpVec.z > 1) return;

          const rawX = cRect.left + (tmpVec.x * 0.5 + 0.5) * cRect.width;
          const rawY = cRect.top + (-tmpVec.y * 0.5 + 0.5) * cRect.height;
          if (it.sx === null) {
            it.sx = rawX;
            it.sy = rawY;
          } else {
            const dist = Math.hypot(rawX - it.sx, rawY - it.sy);
            if (dist > deadzone) {
              const baseAlpha = dist > 45 ? 0.78 : 0.42;
              const factor = isDebug ? 1 : 1 - Math.pow(1 - baseAlpha, dtAr * 60);
              it.sx += (rawX - it.sx) * factor;
              it.sy += (rawY - it.sy) * factor;
            }
          }
        });
      }
    });
  } catch (err) {
    console.error(err);
    const errName = (err && err.name) || "Lỗi";
    const errMsg = (err && err.message) || String(err);
    statusText.textContent = `Không mở được AR (${errName}: ${errMsg}).`;
    startBtn.disabled = false;
  }
}

// 8. Nút Ghim hình
freezeBtn.addEventListener("click", () => {
  if (!arStarted || is2DMode) return;
  if (!isFrozen) {
    const video = arContainer.querySelector("video");
    if (!video || !isAnyTracking() || video.readyState < 2) {
      showToast("Hãy hướng camera bắt trúng 1 loài cây trước khi ghim hình.", 2200);
      return;
    }

    const dpr = window.devicePixelRatio || 1;
    freezeCanvas.width = window.innerWidth * dpr;
    freezeCanvas.height = window.innerHeight * dpr;
    const ctx = freezeCanvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#0d130f";
    ctx.fillRect(0, 0, window.innerWidth, window.innerHeight);
    const vRect = video.getBoundingClientRect();
    ctx.drawImage(video, vRect.left, vRect.top, vRect.width, vRect.height);
    freezeCanvas.hidden = false;
    isFrozen = true;

    if (arScene && arCamera && arRenderer) {
      arScene.updateMatrixWorld(true);
      arCamera.updateMatrixWorld(true);
      arCamera.matrixWorldInverse.copy(arCamera.matrixWorld).invert();
      frozenViewProjMatrix = new THREE.Matrix4().multiplyMatrices(
        arCamera.projectionMatrix,
        arCamera.matrixWorldInverse
      );
      frozenCRect = arRenderer.domElement.getBoundingClientRect();

      for (const st of anchorsByIndex.values()) {
        st.wasFrozenTracking = st.isTracking;
        st.frozenMatrix = st.isTracking ? st.anchor.group.matrixWorld.clone() : null;
      }
    }

    freezeBtn.textContent = "Tiếp tục quét";
    freezeBtn.classList.add("active");
    setOverlayVisible(true);
    scanHint.hidden = true;
    showToast("Đã ghim khung hình · Chạm chấm để đọc thoải mái", 2400);
    updateDebugSubtitle();
  } else {
    freezeCanvas.hidden = true;
    isFrozen = false;
    frozenViewProjMatrix = null;
    frozenCRect = null;

    for (const st of anchorsByIndex.values()) {
      st.frozenMatrix = null;
      st.wasFrozenTracking = false;
    }

    items.forEach((it) => {
      const st = anchorsByIndex.get(it.targetIndex);
      if (!st || !st.isTracking) {
        it.sx = null;
        it.sy = null;
        it.strokeProgress = 0;
      }
    });

    lastToastPlantId = null;
    freezeBtn.textContent = "Ghim hình";
    freezeBtn.classList.remove("active");
    hideToast();
    if (!isAnyTracking()) {
      setOverlayVisible(false);
      scanHint.hidden = allDiscoveredNotified || !congratsModal.hidden;
    }
    updateDebugSubtitle();
  }
});

// 9. Chế độ Sơ đồ 2D dự phòng
function toggle2DMode(forceOn) {
  if (!tankData) {
    statusText.textContent = "Dữ liệu plants.json chưa tải được.";
    return;
  }
  if (!isDebug && selectedId !== null) selectPlant(null);

  is2DMode = typeof forceOn === "boolean" ? forceOn : !is2DMode;
  startScreen.hidden = true;
  hudTop.hidden = false;
  fallback2D.hidden = !is2DMode;
  mode2DBtn.classList.toggle("active", is2DMode);
  mode2DBtn.textContent = is2DMode ? "Quay lại AR" : "Sơ đồ 2D";

  if (typeof updateDebugPanelMode === "function") updateDebugPanelMode();
  updateDebugSubtitle();

  if (is2DMode) {
    scanHint.hidden = true;
    freezeBtn.hidden = true;
    focusRing.classList.remove("is-visible");
    if (congratsModal.hidden) hideToast();
    setOverlayVisible(true);
  } else {
    freezeBtn.hidden = false;
    lastToastPlantId = null;
    if (!arStarted) {
      startAR();
    } else {
      items.forEach((it) => {
        const st = anchorsByIndex.get(it.targetIndex);
        if (isFrozen) {
          if (!st || !st.wasFrozenTracking || !projectFrozenItem(it)) {
            it.sx = null;
            it.sy = null;
            it.strokeProgress = 0;
          }
        } else if (!st || !st.isTracking) {
          it.sx = null;
          it.sy = null;
          it.strokeProgress = 0;
        }
      });

      const showAR = isAnyTracking() || isFrozen;
      setOverlayVisible(showAR);
      scanHint.hidden = showAR || allDiscoveredNotified || !congratsModal.hidden;
      window.dispatchEvent(new Event("resize"));
    }
  }
}

mode2DBtn.addEventListener("click", () => toggle2DMode());
open2DStartBtn.addEventListener("click", () => toggle2DMode(true));
startBtn.addEventListener("click", startAR);

// 10. Bảng cân chỉnh tọa độ ẩn 2 trong 1 (?ho=1&debug=1)
function setupDebugPanel() {
  const panel = el("debugPanel");
  const modeBadge = el("dbgModeBadge");
  const select = el("dbgSelect");
  const arSliders = el("dbgArSliders");
  const d2Sliders = el("dbg2DSliders");

  const slX = el("slX");
  const slY = el("slY");
  const slZ = el("slZ");
  const valX = el("valX");
  const valY = el("valY");
  const valZ = el("valZ");

  const slX2d = el("slX2d");
  const slY2d = el("slY2d");
  const valX2d = el("valX2d");
  const valY2d = el("valY2d");

  panel.hidden = false;

  updateDebugPanelMode = () => {
    arSliders.hidden = is2DMode;
    d2Sliders.hidden = !is2DMode;
    modeBadge.textContent = is2DMode ? "Sơ đồ 2D (x2d / y2d)" : "AR (X / Y / Z)";
  };
  updateDebugPanelMode();

  items.forEach((it) => {
    const opt = document.createElement("option");
    opt.value = it.data.id;
    opt.textContent = `[Ảnh ${it.targetIndex}] ${it.data.name}`;
    select.appendChild(opt);
  });

  const loadSelected = () => {
    const it = items.find((i) => i.data.id === select.value);
    if (!it) return;

    const x = Number(it.data.x) || 0;
    const y = Number(it.data.y) || 0;
    const z = Number(it.data.z) || 0;
    slX.value = x;
    slY.value = y;
    slZ.value = z;
    valX.textContent = x.toFixed(3);
    valY.textContent = y.toFixed(3);
    valZ.textContent = z.toFixed(3);

    const x2d = Number(it.data.x2d) || 0;
    const y2d = Number(it.data.y2d) || 0;
    slX2d.value = x2d;
    slY2d.value = y2d;
    valX2d.textContent = x2d.toFixed(1);
    valY2d.textContent = y2d.toFixed(1);

    if (selectedId !== it.data.id) selectPlant(it.data.id);
  };

  syncDebugUI = (id) => {
    if (select.value !== id) select.value = id;
    loadSelected();
  };

  const applyArSliders = () => {
    const it = items.find((i) => i.data.id === select.value);
    if (!it) return;
    it.data.x = parseFloat(slX.value) || 0;
    it.data.y = parseFloat(slY.value) || 0;
    it.data.z = parseFloat(slZ.value) || 0;
    valX.textContent = it.data.x.toFixed(3);
    valY.textContent = it.data.y.toFixed(3);
    valZ.textContent = it.data.z.toFixed(3);
    it.node.position.set(it.data.x, it.data.y, it.data.z);

    if (isFrozen && !is2DMode) {
      projectFrozenItem(it);
    }
  };

  const apply2DSliders = () => {
    const it = items.find((i) => i.data.id === select.value);
    if (!it) return;
    it.data.x2d = Math.round((parseFloat(slX2d.value) || 0) * 10) / 10;
    it.data.y2d = Math.round((parseFloat(slY2d.value) || 0) * 10) / 10;
    valX2d.textContent = it.data.x2d.toFixed(1);
    valY2d.textContent = it.data.y2d.toFixed(1);
  };

  select.addEventListener("change", loadSelected);
  [slX, slY, slZ].forEach((s) => s.addEventListener("input", applyArSliders));
  [slX2d, slY2d].forEach((s) => s.addEventListener("input", apply2DSliders));

  el("dbgCopy").addEventListener("click", async () => {
    const json = JSON.stringify(items.map((i) => i.data), null, 2);
    try {
      await navigator.clipboard.writeText(json);
      el("dbgCopy").textContent = "Đã copy!";
      setTimeout(() => {
        el("dbgCopy").textContent = "Copy JSON";
      }, 1500);
    } catch {
      prompt("Copy toàn bộ đoạn này dán vào mục plants trong plants.json:", json);
    }
  });

  if (items.length > 0) loadSelected();
}

initData();
