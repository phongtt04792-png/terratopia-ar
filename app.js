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

// ============================================================================
// CẤU HÌNH BÁM CỨNG TỐI ƯU (v14 — PLANAR LOCK)
// ============================================================================
// 1) Độ phân giải camera: 1280×720 cân bằng giữa sắc nét và tốc độ bám mượt.
//    (Nếu máy đời mới rất mạnh muốn nét tối đa có thể đổi thành 1920 và 1080)
const CAM_WIDTH = 1280;
const CAM_HEIGHT = 720;

// 2) Đổi false -> true nếu đã căn đủ tọa độ Toàn hồ (ox, oy) để khóa duy nhất ảnh #0
//    (chấm dứt 100% hiện tượng nhảy dot do MindAR tự chuyển sang ảnh cận khác)
const ONLY_OVERVIEW_MODE = false;

// 3) Bộ lọc One Euro gốc của MindAR (giữ lọc chặt cả khi tay dịch chuyển nhẹ)
const TRACK_MIN_CF = 0.0001;
const TRACK_BETA = 0.005;      // Rất đằm khi dịch nhẹ; tăng lên 0.015 nếu thấy hơi trễ khi lia nhanh
const TRACK_WARMUP_FRAMES = 5; // Chặn nhận nhầm 1–4 frame lóa kính
const TRACK_MISS_FRAMES = 22;  // Chịu rung/nhòe nhẹ lâu hơn trước khi nhả ảnh

// 4) Kiểm duyệt hình học 2D (chặn các khung hình méo/lật do phản quang kính hồ)
const MIN_NORMAL_DOT = 0.30;        // Loại khung nghiêng sát cạnh
const MAX_ASPECT_DISTORTION = 1.38; // Loại khung bị co kéo lệch tỉ lệ ngang/dọc >38%
const MAX_SKEW_COS = 0.36;          // Loại khung bị xiên méo >21° so với góc vuông 90°
const MIN_TARGET_PX = 24;           // Loại khung nhỏ bất thường do nhiễu

// 5) Chặn nhảy đột biến (1–2 khung lỗi) nhưng bắt kịp ngay khi di chuyển thật
const MAX_CENTER_JUMP_PX = 125;
const MAX_SCALE_JUMP_RATIO = 1.30;
const MAX_ROLL_JUMP_DEG = 18;
const SPIKE_CONFIRM_FRAMES = 3;

// 6) Lọc tách biệt 4 bậc tự do: bám nhạy (X, Y), khóa lì độ phóng (Scale) & độ xoay (Roll)
const POS_MEDIAN_WIN = 3;
const SCALE_ROLL_MEDIAN_WIN = 5;
const POS_DEADZONE_PX = 1.6;
const POS_ALPHA_SLOW = 0.24;   // Dịch nhẹ 1.6–8px: cực êm, triệt rung tay
const POS_ALPHA_MED = 0.56;    // Dịch vừa 8–26px: bám sát theo cây
const POS_ALPHA_FAST = 0.86;   // Lia nhanh >26px: bám gần 1:1 không tụt lại
const SCALE_DEADZONE_RATIO = 0.014; // Chặn dot thở phồng/xẹp khi không tiến/lùi máy
const SCALE_ALPHA = 0.16;
const ROLL_DEADZONE_DEG = 1.1;      // Chặn dot lắc vòng cung khi dịch ngang/dọc
const ROLL_ALPHA = 0.14;

// 7) Đệm giữ dot ngắn khi chớp mắt & khóa chuyển nguồn Toàn hồ <-> Cận
const DOT_HOLD_MS = 650;
const DOT_HOLD_FADE_START_MS = 320;
const SOURCE_SWITCH_LOCK_MS = 650;

// 8) Khóa trễ khung chữ thông tin
const CARD_LOCK_BREAK_PX = 8.0;
const CARD_LOCK_SETTLE_PX = 2.0;
const CARD_FAST_ALPHA = 0.85;
const CARD_SLOW_ALPHA = 0.45;

