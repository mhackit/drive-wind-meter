// Canvas 描画。物理デバイス版 (135x240) のロジックを論理座標系に移植。
// 1 つの canvas を CSS サイズに合わせて backing store スケール、
// 描画は論理座標で行い view box に fit させる。

const COLOR_WHITE = "#FFFFFF";
const COLOR_GRAY = "#888888";
const FONT = "system-ui, -apple-system, Helvetica, Arial, sans-serif";

export function windColor(speedMps) {
  if (speedMps < 5) return "#00FF00";
  if (speedMps < 10) return "#FFFF00";
  return "#FF5050";
}

const DIRS_16 = [
  "N", "NNE", "NE", "ENE",
  "E", "ESE", "SE", "SSE",
  "S", "SSW", "SW", "WSW",
  "W", "WNW", "NW", "NNW",
];

export function degToDir16(deg) {
  return DIRS_16[Math.floor(((deg + 11.25) % 360) / 22.5) % 16];
}

// Canvas のサイズを CSS サイズと dpr に合わせて再設定
export function fitCanvas(canvas) {
  const rect = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  const w = Math.max(1, Math.floor(rect.width));
  const h = Math.max(1, Math.floor(rect.height));
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h };
}

// ---------- HUD (方位テープ + HDG ボックス) ----------

const COMPASS_LABELS = {
  0: "N", 45: "NE", 90: "E", 135: "SE",
  180: "S", 225: "SW", 270: "W", 315: "NW",
};

export function drawHud(canvas, hdg) {
  const { ctx, w, h } = fitCanvas(canvas);
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, w, h);

  const cx = w / 2;

  // HDG 数値ボックス
  const hdgText = String(Math.round(hdg) % 360).padStart(3, "0");
  const boxFont = Math.min(26, h * 0.36);
  ctx.font = `700 ${boxFont}px ${FONT}`;
  const boxW = ctx.measureText("000").width + 14;
  const boxH = boxFont + 5;
  ctx.strokeStyle = COLOR_WHITE;
  ctx.lineWidth = 1;
  ctx.strokeRect(cx - boxW / 2, 2, boxW, boxH);
  ctx.fillStyle = COLOR_WHITE;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(hdgText, cx, 3 + boxH / 2);

  // 方位テープ。実際の方位を基準に目盛りを置き、進行方位に合わせて流す
  const pxPerDeg = Math.max(1, w / 110);
  const half = w / 2 / pxPerDeg;
  const base = h - 3;
  const labelFont = Math.max(10, h * 0.2);
  ctx.textBaseline = "bottom";
  for (let d = Math.ceil((hdg - half) / 5) * 5; d <= hdg + half; d += 5) {
    const x = cx + (d - hdg) * pxPerDeg;
    const deg = ((d % 360) + 360) % 360;
    const label = COMPASS_LABELS[deg];
    const major = deg % 15 === 0;
    ctx.strokeStyle = label ? COLOR_WHITE : major ? "#999" : "#555";
    ctx.lineWidth = label ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(x, base - (label ? 9 : major ? 7 : 4));
    ctx.lineTo(x, base);
    ctx.stroke();
    if (label) {
      ctx.font = `600 ${labelFont}px ${FONT}`;
      ctx.fillStyle = deg === 0 ? "#FF6B5E" : COLOR_WHITE;
      ctx.fillText(label, x, base - 10);
    } else if (deg % 30 === 0) {
      ctx.font = `500 ${labelFont * 0.8}px ${FONT}`;
      ctx.fillStyle = COLOR_GRAY;
      ctx.fillText(String(deg), x, base - 10);
    }
  }

  // 中央カーソル（ボックス下端の三角。文字に重ねない）
  ctx.fillStyle = "#FF6600";
  ctx.beginPath();
  ctx.moveTo(cx, boxH + 8);
  ctx.lineTo(cx - 5, boxH + 2);
  ctx.lineTo(cx + 5, boxH + 2);
  ctx.closePath();
  ctx.fill();
}

// ---------- メイン Canvas (車体 + 風矢印) ----------

