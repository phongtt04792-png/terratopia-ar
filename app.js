const params = new URLSearchParams(window.location.search);
const tankId = params.get("ho") || "1";
const isDebug = params.get("debug") === "1";

const el = (id) => document.getElementById(id);
const inAppWarning = el("inAppWarning");
const startScreen = el("startScreen");
const startBtn = el("startBtn");
const openDirectBtn = el("openDirectBtn");
const statusText = el("statusText");

const cameraStage = el("cameraStage");
const cameraVideo = el("cameraVideo");
const scanFreezeCanvas = el("scanFreezeCanvas");
const viewfinder = el("viewfinder");
const scanOverlay = el("scanOverlay");
const scanStatusText = el("scanStatusText");
const cameraControls = el("cameraControls");
const shutterBtn = el("shutterBtn");
const skipCameraBtn = el("skipCameraBtn");

const overviewStage = el("overviewStage");
const overviewBg = el("overviewBg");
const overviewImg = el("overviewImg");

const closeupStage = el("closeupStage");
const closeupBg = el("closeupBg");
const closeupImg = el("closeupImg");

const svgLayer = el("svgLayer");
const dotsLayer = el("dotsLayer");
const hudTop = el("hudTop");
const progressBadge = el("progressBadge");
const rescanBtn = el("rescanBtn");
const plantCard = el("plantCard");
const closeCardBtn = el("closeCard");
const backBtn = el("backBtn");
const plantToast = el("plantToast");
const congratsModal = el("congratsModal");
const congratsDesc = el("congratsDesc");
const congratsTimerBar = el("congratsTimerBar");

// Tốc độ đường ziczac & hiệu ứng chuyển cảnh
const ZIGZAG_OPEN_DURATION = 0.55;
const ZIGZAG_CLOSE_DURATION = 0.28;
const CARD_REVEAL_PROGRESS = 0.65;
const CONGRATS_DURATION_MS = 4800; // Khớp 4.8s trong styles.css
const SCAN_EFFECT_MS = 920;
const ZOOM_TRANSITION_MS = 480;
const SESSION_CACHE_KEY = Date.now();
const SVG_NS = "http://www.w3.org/2000/svg";

let tankData = null;
let items = [];
let cameraStream = null;

// Trạng thái màn hình: "start" | "camera" | "overview" | "closeup"
let viewMode = "start";
let activeCloseupId = null;
let isCardVisible = false;
let isTransitioning = false;
let allDiscoveredNotified = false;

const completedIds = new Set();

let lastFrameTime = performance.now();
let toastTimer = null;
let congratsTimer = null;
let congratsHideTimer = null;
let closeupRevealTimer = null;
let transitionUnlockTimer = null;
let syncDebugUI = null;

let closeupLineEl = null;
let closeupEndDot = null;
let closeupStrokeProgress = 0;
let closeupOpenDir = 1;

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function numOr(val, fallback) {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function gentleVibrate(ms = 12) {
  try {
    if (!isDebug && navigator.vibrate) navigator.vibrate(ms);
  } catch {
    // Bỏ qua trên thiết bị không hỗ trợ
  }
}

function withCache(url) {
  if (!url) return "";
  return url.includes("?") ? url : `${url}?v=${SESSION_CACHE_KEY}`;
}

function getRenderedImageRect(img) {
  if (!img || !img.complete || !img.naturalWidth || !img.naturalHeight) return null;
  const box = img.getBoundingClientRect();
  if (box.width <= 0 || box.height <= 0) return null;
  const imgRatio = img.naturalWidth / img.naturalHeight;
  const boxRatio = box.width / box.height;
  let drawW, drawH, offsetX, offsetY;
  if (imgRatio > boxRatio) {
    drawW = box.width;
    drawH = box.width / imgRatio;
    offsetX = 0;
    offsetY = (box.height - drawH) * 0.5;
  } else {
    drawH = box.height;
    drawW = box.height * imgRatio;
    offsetX = (box.width - drawW) * 0.5;
    offsetY = 0;
  }
  return {
    left: box.left + offsetX,
    top: box.top + offsetY,
    width: drawW,
    height: drawH,
  };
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
  clearTimeout(congratsTimer);
  clearTimeout(congratsHideTimer);

  congratsDesc.textContent = `Bạn đã khám phá trọn vẹn toàn bộ ${items.length} loài trong ${tankData.title}.`;
  congratsModal.hidden = false;
  congratsTimerBar.classList.remove("is-running");
  void congratsModal.offsetWidth;
  congratsModal.classList.add("is-open");
  congratsTimerBar.classList.add("is-running");
  gentleVibrate(24);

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
    progressBadge.textContent = `${completedIds.size}/${items.length} · Xem lại`;
    progressBadge.classList.add("is-done");
  } else {
    progressBadge.textContent = `${completedIds.size}/${items.length} loài`;
    progressBadge.classList.remove("is-done");
  }
}

