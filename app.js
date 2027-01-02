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

// --- CẤU HÌNH CAMERA & KHÓA CỨNG KHUNG ẢNH GỐC (v13) ---
// 0) Độ phân giải camera tối đa (Full HD 1920×1080); nếu máy nóng hoặc giật thì đổi thành 1280 và 720
const CAM_WIDTH = 1920;
const CAM_HEIGHT = 1080;

// 1) Ép dùng DUY NHẤT ảnh Toàn hồ (#0) nếu bạn đã căn đủ ox/oy (đổi false -> true để chấm dứt mọi lỗi nhảy ảnh)
const ONLY_OVERVIEW_MODE = false;
// 2) Khóa phẳng Z = 0 và oz = 0 để nghiêng nhẹ máy không văng dot khỏi gốc cây
const FORCE_ZERO_Z = true;

// 3) Cấu hình MindAR: chỉ khóa 1 target mỗi lúc, tăng warmup chống bắt nhầm lá/lóa kính
const TRACK_MIN_CF = 0.0001;
const TRACK_BETA = 10;
const TRACK_WARMUP_FRAMES = 6;
const TRACK_MISS_FRAMES = 18;

// 4) Cổng kiểm duyệt ma trận 3D (loại bỏ khung hình méo/lật do phản quang kính trước khi vẽ dot)
const MAX_ANCHOR_JUMP_PX = 95;     // Tâm khung ảnh nhảy quá 95 px/frame -> nghi lỗi, giữ ma trận cũ
const MAX_ANGLE_JUMP_DEG = 18;     // Xoay quá 18°/frame -> nghi lật mặt phẳng, giữ ma trận cũ
const MAX_SCALE_JUMP_RATIO = 1.35; // Phóng/thu đột biến >35%/frame -> nghi lỗi, giữ ma trận cũ
const POSE_CONFIRM_FRAMES = 5;     // Phải xác nhận 5 khung camera mới liên tiếp mới chấp nhận cú di chuyển lớn
const MIN_NORMAL_DOT = 0.28;       // Chặn khung ảnh nghiêng quá sát cạnh (>74°) dễ bị lật ngược

// 5) Vùng chết & độ mượt ở cấp độ ma trận ảnh gốc (giúp mọi dot khóa cứng thành 1 khối)
const ANCHOR_DEADZONE_PX = 4.0;
const ANCHOR_DEADZONE_DEG = 1.2;
const ANCHOR_DEADZONE_SCALE = 0.015;
const POSE_POS_ALPHA = 0.42;
const POSE_POS_ALPHA_FAST = 0.62;
const POSE_ROT_ALPHA = 0.28;
const POSE_SCALE_ALPHA = 0.30;

// 6) Đệm giữ dot ngắn khi rung/chớp mắt
const DOT_HOLD_MS = 650;
const DOT_HOLD_FADE_START_MS = 320;

// 7) Khóa chống nhảy khi chuyển Toàn hồ (#0) <-> Cận (#k)
const SOURCE_SWITCH_LOCK_MS = 650;

// 8) Khóa trễ khung chữ thông tin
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
let targetSwitchCount = 0;
let lastActiveTargetIdx = null;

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
const tmpOrigin = new THREE.Vector3();
const tmpNormal = new THREE.Vector3();
const tmpCamDir = new THREE.Vector3();
const tmpPos = new THREE.Vector3();
const tmpQuat = new THREE.Quaternion();
const tmpScale = new THREE.Vector3();
const SVG_NS = "http://www.w3.org/2000/svg";

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function getEffectiveZ(rawZ) {
  return FORCE_ZERO_Z ? 0 : (Number(rawZ) || 0);
}