// opts.windDir が null のときは矢印を描かない
export function drawMain(canvas, opts) {
  const { ctx, w, h } = fitCanvas(canvas);
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, w, h);

  const cx = w / 2;
  const cy = h / 2;
  const reach = Math.min(w, h) / 2 - 8;

  // 車体のまわりのリング。真上が進行方向
  ctx.strokeStyle = "#2A2A2A";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(cx, cy, reach, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = COLOR_WHITE;
  ctx.beginPath();
  ctx.moveTo(cx, cy - reach - 4);
  ctx.lineTo(cx - 7, cy - reach + 8);
  ctx.lineTo(cx + 7, cy - reach + 8);
  ctx.closePath();
  ctx.fill();

  drawCarTop(ctx, cx, cy, (reach * 1.3) / 3890);
  if (opts.windDir != null) {
    drawWindArrow(ctx, cx, cy, opts.windDir - opts.carHeading, opts.windColor, reach);
  }
}

// 風上から風下へ、車体の上を通る矢印を描く。
// relDeg は車体から見て風が吹いてくる方向
function drawWindArrow(ctx, cx, cy, relDeg, color, reach) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((relDeg * Math.PI) / 180); // 上が風上になる座標系

  const headLen = reach * 0.24;
  const wing = reach * 0.13;
  const tip = reach * 0.97;
  const path = () => {
    ctx.beginPath();
    ctx.moveTo(0, -reach * 0.97);
    ctx.lineTo(0, tip - headLen);
  };

  // 車体と重なっても見えるように、黒い縁を付ける
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = "#000";
  ctx.lineWidth = 11;
  path();
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.lineWidth = 6;
  path();
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(0, tip);
  ctx.lineTo(-wing, tip - headLen);
  ctx.lineTo(wing, tip - headLen);
  ctx.closePath();
  ctx.strokeStyle = "#000";
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

