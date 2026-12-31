// Canvas 描画。物理デバイス版 (135x240) のロジックを論理座標系に移植。
// 1 つの canvas を CSS サイズに合わせて backing store スケール、
// 描画は論理座標で行い view box に fit させる。

const COLOR_WHITE = "#FFFFFF";
const COLOR_GRAY = "#888888";
export const FONT = "system-ui, -apple-system, Helvetica, Arial, sans-serif";

// 気象庁「風の強さと吹き方」の、走行中の車への影響に合わせた区分（平均風速 m/s）
// https://www.jma.go.jp/jma/kishou/know/yougo_hp/kazehyo.html
const WIND_CAUTION = 10; // やや強い風: 高速運転中では横風に流される感覚を受ける
const WIND_WARNING = 15; // 強い風: 高速運転中では横風に流される感覚が大きくなる

export function windColor(speedMps) {
  // 画面の数値（小数 1 桁）と色が食い違わないよう、同じ桁に丸めて比べる
  const speed = Math.round(speedMps * 10) / 10;
  if (speed < WIND_CAUTION) return "#00FF00";
  if (speed < WIND_WARNING) return "#FFFF00";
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
  // 毎フレーム呼ばれるので、大きさが変わったときだけ作り直す
  const pw = Math.floor(w * dpr);
  const ph = Math.floor(h * dpr);
  if (canvas.width !== pw || canvas.height !== ph) {
    canvas.width = pw;
    canvas.height = ph;
  }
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
  // 最大まで傾けても、車体が目盛りの数字に重ならない位置と大きさにする
  const groundY = radius * (viewType === "pitch" ? 0.2 : 0.25);
  ctx.strokeStyle = "#FF6600";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-lineHalf, groundY);
  ctx.lineTo(lineHalf, groundY);
  ctx.stroke();

  if (viewType === "pitch") {
    drawCarSide(ctx, 0, groundY, (radius * 1.06) / 3890);
  } else {
    drawCarRear(ctx, 0, groundY, (radius * 0.66) / 1645);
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
// 全長 3890 (スペアタイヤ込み) / 全幅 1645 / 全高 1725 / ホイールベース 2590。
// 各部の位置は実車の写真から測った比率に合わせている

const ROOF_BOX = true; // ルーフボックスとベースキャリアを描くか
const BODY_LINE = "#D8D8D8";
const BODY_FILL = "#7E868C";
const GLASS_FILL = "#24313A";
const TRIM = { fill: "#1D1F22", stroke: "#8A9096", width: 1 }; // 黒い樹脂部品と屋根
const TIRE = { fill: "#0A0A0A", stroke: "#8A9096", width: 1 };
const LAMP = { fill: "#D23A3A", stroke: null };

// 原点からの mm 座標で多角形を描く。y は上向きを正とする
function polygon(ctx, ox, oy, s, points, { fill, stroke = BODY_LINE, width = 1.3 } = {}) {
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

// 角を c だけ落とした矩形。c = 0 なら普通の矩形
function box(x1, y1, x2, y2, c = 0) {
  if (!c) return [[x1, y1], [x2, y1], [x2, y2], [x1, y2]];
  return [
    [x1 + c, y1], [x2 - c, y1], [x2, y1 + c], [x2, y2 - c],
    [x2 - c, y2], [x1 + c, y2], [x1, y2 - c], [x1, y1 + c],
  ];
}

function disc(ctx, x, y, r, { fill, stroke = BODY_LINE, width = 1.3 } = {}) {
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
  const glass = { fill: GLASS_FILL, stroke: "#111", width: 1 };

  if (ROOF_BOX) {
    for (const x of [-355, -1095]) p(box(x - 60, 1700, x + 60, 1800), TRIM);
    p([[-1550, 1780], [240, 1780], [296, 1880], [-1603, 1880]], TRIM);
    p([[-1585, 1880], [278, 1880], [250, 1980], [175, 2060], [-1480, 2060], [-1560, 1980]], TRIM);
  }
  // スペアタイヤ
  p(box(-1955, 640, -1780, 1330, 40), TIRE);
  // 車体
  p([
    [-1775, 420], [-1775, 1100], [-1740, 1690], [500, 1690], [860, 1210],
    [1790, 1110], [1845, 1040], [1845, 420],
  ], { fill: BODY_FILL });
  // 黒い屋根
  p([[-1740, 1660], [-1725, 1725], [450, 1730], [530, 1660]], TRIM);
  // 窓（後ろから クォーター / 後席 / 前席）
  p(box(-1610, 1190, -1340, 1580, 50), glass);
  p(box(-1156, 1190, -486, 1580, 40), glass);
  p([[-282, 1190], [-282, 1580], [400, 1580], [560, 1330], [560, 1190]], glass);
  // ドアの分割線
  ctx.strokeStyle = "#3A3F43";
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const [x, top] of [[-1255, 1640], [-387, 1640], [703, 1190]]) {
    ctx.moveTo(ox + x * s, oy - top * s);
    ctx.lineTo(ox + x * s, oy - 440 * s);
  }
  ctx.stroke();
  // サイドシル、前後バンパー、グリル、ドアミラー
  p(box(-900, 340, 820, 440), TRIM);
  p([[1600, 420], [1600, 720], [1945, 720], [1945, 520], [1870, 400]], TRIM);
  p(box(-1860, 400, -1600, 670), TRIM);
  p(box(1755, 770, 1850, 1030), TRIM);
  p(box(400, 1090, 590, 1290, 40), TRIM);
  // オーバーフェンダー、タイヤ、ホイール
  for (const x of [-1335, 1255]) {
    p([
      [x - 480, 430], [x - 410, 740], [x - 270, 905],
      [x + 270, 905], [x + 410, 740], [x + 480, 430],
    ], TRIM);
    const cx = ox + x * s;
    const cy = oy - 350 * s;
    disc(ctx, cx, cy, 350 * s, TIRE);
    disc(ctx, cx, cy, 215 * s, { fill: "#4A4F54", stroke: BODY_LINE, width: 1 });
    ctx.strokeStyle = "#0A0A0A";
    ctx.lineWidth = Math.max(1, 45 * s);
    ctx.beginPath();
    for (let i = 0; i < 5; i++) {
      const a = (i * 2 * Math.PI) / 5 + Math.PI / 2;
      ctx.moveTo(cx + 80 * s * Math.cos(a), cy + 80 * s * Math.sin(a));
      ctx.lineTo(cx + 195 * s * Math.cos(a), cy + 195 * s * Math.sin(a));
    }
    ctx.stroke();
  }
}

// 後面図。(ox, oy) は左右中央の接地点
function drawCarRear(ctx, ox, oy, s) {
  const p = (pts, o) => polygon(ctx, ox, oy, s, pts, o);
  if (ROOF_BOX) {
    p([[-630, 1795], [190, 1795], [223, 1880], [-667, 1880]], TRIM);
    p([[-650, 1880], [206, 1880], [190, 1980], [121, 2070], [-565, 2070], [-634, 1980]], TRIM);
    p(box(-710, 1755, 710, 1795), TRIM);
  }
  // タイヤ
  p(box(-805, 0, -590, 520, 30), TIRE);
  p(box(590, 0, 805, 520, 30), TIRE);
  // オーバーフェンダー
  for (const m of [-1, 1]) {
    p([[m * 700, 600], [m * 822, 600], [m * 822, 800], [m * 760, 905], [m * 700, 905]], TRIM);
  }
  // 車体と黒い屋根
  p([[-735, 560], [-735, 1080], [-655, 1700], [655, 1700], [735, 1080], [735, 560]], { fill: BODY_FILL });
  p([[-662, 1690], [-625, 1730], [625, 1730], [662, 1690]], TRIM);
  // 後窓、ハイマウントランプ、右側のヒンジ
  p(box(-570, 1190, 570, 1600, 60), { fill: GLASS_FILL, stroke: "#111", width: 1 });
  p(box(-70, 1630, 70, 1665), LAMP);
  p(box(590, 1195, 680, 1310), { ...TRIM, stroke: null });
  p(box(600, 770, 690, 880), { ...TRIM, stroke: null });
  // バンパーと横長のランプ
  p(box(-822, 385, 822, 680, 50), TRIM);
  p(box(-740, 455, -400, 575), LAMP);
  p(box(400, 455, 740, 575), LAMP);
  // スペアタイヤ
  disc(ctx, ox, oy - 985 * s, 350 * s, TIRE);
  disc(ctx, ox, oy - 985 * s, 225 * s, { fill: "#2B2E31", stroke: BODY_LINE, width: 1 });
}

function alarmColor(value, L1, L2) {
  const v = Math.abs(value);
  if (v < L1) return "#00FF88";
  if (v < L2) return "#FFCC00";
  return "#FF5050";
}