// Tốc độ đường ziczac & bảng chúc mừng
const ZIGZAG_OPEN_DURATION = 0.55;
const ZIGZAG_CLOSE_DURATION = 0.28;
const CARD_REVEAL_PROGRESS = 0.65;
const CONGRATS_DURATION_MS = 3800;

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
let debugArLayer = "closeup"; // "closeup" (x,y) | "overview" (ox,oy)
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

const anchorsByIndex = new Map();
const discoveredIds = new Set();
const hiddenViewedIds = new Set();
let allDiscoveredNotified = false;

// Biến vector tái sử dụng tránh cấp phát bộ nhớ mỗi khung hình
const tmpO = new THREE.Vector3();
const tmpR = new THREE.Vector3();
const tmpU = new THREE.Vector3();
const tmpAxisX = new THREE.Vector3();
const tmpAxisY = new THREE.Vector3();
const tmpNormal = new THREE.Vector3();
const tmpCamDir = new THREE.Vector3();
const SVG_NS = "http://www.w3.org/2000/svg";

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function medianN(arr) {
  const n = arr.length;
  if (n === 0) return 0;
  if (n === 1) return arr[0];
  if (n === 2) return (arr[0] + arr[1]) * 0.5;
  const sorted = arr.slice().sort((a, b) => a - b);
  const mid = n >> 1;
  return n % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) * 0.5;
}

