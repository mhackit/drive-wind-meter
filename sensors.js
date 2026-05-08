const STORAGE_KEY_OFFSET = "drive_wind_meter_mount_offset";
const STORAGE_KEY_LAST_POS = "drive_wind_meter_last_pos";
const STORAGE_KEY_TILT = "drive_wind_meter_tilt_offset";

const GPS_HEADING_MIN_SPEED = 1.5; // m/s 以上で GPS heading 採用
const GPS_HEADING_DROP_SPEED = 0.8; // m/s 未満でコンパスへ復帰
const HDG_INTERP_MAX_DEG_PER_FRAME = 4; // 1 フレームあたりの最大角度変化
const MOUNT_OFFSET_LERP_ALPHA = 0.1; // 走行中の自動キャリブレーション学習率

// ---------- Heading 融合 ----------

export class HeadingFusion {
  constructor() {
    this.gpsSpeed = 0;
    this.gpsHeading = null;
    this.compassHeading = null;
    this.useGps = false; // ヒステリシス状態
    this.mountOffset = loadMountOffset();
    this.targetHdg = 0;
    this.displayHdg = 0;
    this.lastValidGpsHeading = null;
    this.calibrationMode = this.mountOffset !== 0 ? "manual" : "none";
  }

  updateGps({ heading, speed }) {
    this.gpsSpeed = speed ?? 0;
    this.gpsHeading = heading;
    if (heading != null) this.lastValidGpsHeading = heading;

    if (this.useGps) {
      if (this.gpsSpeed < GPS_HEADING_DROP_SPEED || heading == null) {
        this.useGps = false;
      }
    } else {
      if (this.gpsSpeed > GPS_HEADING_MIN_SPEED && heading != null) {
        this.useGps = true;
      }
    }

    if (
      this.useGps &&
      heading != null &&
      this.compassHeading != null &&
      this.gpsSpeed > GPS_HEADING_MIN_SPEED
    ) {
      const desiredOffset = normDeg(heading - this.compassHeading);
      this.mountOffset = lerpAngle(
        this.mountOffset,
        desiredOffset,
        MOUNT_OFFSET_LERP_ALPHA,
      );
      saveMountOffset(this.mountOffset);
      if (this.calibrationMode === "none") this.calibrationMode = "auto";
    }
  }

  updateCompass(heading) {
    this.compassHeading = heading;
  }

  manualCalibrate() {
    if (this.compassHeading == null) return false;
    this.mountOffset = normDeg(-this.compassHeading);
    saveMountOffset(this.mountOffset);
    this.calibrationMode = "manual";
    return true;
  }

  resetCalibration() {
    this.mountOffset = 0;
    saveMountOffset(0);
    this.calibrationMode = "none";
  }

  getTargetHeading() {
    if (this.useGps && this.gpsHeading != null) return this.gpsHeading;
    if (this.compassHeading != null)
      return normDeg(this.compassHeading + this.mountOffset);
    if (this.lastValidGpsHeading != null) return this.lastValidGpsHeading;
    return 0;
  }

  step() {
    this.targetHdg = this.getTargetHeading();
    const diff = shortestAngleDiff(this.targetHdg, this.displayHdg);
    const step = clamp(
      diff,
      -HDG_INTERP_MAX_DEG_PER_FRAME,
      HDG_INTERP_MAX_DEG_PER_FRAME,
    );
    this.displayHdg = normDeg(this.displayHdg + step);
    return this.displayHdg;
  }

  getStatus() {
    return {
      useGps: this.useGps,
      gpsSpeed: this.gpsSpeed,
      gpsHeading: this.gpsHeading,
      compassHeading: this.compassHeading,
      mountOffset: this.mountOffset,
      calibrationMode: this.calibrationMode,
    };
  }
}

// ---------- 傾斜センサ (ロール/ピッチ) ----------

export class TiltSensor {
  constructor() {
    this.beta = 0;
    this.gamma = 0;
    this.screenX = 0; // 画面 x 軸まわりの傾き (ロール)
    this.screenY = 0; // 画面 y 軸まわりの傾き (ピッチ)
    const saved = loadTiltOffset();
    this.offsetX = saved.x;
    this.offsetY = saved.y;
    this.calibrated = saved.calibrated;
    this.hasData = false;
  }

  update(beta, gamma) {
    this.beta = beta;
    this.gamma = gamma;
    this.hasData = true;
    const angle = getScreenAngle();
    const t = screenTilt(beta, gamma, angle);
    this.screenX = t.x;
    this.screenY = t.y;
  }

  getRoll() {
    return wrapDeg(this.screenX - this.offsetX);
  }

  getPitch() {
    return wrapDeg(this.screenY - this.offsetY);
  }

  calibrate() {
    if (!this.hasData) return false;
    this.offsetX = this.screenX;
    this.offsetY = this.screenY;
    this.calibrated = true;
    saveTiltOffset(this.offsetX, this.offsetY, true);
    return true;
  }

  reset() {
    this.offsetX = 0;
    this.offsetY = 0;
    this.calibrated = false;
    saveTiltOffset(0, 0, false);
  }
}

function getScreenAngle() {
  if (screen.orientation && typeof screen.orientation.angle === "number") {
    return screen.orientation.angle;
  }
  return typeof window.orientation === "number" ? window.orientation : 0;
}

