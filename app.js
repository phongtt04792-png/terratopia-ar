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

// --- CẤU HÌNH KHÓA CỨNG & BÁM NHANH TỐI ĐA (v11) ---
// 1) Bộ lọc 3D One Euro của MindAR
const TRACK_MIN_CF = 0.0001; // Giảm rung vi mô tối đa khi cầm yên (càng nhỏ càng đằm)
const TRACK_BETA = 150;      // Nhạy cao khi lia máy (mặc định MindAR là 1000; tăng lên 300–1000 nếu vẫn thấy trễ)
const TRACK_WARMUP_FRAMES = 3; // Bắt target nhanh hơn v10 nhưng vẫn chặn nhầm 1–2 frame lóa
const TRACK_MISS_FRAMES = 20;  // Chịu rung/nhòe nhẹ lâu hơn chút trước khi nhả target

// 2) Đệm giữ dot ngắn khi chớp mắt/rung nhanh
const DOT_HOLD_MS = 650;
const DOT_HOLD_FADE_START_MS = 320;

// 3) Bộ lọc kép 2D (đứng yên khóa 0 px + lia nhanh bám thẳng 1:1)
const MEDIAN_WINDOW = 5;
const NEW_POSE_EPS_PX = 0.05; // Chỉ lấy mẫu khi camera thực sự đổi góc (chuẩn cả 60Hz và 120Hz)
const LOCK_BREAK_PX = 4.8;    // Độ lệch tối thiểu để mở khóa dot khi đang đứng yên
const LOCK_SETTLE_PX = 1.6;   // Độ lệch đủ nhỏ để đóng đinh khóa lại
const FAST_PAN_PX = 11.0;     // Vượt mức này coi là lia thật -> bỏ trung vị, bám 1:1
const SNAP_ALPHA_FAST = 0.96; // Tốc độ bám khi lia nhanh (gần 1:1 tức thì)
const SNAP_ALPHA_SLOW = 0.55; // Tốc độ trượt khi chỉnh chậm

// 4) Chặn cú nhảy đột biến 1 frame do lóa kính
const MAX_FRAME_JUMP_PX = 160;
const JUMP_CONFIRM_FRAMES = 2;

// 5) Khóa chống chớp giữa Toàn hồ (#0) và Cận cụm (#k)
const SOURCE_SWITCH_LOCK_MS = 180;

// 6) Khóa trễ cho khung chữ thông tin
const CARD_LOCK_BREAK_PX = 8.0;
const CARD_LOCK_SETTLE_PX = 2.0;
const CARD_FAST_ALPHA = 0.85;
const CARD_SLOW_ALPHA = 0.45;

// Tốc độ đường ziczac (giây)
const ZIGZAG_OPEN_DURATION = 0.55;
const ZIGZAG_CLOSE_DURATION = 0.28;
const CARD_REVEAL_PROGRESS = 0.65;

// Thời gian hiển thị bảng chúc mừng giữa màn hình (3,8 giây)
const CONGRATS_DURATION_MS = 3800;

// Khóa cache theo phiên tải trang
const SESSION_CACHE_KEY = Date.now();

let tankData = null;
let overviewIdx = null;
let items = [];
let selectedId = null;
let lastToastPlantId = null;
let lastAlreadyToastTarget = null;
let overviewIntroToastShown = false;
let mindarThree = null;
let isFrozen = false;
let is2DMode = false;
let arStarted = false;
let debugArLayer = "closeup"; // "closeup" (x,y,z) | "overview" (ox,oy,oz)
let syncDebugUI = null;
let updateDebugPanelMode = null;
let lastFrameTime = performance.now();
let lastArFrameTime = performance.now();
let lastDebugSubUpdate = 0;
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

function medianN(arr) {
  const n = arr.length;
  if (n === 0) return 0;
  if (n === 1) return arr[0];
  if (n === 2) return (arr[0] + arr[1]) * 0.5;
  const sorted = arr.slice().sort((a, b) => a - b);
  const mid = n >> 1;
  return n % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) * 0.5;
}

function resetItemFilter(it) {
  it.histX = [];
  it.histY = [];
  it.lastRawX = null;
  it.lastRawY = null;
  it.isLocked = false;
  it.cardLocked = false;
  it.spikeCount = 0;
  it.lastSpikeRawX = null;
  it.lastSpikeRawY = null;
  it.lastSpikeAt = 0;
  it.closeupStableSince = 0;
}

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

function isAnyTracking() {
  for (const st of anchorsByIndex.values()) {
    if (st.isTracking) return true;
  }
  return false;
}

function isAnyCloseupTracking() {
  for (const st of anchorsByIndex.values()) {
    if (st.isTracking && st.idx !== overviewIdx) return true;
  }
  return false;
}

function isItemCurrentlyTracked(it) {
  const closeSt = anchorsByIndex.get(it.targetIndex);
  if (closeSt && closeSt.isTracking) return true;
  if (it.overviewNode && overviewIdx !== null) {
    const ovSt = anchorsByIndex.get(overviewIdx);
    if (ovSt && ovSt.isTracking) return true;
  }
  return false;
}