function wrapAngleDiff(target, current) {
  let d = target - current;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function wrapAngle(a) {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

// Chiếu điểm phẳng (px, py) từ khung 2D cứng (triệt tiêu hoàn toàn lật Pitch/Yaw)
function projectPlanarPoint(pose, px, py) {
  const cosR = Math.cos(pose.roll);
  const sinR = Math.sin(pose.roll);
  return {
    x: pose.cx + pose.scale * (px * cosR + py * sinR),
    y: pose.cy + pose.scale * (px * sinR - py * cosR),
  };
}

function resetAnchorFilter(st) {
  st.hasPose = false;
  st.fCx = 0;
  st.fCy = 0;
  st.fScale = 0;
  st.fRoll = 0;
  st.lastRawCx = null;
  st.lastRawCy = null;
  st.lastRawScale = null;
  st.lastRawRoll = null;
  st.histCx = [];
  st.histCy = [];
  st.histScale = [];
  st.histRoll = [];
  st.spikeCount = 0;
  st.lastSpikeAt = 0;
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

function getFrameInfoTag() {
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
    el("tankSubtitle").textContent = "DEBUG 2D v14 · Kéo x2d / y2d để đặt chấm chuẩn";
    return;
  }
  const active = [];
  let totalRej = 0;
  let activeScale = 0;
  let activeRollDeg = 0;
  for (const st of anchorsByIndex.values()) {
    totalRej += st.rejectedCount;
    if (isFrozen ? st.wasFrozenTracking : st.isTracking) {
      active.push(st.idx === overviewIdx ? `#${st.idx}(TOÀN)` : `#${st.idx}(CẬN)`);
      if (st.hasPose) {
        activeScale = st.fScale;
        activeRollDeg = THREE.MathUtils.radToDeg(st.fRoll);
      }
    }
  }
  const infoTag = getFrameInfoTag();
  if (active.length > 0) {
    el("tankSubtitle").textContent =
      `LIVE v14 ${active.join(",")} | sw:${targetSwitchCount} rej:${totalRej} sc:${Math.round(activeScale)} r:${activeRollDeg.toFixed(1)}°${infoTag}`;
  } else if (hasVisibleDotsOnScreen() && !isFrozen) {
    el("tankSubtitle").textContent = `HOLD v14 | sw:${targetSwitchCount} rej:${totalRej}${infoTag}`;
  } else if (isFrozen) {
    el("tankSubtitle").textContent = `GHIM v14 · Kéo thanh trượt đặt tọa độ phẳng${infoTag}`;
  } else {
    const ovNote = overviewIdx !== null ? `chờ #${overviewIdx}` : "không có overview";
    el("tankSubtitle").textContent =
      `DEBUG v14 · Chưa bắt ảnh (${ovNote})${ONLY_OVERVIEW_MODE ? " · CHỈ TOÀN HỒ" : ""}${infoTag}`;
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
  if (!it.frozenSource) return false;

  let pose = null;
  let px = 0;
  let py = 0;

  if (it.frozenSource === "closeup") {
    const st = anchorsByIndex.get(it.targetIndex);
    if (!st || !st.frozenPose) return false;
    pose = st.frozenPose;
    px = Number(it.data.x) || 0;
    py = Number(it.data.y) || 0;
  } else if (it.frozenSource === "overview" && overviewIdx !== null) {
    const ovSt = anchorsByIndex.get(overviewIdx);
    if (!ovSt || !ovSt.frozenPose) return false;
    pose = ovSt.frozenPose;
    const useCloseCoords = it.targetIndex === overviewIdx;
    px = Number(useCloseCoords ? it.data.x : it.data.ox) || 0;
    py = Number(useCloseCoords ? it.data.y : it.data.oy) || 0;
  } else {
    return false;
  }

  const pt = projectPlanarPoint(pose, px, py);
  it.sx = pt.x;
  it.sy = pt.y;
  return true;
}

// ============================================================================
// TRÍCH XUẤT & KHÓA CỨNG KHUNG PHẲNG 2D TỪ ANCHOR (TRIỆT TIÊU LẬT PITCH/YAW)
// ============================================================================
function updatePlanarAnchorPose(st, camera, cRect, dtAr, now) {
  const mat = st.anchor.group.matrixWorld;

  // Lấy 3 điểm chuẩn trên mặt phẳng ảnh gốc (Z = 0): Tâm, Cạnh phải, Cạnh trên
  tmpO.set(0, 0, 0).applyMatrix4(mat);
  tmpR.set(0.5, 0, 0).applyMatrix4(mat);
  tmpU.set(0, 0.5, 0).applyMatrix4(mat);

  // Kiểm tra hướng pháp tuyến (loại khung bị lật nghiêng sát cạnh)
  tmpAxisX.subVectors(tmpR, tmpO);
  tmpAxisY.subVectors(tmpU, tmpO);
  tmpNormal.crossVectors(tmpAxisX, tmpAxisY);
  if (tmpNormal.lengthSq() < 1e-10) {
    st.rejectedCount += 1;
    return st.hasPose;
  }
  tmpNormal.normalize();
  tmpCamDir.set(0, 0, -1).applyQuaternion(camera.quaternion).normalize();
  if (Math.abs(tmpNormal.dot(tmpCamDir)) < MIN_NORMAL_DOT) {
    st.rejectedCount += 1;
    return st.hasPose;
  }

  tmpO.project(camera);
  tmpR.project(camera);
  tmpU.project(camera);

  if (
    tmpO.z < -1 || tmpO.z > 1 ||
    tmpR.z < -1 || tmpR.z > 1 ||
    tmpU.z < -1 || tmpU.z > 1 ||
    !Number.isFinite(tmpO.x) || !Number.isFinite(tmpO.y) ||
    !Number.isFinite(tmpR.x) || !Number.isFinite(tmpR.y) ||
    !Number.isFinite(tmpU.x) || !Number.isFinite(tmpU.y)
  ) {
    st.rejectedCount += 1;
    return st.hasPose;
  }

  const rawCx = cRect.left + (tmpO.x * 0.5 + 0.5) * cRect.width;
  const rawCy = cRect.top + (-tmpO.y * 0.5 + 0.5) * cRect.height;
  const rx = cRect.left + (tmpR.x * 0.5 + 0.5) * cRect.width;
  const ry = cRect.top + (-tmpR.y * 0.5 + 0.5) * cRect.height;
  const ux = cRect.left + (tmpU.x * 0.5 + 0.5) * cRect.width;
  const uy = cRect.top + (-tmpU.y * 0.5 + 0.5) * cRect.height;

  const vrx = rx - rawCx;
  const vry = ry - rawCy;
  const vux = ux - rawCx;
  const vuy = uy - rawCy;

  const lenR = Math.hypot(vrx, vry);
  const lenU = Math.hypot(vux, vuy);
  if (lenR < MIN_TARGET_PX || lenU < MIN_TARGET_PX) {
    st.rejectedCount += 1;
    return st.hasPose;
  }

  // Kiểm duyệt độ méo hình học: loại bỏ khung bị phản quang kính kéo méo hoặc lật gương
  const aspectDistortion = Math.max(lenR / lenU, lenU / lenR);
  const cosOrtho = Math.abs((vrx * vux + vry * vuy) / (lenR * lenU));
  const cross2D = vrx * vuy - vry * vux; // Phải < 0 vì trục Y màn hình hướng xuống
  if (aspectDistortion > MAX_ASPECT_DISTORTION || cosOrtho > MAX_SKEW_COS || cross2D >= 0) {
    st.rejectedCount += 1;
    return st.hasPose;
  }

  // Quy đổi về 4 thông số cứng thuần 2D (tâm X, tâm Y, kích thước tổng, góc xoay phẳng)
  const rawScale = lenR + lenU;
  const dirX = vrx / lenR + (-vuy) / lenU;
  const dirY = vry / lenR + vux / lenU;
  const rawRoll = Math.atan2(dirY, dirX);

  // Khung hợp lệ đầu tiên: khởi tạo ngay
  if (!st.hasPose) {
    st.fCx = rawCx;
    st.fCy = rawCy;
    st.fScale = rawScale;
    st.fRoll = rawRoll;
    st.lastRawCx = rawCx;
    st.lastRawCy = rawCy;
    st.lastRawScale = rawScale;
    st.lastRawRoll = rawRoll;
    st.histCx = [rawCx];
    st.histCy = [rawCy];
    st.histScale = [rawScale];
    st.histRoll = [rawRoll];
    st.spikeCount = 0;
    st.hasPose = true;
    return true;
  }

  // Chống đếm trùng cùng 1 khung hình camera trên màn hình 120Hz
  const rawChanged =
    Math.hypot(rawCx - st.lastRawCx, rawCy - st.lastRawCy) > 0.05 ||
    Math.abs(rawScale - st.lastRawScale) > 0.05 ||
    Math.abs(wrapAngleDiff(rawRoll, st.lastRawRoll)) > 0.0005;

  if (!rawChanged) return true;

  const centerJump = Math.hypot(rawCx - st.fCx, rawCy - st.fCy);
  const scaleRatio = Math.max(rawScale / st.fScale, st.fScale / rawScale);
  const rollJumpDeg = Math.abs(THREE.MathUtils.radToDeg(wrapAngleDiff(rawRoll, st.fRoll)));

  // Chặn khung nhảy đột biến (1–2 frame nhiễu)
  if (
    centerJump > MAX_CENTER_JUMP_PX ||
    scaleRatio > MAX_SCALE_JUMP_RATIO ||
    rollJumpDeg > MAX_ROLL_JUMP_DEG
  ) {
    if (now - st.lastSpikeAt >= 28) {
      st.spikeCount += 1;
      st.lastSpikeAt = now;
    }
    st.rejectedCount += 1;
    if (st.spikeCount < SPIKE_CONFIRM_FRAMES) {
      return true;
    }
    // Xác nhận di chuyển nhanh thật -> khóa ngay vị trí mới
    st.fCx = rawCx;
    st.fCy = rawCy;
    st.fScale = rawScale;
    st.fRoll = rawRoll;
    st.lastRawCx = rawCx;
    st.lastRawCy = rawCy;
    st.lastRawScale = rawScale;
    st.lastRawRoll = rawRoll;
    st.histCx = [rawCx];
    st.histCy = [rawCy];
    st.histScale = [rawScale];
    st.histRoll = [rawRoll];
    st.spikeCount = 0;
    return true;
  }

  st.spikeCount = 0;
  st.lastRawCx = rawCx;
  st.lastRawCy = rawCy;
  st.lastRawScale = rawScale;
  st.lastRawRoll = rawRoll;

  // Đẩy vào cửa sổ trung vị (khi lia nhanh thì xóa đuôi vị trí để bám sát tức thì)
  if (centerJump > 26) {
    st.histCx = [rawCx];
    st.histCy = [rawCy];
  } else {
    st.histCx.push(rawCx);
    st.histCy.push(rawCy);
    if (st.histCx.length > POS_MEDIAN_WIN) st.histCx.shift();
    if (st.histCy.length > POS_MEDIAN_WIN) st.histCy.shift();
  }

  const unwrappedRoll = st.fRoll + wrapAngleDiff(rawRoll, st.fRoll);
  st.histScale.push(rawScale);
  st.histRoll.push(unwrappedRoll);
  if (st.histScale.length > SCALE_ROLL_MEDIAN_WIN) st.histScale.shift();
  if (st.histRoll.length > SCALE_ROLL_MEDIAN_WIN) st.histRoll.shift();

  const medCx = medianN(st.histCx);
  const medCy = medianN(st.histCy);
  const medScale = medianN(st.histScale);
  const medRoll = medianN(st.histRoll);

  // 1) Cập nhật vị trí (X, Y): bám linh hoạt theo tốc độ tay
  const posDist = Math.hypot(medCx - st.fCx, medCy - st.fCy);
  if (posDist > POS_DEADZONE_PX) {
    const pAlpha =
      posDist > 26 ? POS_ALPHA_FAST : posDist > 8 ? POS_ALPHA_MED : POS_ALPHA_SLOW;
    const pFactor = clamp(1 - Math.pow(1 - pAlpha, dtAr * 60), 0, 1);
    st.fCx += (medCx - st.fCx) * pFactor;
    st.fCy += (medCy - st.fCy) * pFactor;
  }

  // 2) Cập nhật độ phóng (Scale): khóa lì chống phồng/xẹp khi dịch trái/phải/lên/xuống
  const scaleDiffRatio = Math.abs(medScale - st.fScale) / st.fScale;
  if (scaleDiffRatio > SCALE_DEADZONE_RATIO) {
    const sFactor = clamp(1 - Math.pow(1 - SCALE_ALPHA, dtAr * 60), 0, 1);
    st.fScale += (medScale - st.fScale) * sFactor;
  }

  // 3) Cập nhật độ xoay phẳng (Roll): khóa lì chống lắc vòng cung
  const rollDiff = wrapAngleDiff(medRoll, st.fRoll);
  if (Math.abs(THREE.MathUtils.radToDeg(rollDiff)) > ROLL_DEADZONE_DEG) {
    const rFactor = clamp(1 - Math.pow(1 - ROLL_ALPHA, dtAr * 60), 0, 1);
    st.fRoll = wrapAngle(st.fRoll + rollDiff * rFactor);
  }

  return true;
}

// Camera HD 1280×720 sắc nét & giữ tốc độ tracking cao + lấy nét liên tục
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
      overviewNode: hasOverviewNode,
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
      dbgDotStatus.textContent = "Đang bật ONLY_OVERVIEW_MODE (khóa cứng duy nhất ảnh Toàn hồ #0).";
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

// 7. Khởi động Camera WebAR (v14: Khóa Phẳng Cứng + MindAR beta=0.005 + HD 720p mượt)
async function startAR() {
  if (!tankData) {
    statusText.textContent = "Chưa tải được dữ liệu plants.json.";
    return;
  }

  startBtn.disabled = true;
  arContainer.innerHTML = "";
  anchorsByIndex.clear();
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
      maxTrack: 1,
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
        hasPose: false,
        fCx: 0,
        fCy: 0,
        fScale: 0,
        fRoll: 0,
        lastRawCx: null,
        lastRawCy: null,
        lastRawScale: null,
        lastRawRoll: null,
        histCx: [],
        histCy: [],
        histScale: [],
        histRoll: [],
        spikeCount: 0,
        lastSpikeAt: 0,
        rejectedCount: 0,
        frozenPose: null,
        wasFrozenTracking: false,
      };
      anchorsByIndex.set(idx, state);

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

      // Bước 1: Trích xuất khung 2D cứng (tâm, kích thước, độ xoay phẳng) cho mọi anchor đang tracking
      const validStates = new Map();
      for (const st of anchorsByIndex.values()) {
        if (!st.isTracking) continue;
        if (updatePlanarAnchorPose(st, camera, cRect, dtAr, now)) {
          validStates.set(st.idx, st);
        }
      }

      const ovSt = overviewIdx !== null ? validStates.get(overviewIdx) : null;
      const margin = isDebug ? 140 : 95;
      const vw = window.innerWidth;
      const vh = window.innerHeight;

      // Bước 2: Đặt tất cả dot theo cùng một khung phẳng cứng (dính chặt thành 1 khối thống nhất)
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
        } else if (ovLive) {
          targetState = ovSt;
          source = "overview";
          const useCloseCoords = it.targetIndex === overviewIdx;
          px = Number(useCloseCoords ? it.data.x : it.data.ox) || 0;
          py = Number(useCloseCoords ? it.data.y : it.data.oy) || 0;
        }

        if (!targetState) {
          it.isLiveNow = false;
          return;
        }

        const pt = projectPlanarPoint(
          {
            cx: targetState.fCx,
            cy: targetState.fCy,
            scale: targetState.fScale,
            roll: targetState.fRoll,
          },
          px,
          py
        );

        if (pt.x < -margin || pt.x > vw + margin || pt.y < -margin || pt.y > vh + margin) {
          it.isLiveNow = false;
          return;
        }

        it.activeSource = source;
        it.isLiveNow = true;
        it.lastSeenAt = now;
        it.sx = pt.x;
        it.sy = pt.y;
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

    for (const st of anchorsByIndex.values()) {
      st.wasFrozenTracking = st.isTracking && st.hasPose;
      st.frozenPose = st.wasFrozenTracking
        ? { cx: st.fCx, cy: st.fCy, scale: st.fScale, roll: st.fRoll }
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

    freezeBtn.textContent = "Tiếp tục quét";
    freezeBtn.classList.add("active");
    setOverlayVisible(true);
    scanHint.hidden = true;
    showToast("Đã ghim khung hình · Chạm chấm để đọc thoải mái", 2400);
    updateDebugSubtitle();
  } else {
    freezeCanvas.hidden = true;
    isFrozen = false;

    for (const st of anchorsByIndex.values()) {
      st.frozenPose = null;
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
  slZ.disabled = true;

  const loadSelected = () => {
    const it = items.find((i) => i.data.id === select.value);
    if (!it) return;

    const useOverview = overviewIdx !== null && debugArLayer === "overview" && it.overviewNode;
    const x = Number(useOverview ? it.data.ox : it.data.x) || 0;
    const y = Number(useOverview ? it.data.oy : it.data.y) || 0;
    slX.value = x;
    slY.value = y;
    slZ.value = 0;
    valX.textContent = x.toFixed(3);
    valY.textContent = y.toFixed(3);
    valZ.textContent = "0.000 (khóa phẳng)";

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
    valX.textContent = vx.toFixed(3);
    valY.textContent = vy.toFixed(3);
    valZ.textContent = "0.000 (khóa phẳng)";

    if (overviewIdx !== null && debugArLayer === "overview" && it.overviewNode) {
      it.data.ox = vx;
      it.data.oy = vy;
      it.data.oz = 0;
    } else {
      it.data.x = vx;
      it.data.y = vy;
      it.data.z = 0;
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
  [slX, slY].forEach((s) => s.addEventListener("input", applyArSliders));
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