// 端末 beta/gamma を画面相対の x/y 軸まわりの傾きに変換
function screenTilt(beta, gamma, angle) {
  const a = ((angle % 360) + 360) % 360;
  switch (a) {
    case 0:
      return { x: gamma, y: beta };
    case 90:
      return { x: -beta, y: -gamma };
    case 180:
      return { x: -gamma, y: -beta };
    case 270:
      return { x: beta, y: -gamma };
    default:
      return { x: gamma, y: beta };
  }
}

function loadTiltOffset() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_TILT);
    if (!raw) return { x: 0, y: 0, calibrated: false };
    const obj = JSON.parse(raw);
    return {
      x: Number.isFinite(obj.x) ? obj.x : 0,
      y: Number.isFinite(obj.y) ? obj.y : 0,
      calibrated: !!obj.calibrated,
    };
  } catch {
    return { x: 0, y: 0, calibrated: false };
  }
}

function saveTiltOffset(x, y, calibrated) {
  try {
    localStorage.setItem(
      STORAGE_KEY_TILT,
      JSON.stringify({ x, y, calibrated }),
    );
  } catch {
    /* ignore */
  }
}

// ---------- Geolocation ----------

export function startGeolocation(onPosition, onError) {
  if (!("geolocation" in navigator)) {
    onError?.(new Error("Geolocation API が利用できません"));
    return null;
  }
  return navigator.geolocation.watchPosition(
    (pos) => {
      const c = pos.coords;
      const data = {
        lat: c.latitude,
        lon: c.longitude,
        heading: Number.isFinite(c.heading) ? c.heading : null,
        speed: Number.isFinite(c.speed) ? c.speed : 0,
        altitude: Number.isFinite(c.altitude) ? c.altitude : null,
        accuracy: c.accuracy,
        timestamp: pos.timestamp,
      };
      saveLastPosition(data);
      onPosition(data);
    },
    (err) => onError?.(err),
    { enableHighAccuracy: true, maximumAge: 2000, timeout: 30000 },
  );
}

export function stopGeolocation(watchId) {
  if (watchId != null) navigator.geolocation.clearWatch(watchId);
}

export function loadLastPosition() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_LAST_POS);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function saveLastPosition(pos) {
  try {
    localStorage.setItem(
      STORAGE_KEY_LAST_POS,
      JSON.stringify({
        lat: pos.lat,
        lon: pos.lon,
        altitude: pos.altitude,
        timestamp: pos.timestamp,
      }),
    );
  } catch {
    /* ignore quota errors */
  }
}

// ---------- DeviceOrientation (compass + tilt) ----------

export async function requestOrientationPermission() {
  const E = window.DeviceOrientationEvent;
  if (E && typeof E.requestPermission === "function") {
    const result = await E.requestPermission();
    return result === "granted";
  }
  return true;
}

// コンパスと傾斜を 1 つのリスナーで購読する
export function startOrientation({ onCompass, onTilt }) {
  const handler = (e) => {
    let heading = null;
    if (typeof e.webkitCompassHeading === "number") {
      heading = e.webkitCompassHeading;
    } else if (typeof e.alpha === "number") {
      heading = (360 - e.alpha) % 360;
    }
    if (heading != null && Number.isFinite(heading)) {
      onCompass?.(heading);
    }
    if (
      Number.isFinite(e.beta) &&
      Number.isFinite(e.gamma)
    ) {
      onTilt?.(e.beta, e.gamma);
    }
  };
  window.addEventListener("deviceorientation", handler, true);
  return () => window.removeEventListener("deviceorientation", handler, true);
}

// ---------- Wake Lock ----------

let wakeLockSentinel = null;

export async function requestWakeLock() {
  if (!("wakeLock" in navigator)) return false;
  try {
    wakeLockSentinel = await navigator.wakeLock.request("screen");
    wakeLockSentinel.addEventListener("release", () => {
      wakeLockSentinel = null;
    });
    return true;
  } catch {
    return false;
  }
}

export function setupWakeLockReacquire() {
  document.addEventListener("visibilitychange", async () => {
    if (document.visibilityState === "visible" && wakeLockSentinel == null) {
      await requestWakeLock();
    }
  });
}

// ---------- Mount offset persistence ----------

function loadMountOffset() {
  try {
    const v = parseFloat(localStorage.getItem(STORAGE_KEY_OFFSET) || "");
    return Number.isFinite(v) ? v : 0;
  } catch {
    return 0;
  }
}

function saveMountOffset(v) {
  try {
    localStorage.setItem(STORAGE_KEY_OFFSET, String(v));
  } catch {
    /* ignore */
  }
}

// ---------- Angle helpers ----------

export function normDeg(d) {
  return ((d % 360) + 360) % 360;
}

function wrapDeg(d) {
  let v = ((d % 360) + 540) % 360 - 180; // [-180, 180)
  return v;
}

function shortestAngleDiff(target, current) {
  let d = normDeg(target - current);
  if (d > 180) d -= 360;
  return d;
}

function lerpAngle(current, target, alpha) {
  const diff = shortestAngleDiff(target, current);
  return normDeg(current + diff * alpha);
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}