function resetDiscovery() {
  completedIds.clear();
  allDiscoveredNotified = false;
  hideCongratsModal();
  items.forEach((it) => {
    it.dotBtn.classList.remove("is-completed");
  });
  updateProgressBadge();
  showToast("Đã làm mới · Bạn có thể khám phá lại toàn bộ hồ", 2400);
}

progressBadge.addEventListener("click", (e) => {
  e.stopPropagation();
  if (!isDebug && allDiscoveredNotified) {
    if (viewMode === "closeup") {
      returnToOverview({ markCurrentDone: false, resetAfter: true });
    } else {
      resetDiscovery();
    }
  }
});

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
    el("tankSubtitle").textContent = tankData.subtitle || "Chạm từng chấm để khám phá cận cảnh";

    const overviewSrc = withCache(tankData.photo2d);
    overviewImg.src = overviewSrc;
    overviewBg.src = overviewSrc;

    buildOverlayElements();
    preloadCloseupImages();
    updateProgressBadge();
    startBtn.disabled = false;

    if (isDebug) {
      setupDebugPanel();
      enterOverviewStage({ instant: true });
    }

    requestAnimationFrame(animateLoop);
  } catch (err) {
    statusText.textContent = `Lỗi đọc plants.json (${err.message}). Kiểm tra dấu phẩy hoặc dấu ngoặc.`;
    console.error(err);
  }
}

function preloadCloseupImages() {
  items.forEach((it) => {
    if (it.data.closeup) {
      const img = new Image();
      img.decoding = "async";
      img.src = withCache(it.data.closeup);
    }
  });
}

// 3. Tạo các chấm dot + 1 đường ziczac cho cảnh cận
function buildOverlayElements() {
  svgLayer.innerHTML = "";
  dotsLayer.innerHTML = "";

  closeupLineEl = document.createElementNS(SVG_NS, "polyline");
  closeupLineEl.setAttribute("class", "callout-line");
  closeupLineEl.style.opacity = "0";

  closeupEndDot = document.createElementNS(SVG_NS, "circle");
  closeupEndDot.setAttribute("class", "callout-end-dot");
  closeupEndDot.setAttribute("r", "2.8");
  closeupEndDot.style.opacity = "0";

  svgLayer.append(closeupLineEl, closeupEndDot);

  const dotSrc = withCache(tankData.dotImage || "./images/dot.png");

  items = tankData.plants.map((p, idx) => {
    if (!Number.isFinite(Number(p.x2d))) p.x2d = 50;
    if (!Number.isFinite(Number(p.y2d))) p.y2d = 50;
    if (!Number.isFinite(Number(p.cx))) p.cx = 50;
    if (!Number.isFinite(Number(p.cy))) p.cy = 50;

    const dotBtn = document.createElement("button");
    dotBtn.type = "button";
    dotBtn.className = "plant-dot";
    dotBtn.style.setProperty("--pop-delay", `${idx * 65}ms`);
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
    icon.src = dotSrc;
    icon.alt = "";
    icon.decoding = "async";
    icon.onerror = () => {
      icon.hidden = true;
      fallback.hidden = false;
    };

    inner.append(pulse, icon, fallback);
    dotBtn.appendChild(inner);

    if (isDebug) {
      const tag = document.createElement("span");
      tag.className = "dot-debug-tag";
      tag.textContent = `${idx + 1}. ${p.name}`;
      dotBtn.appendChild(tag);
    }

    dotBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      handleDotTap(p.id);
    });

    dotsLayer.appendChild(dotBtn);

    return {
      data: p,
      dotBtn,
      sx: null,
      sy: null,
    };
  });
}

