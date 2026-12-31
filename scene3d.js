// 風パネルの 3D 描画。車を後方の斜め上から見下ろす。
// ライブラリは使わず、立体の面を Canvas 2D に透視投影して塗る。
//
// 座標系 (mm): x = 右, y = 前, z = 上。原点は車体中央の接地点

import { fitCanvas, FONT } from "./render.js";

const RING_R = 3000; // 地面の方位盤の半径
const LABEL_R = RING_R * 1.14;
const ARROW_R = 2850; // 風の矢印の半長
// 矢印の高さ。高く浮かせると画面上で車の前方にずれて見えるので、車体の中ほどに置き、
// 隠れないよう車より後に描く
const ARROW_Z = 1000;

const CAMERA_DISTANCE = 11500;
const CAMERA_AZIMUTH = 0; // 0 = 真後ろ。左右の風向を読み違えないよう正対させる

const LINE = "#D8D8D8";
const PAINT = [150, 160, 168];
const ROOF = [44, 47, 51];
const TRIM = [50, 53, 57]; // 黒い樹脂部品
const TRIM_LINE = "#7D848A";
const LAMP = "#D23A3A";
const GLASS = [44, 60, 72];
const RUBBER = [30, 31, 33];
const LIGHT = normalize([-0.35, -0.55, 0.9]);

// ---------- ベクトル ----------

function sub(a, b) {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
function dot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
function cross(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}
function normalize(a) {
  const n = Math.hypot(...a) || 1;
  return [a[0] / n, a[1] / n, a[2] / n];
}
function centroid(points) {
  const c = [0, 0, 0];
  for (const p of points) for (let i = 0; i < 3; i++) c[i] += p[i] / points.length;
  return c;
}
// 進行方向から時計回りに deg、半径 r の点
function polar(deg, r, z = 0) {
  const a = (deg * Math.PI) / 180;
  return [r * Math.sin(a), r * Math.cos(a), z];
}
function circle(r, z = 0, n = 72) {
  return Array.from({ length: n }, (_, i) => polar((i * 360) / n, r, z));
}

// ---------- カメラ ----------

// 方位盤と矢印の可動範囲がちょうど収まるように拡大率を決める
function createCamera(w, h) {
  // 縦に余裕があるほど高い位置から見て、縦の空きを減らす
  const elevation = Math.max(43, Math.min(52, 43 + (1.3 - w / h) * 25));
  const el = (elevation * Math.PI) / 180;
  const az = (CAMERA_AZIMUTH * Math.PI) / 180;
  const target = [0, 0, 400];
  const eye = [
    target[0] + CAMERA_DISTANCE * Math.cos(el) * Math.sin(az),
    target[1] - CAMERA_DISTANCE * Math.cos(el) * Math.cos(az),
    target[2] + CAMERA_DISTANCE * Math.sin(el),
  ];
  const forward = normalize(sub(target, eye));
  const right = normalize(cross(forward, [0, 0, 1]));
  const up = cross(right, forward);
  const raw = (p) => {
    const v = sub(p, eye);
    const depth = dot(v, forward);
    return [dot(v, right) / depth, -dot(v, up) / depth];
  };

  const bounds = [...circle(LABEL_R + 150), ...circle(ARROW_R, ARROW_Z)].map(raw);
  const xs = bounds.map((p) => p[0]);
  const ys = bounds.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs);
  const y0 = Math.min(...ys), y1 = Math.max(...ys);
  const pad = 6;
  const scale = Math.min((w - pad * 2) / (x1 - x0), (h - pad * 2) / (y1 - y0));
  // 下端に重なる速度・高度の表示を避けて、余白の範囲で少し上に寄せる
  const slack = (h - (y1 - y0) * scale) / 2 - 2;
  const midY = h / 2 - Math.max(0, Math.min(14, slack));
  const project = (p) => {
    const [x, y] = raw(p);
    return [w / 2 + (x - (x0 + x1) / 2) * scale, midY + (y - (y0 + y1) / 2) * scale];
  };
  // 原点付近での 1mm あたりの px。線の太さや文字の大きさに使う
  const unit = scale / CAMERA_DISTANCE;
  return { eye, project, unit };
}