// ---------- ロール / ピッチ ゲージ ----------
//
// デジタルクリノメーター風の円形ゲージ。左右のアークに ±range° の目盛りを置き、
// 内側に、傾きに応じて回転する車体と基準線（地面）を描く。
// opts: { label, range, l1, l2, viewType: 'roll' | 'pitch' }
export function drawClinoGauge(canvas, value, opts) {
  const { ctx, w, h } = fitCanvas(canvas);
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, w, h);

  const { range, l1, l2, viewType } = opts;
  const val = value || 0;
  const valColor = alarmColor(val, l1, l2);
  // 画面上の回転角（時計回りが正）。側面図は右が前なので、
  // ピッチ + (のぼり) で前が上がるように符号を反転する
  const drawDeg = viewType === "pitch" ? -val : val;

  // ゲージ中心・半径
  const labelH = Math.max(13, h * 0.08);
  const numH = Math.max(18, h * 0.14);
  const top = labelH + numH + 4;
  const radius = Math.min(w / 2 - 5, (h - top) / 2 - 4);
  const cx = w / 2;
  const cy = top + (h - top) / 2;

  // 放射グラデーション（オレンジグロー）
  const grd = ctx.createRadialGradient(cx, cy, radius * 0.1, cx, cy, radius * 0.85);
  grd.addColorStop(0, "rgba(155, 55, 5, 0.55)");
  grd.addColorStop(1, "rgba(15, 4, 0, 0)");
  ctx.fillStyle = grd;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fill();

  // 外周リング
  ctx.lineCap = "butt";
  ctx.strokeStyle = "#333";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.stroke();

  // 左右のアーク。side = 1 が右 (3時中心)、-1 が左 (9時中心)
  const onArc = (side, deg, r) => {
    const a = (deg * Math.PI) / 180;
    return [cx + side * r * Math.cos(a), cy + r * Math.sin(a)];
  };
  const strokeArc = (side, from, to, r) => {
    const a = (from * Math.PI) / 180;
    const b = (to * Math.PI) / 180;
    ctx.beginPath();
    if (side > 0) ctx.arc(cx, cy, r, a, b);
    else ctx.arc(cx, cy, r, Math.PI - b, Math.PI - a);
    ctx.stroke();
  };

  const tickFont = Math.max(10, radius * 0.115);
  ctx.font = `600 ${tickFont}px ${FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  for (const side of [-1, 1]) {
    // 注意 (黄) / 警告 (赤) の範囲
    ctx.lineWidth = Math.max(2.5, radius * 0.035);
    for (const sign of [-1, 1]) {
      const zone = (from, to, color) => {
        ctx.strokeStyle = color;
        strokeArc(side, Math.min(sign * from, sign * to), Math.max(sign * from, sign * to), radius * 0.965);
      };
      zone(l1, l2, "#B8930A");
      zone(l2, range, "#C23B3B");
    }

    for (let d = -range; d <= range; d += 5) {
      const long = d % 10 === 0;
      ctx.strokeStyle = long ? "#E8843C" : "#8A5028";
      ctx.lineWidth = long ? 2 : 1.2;
      ctx.beginPath();
      ctx.moveTo(...onArc(side, d, radius * (long ? 0.81 : 0.86)));
      ctx.lineTo(...onArc(side, d, radius * 0.93));
      ctx.stroke();
      if (long) {
        ctx.fillStyle = "#C08050";
        ctx.fillText(String(Math.abs(d)), ...onArc(side, d, radius * 0.71));
      }
    }
  }

  // 傾きに応じて回転する基準線（地面）と車体
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((drawDeg * Math.PI) / 180);

  const lineHalf = radius * 0.6;
  const groundY = radius * 0.17;
  ctx.strokeStyle = "#FF6600";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-lineHalf, groundY);
  ctx.lineTo(lineHalf, groundY);
  ctx.stroke();

  if (viewType === "pitch") {
    drawCarSide(ctx, 0, groundY, (radius * 1.02) / 3890);
  } else {
    drawCarRear(ctx, 0, groundY, (radius * 0.62) / 1645);
  }
  ctx.restore();

  // 現在角の指針（左右のアーク上）
  const clamped = Math.max(-range, Math.min(range, drawDeg));
  ctx.fillStyle = valColor;
  for (const side of [-1, 1]) {
    // 左は点対称の位置を指す（基準線の両端に対応）
    const deg = side * clamped;
    const half = 3.2;
    ctx.beginPath();
    ctx.moveTo(...onArc(side, deg, radius * 0.8));
    ctx.lineTo(...onArc(side, deg - half, radius * 0.985));
    ctx.lineTo(...onArc(side, deg + half, radius * 0.985));
    ctx.closePath();
    ctx.fill();
  }

  // ラベル（上端）と数値
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.font = `600 ${labelH * 0.75}px ${FONT}`;
  ctx.fillStyle = "#888";
  ctx.fillText(opts.label, cx, 4);
  ctx.font = `700 ${numH}px ${FONT}`;
  ctx.fillStyle = valColor;
  ctx.fillText(`${Math.round(val) || 0}°`, cx, labelH + 1);
}

// ---------- 5ドアSUV の車体 ----------
//
// 実寸 (mm) で座標を持ち、scale (px/mm) を掛けて描く。
// 全長 3890 (スペアタイヤ込み) / 全幅 1645 / 全高 1725 / ホイールベース 2590

const BODY_LINE = "#D8D8D8";
const BODY_FILL = "#16181A";
const GLASS_FILL = "#33424D";
const TIRE_FILL = "#050505";

// 原点からの mm 座標で多角形を描く。y は上向きを正とする
function polygon(ctx, ox, oy, s, points, { fill, stroke = BODY_LINE, width = 1.5 } = {}) {
  ctx.beginPath();
  points.forEach(([x, y], i) => {
    if (i === 0) ctx.moveTo(ox + x * s, oy - y * s);
    else ctx.lineTo(ox + x * s, oy - y * s);
  });
  ctx.closePath();
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.lineJoin = "round";
    ctx.stroke();
  }
}

function box(x1, y1, x2, y2) {
  return [[x1, y1], [x2, y1], [x2, y2], [x1, y2]];
}

function disc(ctx, x, y, r, { fill, stroke = BODY_LINE, width = 1.5 } = {}) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.stroke();
  }
}

// 側面図（右が前）。(ox, oy) は車体中央の接地点
function drawCarSide(ctx, ox, oy, s) {
  const p = (pts, o) => polygon(ctx, ox, oy, s, pts, o);
  const glass = { fill: GLASS_FILL, width: 1 };

  // スペアタイヤ
  p(box(-1945, 560, -1720, 1260), { fill: TIRE_FILL });
  // 車体
  p([
    [-1720, 420], [-1720, 1080], [-1680, 1700], [560, 1725], [840, 1140],
    [1800, 1070], [1860, 960], [1860, 640], [1945, 620], [1945, 420],
  ], { fill: BODY_FILL });
  // 窓（後ろから クォーター / 後席 / 前席）
  p([[-1590, 1130], [-1555, 1570], [-960, 1580], [-960, 1130]], glass);
  p([[-860, 1130], [-860, 1580], [-180, 1590], [-180, 1130]], glass);
  p([[-90, 1130], [-90, 1590], [480, 1595], [690, 1130]], glass);
  // ドアの分割線
  ctx.strokeStyle = "#777";
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const x of [-910, -135, 740]) {
    ctx.moveTo(ox + x * s, oy - 1080 * s);
    ctx.lineTo(ox + x * s, oy - 480 * s);
  }
  ctx.stroke();
  // ホイールアーチとタイヤ
  for (const x of [-1240, 1350]) {
    p([[x - 470, 420], [x - 330, 820], [x + 330, 820], [x + 470, 420]], { fill: "#000", width: 1 });
    disc(ctx, ox + x * s, oy - 345 * s, 345 * s, { fill: TIRE_FILL, width: 2 });
    disc(ctx, ox + x * s, oy - 345 * s, 165 * s, { width: 1 });
  }
}

// 後面図。(ox, oy) は左右中央の接地点
function drawCarRear(ctx, ox, oy, s) {
  const p = (pts, o) => polygon(ctx, ox, oy, s, pts, o);
  // タイヤ
  p(box(-800, 0, -585, 520), { fill: TIRE_FILL });
  p(box(585, 0, 800, 520), { fill: TIRE_FILL });
  // オーバーフェンダー
  p([[-822, 480], [-822, 720], [-730, 860], [730, 860], [822, 720], [822, 480]], { fill: BODY_FILL });
  // キャビン
  p([[-735, 560], [-735, 1080], [-655, 1690], [-600, 1725], [600, 1725], [655, 1690], [735, 1080], [735, 560]], { fill: BODY_FILL });
  // リアウィンドウ
  p([[-590, 1130], [-545, 1580], [545, 1580], [590, 1130]], { fill: GLASS_FILL, width: 1 });
  // バンパーとテールランプ
  p(box(-790, 400, 790, 590), { fill: BODY_FILL });
  for (const x of [-740, 520]) p(box(x, 440, x + 220, 550), { fill: "#8E2A2A", stroke: null });
  // スペアタイヤ
  disc(ctx, ox, oy - 900 * s, 350 * s, { fill: TIRE_FILL, width: 2 });
  disc(ctx, ox, oy - 900 * s, 165 * s, { width: 1 });
}

// 俯瞰図（上が前）。(cx, cy) は車体中央
function drawCarTop(ctx, cx, cy, s) {
  const p = (pts, o) => polygon(ctx, cx, cy, s, pts, o);
  const glass = { fill: GLASS_FILL, width: 1 };
  // タイヤ
  for (const y of [1350, -1240]) {
    p(box(-840, y - 345, -600, y + 345), { fill: TIRE_FILL });
    p(box(600, y - 345, 840, y + 345), { fill: TIRE_FILL });
  }
  // スペアタイヤ
  p(box(-350, -1945, 350, -1700), { fill: TIRE_FILL });
  // 車体
  p([
    [-640, 1945], [640, 1945], [735, 1780], [735, -1720], [-735, -1720], [-735, 1780],
  ], { fill: BODY_FILL, width: 2 });
  // ボンネットの折り目
  ctx.strokeStyle = "#777";
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const x of [-430, 430]) {
    ctx.moveTo(cx + x * s, cy - 1800 * s);
    ctx.lineTo(cx + x * s, cy - 960 * s);
  }
  ctx.stroke();
  // フロントガラス / サイドガラス / リアガラス
  p([[-680, 850], [680, 850], [600, 560], [-600, 560]], glass);
  for (const m of [-1, 1]) {
    p([[m * 690, 760], [m * 690, -1620], [m * 615, -1560], [m * 615, 540]], glass);
  }
  // ルーフとリブ
  p(box(-600, -1620, 600, 540), { fill: "#1E2124", width: 1.2 });
  ctx.strokeStyle = "#555";
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const x of [-360, -120, 120, 360]) {
    ctx.moveTo(cx + x * s, cy - 380 * s);
    ctx.lineTo(cx + x * s, cy + 1460 * s);
  }
  ctx.stroke();
  // ドアミラー
  for (const m of [-1, 1]) p(box(m * 735, 640, m * 930, 760), { fill: BODY_FILL, width: 1 });
}

function alarmColor(value, L1, L2) {
  const v = Math.abs(value);
  if (v < L1) return "#00FF88";
  if (v < L2) return "#FFCC00";
  return "#FF5050";
}