// 4. Camera thật -> Chụp ảnh -> Tia laser phân tích -> Hiện toàn hồ 8 dot
async function openCameraStage() {
  if (!tankData) return;
  statusText.textContent = "";
  startBtn.disabled = true;

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    statusText.textContent = "Trình duyệt không hỗ trợ camera, chuyển thẳng sang bản đồ hồ...";
    setTimeout(() => enterOverviewStage({ instant: false }), 700);
    return;
  }

  try {
    const constraintsList = [
      { video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false },
      { video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false },
      { video: { facingMode: "environment" }, audio: false },
      { video: true, audio: false },
    ];

    let stream = null;
    for (const c of constraintsList) {
      try {
        stream = await navigator.mediaDevices.getUserMedia(c);
        break;
      } catch (err) {
        if (err && (err.name === "NotAllowedError" || err.name === "PermissionDeniedError")) {
          throw err;
        }
      }
    }
    if (!stream) throw new Error("Không mở được luồng camera.");

    cameraStream = stream;
    cameraVideo.srcObject = stream;
    await cameraVideo.play().catch(() => {});

    try {
      const track = stream.getVideoTracks()[0];
      if (track && track.getCapabilities && track.applyConstraints) {
        const caps = track.getCapabilities() || {};
        const adv = {};
        if (Array.isArray(caps.focusMode) && caps.focusMode.includes("continuous")) adv.focusMode = "continuous";
        if (Array.isArray(caps.exposureMode) && caps.exposureMode.includes("continuous")) adv.exposureMode = "continuous";
        if (Object.keys(adv).length > 0) track.applyConstraints({ advanced: [adv] }).catch(() => {});
      }
    } catch {
      // Bỏ qua
    }

    stopAllTransitions();
    startScreen.hidden = true;
    hudTop.hidden = true;
    overviewStage.hidden = true;
    closeupStage.hidden = true;
    backBtn.hidden = true;
    backBtn.classList.remove("is-visible");
    plantCard.classList.remove("is-open");
    svgLayer.classList.remove("is-visible");
    dotsLayer.classList.remove("is-visible");

    scanFreezeCanvas.hidden = true;
    scanOverlay.hidden = true;
    scanOverlay.classList.remove("is-scanning");
    viewfinder.classList.remove("is-hidden");
    cameraControls.classList.remove("is-hidden");

    cameraStage.hidden = false;
    viewMode = "camera";
    startBtn.disabled = false;
  } catch (err) {
    console.error(err);
    startBtn.disabled = false;
    statusText.textContent = "Chưa có quyền camera. Bạn có thể cấp quyền hoặc bấm 'Xem thẳng bản đồ hồ'.";
  }
}

function stopCameraStream() {
  if (cameraStream) {
    cameraStream.getTracks().forEach((t) => t.stop());
    cameraStream = null;
  }
  cameraVideo.srcObject = null;
}