// ---------- 面と立体 ----------

function tracePath(ctx, cam, points, close = true) {
  ctx.beginPath();
  points.forEach((p, i) => {
    const [x, y] = cam.project(p);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  if (close) ctx.closePath();
}

function shade(rgb, normal) {
  const k = 0.4 + 0.6 * Math.max(0, dot(normal, LIGHT));
  return `rgb(${rgb.map((c) => Math.round(c * k)).join(",")})`;
}

// 凸な立体を描く。カメラから見える面だけを塗るので、面の並べ替えは不要
function drawSolid(ctx, cam, faces, { color, line = LINE, width = 1 }) {
  const center = centroid(faces.flat());
  for (const face of faces) {
    const c = centroid(face);
    let n = normalize(cross(sub(face[1], face[0]), sub(face[2], face[0])));
    if (dot(n, sub(c, center)) < 0) n = n.map((v) => -v);
    if (dot(n, sub(cam.eye, c)) <= 0) continue;
    tracePath(ctx, cam, face);
    ctx.fillStyle = shade(color, n);
    ctx.fill();
    // 線を描かない面も、隣との隙間が見えないよう同色で縁取る
    ctx.strokeStyle = line || ctx.fillStyle;
    ctx.lineWidth = line ? width : 0.7;
    ctx.stroke();
  }
}

// 下面と上面の矩形 [x0, x1, y0, y1, z] から錐台を作る
function frustum(lower, upper) {
  const quad = ([x0, x1, y0, y1, z]) => [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]];
  const b = quad(lower);
  const t = quad(upper);
  return {
    top: t,
    bottom: b,
    rear: [b[0], b[1], t[1], t[0]],
    right: [b[1], b[2], t[2], t[1]],
    front: [b[2], b[3], t[3], t[2]],
    left: [b[3], b[0], t[0], t[3]],
  };
}
function block(x0, x1, y0, y1, z0, z1) {
  return frustum([x0, x1, y0, y1, z0], [x0, x1, y0, y1, z1]);
}

// 四角い面の上に、u, v (0〜1) で指定した矩形を貼る（窓・ランプ用）
function patch([p00, p10, p11, p01], u0, v0, u1, v1) {
  const at = (u, v) =>
    [0, 1, 2].map(
      (i) =>
        (1 - v) * ((1 - u) * p00[i] + u * p10[i]) + v * ((1 - u) * p01[i] + u * p11[i]),
    );
  return [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)];
}

// 円柱。axis は 'x' (車輪) か 'y' (スペアタイヤ)
function cylinder(axis, from, to, c1, c2, r, n = 20) {
  const ring = (t) =>
    Array.from({ length: n }, (_, i) => {
      const a = (i * 2 * Math.PI) / n;
      const p = c1 + r * Math.cos(a);
      const q = c2 + r * Math.sin(a);
      return axis === "x" ? [t, p, q] : [p, t, q];
    });
  const a = ring(from);
  const b = ring(to);
  const sides = a.map((p, i) => [p, a[(i + 1) % n], b[(i + 1) % n], b[i]]);
  return { caps: [a, b], sides };
}

function drawCylinder(ctx, cam, cyl, color, hubR = 0) {
  drawSolid(ctx, cam, [...cyl.sides, ...cyl.caps], { color, line: null });
  for (const cap of cyl.caps) {
    const c = centroid(cap);
    const n = sub(c, centroid(cyl.caps.flat()));
    if (dot(n, sub(cam.eye, c)) <= 0) continue;
    ctx.strokeStyle = LINE;
    ctx.lineWidth = 1.3;
    tracePath(ctx, cam, cap);
    ctx.stroke();
    if (!hubR) continue;
    tracePath(ctx, cam, cap.map((p) => p.map((v, i) => c[i] + (v - c[i]) * hubR)));
    ctx.fillStyle = "#3A3E42";
    ctx.fill();
  }
}

// ---------- 5ドアSUV の車体 ----------
//
// 全長 3890 (スペアタイヤ込み) / 全幅 1645 / 全高 1725 / ホイールベース 2590。
// 各部の位置は実車の写真から測った比率に合わせている

