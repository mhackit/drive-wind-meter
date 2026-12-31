const APP_VERSION = "v1.0.0";

import { fetchWind, fetchLocationName, haversineMeters } from "./api.js";
import {
  HeadingFusion,
  TiltSensor,
  startGeolocation,
  loadLastPosition,
  requestOrientationPermission,
  startOrientation,
  requestWakeLock,
  setupWakeLockReacquire,
} from "./sensors.js";
import {
  drawHud,
  drawMain,
  drawGauge,
  drawPitchGauge,
  drawClinoGauge,
  fitCanvas,
  windColor,
  degToDir16,
} from "./render.js";
import { drawPFD } from "./render-pfd.js";

// ---------- 設定 ----------

const REFRESH_DRAW_MS = 167; // メイン描画（約6FPS）
const REFRESH_API_MS = 30 * 60 * 1000; // 30 分
const MOVE_GEOCODE_THRESHOLD_M = 1000; // 1 km
const MOVE_GEOCODE_DEBOUNCE_MS = 60_000; // 60 秒

// ロール/ピッチの閾値
const ROLL_RANGE = 40;
const ROLL_L1 = 25;
const ROLL_L2 = 35;
const PITCH_RANGE = 40;
const PITCH_L1 = 20;
const PITCH_L2 = 30;

// ---------- 状態 ----------

const state = {
  started: false,
  debug: false,
  uiMode: "classic", // "classic" | "pfd"
  pos: null,
  wind: null,
  windFetchedAt: 0,
  location: "--",
  locationFetchedAt: 0,
  lastGeocodedPos: null,
  lastGeocodeTriggerAt: 0,
  watchId: null,
  stopOrientation: null,
  fusion: new HeadingFusion(),
  tilt: new TiltSensor(),
  lastDrawAt: 0,
  carHeading: 0,
};

// ---------- DOM ----------

const $splash = document.getElementById("splash");
const $startBtn = document.getElementById("start-btn");
const $splashError = document.getElementById("splash-error");
document.getElementById("app-version").textContent = APP_VERSION;
const $app = document.getElementById("app");
const $hudCanvas = document.getElementById("hud-canvas");
const $mainCanvas = document.getElementById("main-canvas");
const $rollCanvas = document.getElementById("roll-canvas");
const $pitchCanvas = document.getElementById("pitch-canvas");
const $floatingButtons = document.getElementById("floating-buttons");
const $calBtn = document.getElementById("cal-btn");
const $refreshBtn = document.getElementById("refresh-btn");
const $modeBtn = document.getElementById("mode-btn");
const $uiBtn = document.getElementById("ui-btn");
const $pfdCanvas = document.getElementById("pfd-canvas");
const $windDir = document.getElementById("wind-dir");
const $windSpd = document.getElementById("wind-spd");
const $altitude = document.getElementById("altitude");
const $location = document.getElementById("location");
const $updated = document.getElementById("updated");

// ---------- イベント設定 ----------

$startBtn.addEventListener("click", onStart);
$calBtn.addEventListener("click", onManualCalibrate);
$refreshBtn.addEventListener("click", onManualRefresh);
$modeBtn.addEventListener("click", onToggleMode);
$uiBtn.addEventListener("click", onToggleUiMode);

window.addEventListener("orientationchange", scheduleResize);
window.addEventListener("resize", scheduleResize);
if (window.visualViewport) {
  window.visualViewport.addEventListener("resize", scheduleResize);
}

let resizeTimer = null;
function scheduleResize() {
  if (resizeTimer) cancelAnimationFrame(resizeTimer);
  resizeTimer = requestAnimationFrame(() => {
    fitCanvas($hudCanvas);
    fitCanvas($mainCanvas);
    fitCanvas($rollCanvas);
    fitCanvas($pitchCanvas);
    state.lastDrawAt = 0;
  });
}

// PFD キャンバスは CSS position:fixed で自動リサイズされるため
// drawPFD 内で毎回 clientWidth/Height を読み直して対応

setupWakeLockReacquire();

// ---------- 起動 ----------

async function onStart() {
  $splashError.hidden = true;
  $startBtn.disabled = true;
  $startBtn.textContent = "初期化中...";

  try {
    const orientationOk = await requestOrientationPermission();
    if (!orientationOk) {
      throw new Error("方位センサの許可が拒否されました");
    }

    state.stopOrientation = startOrientation({
      onCompass: (heading) => state.fusion.updateCompass(heading),
      onTilt: (beta, gamma) => state.tilt.update(beta, gamma),
    });

    const last = loadLastPosition();
    if (last) state.pos = last;

    state.watchId = startGeolocation(
      (pos) => {
        state.pos = pos;
        state.fusion.updateGps({ heading: pos.heading, speed: pos.speed });
        maybeTriggerMoveGeocode();
      },
      (err) => {
        console.warn("Geolocation error", err);
      },
    );

    await requestWakeLock();

    $splash.hidden = true;
    $app.hidden = false;
    $floatingButtons.hidden = false;
    state.started = true;

    setTimeout(initialFetch, 1500);
    requestAnimationFrame(loop);
  } catch (err) {
    console.error(err);
    $splashError.textContent =
      "起動に失敗しました: " + (err?.message || String(err));
    $splashError.hidden = false;
    $startBtn.disabled = false;
    $startBtn.textContent = "再試行";
  }
}