function captureAndScanPhoto() {
  if (viewMode !== "camera" || isTransitioning) return;
  isTransitioning = true;
  gentleVibrate(16);

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  scanFreezeCanvas.width = vw * dpr;
  scanFreezeCanvas.height = vh * dpr;
  const ctx = scanFreezeCanvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = "#070d09";
  ctx.fillRect(0, 0, vw, vh);

  if (cameraVideo.readyState >= 2 && cameraVideo.videoWidth > 0) {
    const vidRatio = cameraVideo.videoWidth / cameraVideo.videoHeight;
    const scrRatio = vw / vh;
    let drawW = vw;
    let drawH = vh;
    let ox = 0;
    let oy = 0;
    if (vidRatio > scrRatio) {
      drawH = vh;
      drawW = vh * vidRatio;
      ox = (vw - drawW) * 0.5;
    } else {
      drawW = vw;
      drawH = vw / vidRatio;
      oy = (vh - drawH) * 0.5;
    }
    ctx.drawImage(cameraVideo, ox, oy, drawW, drawH);
  }

  scanFreezeCanvas.hidden = false;
  viewfinder.classList.add("is-hidden");
  cameraControls.classList.add("is-hidden");
  stopCameraStream();

  scanStatusText.textContent = `Đang định vị ${items.length} loài trong hồ...`;
  scanOverlay.hidden = false;
  scanOverlay.classList.remove("is-scanning");
  void scanOverlay.offsetWidth;
  scanOverlay.classList.add("is-scanning");

  setTimeout(() => {
    isTransitioning = false;
    enterOverviewStage({ instant: false, fromScan: true });
  }, SCAN_EFFECT_MS);
}

// 5. Mở màn hình Toàn hồ với các chấm dot
function enterOverviewStage({ instant = false, fromScan = false } = {}) {
  stopCameraStream();
  stopAllTransitions();

  viewMode = "overview";
  activeCloseupId = null;
  isCardVisible = false;
  closeupStrokeProgress = 0;

  startScreen.hidden = true;
  cameraStage.hidden = true;
  closeupStage.hidden = true;
  closeupStage.classList.remove("is-active");
  backBtn.hidden = true;
  backBtn.classList.remove("is-visible");
  plantCard.classList.remove("is-open");
  closeupLineEl.style.opacity = "0";
  closeupEndDot.style.opacity = "0";

  hudTop.hidden = false;
  rescanBtn.hidden = isDebug;
  el("tankSubtitle").textContent = isDebug
    ? "DEBUG · Chạm lên ảnh toàn hồ để đặt chấm"
    : tankData.subtitle || "Chạm từng chấm để xem cận cảnh loài";

  overviewStage.hidden = false;
  overviewStage.style.transformOrigin = "50% 50%";
  overviewStage.classList.remove("is-zoomed-in");

  if (!instant) {
    overviewStage.classList.add("is-entering");
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        overviewStage.classList.remove("is-entering");
      });
    });
  } else {
    overviewStage.classList.remove("is-entering");
  }

  svgLayer.classList.remove("is-visible");
  dotsLayer.classList.add("is-visible");

  items.forEach((it) => {
    const done = !isDebug && completedIds.has(it.data.id);
    it.dotBtn.classList.remove("is-active");
    it.dotBtn.classList.toggle("is-completed", done);
    it.dotBtn.classList.toggle("is-ready", !done);
  });

  if (fromScan && !isDebug) {
    gentleVibrate(12);
    const remaining = items.length - completedIds.size;
    showToast(`Đã nhận diện ${remaining} loài · Chạm chấm bất kỳ để phóng cận`, 2800);
  }
}

// 6. Chạm dot
function handleDotTap(plantId) {
  if (isTransitioning) return;

  if (isDebug) {
    if (syncDebugUI) syncDebugUI(plantId);
    return;
  }

  if (viewMode === "overview") {
    if (completedIds.has(plantId)) return;
    openCloseupScene(plantId);
  } else if (viewMode === "closeup" && activeCloseupId === plantId) {
    toggleCloseupCard();
  }
}