const AXLES = [1255, -1335];
const ROOF_BOX = true; // ルーフボックスとベースキャリアを描くか

function drawCar(ctx, cam) {
  const solid = (part, color = PAINT, line = LINE) =>
    drawSolid(ctx, cam, Object.values(part), { color, line });
  const black = (part) => solid(part, TRIM, TRIM_LINE);
  const decal = (points, fill, line = null) => {
    tracePath(ctx, cam, points);
    ctx.fillStyle = fill;
    ctx.fill();
    if (!line) return;
    ctx.strokeStyle = line;
    ctx.lineWidth = 0.8;
    ctx.stroke();
  };
  // 左右対称の部品。x0 < x1 は右側の座標
  const both = (draw) => {
    for (const m of [-1, 1]) draw((x0, x1) => (m > 0 ? [x0, x1] : [-x1, -x0]));
  };
  const glass = `rgb(${GLASS.join(",")})`;
  const trim = `rgb(${TRIM.join(",")})`;

  // 奥から手前の順に描く
  black(block(-790, 790, 1760, 1945, 420, 720));
  for (const y of AXLES) {
    both((mx) => drawCylinder(ctx, cam, cylinder("x", ...mx(600, 815), y, 350, 350), RUBBER));
  }
  const body = block(-735, 735, -1775, 1835, 440, 1100);
  solid(body);
  // 黒いオーバーフェンダー
  for (const y of AXLES) {
    both((mx) => {
      const [x0, x1] = mx(700, 822);
      black(frustum([x0, x1, y - 470, y + 470, 520], [x0, x1, y - 300, y + 300, 905]));
    });
  }
  // ボンネットとドアミラー
  solid(frustum([-690, 690, 850, 1835, 1100], [-650, 650, 850, 1790, 1190]));
  both((mx) => {
    const [x0, x1] = mx(745, 960);
    black(block(x0, x1, 480, 600, 1090, 1290));
  });

  // キャビンと黒い屋根
  const cabin = frustum([-735, 735, -1775, 860, 1100], [-650, 650, -1735, 500, 1680]);
  solid(cabin);
  for (const [u0, u1] of [[0.06, 0.17], [0.25, 0.52], [0.6, 0.9]]) {
    decal(patch(cabin.right, u0, 0.14, u1, 0.8), glass);
    decal(patch(cabin.left, 1 - u1, 0.14, 1 - u0, 0.8), glass);
  }
  const roof = frustum([-665, 665, -1750, 525, 1680], [-625, 625, -1715, 480, 1730]);
  solid(roof, ROOF, TRIM_LINE);
  ctx.strokeStyle = TRIM_LINE;
  ctx.lineWidth = 1;
  for (const u of [0.25, 0.42, 0.58, 0.75]) {
    const [a, , , b] = patch(roof.top, u, 0.05, u, 0.9);
    tracePath(ctx, cam, [a, b], false);
    ctx.stroke();
  }
  if (ROOF_BOX) drawRoofBox(ctx, cam, black);

  // バックドア: 窓、ハイマウントランプ、右側のヒンジ
  decal(patch(cabin.rear, 0.1, 0.16, 0.9, 0.86), glass, "#1B1D1F");
  decal(patch(cabin.rear, 0.46, 0.91, 0.54, 0.97), LAMP);
  decal(patch(cabin.rear, 0.93, 0.17, 0.985, 0.36), trim);
  decal(patch(body.rear, 0.89, 0.5, 0.95, 0.68), trim);

  const bumper = block(-805, 805, -1860, -1700, 390, 670);
  black(bumper);
  for (const [u0, u1] of [[0.04, 0.26], [0.74, 0.96]]) {
    decal(patch(bumper.rear, u0, 0.24, u1, 0.7), LAMP);
  }
  drawCylinder(ctx, cam, cylinder("y", -1960, -1780, 0, 985, 345, 32), RUBBER, 0.64);
}