function isAnyUnviewedTracking() {
  for (const it of items) {
    if (!isDebug && hiddenViewedIds.has(it.data.id)) continue;
    if (isItemCurrentlyTracked(it)) return true;
  }
  return false;
}

function hasVisibleDotsOnScreen() {
  return items.some(
    (it) => !isItemHiddenCompleted(it) && it.sx !== null && it.sy !== null
  );
}

function resetDiscovery() {
  discoveredIds.clear();
  hiddenViewedIds.clear();
  allDiscoveredNotified = false;
  lastToastPlantId = null;
  lastAlreadyToastTarget = null;
  overviewIntroToastShown = false;
  hideCongratsModal();
  selectPlant(null, { keepVisible: true });
  items.forEach((it) => {
    it.strokeProgress = 0;
    it.cardX = null;
    it.cardY = null;
    it.cardLocked = false;
    it.dotBtn.style.opacity = "";
    it.dotBtn.classList.remove("is-completed", "is-viewed");
  });
  if (is2DMode || isFrozen || isAnyTracking() || hasVisibleDotsOnScreen()) {
    setOverlayVisible(true);
    scanHint.hidden = true;
  } else {
    scanHint.hidden = false;
  }
  updateProgressBadge();
  showToast("Đã làm mới · Bạn có thể khám phá lại từ đầu", 2200);
}

progressBadge.addEventListener("click", (e) => {
  e.stopPropagation();
  if (!isDebug && allDiscoveredNotified) resetDiscovery();
});

function isItemHiddenCompleted(it) {
  return !isDebug && hiddenViewedIds.has(it.data.id) && it.data.id !== selectedId;
}

function updateDebugSubtitle() {
  if (!isDebug || !tankData) return;
  if (is2DMode) {
    el("tankSubtitle").textContent = "DEBUG 2D v11 · Kéo x2d / y2d để đặt chấm chuẩn";
    return;
  }
  const active = [];
  for (const st of anchorsByIndex.values()) {
    if (isFrozen ? st.wasFrozenTracking : st.isTracking) {
      if (st.idx === overviewIdx) {
        active.push(`Toàn hồ #${st.idx}`);
      } else {
        const names = items
          .filter((it) => it.targetIndex === st.idx)
          .map((it) => it.data.name)
          .join(", ");
        active.push(`Cận #${st.idx} (${names})`);
      }
    }
  }
  if (active.length > 0) {
    el("tankSubtitle").textContent = `DEBUG [LIVE v11] · ${active.join(" | ")}`;
  } else if (hasVisibleDotsOnScreen() && !isFrozen) {
    el("tankSubtitle").textContent = "DEBUG [HOLD v11] · Đang giữ đệm ngắn";
  } else if (isFrozen) {
    el("tankSubtitle").textContent = "DEBUG [GHIM v11] · Kéo thanh trượt (ưu tiên Z gần 0)";
  } else {
    const ovNote = overviewIdx !== null ? `chờ #${overviewIdx}` : "không có overview";
    el("tankSubtitle").textContent = `DEBUG v11 · Chưa bắt ảnh nào (${ovNote})`;
  }
}

function projectFrozenItem(it) {
  if (it.frozenSource === "screen") {
    if (it.frozenScreenX !== null && it.frozenScreenY !== null) {
      it.sx = it.frozenScreenX;
      it.sy = it.frozenScreenY;
      return true;
    }
    return false;
  }
  if (!frozenViewProjMatrix || !frozenCRect || !it.frozenSource) return false;

  let mat = null;
  let px = 0;
  let py = 0;
  let pz = 0;

  if (it.frozenSource === "closeup") {
    const st = anchorsByIndex.get(it.targetIndex);
    if (!st || !st.frozenMatrix) return false;
    mat = st.frozenMatrix;
    px = Number(it.data.x) || 0;
    py = Number(it.data.y) || 0;
    pz = Number(it.data.z) || 0;
  } else if (it.frozenSource === "overview" && overviewIdx !== null) {
    const ovSt = anchorsByIndex.get(overviewIdx);
    if (!ovSt || !ovSt.frozenMatrix) return false;
    mat = ovSt.frozenMatrix;
    px = Number(it.data.ox) || 0;
    py = Number(it.data.oy) || 0;
    pz = Number(it.data.oz) || 0;
  } else {
    return false;
  }

  tmpVec.set(px, py, pz).applyMatrix4(mat).applyMatrix4(frozenViewProjMatrix);

  if (tmpVec.z >= -1 && tmpVec.z <= 1) {
    it.sx = frozenCRect.left + (tmpVec.x * 0.5 + 0.5) * frozenCRect.width;
    it.sy = frozenCRect.top + (-tmpVec.y * 0.5 + 0.5) * frozenCRect.height;
    return true;
  }
  return false;
}