// 7. Chuyển cảnh Zoom-in sang ảnh cận cảnh + vẽ đường ziczac + mở thẻ + nút Back
function openCloseupScene(plantId, { instant = false } = {}) {
  const item = items.find((it) => it.data.id === plantId);
  if (!item) return;

  stopAllTransitions();
  isTransitioning = !instant;
  activeCloseupId = plantId;
  viewMode = "closeup";
  isCardVisible = false;
  closeupStrokeProgress = 0;
  hideToast();
  gentleVibrate(12);

  const vw = window.innerWidth || 1;
  const vh = window.innerHeight || 1;
  const oxPct = item.sx !== null ? clamp((item.sx / vw) * 100, 5, 95) : numOr(item.data.x2d, 50);
  const oyPct = item.sy !== null ? clamp((item.sy / vh) * 100, 5, 95) : numOr(item.data.y2d, 50);
  overviewStage.style.transformOrigin = `${oxPct.toFixed(1)}% ${oyPct.toFixed(1)}%`;

  const rawCloseup = item.data.closeup || tankData.photo2d;
  const closeupSrc = withCache(rawCloseup);
  closeupImg.src = closeupSrc;
  closeupBg.src = closeupSrc;

  el("cardName").textContent = item.data.name;
  el("cardSci").textContent = item.data.scientific || "";
  el("cardNote").textContent = item.data.note || "";
  plantCard.classList.remove("is-open");

  el("tankSubtitle").textContent = isDebug
    ? `DEBUG Cận cảnh · ${item.data.name}`
    : `${item.data.name} · Cận cảnh`;

  dotsLayer.classList.remove("is-visible");
  svgLayer.classList.remove("is-visible");
  closeupLineEl.style.opacity = "0";
  closeupEndDot.style.opacity = "0";

  closeupStage.hidden = false;
  if (instant) {
    overviewStage.classList.add("is-zoomed-in");
    closeupStage.classList.add("is-active");
    revealCloseupOverlay(item);
  } else {
    requestAnimationFrame(() => {
      overviewStage.classList.add("is-zoomed-in");
      closeupStage.classList.add("is-active");
    });

    closeupRevealTimer = setTimeout(() => {
      isTransitioning = false;
      revealCloseupOverlay(item);
    }, ZOOM_TRANSITION_MS);
  }
}

function revealCloseupOverlay(item) {
  if (viewMode !== "closeup" || activeCloseupId !== item.data.id) return;

  items.forEach((it) => {
    const isCurrent = it.data.id === item.data.id;
    it.dotBtn.classList.remove("is-completed");
    it.dotBtn.classList.toggle("is-ready", isCurrent);
    it.dotBtn.classList.toggle("is-active", isCurrent);
  });

  dotsLayer.classList.add("is-visible");

  if (!isDebug) {
    closeupOpenDir = numOr(item.data.cx, 50) >= 52 ? -1 : 1;
    closeupStrokeProgress = 0;
    isCardVisible = true;
    svgLayer.classList.add("is-visible");

    backBtn.hidden = false;
    requestAnimationFrame(() => {
      backBtn.classList.add("is-visible");
    });
  }
}

function toggleCloseupCard() {
  if (viewMode !== "closeup" || isDebug) return;
  isCardVisible = !isCardVisible;
  if (!isCardVisible) {
    plantCard.classList.remove("is-open");
  }
}

closeupStage.addEventListener("click", (e) => {
  if (isDebug || viewMode !== "closeup" || isTransitioning) return;
  if (e.target.closest("#plantCard, #backBtn, #hudTop, .plant-dot")) return;
  toggleCloseupCard();
});

closeCardBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  isCardVisible = false;
  plantCard.classList.remove("is-open");
});