// 左寄りに積んだルーフボックスと 2 本のベースキャリア
function drawRoofBox(ctx, cam, black) {
  for (const y of [-355, -1095]) black(block(-710, 710, y - 40, y + 40, 1760, 1795));
  black(frustum([-630, 190, -1550, 240, 1795], [-667, 223, -1603, 296, 1880]));
  const lid = frustum([-650, 206, -1585, 278, 1880], [-565, 121, -1480, 175, 2070]);
  black(lid);
  ctx.lineWidth = Math.max(1, cam.unit * 40);
  ctx.strokeStyle = "#17191B";
  for (const u of [0.25, 0.5, 0.75]) {
    const [a, , , b] = patch(lid.top, u, 0.06, u, 0.94);
    tracePath(ctx, cam, [a, b], false);
    ctx.stroke();
  }
}

// ---------- 地面の方位盤 ----------

function drawGround(ctx, cam, heading) {
  tracePath(ctx, cam, circle(RING_R));
  ctx.fillStyle = "#14181B";
  ctx.fill();
  ctx.strokeStyle = "#4A5158";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  tracePath(ctx, cam, circle(RING_R * 0.7));
  ctx.strokeStyle = "#23292E";
  ctx.lineWidth = 1;
  ctx.stroke();

  // 目盛りと方位は、進行方位に合わせて回る
  for (let b = 0; b < 360; b += 15) {
    const major = b % 45 === 0;
    tracePath(ctx, cam, [
      polar(b - heading, RING_R * (major ? 0.92 : 0.96)),
      polar(b - heading, RING_R),
    ], false);
    ctx.strokeStyle = major ? "#AAA" : "#555";
    ctx.lineWidth = major ? 2 : 1;
    ctx.stroke();
  }
  // 車の影
  tracePath(ctx, cam, [
    [-900, -2000, 0], [900, -2000, 0], [900, 2000, 0], [-900, 2000, 0],
  ]);
  ctx.fillStyle = "rgba(0, 0, 0, 0.6)";
  ctx.fill();
}