// ---------- メインループ ----------

function loop(now) {
  if (!state.started) return;

  state.carHeading = state.debug ? wanderHeading() : state.fusion.step();

  if (now - state.lastDrawAt >= REFRESH_DRAW_MS || state.lastDrawAt === 0) {
    redraw();
    state.lastDrawAt = now;
  }

  if (state.pos && Date.now() - state.windFetchedAt >= REFRESH_API_MS) {
    fetchAll();
  }

  requestAnimationFrame(loop);
}

let debugHdg = 0;
let debugRoll = 0;
let debugPitch = 0;
let debugWind = { speed: 3, direction: 0 };
let debugAlt = 50;
let debugSpeed = 40;
function wanderHeading() {
  debugHdg = (debugHdg + (Math.random() - 0.5) * 8 + 360) % 360;
  return debugHdg;
}
function wanderTilt() {
  debugRoll = clamp(debugRoll + (Math.random() - 0.5) * 4, -42, 42);
  debugPitch = clamp(debugPitch + (Math.random() - 0.5) * 3, -42, 42);
  return { roll: debugRoll, pitch: debugPitch };
}
function wanderWind() {
  debugWind.speed = clamp(debugWind.speed + (Math.random() - 0.5) * 1.5, 0, 16);
  debugWind.direction = (debugWind.direction + (Math.random() - 0.5) * 30 + 360) % 360;
  return { speed: debugWind.speed, direction: debugWind.direction };
}
function wanderAltitude() {
  debugAlt = clamp(debugAlt + (Math.random() - 0.5) * 20, 0, 1500);
  return debugAlt;
}
function wanderSpeed() {
  debugSpeed = clamp(debugSpeed + (Math.random() - 0.5) * 10, 0, 120);
  return debugSpeed;
}
function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

// ---------- 描画 ----------

function redraw() {
  if (state.uiMode === "pfd") {
    redrawPfd();
    return;
  }
  redrawClassic();
}

function redrawPfd() {
  const wind = state.debug ? wanderWind() : state.wind;
  let roll, pitch;
  if (state.debug) {
    const t = wanderTilt();
    roll = t.roll;
    pitch = t.pitch;
  } else {
    roll = state.tilt.getRoll();
    pitch = state.tilt.getPitch();
  }
  const alt = state.debug
    ? wanderAltitude()
    : state.pos && state.pos.altitude != null
      ? state.pos.altitude
      : null;

  const gpsSpeedKmh = state.debug
    ? wanderSpeed()
    : state.pos?.speed != null
      ? state.pos.speed * 3.6
      : null;

  drawPFD($pfdCanvas, {
    roll,
    pitch,
    carHeading: state.carHeading,
    wind,
    altitude: alt,
    gpsSpeedKmh,
    locationName: state.location,
  });
}

function redrawClassic() {
  const wind = state.debug ? wanderWind() : state.wind;
  const color = wind ? windColor(wind.speed) : "#888";

  let roll, pitch;
  if (state.debug) {
    const t = wanderTilt();
    roll = t.roll;
    pitch = t.pitch;
  } else {
    roll = state.tilt.getRoll();
    pitch = state.tilt.getPitch();
  }

  drawHud($hudCanvas, state.carHeading);

  drawMain($mainCanvas, {
    windDir: wind ? wind.direction : 0,
    carHeading: state.carHeading,
    windColor: color,
  });

  drawClinoGauge($rollCanvas, roll, {
    label: "ROLL",
    range: ROLL_RANGE,
    l1: ROLL_L1,
    l2: ROLL_L2,
    viewType: "roll",
  });

  drawClinoGauge($pitchCanvas, pitch, {
    label: "PITCH",
    range: PITCH_RANGE,
    l1: PITCH_L1,
    l2: PITCH_L2,
    viewType: "pitch",
  });

  if (wind) {
    $windDir.textContent = degToDir16(wind.direction);
    $windDir.style.color = color;
    $windSpd.textContent = wind.speed.toFixed(1) + " m/s";
    $windSpd.style.color = color;
  } else {
    $windDir.textContent = "--";
    $windDir.style.color = "";
    $windSpd.textContent = "-- m/s";
    $windSpd.style.color = "";
  }

  // 高度
  const alt = state.debug
    ? wanderAltitude()
    : state.pos && state.pos.altitude != null
      ? state.pos.altitude
      : null;
  $altitude.textContent =
    alt != null ? `ALT: ${Math.round(alt)} m` : "ALT: -- m";

  $location.textContent = state.location;

  const offlineSuffix = navigator.onLine ? "" : " (offline)";
  if (state.windFetchedAt) {
    const min = Math.floor((Date.now() - state.windFetchedAt) / 60_000);
    $updated.textContent = `updated: ${min}min${offlineSuffix}`;
  } else {
    $updated.textContent = `updated: --${offlineSuffix}`;
  }
}