// Camera cân bằng tốc độ 960×540 + lấy nét liên tục
function installBalancedFastCameraPatch() {
  if (
    window._arFastCamPatched ||
    !navigator.mediaDevices ||
    !navigator.mediaDevices.getUserMedia
  ) {
    return;
  }
  window._arFastCamPatched = true;
  const origGetUserMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);

  navigator.mediaDevices.getUserMedia = async (constraints) => {
    if (!constraints || !constraints.video || typeof constraints.video !== "object") {
      return origGetUserMedia(constraints);
    }

    const baseVideo = { ...constraints.video };
    const candidates = [
      { ...constraints, video: { ...baseVideo, width: { ideal: 960 }, height: { ideal: 540 } } },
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
    overviewIdx = Number.isInteger(tankData.overviewTargetIndex)
      ? tankData.overviewTargetIndex
      : null;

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

// 3. Tạo chấm dot.png và đường ziczac
function buildOverlayElements() {
  svgLayer.innerHTML = "";
  dotsLayer.innerHTML = "";
  const rawDot = tankData.dotImage || "./images/dot.png";
  const dotImgSrc = rawDot.includes("?") ? rawDot : `${rawDot}?v=${SESSION_CACHE_KEY}`;
  const dbgDotStatus = el("dbgDotStatus");
  if (dbgDotStatus) {
    dbgDotStatus.hidden = true;
    dbgDotStatus.textContent = "";
  }

  items = tankData.plants.map((p) => {
    const targetIndex = Number.isInteger(p.targetIndex) ? p.targetIndex : 0;
    const hasOverviewNode = overviewIdx !== null && targetIndex !== overviewIdx;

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
        dbgDotStatus.textContent = `Không tải được ${rawDot} (đang dùng chấm xanh dự phòng).`;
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
      overviewNode: hasOverviewNode ? new THREE.Object3D() : null,
      activeSource: null,
      frozenSource: null,
      frozenScreenX: null,
      frozenScreenY: null,
      isLiveNow: false,
      lastSeenAt: 0,
      histX: [],
      histY: [],
      lastRawX: null,
      lastRawY: null,
      isLocked: false,
      cardLocked: false,
      spikeCount: 0,
      lastSpikeRawX: null,
      lastSpikeRawY: null,
      lastSpikeAt: 0,
      closeupStableSince: 0,
      lineEl,
      endDot,
      dotBtn,
      sx: null,
      sy: null,
      cardX: null,
      cardY: null,
      openDir: (Number(p.x) || 0) >= 0 ? -1 : 1,
      strokeProgress: 0,
    };
  });

  if (isDebug && dbgDotStatus) {
    const overlap = overviewIdx !== null && items.some((it) => it.targetIndex === overviewIdx);
    if (overviewIdx === null) {
      dbgDotStatus.hidden = false;
      dbgDotStatus.textContent =
        "Lưu ý: plants.json thiếu overviewTargetIndex: 0 nên chưa bật chế độ hiện sẵn dot toàn hồ.";
    } else if (overlap) {
      dbgDotStatus.hidden = false;
      dbgDotStatus.textContent =
        `Lưu ý: có loài trùng targetIndex với ảnh toàn hồ (#${overviewIdx}). Hãy đặt #0 = toàn hồ, loài = #1..#${items.length}.`;
    }
  }

  setOverlayVisible(false);
}

function setOverlayVisible(visible) {
  svgLayer.classList.toggle("is-visible", visible);
  dotsLayer.classList.toggle("is-visible", visible);
  if (!visible && !isDebug) {
    focusRing.classList.remove("is-visible");
  }
}

// 4. Chạm chấm -> vẽ chậm đường ziczac rồi mở khung; đóng mới ẩn dot đã xem
function selectPlant(id, options = {}) {
  const { keepVisible = false } = options;
  const prevId = selectedId;
  let nextId = null;
  if (id !== null) {
    nextId = !isDebug && selectedId === id ? null : id;
  }

  let justCompletedId = null;
  if (!isDebug && prevId && prevId !== nextId && discoveredIds.has(prevId) && !keepVisible) {
    if (!hiddenViewedIds.has(prevId)) {
      hiddenViewedIds.add(prevId);
      justCompletedId = prevId;
    }
    const prevItem = items.find((it) => it.data.id === prevId);
    if (prevItem) {
      prevItem.strokeProgress = 0;
      prevItem.cardX = null;
      prevItem.cardY = null;
      prevItem.cardLocked = false;
      prevItem.dotBtn.style.opacity = "";
      prevItem.dotBtn.classList.add("is-completed");
      prevItem.dotBtn.classList.remove(
        "is-active",
        "is-focused",
        "is-holding",
        "is-ambient",
        "is-dimmed"
      );
      prevItem.lineEl.style.opacity = "0";
      prevItem.endDot.style.opacity = "0";
    }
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
    if (active) it.dotBtn.style.opacity = "";
  });

  if (isDebug) {
    if (syncDebugUI && selectedId) syncDebugUI(selectedId);
    return;
  }

  plantCard.classList.remove("is-open");

  if (selectedId) {
    const item = items.find((it) => it.data.id === selectedId);
    if (!item) {
      selectedId = null;
      return;
    }
    const found = item.data;
    item.strokeProgress = 0;
    item.cardX = null;
    item.cardY = null;
    item.cardLocked = false;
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

    if (!discoveredIds.has(found.id)) {
      discoveredIds.add(found.id);
      item.dotBtn.classList.add("is-viewed");
      updateProgressBadge();
    }
  } else if (justCompletedId) {
    if (discoveredIds.size >= items.length && items.length > 0 && !allDiscoveredNotified) {
      allDiscoveredNotified = true;
      updateProgressBadge();
      showCongratsModal();
    } else if (discoveredIds.size < items.length) {
      const remaining = items.length - discoveredIds.size;
      showToast(
        isFrozen
          ? `Đã xem · Còn ${remaining} chấm nữa để khám phá`
          : is2DMode
            ? `Đã xem · Còn ${remaining} chấm trên sơ đồ`
            : `Đã xem · Lia sang cụm tiếp theo (còn ${remaining} loài)`,
        2200
      );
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

// 5. Gợi ý nhẹ khi bắt được toàn hồ hoặc 1 cụm cận
function updateDotsVisibilityState(visibleReadyItems) {
  focusRing.classList.remove("is-visible");
  if (visibleReadyItems.length === 0) return;
  if (is2DMode || isDebug || isFrozen || selectedId) return;

  const liveCloseup = visibleReadyItems.filter(
    (it) => it.isLiveNow && it.activeSource === "closeup"
  );
  if (liveCloseup.length === 1) {
    const cur = liveCloseup[0];
    if (cur.data.id !== lastToastPlantId && !hiddenViewedIds.has(cur.data.id)) {
      lastToastPlantId = cur.data.id;
      gentleVibrate(10);
      showToast(`${cur.data.name} · Chạm chấm để xem`, 2400);
    }
  } else if (visibleReadyItems.length > 1 && !overviewIntroToastShown) {
    overviewIntroToastShown = true;
    gentleVibrate(10);
    showToast(`Đã thấy ${visibleReadyItems.length} loài · Chạm chấm hoặc lia gần từng cụm`, 2800);
  }
}

// 6. Vòng lặp 60/120fps: vẽ đường ziczac + khóa trễ khung chữ
function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function updateStroke(it, dt, vw, vh, cardW, cardH) {
  const isActive = it.data.id === selectedId && !isDebug;
  const target = isActive ? 1 : 0;
  const openSpeed = 1 / ZIGZAG_OPEN_DURATION;
  const closeSpeed = 1 / ZIGZAG_CLOSE_DURATION;

  if (it.strokeProgress < target) {
    it.strokeProgress = Math.min(target, it.strokeProgress + dt * openSpeed);
  } else if (it.strokeProgress > target) {
    it.strokeProgress = Math.max(target, it.strokeProgress - dt * closeSpeed);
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

  let targetCardX = clampedCardX;
  let targetCardY;

  if (fitsBeside) {
    targetCardY = clamp(endY - 22, 68, Math.max(68, vh - cardH - 16));
    endX = dir === 1 ? targetCardX : targetCardX + cardW;
    endY = clamp(p3y, targetCardY + 14, targetCardY + cardH - 14);
  } else {
    endX = clamp(sx + dir * 48, targetCardX + 18, targetCardX + cardW - 18);
    if (vDir > 0) {
      targetCardY = clamp(sy + 26, 68, Math.max(68, vh - cardH - 16));
      endY = targetCardY;
    } else {
      targetCardY = clamp(sy - 26 - cardH, 68, Math.max(68, vh - cardH - 16));
      endY = targetCardY + cardH;
    }
    p3x = sx + dir * 36;
    p3y = sy + vDir * 16;
  }

  if (isActive) {
    if (it.cardX === null || it.cardY === null) {
      it.cardX = targetCardX;
      it.cardY = targetCardY;
      it.cardLocked = true;
    } else {
      const cDist = Math.hypot(targetCardX - it.cardX, targetCardY - it.cardY);
      if (it.cardLocked) {
        if (cDist > CARD_LOCK_BREAK_PX) it.cardLocked = false;
      }
      if (!it.cardLocked) {
        if (cDist <= CARD_LOCK_SETTLE_PX) {
          it.cardX = targetCardX;
          it.cardY = targetCardY;
          it.cardLocked = true;
        } else {
          const baseAlpha = cDist > 22 ? CARD_FAST_ALPHA : CARD_SLOW_ALPHA;
          const cFactor = clamp(1 - Math.pow(1 - baseAlpha, dt * 60), 0, 1);
          it.cardX += (targetCardX - it.cardX) * cFactor;
          it.cardY += (targetCardY - it.cardY) * cFactor;
        }
      }
    }
    plantCard.style.transform = `translate3d(${it.cardX.toFixed(1)}px, ${it.cardY.toFixed(1)}px, 0)`;

    if (fitsBeside) {
      endX = dir === 1 ? it.cardX : it.cardX + cardW;
      endY = clamp(p3y, it.cardY + 14, it.cardY + cardH - 14);
    } else {
      endX = clamp(sx + dir * 48, it.cardX + 18, it.cardX + cardW - 18);
      endY = vDir > 0 ? it.cardY : it.cardY + cardH;
    }

    if (it.strokeProgress >= CARD_REVEAL_PROGRESS) {
      plantCard.classList.add("is-open");
    }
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
  it.endDot.style.opacity = eased > 0.72 ? "1" : "0";
}

function animateOverlay() {
  const now = performance.now();
  const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameTime) / 1000));
  lastFrameTime = now;

  if (is2DMode && fallbackImg.complete && fallbackImg.naturalWidth > 0) {
    const r = fallbackImg.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) {
      items.forEach((it) => {
        it.activeSource = "2d";
        it.isLiveNow = true;
        it.lastSeenAt = now;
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
      it.dotBtn.style.opacity = "";
      it.dotBtn.classList.add("is-completed");
      it.dotBtn.classList.remove("is-focused", "is-holding", "is-ambient", "is-active", "is-dimmed");
      it.lineEl.style.opacity = "0";
      it.endDot.style.opacity = "0";
      return;
    }

    it.dotBtn.classList.remove("is-completed");

    let shouldShow = false;
    let isHolding = false;
    let customFadeOpacity = "";

    if (it.sx !== null && it.sy !== null) {
      if (is2DMode || isFrozen || it.isLiveNow) {
        shouldShow = true;
      } else {
        const elapsed = now - it.lastSeenAt;
        // Giữ nguyên dot & thẻ nếu người xem đang đọc thẻ đó
        if (it.data.id === selectedId && !isDebug) {
          shouldShow = true;
          isHolding = true;
        } else if (elapsed < DOT_HOLD_MS) {
          shouldShow = true;
          isHolding = true;
          if (elapsed >= DOT_HOLD_FADE_START_MS) {
            const t = 1 - (elapsed - DOT_HOLD_FADE_START_MS) / (DOT_HOLD_MS - DOT_HOLD_FADE_START_MS);
            const alpha = Math.max(0.05, t * 0.84);
            if (!selectedId) customFadeOpacity = alpha.toFixed(2);
          }
        } else {
          it.sx = null;
          it.sy = null;
          it.activeSource = null;
          it.strokeProgress = 0;
          resetItemFilter(it);
        }
      }
    }

    if (shouldShow) {
      it.dotBtn.classList.add("is-ready");
      it.dotBtn.classList.toggle("is-holding", isHolding);
      it.dotBtn.classList.toggle("is-focused", !isHolding);
      it.dotBtn.classList.remove("is-ambient");
      it.dotBtn.style.opacity = customFadeOpacity;
      it.dotBtn.style.transform = `translate3d(${it.sx.toFixed(1)}px, ${it.sy.toFixed(1)}px, 0) translate(-50%, -50%)`;
      updateStroke(it, dt, vw, vh, cardW, cardH);
      visibleReadyItems.push(it);
    } else {
      it.dotBtn.style.opacity = "";
      it.dotBtn.classList.remove("is-ready", "is-focused", "is-holding", "is-ambient");
      it.lineEl.style.opacity = "0";
      it.endDot.style.opacity = "0";
    }
  });

  const anyVisible = visibleReadyItems.length > 0;
  setOverlayVisible(anyVisible || is2DMode || isFrozen);

  if (!is2DMode && !isFrozen && arStarted && !isDebug) {
    const shouldShowHint =
      !anyVisible && !selectedId && !allDiscoveredNotified && congratsModal.hidden;
    if (scanHint.hidden === shouldShowHint) scanHint.hidden = !shouldShowHint;
  }

  updateDotsVisibilityState(visibleReadyItems);

  if (isDebug && now - lastDebugSubUpdate > 260) {
    lastDebugSubUpdate = now;
    updateDebugSubtitle();
  }

  requestAnimationFrame(animateOverlay);
}

// 7. Khởi động Camera WebAR (v11: Dual-Regime Hard-Lock + 120Hz-safe + zero-lag fast pan)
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

    statusText.textContent = "2/2 Đang nạp file .mind & mở camera...";
    installBalancedFastCameraPatch();

    const indexSet = new Set(items.map((it) => it.targetIndex));
    if (overviewIdx !== null) indexSet.add(overviewIdx);
    const uniqueIndices = [...indexSet].sort((a, b) => a - b);
    if (uniqueIndices.length === 0) uniqueIndices.push(0);

    mindarThree = new MindARThree({
      container: arContainer,
      imageTargetSrc: targetUrl,
      maxTrack: uniqueIndices.length > 1 ? 2 : 1,
      uiLoading: "no",
      uiScanning: "no",
      uiError: "no",
      filterMinCF: TRACK_MIN_CF,
      filterBeta: TRACK_BETA,
      warmupTolerance: TRACK_WARMUP_FRAMES,
      missTolerance: TRACK_MISS_FRAMES,
    });

    const { renderer, scene, camera } = mindarThree;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    arRenderer = renderer;
    arScene = scene;
    arCamera = camera;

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
          it.node.position.set(
            Number(it.data.x) || 0,
            Number(it.data.y) || 0,
            Number(it.data.z) || 0
          );
          anchor.group.add(it.node);
        });

      if (overviewIdx !== null && idx === overviewIdx) {
        items.forEach((it) => {
          if (it.overviewNode) {
            it.overviewNode.position.set(
              Number(it.data.ox) || 0,
              Number(it.data.oy) || 0,
              Number(it.data.oz) || 0
            );
            anchor.group.add(it.overviewNode);
          }
        });
      }

      anchor.onTargetFound = () => {
        state.isTracking = true;
        updateDebugSubtitle();

        if (!isFrozen && !is2DMode) {
          const hasUnviewedForTarget =
            idx === overviewIdx
              ? items.some((it) => isDebug || !hiddenViewedIds.has(it.data.id))
              : items.some(
                  (it) => it.targetIndex === idx && (isDebug || !hiddenViewedIds.has(it.data.id))
                );

          if (hasUnviewedForTarget) {
            scanHint.hidden = true;
            setOverlayVisible(true);
          } else if (
            !allDiscoveredNotified &&
            !isAnyUnviewedTracking() &&
            !selectedId &&
            lastAlreadyToastTarget !== idx
          ) {
            lastAlreadyToastTarget = idx;
            showToast("Đã xem cụm này rồi · Lia sang cụm cây khác nhé", 2000);
          }

          if (isDebug) {
            if (idx === overviewIdx && !isAnyCloseupTracking()) {
              debugArLayer = "overview";
              if (typeof updateDebugPanelMode === "function") updateDebugPanelMode();
            } else if (idx !== overviewIdx) {
              debugArLayer = "closeup";
              if (typeof updateDebugPanelMode === "function") updateDebugPanelMode();
              const cur = items.find((i) => i.data.id === selectedId);
              if (!cur || cur.targetIndex !== idx) {
                const firstMatch = items.find((i) => i.targetIndex === idx);
                if (firstMatch) selectPlant(firstMatch.data.id);
              }
            }
          }
        }
      };

      anchor.onTargetLost = () => {
        state.isTracking = false;
        if (lastAlreadyToastTarget === idx) lastAlreadyToastTarget = null;
        updateDebugSubtitle();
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
      vid.muted = true;
      vid.autoplay = true;
      vid.setAttribute("muted", "");
      vid.setAttribute("playsinline", "");
      vid.play().catch(() => {});
      vid.addEventListener("loadedmetadata", forceFullResize, { once: true });
      vid.addEventListener("playing", forceFullResize, { once: true });
    }
    [150, 450, 900, 1600, 2400].forEach((ms) => setTimeout(forceFullResize, ms));
    if (!window._arViewportBound && window.visualViewport) {
      window._arViewportBound = true;
      window.visualViewport.addEventListener("resize", forceFullResize);
    }

    renderer.setAnimationLoop(() => {
      const now = performance.now();
      const dtAr = clamp((now - lastArFrameTime) / 1000, 0.001, 0.05);
      lastArFrameTime = now;

      if (is2DMode) return;

      renderer.render(scene, camera);
      if (isFrozen) return;

      if (!isAnyTracking()) {
        items.forEach((it) => {
          it.isLiveNow = false;
          it.closeupStableSince = 0;
        });
        return;
      }

      scene.updateMatrixWorld(true);
      const cRect = renderer.domElement.getBoundingClientRect();
      const ovSt = overviewIdx !== null ? anchorsByIndex.get(overviewIdx) : null;
      const margin = isDebug ? 140 : 95;
      const vw = window.innerWidth;
      const vh = window.innerHeight;

      items.forEach((it) => {
        const closeSt = anchorsByIndex.get(it.targetIndex);
        const closeLive = Boolean(closeSt && closeSt.isTracking);
        const ovLive = Boolean(it.overviewNode && ovSt && ovSt.isTracking);

        if (closeLive) {
          if (it.closeupStableSince === 0) it.closeupStableSince = now;
        } else {
          it.closeupStableSince = 0;
        }

        let activeNode = null;
        let source = null;

        // Khóa nguồn chống chớp qua lại giữa Toàn hồ (#0) và Cận (#k)
        if (
          closeLive &&
          (!ovLive ||
            it.activeSource === "closeup" ||
            now - it.closeupStableSince >= SOURCE_SWITCH_LOCK_MS)
        ) {
          activeNode = it.node;
          source = "closeup";
        } else if (ovLive) {
          activeNode = it.overviewNode;
          source = "overview";
        }

        if (!activeNode) {
          it.isLiveNow = false;
          return;
        }

        activeNode.getWorldPosition(tmpVec);
        tmpVec.project(camera);
        if (tmpVec.z < -1 || tmpVec.z > 1) {
          it.isLiveNow = false;
          return;
        }

        const rawX = cRect.left + (tmpVec.x * 0.5 + 0.5) * cRect.width;
        const rawY = cRect.top + (-tmpVec.y * 0.5 + 0.5) * cRect.height;

        if (rawX < -margin || rawX > vw + margin || rawY < -margin || rawY > vh + margin) {
          it.isLiveNow = false;
          return;
        }

        const sourceChanged = it.activeSource !== source;
        it.activeSource = source;
        it.isLiveNow = true;
        it.lastSeenAt = now;

        if (it.sx === null || sourceChanged) {
          it.sx = rawX;
          it.sy = rawY;
          it.lastRawX = rawX;
          it.lastRawY = rawY;
          it.histX = [rawX];
          it.histY = [rawY];
          it.isLocked = true;
          it.spikeCount = 0;
          it.lastSpikeRawX = null;
          it.lastSpikeRawY = null;
          it.lastSpikeAt = 0;
          return;
        }

        // Chỉ cập nhật bộ lọc mẫu khi camera thật sự có dữ liệu mới (an toàn trên 120Hz)
        const rawMoved =
          it.lastRawX === null ||
          Math.hypot(rawX - it.lastRawX, rawY - it.lastRawY) > NEW_POSE_EPS_PX;

        const rawDist = Math.hypot(rawX - it.sx, rawY - it.sy);

        if (rawMoved) {
          if (rawDist > MAX_FRAME_JUMP_PX) {
            const isFreshSpikeFrame =
              it.lastSpikeRawX === null ||
              Math.hypot(rawX - it.lastSpikeRawX, rawY - it.lastSpikeRawY) > 1.0 ||
              now - it.lastSpikeAt >= 32;
            if (isFreshSpikeFrame) {
              it.spikeCount += 1;
              it.lastSpikeRawX = rawX;
              it.lastSpikeRawY = rawY;
              it.lastSpikeAt = now;
            }
            if (it.spikeCount < JUMP_CONFIRM_FRAMES) return;
            // Xác nhận di chuyển nhanh thật -> khóa thẳng 1:1 ngay
            it.spikeCount = 0;
            it.lastSpikeRawX = null;
            it.lastSpikeRawY = null;
            it.lastRawX = rawX;
            it.lastRawY = rawY;
            it.histX = [rawX];
            it.histY = [rawY];
            it.sx = rawX;
            it.sy = rawY;
            it.isLocked = false;
            return;
          }

          it.spikeCount = 0;
          it.lastSpikeRawX = null;
          it.lastSpikeRawY = null;
          it.lastRawX = rawX;
          it.lastRawY = rawY;

          if (rawDist >= FAST_PAN_PX) {
            // Chế độ lia nhanh: xóa đuôi lịch sử để không bị kéo ngược khi dừng tay
            it.histX = [rawX];
            it.histY = [rawY];
          } else {
            it.histX.push(rawX);
            it.histY.push(rawY);
            if (it.histX.length > MEDIAN_WINDOW) it.histX.shift();
            if (it.histY.length > MEDIAN_WINDOW) it.histY.shift();
          }
        }

        // Nhánh 1: Lia nhanh -> bỏ qua trễ trung vị, bám thẳng 1:1
        if (rawDist >= FAST_PAN_PX) {
          it.isLocked = false;
          const factor = clamp(1 - Math.pow(1 - SNAP_ALPHA_FAST, dtAr * 60), 0, 1);
          it.sx += (rawX - it.sx) * factor;
          it.sy += (rawY - it.sy) * factor;
          return;
        }

        // Nhánh 2: Cầm yên / lệch nhẹ -> trung vị 5 mẫu + khóa trễ Hysteresis (0 px rung)
        const medX = medianN(it.histX);
        const medY = medianN(it.histY);
        const medDist = Math.hypot(medX - it.sx, medY - it.sy);

        if (it.isLocked) {
          if (medDist > LOCK_BREAK_PX || rawDist > LOCK_BREAK_PX + 2.5) {
            it.isLocked = false;
          } else {
            return;
          }
        }

        if (medDist <= LOCK_SETTLE_PX) {
          it.sx = medX;
          it.sy = medY;
          it.isLocked = true;
        } else {
          const factor = clamp(1 - Math.pow(1 - SNAP_ALPHA_SLOW, dtAr * 60), 0, 1);
          it.sx += (medX - it.sx) * factor;
          it.sy += (medY - it.sy) * factor;
        }
      });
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
    const canFreeze = video && video.readyState >= 2 && (isAnyTracking() || hasVisibleDotsOnScreen());
    if (!canFreeze) {
      showToast("Hãy hướng camera bắt trúng hồ hoặc cụm cây trước khi ghim hình.", 2200);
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

      const ovSt = overviewIdx !== null ? anchorsByIndex.get(overviewIdx) : null;
      items.forEach((it) => {
        const closeSt = anchorsByIndex.get(it.targetIndex);
        if (closeSt && closeSt.wasFrozenTracking) {
          it.frozenSource = "closeup";
          it.frozenScreenX = it.sx;
          it.frozenScreenY = it.sy;
        } else if (it.overviewNode && ovSt && ovSt.wasFrozenTracking) {
          it.frozenSource = "overview";
          it.frozenScreenX = it.sx;
          it.frozenScreenY = it.sy;
        } else if (it.sx !== null && it.sy !== null) {
          it.frozenSource = "screen";
          it.frozenScreenX = it.sx;
          it.frozenScreenY = it.sy;
        } else {
          it.frozenSource = null;
          it.frozenScreenX = null;
          it.frozenScreenY = null;
        }
      });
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

    const now = performance.now();
    items.forEach((it) => {
      it.frozenSource = null;
      it.frozenScreenX = null;
      it.frozenScreenY = null;
      resetItemFilter(it);
      if (!isItemCurrentlyTracked(it)) {
        it.isLiveNow = false;
        it.lastSeenAt = now - DOT_HOLD_FADE_START_MS;
      } else {
        it.isLiveNow = true;
        it.lastSeenAt = now;
      }
    });

    lastToastPlantId = null;
    freezeBtn.textContent = "Ghim hình";
    freezeBtn.classList.remove("active");
    hideToast();
    if (!isAnyTracking() && !hasVisibleDotsOnScreen()) {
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
        it.cardX = null;
        it.cardY = null;
        resetItemFilter(it);
        if (isFrozen) {
          if (!projectFrozenItem(it)) {
            it.sx = null;
            it.sy = null;
            it.strokeProgress = 0;
          }
        } else if (!isItemCurrentlyTracked(it)) {
          it.isLiveNow = false;
          it.lastSeenAt = 0;
          it.sx = null;
          it.sy = null;
          it.activeSource = null;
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

// 10. Bảng cân chỉnh tọa độ ẩn 3 trong 1 (?ho=1&debug=1)
function setupDebugPanel() {
  const panel = el("debugPanel");
  const modeBadge = el("dbgModeBadge");
  const arLayerBtn = el("dbgArLayerBtn");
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

  const loadSelected = () => {
    const it = items.find((i) => i.data.id === select.value);
    if (!it) return;

    const useOverview = overviewIdx !== null && debugArLayer === "overview" && it.overviewNode;
    const x = Number(useOverview ? it.data.ox : it.data.x) || 0;
    const y = Number(useOverview ? it.data.oy : it.data.y) || 0;
    const z = Number(useOverview ? it.data.oz : it.data.z) || 0;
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

  updateDebugPanelMode = () => {
    arSliders.hidden = is2DMode;
    d2Sliders.hidden = !is2DMode;
    arLayerBtn.hidden = is2DMode || overviewIdx === null;

    if (is2DMode) {
      modeBadge.textContent = "Sơ đồ 2D (x2d / y2d)";
    } else if (overviewIdx !== null && debugArLayer === "overview") {
      modeBadge.textContent = "AR Toàn hồ (ox / oy / oz)";
      arLayerBtn.textContent = "Sang: Cận (x,y,z)";
    } else {
      modeBadge.textContent = "AR Cận cụm (x / y / z)";
      arLayerBtn.textContent = "Sang: Toàn hồ (ox,oy,oz)";
    }
    loadSelected();
  };

  arLayerBtn.addEventListener("click", () => {
    if (overviewIdx === null) return;
    debugArLayer = debugArLayer === "closeup" ? "overview" : "closeup";
    updateDebugPanelMode();
  });

  items.forEach((it) => {
    const opt = document.createElement("option");
    opt.value = it.data.id;
    opt.textContent = `[Cận #${it.targetIndex}] ${it.data.name}`;
    select.appendChild(opt);
  });

  syncDebugUI = (id) => {
    if (select.value !== id) select.value = id;
    loadSelected();
  };

  const applyArSliders = () => {
    const it = items.find((i) => i.data.id === select.value);
    if (!it) return;
    const vx = parseFloat(slX.value) || 0;
    const vy = parseFloat(slY.value) || 0;
    const vz = parseFloat(slZ.value) || 0;
    valX.textContent = vx.toFixed(3);
    valY.textContent = vy.toFixed(3);
    valZ.textContent = vz.toFixed(3);

    if (overviewIdx !== null && debugArLayer === "overview" && it.overviewNode) {
      it.data.ox = vx;
      it.data.oy = vy;
      it.data.oz = vz;
      it.overviewNode.position.set(vx, vy, vz);
    } else {
      it.data.x = vx;
      it.data.y = vy;
      it.data.z = vz;
      it.node.position.set(vx, vy, vz);
    }

    // Mở khóa tức thì khi kéo thanh trượt trong chế độ Debug trực tiếp
    it.isLocked = false;
    it.histX = [];
    it.histY = [];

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

  updateDebugPanelMode();
}

initData();