// 車に隠れないよう、車より後に描く
function drawCompassLabels(ctx, cam, heading) {
  ctx.font = `700 ${Math.max(12, cam.unit * 440)}px ${FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const [b, label] of [[0, "N"], [90, "E"], [180, "S"], [270, "W"]]) {
    ctx.fillStyle = label === "N" ? "#FF6B5E" : "#BBB";
    ctx.fillText(label, ...cam.project(polar(b - heading, LABEL_R)));
  }
}

// ---------- 風の矢印 ----------

// relDeg は車から見て風が吹いてくる方向。矢印は風上から風下へ向く
function windArrowParts(relDeg) {
  const from = polar(relDeg, 1); // 風上への単位ベクトル
  const side = [from[1], -from[0], 0];
  const at = (along, across, z) => [
    from[0] * along + side[0] * across,
    from[1] * along + side[1] * across,
    z,
  ];
  const neck = -ARROW_R + 950;
  return {
    shaft: (z) => [at(ARROW_R, -130, z), at(ARROW_R, 130, z), at(neck, 130, z), at(neck, -130, z)],
    head: (z) => [at(neck, -480, z), at(neck, 480, z), at(-ARROW_R, 0, z)],
  };
}

function drawWindShadow(ctx, cam, parts) {
  ctx.fillStyle = "rgba(0, 0, 0, 0.55)";
  for (const part of [parts.shaft, parts.head]) {
    tracePath(ctx, cam, part(0));
    ctx.fill();
  }
}

function drawWindArrow(ctx, cam, parts, color) {
  const rgb = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  const z0 = ARROW_Z - 130;
  const extrude = (part) => {
    const lower = part(z0);
    const upper = part(ARROW_Z);
    return [upper, lower, ...upper.map((p, i) => {
      const j = (i + 1) % upper.length;
      return [lower[i], lower[j], upper[j], p];
    })];
  };
  const solids = [parts.shaft, parts.head];

  // 車体と重なっても見分けられるよう、先に黒い縁を敷く
  ctx.lineJoin = "round";
  ctx.strokeStyle = "#000";
  ctx.lineWidth = 5;
  for (const part of solids) {
    for (const face of extrude(part)) {
      tracePath(ctx, cam, face);
      ctx.stroke();
    }
  }
  // カメラから遠いほうを先に塗る
  const far = (part) => -Math.hypot(...sub(centroid(part(ARROW_Z)), cam.eye));
  solids.sort((a, b) => far(a) - far(b));
  for (const part of solids) {
    drawSolid(ctx, cam, extrude(part), { color: rgb, line: null });
  }
  // 上面は風速の色をそのまま出す
  ctx.fillStyle = color;
  for (const part of solids) {
    tracePath(ctx, cam, part(ARROW_Z));
    ctx.fill();
  }
}

// ---------- 風の流れ ----------
//
// 細い筋を風下へ流す。低い筋は車より先に描いて車の陰に隠し、
// 高い筋は車の後に描いて屋根の上を通す

const FLOW_COUNT = 34;
const FLOW_TRAVEL = RING_R * 2;
const CALM_MPS = 0.3; // これ未満は無風とみなす

// 0〜1 の擬似乱数。同じ引数なら毎フレーム同じ値を返す
function hash(a, b) {
  const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return v - Math.floor(v);
}

// 筋を進める速さ (mm/s)。実際の風速の 0.45 倍で、強風でも目で追える
export function flowSpeed(mps) {
  if (!(mps >= CALM_MPS)) return 0;
  return Math.max(500, Math.min(mps, 16) * 450);
}

function drawFlow(ctx, cam, relDeg, mps, distance, layer) {
  if (!(mps >= CALM_MPS)) return;
  const from = polar(relDeg, 1);
  const length = 350 + Math.min(mps, 16) * 75;
  const steps = 4;
  ctx.lineCap = "butt";
  ctx.lineWidth = Math.max(1.4, cam.unit * 40);
  for (let i = 0; i < FLOW_COUNT; i++) {
    const high = i % 4 === 0;
    if (high !== (layer === "high")) continue;
    const d = distance + hash(i, 0.5) * FLOW_TRAVEL;
    const lap = Math.floor(d / FLOW_TRAVEL); // 1 周ごとに通る位置を変える
    const across = (hash(i, lap + 1) * 2 - 1) * RING_R * (high ? 0.4 : 0.95);
    const z = high ? 2150 + hash(i, lap + 2) * 350 : 120 + hash(i, lap + 2) * 450;
    const head = RING_R - (d - lap * FLOW_TRAVEL);
    const chord = Math.sqrt(RING_R ** 2 - across ** 2);
    const at = (along) => [
      from[0] * along + from[1] * across,
      from[1] * along - from[0] * across,
      z,
    ];
    // 尾に向かって薄く、方位盤の縁でも薄くする
    for (let k = 0; k < steps; k++) {
      const a = head + (length * k) / steps;
      const b = head + (length * (k + 1)) / steps;
      const edge = Math.min(1, (chord - Math.max(Math.abs(a), Math.abs(b))) / 500);
      if (edge <= 0) continue;
      tracePath(ctx, cam, [at(a), at(b)], false);
      ctx.strokeStyle = `rgba(205, 225, 238, ${(0.9 * edge * (1 - k / steps)).toFixed(3)})`;
      ctx.stroke();
    }
  }
  ctx.lineCap = "round";
}

// ---------- エントリ ----------

// opts: {
//   windDir (null なら風を描かない), windSpeed (m/s), windColor ('#RRGGBB'),
//   carHeading, flowDistance (流れの累積距離 mm。flowSpeed を積算して渡す)
// }
export function drawWindScene(
  canvas,
  { windDir, windSpeed = 0, windColor, carHeading, flowDistance = 0 },
) {
  const { ctx, w, h } = fitCanvas(canvas);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, w, h);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  const cam = createCamera(w, h);
  const relDeg = windDir != null ? windDir - carHeading : null;
  const arrow = relDeg != null ? windArrowParts(relDeg) : null;

  drawGround(ctx, cam, carHeading);
  if (arrow) {
    drawWindShadow(ctx, cam, arrow);
    drawFlow(ctx, cam, relDeg, windSpeed, flowDistance, "low");
  }
  drawCar(ctx, cam);
  drawCompassLabels(ctx, cam, carHeading);
  if (arrow) {
    drawFlow(ctx, cam, relDeg, windSpeed, flowDistance, "high");
    drawWindArrow(ctx, cam, arrow, windColor);
  }
}