// 8. Nút mũi tên Back góc dưới phải -> Zoom ngược về Toàn hồ & ẩn loài vừa xem
function returnToOverview({ markCurrentDone = true, resetAfter = false } = {}) {
  if (viewMode !== "closeup" || isTransitioning) return;

  stopAllTransitions();
  isTransitioning = true;
  gentleVibrate(10);

  const finishedId = activeCloseupId;
  const finishedItem = items.find((it) => it.data.id === finishedId);

  isCardVisible = false;
  plantCard.classList.remove("is-open");
  backBtn.classList.remove("is-visible");
  svgLayer.classList.remove("is-visible");
  dotsLayer.classList.remove("is-visible");

  let newlyCompletedAll = false;
  if (markCurrentDone && !isDebug && finishedId && !completedIds.has(finishedId)) {
    completedIds.add(finishedId);
    if (completedIds.size >= items.length && items.length > 0 && !allDiscoveredNotified) {
      allDiscoveredNotified = true;
      newlyCompletedAll = true;
    }
    updateProgressBadge();
  }

  closeupStage.classList.remove("is-active");
  overviewStage.hidden = false;
  requestAnimationFrame(() => {
    overviewStage.classList.remove("is-zoomed-in");
  });

  transitionUnlockTimer = setTimeout(() => {
    closeupStage.hidden = true;
    backBtn.hidden = true;
    closeupStrokeProgress = 0;
    closeupLineEl.style.opacity = "0";
    closeupEndDot.style.opacity = "0";

    viewMode = "overview";
    activeCloseupId = null;
    isTransitioning = false;

    el("tankSubtitle").textContent = isDebug
      ? "DEBUG · Chạm lên ảnh toàn hồ để đặt chấm"
      : tankData.subtitle || "Chạm từng chấm để xem cận cảnh loài";

    if (resetAfter) {
      resetDiscovery();
    }

    items.forEach((it) => {
      const done = !isDebug && completedIds.has(it.data.id);
      it.dotBtn.classList.remove("is-active");
      it.dotBtn.classList.toggle("is-completed", done);
      it.dotBtn.classList.toggle("is-ready", !done);
    });
    dotsLayer.classList.add("is-visible");

    if (!isDebug && !resetAfter) {
      if (newlyCompletedAll) {
        setTimeout(() => showCongratsModal(), 260);
      } else if (finishedItem && completedIds.size < items.length) {
        const remaining = items.length - completedIds.size;
        showToast(`Đã xem ${finishedItem.data.name} · Còn ${remaining} loài nữa`, 2200);
      }
    }
  }, ZOOM_TRANSITION_MS);
}

backBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  returnToOverview({ markCurrentDone: true });
});

function stopAllTransitions() {
  clearTimeout(closeupRevealTimer);
  clearTimeout(transitionUnlockTimer);
  isTransitioning = false;
}

