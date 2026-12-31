const APP_VERSION = "v1.1.1";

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
  drawClinoGauge,
  fitCanvas,
  windColor,
  degToDir16,
} from "./render.js";
import { drawWindScene, flowSpeed } from "./scene3d.js";

// ---------- 設定 ----------

const REFRESH_DRAW_MS = 167; // 計器の描画（約6FPS）
const REFRESH_SCENE_MS = 30; // 風パネルの描画（約30FPS。流れをなめらかに見せる）
const REFRESH_API_MS = 30 * 60 * 1000; // 30 分
const MOVE_FETCH_THRESHOLD_M = 1000; // 1 km
const AUTO_FETCH_MIN_INTERVAL_MS = 60_000; // 自動取得の最短間隔（失敗時の再試行も兼ねる）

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
  pos: null,
  gpsLive: false, // 起動後に GPS を受信したか（保存済みの位置と区別する）
  wind: null,
  windFetchedAt: 0,
  location: "--",
  lastGeocodedPos: null,
  lastFetchAttemptAt: 0,
  fetchSeq: 0,
  watchId: null,
  stopOrientation: null,
  fusion: new HeadingFusion(),
  tilt: new TiltSensor(),
  lastDrawAt: 0,
  lastSceneAt: 0,
  shownWind: null, // 画面に出している風（デバッグ時は擬似値）
  flowDistance: 0,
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
const $windDir = document.getElementById("wind-dir");
const $windSpd = document.getElementById("wind-spd");
const $speed = document.getElementById("speed");
const $altitude = document.getElementById("altitude");
const $location = document.getElementById("location");
const $updated = document.getElementById("updated");

// ---------- イベント設定 ----------

$startBtn.addEventListener("click", onStart);
$calBtn.addEventListener("click", onManualCalibrate);
$refreshBtn.addEventListener("click", onManualRefresh);
$modeBtn.addEventListener("click", onToggleMode);

// iOS 26 以降、ホーム画面から開いた縦向きの画面では次の 2 つが起きる。
// - 上端: ステータスバーのぼかしが、その下の約 34pt にもかかる（実機の画面で測った値）
// - 下端: 画面の高さがステータスバーの分だけ短く渡され、下に使えない帯が残る
//   (https://bugs.webkit.org/show_bug.cgi?id=313800)
// ぼける範囲を避けて表示を下げ、帯がホームバーの余白を兼ねる分だけ下の余白をなくす
function adjustForIosStatusBar() {
  const affected =
    navigator.standalone === true &&
    window.innerHeight > window.innerWidth &&
    CSS.supports("animation-timeline: scroll()"); // Safari 26 で入った機能
  const safeTop = parseFloat(
    getComputedStyle(document.documentElement).getPropertyValue("--safe-top"),
  );
  const missing = screen.height - window.innerHeight;
  document.body.classList.toggle("ios-top-blur", affected);
  document.body.classList.toggle(
    "ios-bottom-strip",
    affected && safeTop > 0 && missing >= safeTop - 1,
  );
}
adjustForIosStatusBar();
window.addEventListener("resize", adjustForIosStatusBar);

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
        state.gpsLive = true;
        state.fusion.updateGps({ heading: pos.heading, speed: pos.speed });
        maybeTriggerMoveFetch();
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

  if (now - state.lastSceneAt >= REFRESH_SCENE_MS) {
    advanceFlow(Math.min(100, now - state.lastSceneAt));
    drawScene();
    state.lastSceneAt = now;
  }

  if (
    state.pos &&
    Date.now() - state.windFetchedAt >= REFRESH_API_MS &&
    canAutoFetch()
  ) {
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
  debugWind.speed = clamp(debugWind.speed + (Math.random() - 0.5) * 1.5, 0, 20);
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

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

// 風の流れを dt ミリ秒ぶん進める。端末の「視差効果を減らす」設定では動かさない
function advanceFlow(dt) {
  if (!state.shownWind || reducedMotion.matches) return;
  state.flowDistance += (flowSpeed(state.shownWind.speed) * dt) / 1000;
}

function drawScene() {
  const wind = state.shownWind;
  drawWindScene($mainCanvas, {
    windDir: wind ? wind.direction : null,
    windSpeed: wind ? wind.speed : 0,
    windColor: wind ? windColor(wind.speed) : null,
    carHeading: state.carHeading,
    flowDistance: state.flowDistance,
  });
}

function redraw() {
  const wind = state.debug ? wanderWind() : state.wind;
  state.shownWind = wind;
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
    alt != null ? String(Math.round(alt)) : "--";

  // GPS 速度
  const kmh = state.debug
    ? wanderSpeed()
    : state.gpsLive
      ? Math.max(0, state.pos.speed) * 3.6
      : null;
  $speed.textContent = kmh != null ? String(Math.round(kmh)) : "--";

  $location.textContent = state.location;

  $updated.textContent = windUpdatedText();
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
  const seq = ++state.fetchSeq;
  state.lastFetchAttemptAt = Date.now();

  const [wind, location] = await Promise.allSettled([
    fetchWind(lat, lon),
    fetchLocationName(lat, lon),
  ]);
  // 後から始めた取得があれば、古い位置の結果で上書きしない
  if (seq !== state.fetchSeq) return;

  if (wind.status === "fulfilled") {
    state.wind = wind.value;
    state.windFetchedAt = wind.value.fetchedAt;
  } else {
    console.warn("wind fetch failed", wind.reason);
  }
  if (location.status === "fulfilled") {
    state.location = location.value;
    state.lastGeocodedPos = { lat, lon };
  } else {
    console.warn("location fetch failed", location.reason);
  }
  redraw();
}

function canAutoFetch() {
  return Date.now() - state.lastFetchAttemptAt >= AUTO_FETCH_MIN_INTERVAL_MS;
}

// 前回の取得地点から一定距離を移動したら、風と地名を取り直す
// 地名をまだ取得できていない場合は、距離に関係なく再試行する
function maybeTriggerMoveFetch() {
  if (!state.pos || !canAutoFetch()) return;
  if (!state.lastGeocodedPos) {
    fetchAll();
    return;
  }
  const dist = haversineMeters(
    state.pos.lat,
    state.pos.lon,
    state.lastGeocodedPos.lat,
    state.lastGeocodedPos.lon,
  );
  if (dist >= MOVE_FETCH_THRESHOLD_M) fetchAll();
}

// 風情報の取得時刻を相対表記に変換
function windUpdatedText() {
  const suffix = navigator.onLine ? "" : " (offline)";
  if (!state.windFetchedAt) return `updated: --${suffix}`;
  const min = Math.floor((Date.now() - state.windFetchedAt) / 60_000);
  const age = min < 1 ? "just now" : `${min}min ago`;
  return `updated: ${age}${suffix}`;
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

function flashButton(btn, color) {
  btn.style.background = color;
  setTimeout(() => {
    btn.style.background = "";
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

window.addEventListener("online", redraw);
window.addEventListener("offline", redraw);