// ---------- API ----------

async function initialFetch() {
  if (!state.pos) {
    console.warn("位置情報未取得。初回 API 呼び出しをスキップ");
    return;
  }
  await fetchAll();
}

async function fetchAll() {
  if (!state.pos) return;
  const { lat, lon } = state.pos;
  state.windFetchedAt = Date.now();
  try {
    const [wind, location] = await Promise.allSettled([
      fetchWind(lat, lon),
      fetchLocationName(lat, lon),
    ]);
    if (wind.status === "fulfilled") {
      state.wind = wind.value;
    } else {
      console.warn("wind fetch failed", wind.reason);
    }
    if (location.status === "fulfilled") {
      state.location = location.value;
      state.locationFetchedAt = Date.now();
      state.lastGeocodedPos = { lat, lon };
    } else {
      console.warn("location fetch failed", location.reason);
    }
    redraw();
  } catch (err) {
    console.warn("fetchAll error", err);
  }
}

function maybeTriggerMoveGeocode() {
  if (!state.pos || !state.lastGeocodedPos) return;
  const dist = haversineMeters(
    state.pos.lat,
    state.pos.lon,
    state.lastGeocodedPos.lat,
    state.lastGeocodedPos.lon,
  );
  if (dist < MOVE_GEOCODE_THRESHOLD_M) return;
  const now = Date.now();
  if (now - state.lastGeocodeTriggerAt < MOVE_GEOCODE_DEBOUNCE_MS) return;
  state.lastGeocodeTriggerAt = now;
  fetchLocationName(state.pos.lat, state.pos.lon)
    .then((name) => {
      state.location = name;
      state.locationFetchedAt = Date.now();
      state.lastGeocodedPos = { lat: state.pos.lat, lon: state.pos.lon };
      redraw();
    })
    .catch((err) => console.warn("move geocode failed", err));
}

// ---------- ボタン ----------

function onManualCalibrate() {
  // コンパス + 傾斜を同時に校正
  const headingOk = state.fusion.manualCalibrate();
  const tiltOk = state.tilt.calibrate();
  if (!headingOk && !tiltOk) {
    flashButton($calBtn, "#ff5050");
    return;
  }
  flashButton($calBtn, "#00ff88");
  redraw();
}

async function onManualRefresh() {
  if (!state.pos) {
    flashButton($refreshBtn, "#ff5050");
    return;
  }
  flashButton($refreshBtn, "#88ccff");
  await fetchAll();
}

function onToggleMode() {
  state.debug = !state.debug;
  $modeBtn.textContent = state.debug ? "D" : "P";
  $modeBtn.style.color = state.debug ? "#FFFF00" : "#FFFFFF";
  redraw();
}

function onToggleUiMode() {
  state.uiMode = state.uiMode === "classic" ? "pfd" : "classic";
  const isPfd = state.uiMode === "pfd";
  $app.hidden = isPfd;
  $pfdCanvas.hidden = !isPfd;
  $uiBtn.textContent = isPfd ? "CLR" : "✈";
  $uiBtn.style.color = isPfd ? "#00FFFF" : "#FFFFFF";
  $floatingButtons.hidden = false;
  state.lastDrawAt = 0;
  redraw();
}

function flashButton(btn, color) {
  const orig = btn.style.background;
  btn.style.background = color;
  setTimeout(() => {
    btn.style.background = orig;
  }, 250);
}

if (location.hostname === "localhost" || location.hostname === "127.0.0.1") {
  console.log("DriveWindMeter: dev mode");
}

// ---------- Service Worker 登録 ----------

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("./service-worker.js", { scope: "./" })
      .then((reg) => {
        reg.addEventListener("updatefound", () => {
          const sw = reg.installing;
          if (!sw) return;
          sw.addEventListener("statechange", () => {
            if (sw.state === "installed" && navigator.serviceWorker.controller) {
              showUpdateAvailable(reg);
            }
          });
        });
      })
      .catch((err) => console.warn("SW register failed", err));
  });
}

function showUpdateAvailable(reg) {
  let dot = document.getElementById("update-dot");
  if (!dot) {
    dot = document.createElement("button");
    dot.id = "update-dot";
    dot.className = "hud-btn";
    dot.type = "button";
    dot.title = "新バージョンあり (タップで更新)";
    dot.textContent = "●";
    dot.style.color = "#00FF88";
    $floatingButtons.appendChild(dot);
  }
  dot.onclick = () => {
    if (reg.waiting) reg.waiting.postMessage("SKIP_WAITING");
  };
  navigator.serviceWorker.addEventListener(
    "controllerchange",
    () => {
      window.location.reload();
    },
    { once: true },
  );
}

window.addEventListener("online", () => {
  if (state.uiMode === "classic") redraw();
});
window.addEventListener("offline", () => {
  if (state.uiMode === "classic") redraw();
});