// 9. Vòng lặp 60fps: ghim tọa độ dot theo khung ảnh & vẽ đường ziczac
function updateCloseupZigzag(item, dt, vw, vh) {
  const target = isCardVisible && !isDebug ? 1 : 0;
  const openSpeed = 1 / ZIGZAG_OPEN_DURATION;
  const closeSpeed = 1 / ZIGZAG_CLOSE_DURATION;

  if (closeupStrokeProgress < target) {
    closeupStrokeProgress = Math.min(target, closeupStrokeProgress + dt * openSpeed);
  } else if (closeupStrokeProgress > target) {
    closeupStrokeProgress = Math.max(target, closeupStrokeProgress - dt * closeSpeed);
  }

  if (closeupStrokeProgress <= 0.005 || item.sx === null || item.sy === null) {
    closeupLineEl.style.opacity = "0";
    closeupEndDot.style.opacity = "0";
    return;
  }

  const sx = item.sx;
  const sy = item.sy;
  const cardW = plantCard.offsetWidth || 226;
  const cardH = plantCard.offsetHeight || 128;

  const dir = closeupOpenDir;
  const vDir = sy > vh * 0.56 ? -1 : 1;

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
  const fitsBeside = Math.abs(idealCardX - clampedCardX) < 14;

  const minTop = 76;
  const maxBottom = Math.max(minTop, vh - cardH - 86);

  let cardX = clampedCardX;
  let cardY;

  if (fitsBeside) {
    cardY = clamp(endY - 24, minTop, maxBottom);
    endX = dir === 1 ? cardX : cardX + cardW;
    endY = clamp(p3y, cardY + 14, cardY + cardH - 14);
  } else {
    endX = clamp(sx + dir * 44, cardX + 18, cardX + cardW - 18);
    if (vDir > 0) {
      cardY = clamp(sy + 28, minTop, maxBottom);
      endY = cardY;
    } else {
      cardY = clamp(sy - 28 - cardH, minTop, maxBottom);
      endY = cardY + cardH;
    }
    p3x = sx + dir * 34;
    p3y = sy + vDir * 16;
  }

  plantCard.style.transform = `translate3d(${cardX.toFixed(1)}px, ${cardY.toFixed(1)}px, 0)`;

  if (isCardVisible && closeupStrokeProgress >= CARD_REVEAL_PROGRESS) {
    plantCard.classList.add("is-open");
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

  const eased = easeInOutCubic(closeupStrokeProgress);
  const pointsStr = pts.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");

  closeupLineEl.setAttribute("points", pointsStr);
  closeupLineEl.style.opacity = "1";
  closeupLineEl.style.strokeDasharray = `${len}`;
  closeupLineEl.style.strokeDashoffset = `${len * (1 - eased)}`;

  closeupEndDot.setAttribute("cx", endX.toFixed(1));
  closeupEndDot.setAttribute("cy", endY.toFixed(1));
  closeupEndDot.style.opacity = eased > 0.72 ? "1" : "0";
}

function animateLoop() {
  const now = performance.now();
  const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameTime) / 1000));
  lastFrameTime = now;

  const vw = window.innerWidth;
  const vh = window.innerHeight;

  if (viewMode === "overview" && !isTransitioning) {
    const r = getRenderedImageRect(overviewImg);
    if (r) {
      items.forEach((it) => {
        it.sx = r.left + (numOr(it.data.x2d, 50) / 100) * r.width;
        it.sy = r.top + (numOr(it.data.y2d, 50) / 100) * r.height;
        it.dotBtn.style.transform = `translate3d(${it.sx.toFixed(1)}px, ${it.sy.toFixed(1)}px, 0) translate(-50%, -50%)`;
      });
    }
  } else if (viewMode === "closeup" && activeCloseupId) {
    const cur = items.find((it) => it.data.id === activeCloseupId);
    const r = getRenderedImageRect(closeupImg);
    if (cur && r) {
      cur.sx = r.left + (numOr(cur.data.cx, 50) / 100) * r.width;
      cur.sy = r.top + (numOr(cur.data.cy, 50) / 100) * r.height;
      cur.dotBtn.style.transform = `translate3d(${cur.sx.toFixed(1)}px, ${cur.sy.toFixed(1)}px, 0) translate(-50%, -50%)`;
      if (!isTransitioning) {
        updateCloseupZigzag(cur, dt, vw, vh);
      }
    }
  }

  requestAnimationFrame(animateLoop);
}

startBtn.addEventListener("click", openCameraStage);
openDirectBtn.addEventListener("click", () => enterOverviewStage({ instant: false }));
shutterBtn.addEventListener("click", captureAndScanPhoto);
skipCameraBtn.addEventListener("click", () => enterOverviewStage({ instant: false }));
rescanBtn.addEventListener("click", openCameraStage);