function resetAnchorFilter(st) {
  st.hasFilteredPose = false;
  st.hasRawPose = false;
  st.lastOriginX = null;
  st.lastOriginY = null;
  st.lastValidScale = null;
  st.spikeCount = 0;
  st.lastSpikeAt = 0;
  st.lastAngleDelta = 0;
  st.lastOriginDelta = 0;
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
  if (overviewIdx !== null && (it.overviewNode || it.targetIndex === overviewIdx)) {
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

function getFrameMismatchTag() {
  if (!arRenderer) return "";
  const vid = arContainer.querySelector("video");
  if (!vid || vid.readyState < 2) return "";
  const resTag = ` | ${vid.videoWidth}x${vid.videoHeight}`;
  const cRect = arRenderer.domElement.getBoundingClientRect();
  const vRect = vid.getBoundingClientRect();
  if (
    Math.abs(cRect.width - vRect.width) > 4 ||
    Math.abs(cRect.height - vRect.height) > 4 ||
    Math.abs(cRect.left - vRect.left) > 4 ||
    Math.abs(cRect.top - vRect.top) > 4
  ) {
    return `${resTag} | LECH-KHUNG`;
  }
  return resTag;
}

function updateDebugSubtitle() {
  if (!isDebug || !tankData) return;
  if (is2DMode) {
    el("tankSubtitle").textContent = "DEBUG 2D v13 · Kéo x2d / y2d để đặt chấm chuẩn";
    return;
  }
  const active = [];
  let totalRej = 0;
  let maxAng = 0;
  let maxOff = 0;
  for (const st of anchorsByIndex.values()) {
    totalRej += st.rejectedCount;
    if (isFrozen ? st.wasFrozenTracking : st.isTracking) {
      active.push(st.idx === overviewIdx ? `#${st.idx}(TOÀN)` : `#${st.idx}(CẬN)`);
      maxAng = Math.max(maxAng, st.lastAngleDelta || 0);
      maxOff = Math.max(maxOff, st.lastOriginDelta || 0);
    }
  }
  const mismatch = getFrameMismatchTag();
  if (active.length > 0) {
    el("tankSubtitle").textContent =
      `LIVE v13 ${active.join(",")} | sw:${targetSwitchCount} rej:${totalRej} ang:${maxAng.toFixed(1)}° off:${Math.round(maxOff)}px${mismatch}`;
  } else if (hasVisibleDotsOnScreen() && !isFrozen) {
    el("tankSubtitle").textContent = `HOLD v13 | sw:${targetSwitchCount} rej:${totalRej}${mismatch}`;
  } else if (isFrozen) {
    el("tankSubtitle").textContent = `GHIM v13 · Kéo thanh trượt đặt tọa độ${FORCE_ZERO_Z ? " (Z=0)" : ""}${mismatch}`;
  } else {
    const ovNote = overviewIdx !== null ? `chờ #${overviewIdx}` : "không có overview";
    el("tankSubtitle").textContent =
      `DEBUG v13 · Chưa bắt ảnh (${ovNote})${ONLY_OVERVIEW_MODE ? " · CHỈ TOÀN HỒ" : ""}${mismatch}`;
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
    pz = getEffectiveZ(it.data.z);
  } else if (it.frozenSource === "overview" && overviewIdx !== null) {
    const ovSt = anchorsByIndex.get(overviewIdx);
    if (!ovSt || !ovSt.frozenMatrix) return false;
    mat = ovSt.frozenMatrix;
    const useCloseCoords = it.targetIndex === overviewIdx;
    px = Number(useCloseCoords ? it.data.x : it.data.ox) || 0;
    py = Number(useCloseCoords ? it.data.y : it.data.oy) || 0;
    pz = getEffectiveZ(useCloseCoords ? it.data.z : it.data.oz);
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

// Cập nhật và kiểm duyệt ma trận 3D của anchor (loại bỏ khung lật/méo do phản quang kính)
function updateFilteredAnchorPose(st, camera, cRect, dtAr, now) {
  st.anchor.group.matrixWorld.decompose(tmpPos, tmpQuat, tmpScale);

  const avgScale =
    (Math.abs(tmpScale.x) + Math.abs(tmpScale.y) + Math.abs(tmpScale.z)) / 3;

  // Kiểm tra tính hợp lệ vật lý (chặn ma trận NaN, rỗng, lật mặt cạnh)
  if (
    !Number.isFinite(tmpPos.x) ||
    !Number.isFinite(tmpPos.y) ||
    !Number.isFinite(tmpPos.z) ||
    !Number.isFinite(avgScale) ||
    avgScale <= 0
  ) {
    st.rejectedCount += 1;
    return st.hasFilteredPose;
  }

  tmpOrigin.copy(tmpPos).project(camera);
  if (tmpOrigin.z < -1 || tmpOrigin.z > 1) {
    st.rejectedCount += 1;
    return st.hasFilteredPose;
  }

  tmpNormal.set(0, 0, 1).applyQuaternion(tmpQuat).normalize();
  tmpCamDir.set(0, 0, -1).applyQuaternion(camera.quaternion).normalize();
  if (Math.abs(tmpNormal.dot(tmpCamDir)) < MIN_NORMAL_DOT) {
    st.rejectedCount += 1;
    return st.hasFilteredPose;
  }

  const ox = cRect.left + (tmpOrigin.x * 0.5 + 0.5) * cRect.width;
  const oy = cRect.top + (-tmpOrigin.y * 0.5 + 0.5) * cRect.height;

  // Khung hợp lệ đầu tiên: khởi tạo khóa chuẩn
  if (!st.hasFilteredPose) {
    st.filteredPos.copy(tmpPos);
    st.filteredQuat.copy(tmpQuat);
    st.filteredScale.copy(tmpScale);
    st.filteredMatrix.compose(st.filteredPos, st.filteredQuat, st.filteredScale);
    st.lastRawPos.copy(tmpPos);
    st.lastRawQuat.copy(tmpQuat);
    st.hasRawPose = true;
    st.lastOriginX = ox;
    st.lastOriginY = oy;
    st.lastValidScale = avgScale;
    st.hasFilteredPose = true;
    st.spikeCount = 0;
    return true;
  }

  // Tránh đếm trùng cùng 1 khung hình camera trên màn hình 120Hz
  const rawMoved =
    !st.hasRawPose ||
    tmpPos.distanceTo(st.lastRawPos) > 1e-4 ||
    st.lastRawQuat.angleTo(tmpQuat) > 1e-4;

  if (!rawMoved) return true;

  const originJump = Math.hypot(ox - st.lastOriginX, oy - st.lastOriginY);
  const angleJumpDeg = THREE.MathUtils.radToDeg(st.filteredQuat.angleTo(tmpQuat));
  const scaleRatio = Math.max(avgScale / st.lastValidScale, st.lastValidScale / avgScale);

  st.lastAngleDelta = angleJumpDeg;
  st.lastOriginDelta = originJump;

  // Phát hiện cú nhảy đột biến do lóa kính hoặc nhận nhầm mảng rêu
  if (
    originJump > MAX_ANCHOR_JUMP_PX ||
    angleJumpDeg > MAX_ANGLE_JUMP_DEG ||
    scaleRatio > MAX_SCALE_JUMP_RATIO
  ) {
    if (now - st.lastSpikeAt >= 28) {
      st.spikeCount += 1;
      st.lastSpikeAt = now;
    }
    st.rejectedCount += 1;
    if (st.spikeCount < POSE_CONFIRM_FRAMES) {
      return true; // Giữ nguyên ma trận hợp lệ cũ
    }
    // Đủ 5 khung camera mới xác nhận người dùng thực sự dời máy xa -> cập nhật khóa mới
    st.filteredPos.copy(tmpPos);
    st.filteredQuat.copy(tmpQuat);
    st.filteredScale.copy(tmpScale);
    st.filteredMatrix.compose(st.filteredPos, st.filteredQuat, st.filteredScale);
    st.lastOriginX = ox;
    st.lastOriginY = oy;
    st.lastValidScale = avgScale;
    st.lastRawPos.copy(tmpPos);
    st.lastRawQuat.copy(tmpQuat);
    st.spikeCount = 0;
    return true;
  }

  st.spikeCount = 0;
  st.lastRawPos.copy(tmpPos);
  st.lastRawQuat.copy(tmpQuat);

  // Vùng chết ở cấp độ ma trận: rung nhẹ hơn ngưỡng -> đóng đinh 0 px toàn bộ dot
  if (
    originJump <= ANCHOR_DEADZONE_PX &&
    angleJumpDeg <= ANCHOR_DEADZONE_DEG &&
    scaleRatio <= 1 + ANCHOR_DEADZONE_SCALE
  ) {
    return true;
  }

  // Dịch chuyển mượt và đồng bộ tuyệt đối cho cả cụm dot
  const pAlpha = originJump > 22 ? POSE_POS_ALPHA_FAST : POSE_POS_ALPHA;
  const pFactor = clamp(1 - Math.pow(1 - pAlpha, dtAr * 60), 0, 1);
  const rFactor = clamp(1 - Math.pow(1 - POSE_ROT_ALPHA, dtAr * 60), 0, 1);
  const sFactor = clamp(1 - Math.pow(1 - POSE_SCALE_ALPHA, dtAr * 60), 0, 1);

  st.filteredPos.lerp(tmpPos, pFactor);
  if (st.filteredQuat.dot(tmpQuat) < 0) {
    tmpQuat.set(-tmpQuat.x, -tmpQuat.y, -tmpQuat.z, -tmpQuat.w);
  }
  st.filteredQuat.slerp(tmpQuat, rFactor);
  st.filteredScale.lerp(tmpScale, sFactor);
  st.filteredMatrix.compose(st.filteredPos, st.filteredQuat, st.filteredScale);

  tmpOrigin.copy(st.filteredPos).project(camera);
  st.lastOriginX = cRect.left + (tmpOrigin.x * 0.5 + 0.5) * cRect.width;
  st.lastOriginY = cRect.top + (-tmpOrigin.y * 0.5 + 0.5) * cRect.height;
  st.lastValidScale =
    (Math.abs(st.filteredScale.x) +
      Math.abs(st.filteredScale.y) +
      Math.abs(st.filteredScale.z)) /
    3;

  return true;
}

// Camera sắc nét tối đa 1920×1080 (Full HD), tự hạ 1280×720 nếu máy không hỗ trợ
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
      {
        ...constraints,
        video: {
          ...baseVideo,
          width: { ideal: CAM_WIDTH },
          height: { ideal: CAM_HEIGHT },
        },
      },
      {
        ...constraints,
        video: {
          ...baseVideo,
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
      },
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

    if (ONLY_OVERVIEW_MODE && overviewIdx !== null) {
      debugArLayer = "overview";
    }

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
      closeupStableSince: 0,
      lineEl,
      endDot,
      dotBtn,
      sx: null,
      sy: null,
      cardX: null,
      cardY: null,
      cardLocked: false,
      openDir: (Number(p.x) || 0) >= 0 ? -1 : 1,
      strokeProgress: 0,
    };
  });

  if (isDebug && dbgDotStatus) {
    const overlap = overviewIdx !== null && items.some((it) => it.targetIndex === overviewIdx);
    const hasNonZeroZ =
      FORCE_ZERO_Z &&
      items.some((it) => Math.abs(Number(it.data.z) || 0) > 0.01 || Math.abs(Number(it.data.oz) || 0) > 0.01);
    if (overviewIdx === null) {
      dbgDotStatus.hidden = false;
      dbgDotStatus.textContent =
        "Lưu ý: plants.json thiếu overviewTargetIndex: 0 nên chưa bật chế độ Toàn hồ.";
    } else if (overlap) {
      dbgDotStatus.hidden = false;
      dbgDotStatus.textContent =
        `Lưu ý: có loài trùng targetIndex với ảnh toàn hồ (#${overviewIdx}). Hãy đặt #0 = toàn hồ, loài = #1..#${items.length}.`;
    } else if (ONLY_OVERVIEW_MODE) {
      dbgDotStatus.hidden = false;
      dbgDotStatus.textContent = "Đang bật ONLY_OVERVIEW_MODE (khóa duy nhất ảnh Toàn hồ #0).";
    } else if (hasNonZeroZ) {
      dbgDotStatus.hidden = false;
      dbgDotStatus.textContent = "Phát hiện Z/oz khác 0 trong plants.json — bản v13 đã tự ép phẳng về 0 để chống văng dot.";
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
      if (it.cardLocked && cDist > CARD_LOCK_BREAK_PX) {
        it.cardLocked = false;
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

// 7. Khởi động Camera WebAR (v13: Full HD 1080p + maxTrack = 1 + lọc/kiểm duyệt ma trận 3D anchor)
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
  targetSwitchCount = 0;
  lastActiveTargetIdx = null;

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

    let uniqueIndices = [];
    if (ONLY_OVERVIEW_MODE && overviewIdx !== null) {
      uniqueIndices = [overviewIdx];
    } else {
      const indexSet = new Set(items.map((it) => it.targetIndex));
      if (overviewIdx !== null) indexSet.add(overviewIdx);
      uniqueIndices = [...indexSet].sort((a, b) => a - b);
      if (uniqueIndices.length === 0) uniqueIndices.push(0);
    }

    mindarThree = new MindARThree({
      container: arContainer,
      imageTargetSrc: targetUrl,
      maxTrack: 1, // Chỉ khóa 1 ảnh duy nhất mỗi lúc để dứt điểm tình trạng 2 ảnh đá nhau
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
        hasFilteredPose: false,
        filteredPos: new THREE.Vector3(),
        filteredQuat: new THREE.Quaternion(),
        filteredScale: new THREE.Vector3(1, 1, 1),
        filteredMatrix: new THREE.Matrix4(),
        lastRawPos: new THREE.Vector3(),
        lastRawQuat: new THREE.Quaternion(),
        hasRawPose: false,
        lastOriginX: null,
        lastOriginY: null,
        lastValidScale: null,
        spikeCount: 0,
        lastSpikeAt: 0,
        rejectedCount: 0,
        lastAngleDelta: 0,
        lastOriginDelta: 0,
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
            getEffectiveZ(it.data.z)
          );
          anchor.group.add(it.node);
        });

      if (overviewIdx !== null && idx === overviewIdx) {
        items.forEach((it) => {
          if (it.overviewNode) {
            it.overviewNode.position.set(
              Number(it.data.ox) || 0,
              Number(it.data.oy) || 0,
              getEffectiveZ(it.data.oz)
            );
            anchor.group.add(it.overviewNode);
          }
        });
      }

      anchor.onTargetFound = () => {
        if (lastActiveTargetIdx !== null && lastActiveTargetIdx !== idx) {
          targetSwitchCount += 1;
        }
        lastActiveTargetIdx = idx;
        state.isTracking = true;
        resetAnchorFilter(state);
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
        resetAnchorFilter(state);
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
      camera.updateMatrixWorld(true);
      camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
      const cRect = renderer.domElement.getBoundingClientRect();

      // Bước 1: Kiểm duyệt và lọc cứng ma trận 3D của mọi anchor đang tracking
      const validStates = new Map();
      for (const st of anchorsByIndex.values()) {
        if (!st.isTracking) continue;
        if (updateFilteredAnchorPose(st, camera, cRect, dtAr, now)) {
          validStates.set(st.idx, st);
        }
      }

      const ovSt = overviewIdx !== null ? validStates.get(overviewIdx) : null;
      const margin = isDebug ? 140 : 95;
      const vw = window.innerWidth;
      const vh = window.innerHeight;

      // Bước 2: Chiếu mọi dot từ cùng một ma trận đã khóa cứng (di chuyển thành 1 khối thống nhất)
      items.forEach((it) => {
        const closeSt = validStates.get(it.targetIndex);
        const closeLive = Boolean(closeSt && it.targetIndex !== overviewIdx);
        const ovLive = Boolean(ovSt && (it.overviewNode || it.targetIndex === overviewIdx));

        if (closeLive) {
          if (it.closeupStableSince === 0) it.closeupStableSince = now;
        } else {
          it.closeupStableSince = 0;
        }

        let targetState = null;
        let source = null;
        let px = 0;
        let py = 0;
        let pz = 0;

        if (
          closeLive &&
          (!ovLive ||
            it.activeSource === "closeup" ||
            now - it.closeupStableSince >= SOURCE_SWITCH_LOCK_MS)
        ) {
          targetState = closeSt;
          source = "closeup";
          px = Number(it.data.x) || 0;
          py = Number(it.data.y) || 0;
          pz = getEffectiveZ(it.data.z);
        } else if (ovLive) {
          targetState = ovSt;
          source = "overview";
          const useCloseCoords = it.targetIndex === overviewIdx;
          px = Number(useCloseCoords ? it.data.x : it.data.ox) || 0;
          py = Number(useCloseCoords ? it.data.y : it.data.oy) || 0;
          pz = getEffectiveZ(useCloseCoords ? it.data.z : it.data.oz);
        }

        if (!targetState) {
          it.isLiveNow = false;
          return;
        }

        tmpVec.set(px, py, pz).applyMatrix4(targetState.filteredMatrix).project(camera);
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

        it.activeSource = source;
        it.isLiveNow = true;
        it.lastSeenAt = now;
        it.sx = rawX;
        it.sy = rawY;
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
        st.frozenMatrix = st.isTracking
          ? (st.hasFilteredPose ? st.filteredMatrix.clone() : st.anchor.group.matrixWorld.clone())
          : null;
      }

      const ovSt = overviewIdx !== null ? anchorsByIndex.get(overviewIdx) : null;
      items.forEach((it) => {
        const closeSt = anchorsByIndex.get(it.targetIndex);
        if (closeSt && closeSt.wasFrozenTracking && it.targetIndex !== overviewIdx) {
          it.frozenSource = "closeup";
          it.frozenScreenX = it.sx;
          it.frozenScreenY = it.sy;
        } else if (ovSt && ovSt.wasFrozenTracking && (it.overviewNode || it.targetIndex === overviewIdx)) {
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
      resetAnchorFilter(st);
    }

    const now = performance.now();
    items.forEach((it) => {
      it.frozenSource = null;
      it.frozenScreenX = null;
      it.frozenScreenY = null;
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
        it.cardLocked = false;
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
  slZ.disabled = FORCE_ZERO_Z;

  const loadSelected = () => {
    const it = items.find((i) => i.data.id === select.value);
    if (!it) return;

    const useOverview = overviewIdx !== null && debugArLayer === "overview" && it.overviewNode;
    const x = Number(useOverview ? it.data.ox : it.data.x) || 0;
    const y = Number(useOverview ? it.data.oy : it.data.y) || 0;
    const z = Number(useOverview ? it.data.oz : it.data.z) || 0;
    slX.value = x;
    slY.value = y;
    slZ.value = FORCE_ZERO_Z ? 0 : z;
    valX.textContent = x.toFixed(3);
    valY.textContent = y.toFixed(3);
    valZ.textContent = FORCE_ZERO_Z ? "0.000 (đã khóa)" : z.toFixed(3);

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
    arLayerBtn.hidden = is2DMode || overviewIdx === null || (ONLY_OVERVIEW_MODE && overviewIdx !== null);

    if (is2DMode) {
      modeBadge.textContent = "Sơ đồ 2D (x2d / y2d)";
    } else if (overviewIdx !== null && debugArLayer === "overview") {
      modeBadge.textContent = "AR Toàn hồ (ox / oy)";
      arLayerBtn.textContent = "Sang: Cận (x,y)";
    } else {
      modeBadge.textContent = "AR Cận cụm (x / y)";
      arLayerBtn.textContent = "Sang: Toàn hồ (ox,oy)";
    }
    loadSelected();
  };

  arLayerBtn.addEventListener("click", () => {
    if (overviewIdx === null || ONLY_OVERVIEW_MODE) return;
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
    const vz = FORCE_ZERO_Z ? 0 : (parseFloat(slZ.value) || 0);
    valX.textContent = vx.toFixed(3);
    valY.textContent = vy.toFixed(3);
    valZ.textContent = FORCE_ZERO_Z ? "0.000 (đã khóa)" : vz.toFixed(3);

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