// 10. Bảng Debug đặt tọa độ (?ho=1&debug=1)
function setupDebugPanel() {
  const panel = el("debugPanel");
  const modeBadge = el("dbgModeBadge");
  const toggleViewBtn = el("dbgToggleViewBtn");
  const collapseBtn = el("dbgCollapseBtn");
  const select = el("dbgSelect");
  const slX = el("slX");
  const slY = el("slY");
  const valX = el("valX");
  const valY = el("valY");
  const photoStatus = el("dbgPhotoStatus");

  panel.hidden = false;

  items.forEach((it, idx) => {
    const opt = document.createElement("option");
    opt.value = it.data.id;
    opt.textContent = `${idx + 1}. ${it.data.name}`;
    select.appendChild(opt);
  });

  const getCurrentItem = () => items.find((i) => i.data.id === select.value);

  const refreshDebugUI = () => {
    const it = getCurrentItem();
    if (!it) return;

    const inCloseup = viewMode === "closeup";
    modeBadge.textContent = inCloseup ? "Cận cảnh (cx / cy)" : "Toàn hồ (x2d / y2d)";
    toggleViewBtn.textContent = inCloseup ? "Về Toàn hồ" : "Sang ảnh cận";

    const x = numOr(inCloseup ? it.data.cx : it.data.x2d, 50);
    const y = numOr(inCloseup ? it.data.cy : it.data.y2d, 50);
    slX.value = x;
    slY.value = y;
    valX.textContent = x.toFixed(1);
    valY.textContent = y.toFixed(1);

    if (inCloseup && !it.data.closeup) {
      photoStatus.hidden = false;
      photoStatus.textContent = `Loài "${it.data.name}" chưa có trường "closeup" trong plants.json (đang tạm hiện ảnh toàn hồ).`;
    } else {
      photoStatus.hidden = true;
      photoStatus.textContent = "";
    }

    items.forEach((entry) => {
      entry.dotBtn.classList.toggle("is-active", entry.data.id === it.data.id);
    });
  };

  syncDebugUI = (id) => {
    if (select.value !== id) select.value = id;
    if (viewMode === "closeup") {
      openCloseupScene(id, { instant: true });
    }
    refreshDebugUI();
  };

  const applySliders = () => {
    const it = getCurrentItem();
    if (!it) return;
    const vx = Math.round((parseFloat(slX.value) || 0) * 10) / 10;
    const vy = Math.round((parseFloat(slY.value) || 0) * 10) / 10;
    valX.textContent = vx.toFixed(1);
    valY.textContent = vy.toFixed(1);

    if (viewMode === "closeup") {
      it.data.cx = vx;
      it.data.cy = vy;
    } else {
      it.data.x2d = vx;
      it.data.y2d = vy;
    }
  };

  const handleStageTapInDebug = (e) => {
    if (!isDebug) return;
    if (e.target.closest("#debugPanel, #hudTop, .plant-dot")) return;
    const it = getCurrentItem();
    if (!it) return;
    const activeImg = viewMode === "closeup" ? closeupImg : overviewImg;
    const r = getRenderedImageRect(activeImg);
    if (!r) return;

    const xPct = Math.round(clamp(((e.clientX - r.left) / r.width) * 100, 0, 100) * 10) / 10;
    const yPct = Math.round(clamp(((e.clientY - r.top) / r.height) * 100, 0, 100) * 10) / 10;

    if (viewMode === "closeup") {
      it.data.cx = xPct;
      it.data.cy = yPct;
    } else {
      it.data.x2d = xPct;
      it.data.y2d = yPct;
    }
    refreshDebugUI();
  };

  overviewStage.addEventListener("click", handleStageTapInDebug);
  closeupStage.addEventListener("click", handleStageTapInDebug);

  toggleViewBtn.addEventListener("click", () => {
    const it = getCurrentItem();
    if (!it) return;
    if (viewMode === "closeup") {
      enterOverviewStage({ instant: true });
    } else {
      openCloseupScene(it.data.id, { instant: true });
    }
    refreshDebugUI();
  });

  collapseBtn.addEventListener("click", () => {
    const collapsed = panel.classList.toggle("is-collapsed");
    collapseBtn.textContent = collapsed ? "Mở bảng" : "Thu gọn";
  });

  select.addEventListener("change", () => {
    const it = getCurrentItem();
    if (!it) return;
    if (viewMode === "closeup") {
      openCloseupScene(it.data.id, { instant: true });
    }
    refreshDebugUI();
  });

  [slX, slY].forEach((s) => s.addEventListener("input", applySliders));

  el("dbgCopy").addEventListener("click", async () => {
    const json = JSON.stringify(items.map((i) => i.data), null, 2);
    try {
      await navigator.clipboard.writeText(json);
      el("dbgCopy").textContent = "Đã copy!";
      setTimeout(() => {
        el("dbgCopy").textContent = "Copy JSON";
      }, 1500);
    } catch {
      prompt("Copy đoạn này dán đè vào mục plants trong plants.json:", json);
    }
  });

  refreshDebugUI();
}

initData();
