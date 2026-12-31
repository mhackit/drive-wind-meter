// Canvas 描画。物理デバイス版 (135x240) のロジックを論理座標系に移植。
// 1 つの canvas を CSS サイズに合わせて backing store スケール、
// 描画は論理座標で行い view box に fit させる。

const COLOR_WHITE = "#FFFFFF";
const COLOR_GRAY = "#888888";
const COLOR_DARK = "#222222";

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

// ---------- HUD (方位テープ + HDG ボックス + インジケーター) ----------

export function drawHud(canvas, hdg, indicators) {
  const { ctx, w, h } = fitCanvas(canvas);
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, w, h);

  const cx = w / 2;
  const tapeY = Math.max(20, h * 0.45);
  const tapeH = Math.max(18, h * 0.4);

  // HDG 数値ボックス
  const hdgText = String(Math.floor(hdg)).padStart(3, "0");
  const boxFontSize = Math.min(20, h * 0.35);
  ctx.font = `600 ${boxFontSize}px system-ui, -apple-system, Helvetica, Arial, sans-serif`;
  const boxW = ctx.measureText(hdgText).width + 12;
  const boxH = boxFontSize + 6;
  ctx.strokeStyle = COLOR_WHITE;
  ctx.lineWidth = 1;
  ctx.fillStyle = "#000";
  ctx.fillRect(cx - boxW / 2, 2, boxW, boxH);
  ctx.strokeRect(cx - boxW / 2, 2, boxW, boxH);
  ctx.fillStyle = COLOR_WHITE;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(hdgText, cx, 2 + boxH / 2);

  // テープ目盛り
  const pxPerDeg = Math.max(1.0, w / 100);
  const visibleHalf = Math.min(60, (w / 2) / pxPerDeg);

  // 中央カーソル
  ctx.strokeStyle = COLOR_WHITE;
  ctx.beginPath();
  ctx.moveTo(cx, tapeY);
  ctx.lineTo(cx, tapeY + tapeH);
  ctx.stroke();

  ctx.font = `500 ${Math.max(10, h * 0.18)}px system-ui, -apple-system, Helvetica, Arial, sans-serif`;
  ctx.textBaseline = "top";
  for (let d = -Math.ceil(visibleHalf / 15) * 15; d <= visibleHalf; d += 15) {
    const x = cx + d * pxPerDeg;
    if (x < 2 || x > w - 2) continue;
    const actual = ((Math.floor(hdg) + d) % 360 + 360) % 360;
    const tickH = actual % 45 === 0 ? 10 : 5;
    ctx.strokeStyle = COLOR_WHITE;
    ctx.beginPath();
    ctx.moveTo(x, tapeY + tapeH - tickH);
    ctx.lineTo(x, tapeY + tapeH);
    ctx.stroke();

    if (actual % 45 === 0) {
      const labels = {
        0: "N", 45: "NE", 90: "E", 135: "SE",
        180: "S", 225: "SW", 270: "W", 315: "NW",
      };
      const label = labels[actual];
      if (label) {
        ctx.fillStyle = COLOR_WHITE;
        ctx.fillText(label, x, tapeY + 2);
      }
    } else if (actual % 60 === 0) {
      ctx.fillStyle = COLOR_GRAY;
      ctx.fillText(String(actual), x, tapeY + 2);
    }
  }

}

// ---------- メイン Canvas (車体 + 風矢印) ----------

export function drawMain(canvas, opts) {
  const { ctx, w, h } = fitCanvas(canvas);
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, w, h);

  const cx = w / 2;
  const cy = h / 2;
  // 車体は領域の短辺の半分を最大長として収める
  const carHeight = Math.min(h * 0.7, w * 0.6);
  const carWidth = carHeight * 0.5; // 縦長の俯瞰

  // 風矢印のスケールも領域に合わせる
  const arrowLen = Math.min(w, h) * 0.42;

  drawWindArrow(ctx, cx, cy, opts.windDir, opts.carHeading, opts.windColor, arrowLen);
  drawCar(ctx, cx, cy, carWidth, carHeight);
}

function drawCar(ctx, cx, cy, carW, carH) {
  const c = COLOR_WHITE;
  const halfW = carW / 2;
  const halfH = carH / 2;

  // 車体外形
  ctx.strokeStyle = c;
  ctx.lineWidth = 2;
  ctx.strokeRect(cx - halfW, cy - halfH, carW, carH);

  // ボンネット (前方 1/3 あたりのライン)
  const bonnetY = cy - halfH + carH * 0.18;
  ctx.beginPath();
  ctx.moveTo(cx - halfW, bonnetY);
  ctx.lineTo(cx + halfW, bonnetY);
  ctx.stroke();

  // フロントグリル (縦線 3 本)
  ctx.beginPath();
  for (let i = -1; i <= 1; i++) {
    const x = cx + i * (carW * 0.18);
    ctx.moveTo(x, cy - halfH);
    ctx.lineTo(x, cy - halfH + carH * 0.08);
  }
  ctx.stroke();

  // リアバンパー
  const rearY = cy + halfH - carH * 0.11;
  ctx.beginPath();
  ctx.moveTo(cx - halfW, rearY);
  ctx.lineTo(cx + halfW, rearY);
  ctx.stroke();

  // タイヤ 4 本
  const tireW = carW * 0.22;
  const tireH = carH * 0.22;
  const tireXOff = halfW + tireW * 0.4;
  const tireYFront = cy - halfH + carH * 0.08;
  const tireYRear = cy + halfH - carH * 0.08 - tireH;
  for (const [tx, ty] of [
    [cx - tireXOff, tireYFront],
    [cx + tireXOff - tireW, tireYFront],
    [cx - tireXOff, tireYRear],
    [cx + tireXOff - tireW, tireYRear],
  ]) {
    ctx.fillStyle = "#000";
    ctx.fillRect(tx, ty, tireW, tireH);
    ctx.strokeStyle = c;
    ctx.strokeRect(tx, ty, tireW, tireH);
  }

  // 前方インジケーター (車体上部の三角)
  const tipY = cy - halfH - carH * 0.16;
  const baseY = cy - halfH - carH * 0.05;
  const indHalf = carW * 0.12;
  ctx.fillStyle = c;
  ctx.beginPath();
  ctx.moveTo(cx, tipY);
  ctx.lineTo(cx - indHalf, baseY);
  ctx.lineTo(cx + indHalf, baseY);
  ctx.closePath();
  ctx.fill();
}

// ---------- ロール / ピッチ ゲージ ----------

// 傾斜計風の半円ゲージ。
// opts: { label, range, l1, l2, axis ('horizontal' | 'vertical') }
//   axis='horizontal' (ロール用): 半円が上向き、左 -range / 右 +range
//   axis='vertical'   (ピッチ用): 半円が左向き、下 -range / 上 +range
export function drawGauge(canvas, value, opts) {
  const { ctx, w, h } = fitCanvas(canvas);
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, w, h);

  const range = opts.range;
  const L1 = opts.l1;
  const L2 = opts.l2;
  const axis = opts.axis || "horizontal";

  // ゲージ配置
  const margin = Math.min(w, h) * 0.08;
  const labelHeight = Math.max(16, h * 0.1);
  const valueHeight = Math.max(28, h * 0.22);

  const arcArea = {
    x: margin,
    y: labelHeight,
    w: w - margin * 2,
    h: h - labelHeight - valueHeight,
  };
  const arcRadius =
    axis === "horizontal"
      ? Math.min(arcArea.w / 2, arcArea.h * 0.95) * 0.95
      : Math.min(arcArea.h / 2, arcArea.w * 0.95) * 0.95;
  const arcInner = arcRadius * 0.65;
  const cx =
    axis === "horizontal" ? w / 2 : arcArea.x + arcRadius * 0.55;
  const cy =
    axis === "horizontal"
      ? arcArea.y + arcArea.h - arcRadius * 0.1
      : arcArea.y + arcArea.h / 2;

  function angleFor(deg) {
    const t = (deg + range) / (2 * range); // 0..1
    if (axis === "horizontal") {
      // 半円: -π (左) → -π/2 (上) → 0 (右)
      return -Math.PI + t * Math.PI;
    } else {
      // 半円: π/2 (下) → 0 (右) → -π/2 (上)
      return Math.PI / 2 - t * Math.PI;
    }
  }

  // 色ゾーン
  const zones = [
    { start: -range, end: -L2, color: "#aa3030" },
    { start: -L2, end: -L1, color: "#aaaa30" },
    { start: -L1, end: L1, color: "#308a30" },
    { start: L1, end: L2, color: "#aaaa30" },
    { start: L2, end: range, color: "#aa3030" },
  ];

  for (const z of zones) {
    if (z.start >= z.end) continue;
    const a1 = angleFor(z.start);
    const a2 = angleFor(z.end);
    const cw = a2 < a1; // 描画方向
    ctx.fillStyle = z.color;
    ctx.beginPath();
    ctx.arc(cx, cy, arcRadius, Math.min(a1, a2), Math.max(a1, a2), false);
    ctx.arc(cx, cy, arcInner, Math.max(a1, a2), Math.min(a1, a2), true);
    ctx.closePath();
    ctx.fill();
  }

  // 目盛り (10° 刻み)
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 1;
  for (let d = -range; d <= range; d += 5) {
    const a = angleFor(d);
    const long = d % 10 === 0;
    const r1 = arcRadius * 1.0;
    const r2 = arcRadius + (long ? 7 : 3);
    ctx.beginPath();
    ctx.moveTo(cx + r1 * Math.cos(a), cy + r1 * Math.sin(a));
    ctx.lineTo(cx + r2 * Math.cos(a), cy + r2 * Math.sin(a));
    ctx.stroke();
  }

  // 目盛りラベル (角の値)
  ctx.font = `500 ${Math.max(9, h * 0.06)}px system-ui, -apple-system, Helvetica, Arial, sans-serif`;
  ctx.fillStyle = "#888";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const d of [-range, -range / 2, 0, range / 2, range]) {
    const a = angleFor(d);
    const r = arcRadius + 18;
    ctx.fillText(String(d), cx + r * Math.cos(a), cy + r * Math.sin(a));
  }

  // 針
  const clamped = Math.max(-range, Math.min(range, value || 0));
  const needleA = angleFor(clamped);
  const valColor = alarmColor(value || 0, L1, L2);
  ctx.strokeStyle = valColor;
  ctx.lineWidth = 4;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(
    cx + arcRadius * 1.05 * Math.cos(needleA),
    cy + arcRadius * 1.05 * Math.sin(needleA),
  );
  ctx.stroke();
  // 中央ハブ
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.arc(cx, cy, Math.max(3, arcRadius * 0.05), 0, Math.PI * 2);
  ctx.fill();

  // 上部ラベル
  ctx.font = `600 ${Math.max(11, h * 0.09)}px system-ui, -apple-system, Helvetica, Arial, sans-serif`;
  ctx.fillStyle = "#888";
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.fillText(opts.label, w / 2, 4);

  // 下部 数値
  const numFontSize = Math.max(22, h * 0.17);
  ctx.font = `700 ${numFontSize}px system-ui, -apple-system, Helvetica, Arial, sans-serif`;
  ctx.fillStyle = valColor;
  ctx.textAlign = "center";
  ctx.textBaseline = "bottom";
  const sign = value > 0 ? "+" : value < 0 ? "" : " ";
  const valText = `${sign}${Math.round(value || 0)}°`;
  ctx.fillText(valText, w / 2, h - 4);

  // アラームレベル表示 (右下)
  const lvl = alarmLevel(value || 0, L1, L2);
  if (lvl > 0) {
    ctx.font = `600 ${Math.max(10, h * 0.07)}px system-ui, -apple-system, Helvetica, Arial, sans-serif`;
    ctx.fillStyle = valColor;
    ctx.textAlign = "right";
    ctx.textBaseline = "bottom";
    ctx.fillText(`L${lvl}`, w - 6, h - numFontSize - 8);
  }
}

// ---------- ピッチ縦バー (車体の上下傾斜を直感的に表す) ----------
//
// 縦に並んだ色帯バーで、針 (左右の三角) が現在のピッチ値を指す。
// 同時に小さな車体の側面シルエットを描いて、車が上下にどれだけ
// 傾いているかをコックピットインジケーター風に視覚化する。
export function drawPitchGauge(canvas, value, opts) {
  const { ctx, w, h } = fitCanvas(canvas);
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, w, h);

  const range = opts.range; // 40
  const L1 = opts.l1;
  const L2 = opts.l2;

  const labelH = Math.max(14, h * 0.09);
  const valueH = Math.max(24, h * 0.18);
  const padTop = labelH + Math.max(6, h * 0.04);
  const padBottom = valueH + Math.max(6, h * 0.04);

  // バーは画面中央やや右寄り、左側に車体シルエットを描く
  const barW = Math.max(18, w * 0.16);
  const barLeft = w * 0.62;
  const barTop = padTop;
  const barBottom = h - padBottom;
  const barH = barBottom - barTop;

  const valueToY = (v) => barBottom - ((v + range) / (2 * range)) * barH;

  // 色ゾーン (上=正のピッチ=車体前方が上=「のぼり」)
  const zones = [
    { from: range, to: L2, color: "#aa3030" },
    { from: L2, to: L1, color: "#aaaa30" },
    { from: L1, to: -L1, color: "#308a30" },
    { from: -L1, to: -L2, color: "#aaaa30" },
    { from: -L2, to: -range, color: "#aa3030" },
  ];
  for (const z of zones) {
    const yTop = valueToY(Math.max(z.from, z.to));
    const yBot = valueToY(Math.min(z.from, z.to));
    ctx.fillStyle = z.color;
    ctx.fillRect(barLeft, yTop, barW, yBot - yTop);
  }

  // 0° 中央線（強調）
  const zeroY = valueToY(0);
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(barLeft - 4, zeroY);
  ctx.lineTo(barLeft + barW + 4, zeroY);
  ctx.stroke();

  // 目盛り（5° 刻み、10° は長め）
  ctx.lineWidth = 1;
  for (let v = -range; v <= range; v += 5) {
    if (v === 0) continue;
    const y = valueToY(v);
    const long = v % 10 === 0;
    ctx.beginPath();
    ctx.moveTo(barLeft - (long ? 4 : 2), y);
    ctx.lineTo(barLeft, y);
    ctx.moveTo(barLeft + barW, y);
    ctx.lineTo(barLeft + barW + (long ? 4 : 2), y);
    ctx.stroke();
  }

  // 目盛りラベル (右側)
  const tickFont = Math.max(9, h * 0.05);
  ctx.font = `500 ${tickFont}px system-ui, -apple-system, Helvetica, Arial, sans-serif`;
  ctx.fillStyle = "#888";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  for (const v of [range, range / 2, 0, -range / 2, -range]) {
    const sign = v > 0 ? "+" : "";
    ctx.fillText(`${sign}${v}`, barLeft + barW + 8, valueToY(v));
  }

  // 針 (バー左右に三角でピンチ)
  const clamped = Math.max(-range, Math.min(range, value || 0));
  const indY = valueToY(clamped);
  const valColor = alarmColor(value || 0, L1, L2);
  const arrowSize = Math.min(barW * 0.65, 14);

  ctx.fillStyle = valColor;
  // 左から右向きの三角
  ctx.beginPath();
  ctx.moveTo(barLeft - 4 - arrowSize, indY - arrowSize * 0.6);
  ctx.lineTo(barLeft - 4 - arrowSize, indY + arrowSize * 0.6);
  ctx.lineTo(barLeft - 4, indY);
  ctx.closePath();
  ctx.fill();
  // 右から左向きの三角
  ctx.beginPath();
  ctx.moveTo(barLeft + barW + 4 + arrowSize, indY - arrowSize * 0.6);
  ctx.lineTo(barLeft + barW + 4 + arrowSize, indY + arrowSize * 0.6);
  ctx.lineTo(barLeft + barW + 4, indY);
  ctx.closePath();
  ctx.fill();

  // 左側に車体側面シルエット (ピッチに合わせて回転)
  const carCx = w * 0.28;
  const carCy = (barTop + barBottom) / 2;
  const carW = Math.min(w * 0.4, barH * 0.7);
  const carH = carW * 0.4;
  drawCarSideView(ctx, carCx, carCy, carW, carH, value || 0, valColor);

  // 上部ラベル
  const labelFont = Math.max(11, h * 0.09);
  ctx.font = `600 ${labelFont}px system-ui, -apple-system, Helvetica, Arial, sans-serif`;
  ctx.fillStyle = "#888";
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.fillText(opts.label, w / 2, 4);

  // 下部 数値
  const numFontSize = Math.max(22, h * 0.17);
  ctx.font = `700 ${numFontSize}px system-ui, -apple-system, Helvetica, Arial, sans-serif`;
  ctx.fillStyle = valColor;
  ctx.textAlign = "center";
  ctx.textBaseline = "bottom";
  const sign = value > 0 ? "+" : value < 0 ? "" : " ";
  ctx.fillText(`${sign}${Math.round(value || 0)}°`, w / 2, h - 4);

  // アラームレベル (右下)
  const lvl = alarmLevel(value || 0, L1, L2);
  if (lvl > 0) {
    ctx.font = `600 ${Math.max(10, h * 0.07)}px system-ui, -apple-system, Helvetica, Arial, sans-serif`;
    ctx.fillStyle = valColor;
    ctx.textAlign = "right";
    ctx.textBaseline = "bottom";
    ctx.fillText(`L${lvl}`, w - 6, h - numFontSize - 8);
  }
}

function drawCarSideView(ctx, cx, cy, w, h, pitchDeg, color) {
  ctx.save();
  ctx.translate(cx, cy);
  // 正のピッチ = 前方が上 = 反時計回り (Canvas は y 下が正なので負の角度)
  ctx.rotate((-pitchDeg * Math.PI) / 180);

  const halfW = w / 2;
  const halfH = h / 2;
  const wheelR = halfH * 0.5;

  // 車体ボディ (簡略化された側面シルエット)
  ctx.strokeStyle = color || "#fff";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  // 左下 (リア下) → 左上 (リア上) → ルーフ手前 → ルーフ奥 → ボンネット → フロント先端下 → 右下
  ctx.moveTo(-halfW, halfH);
  ctx.lineTo(-halfW, -halfH * 0.2);
  ctx.lineTo(-halfW * 0.5, -halfH);
  ctx.lineTo(halfW * 0.4, -halfH);
  ctx.lineTo(halfW, -halfH * 0.4);
  ctx.lineTo(halfW, halfH);
  ctx.closePath();
  ctx.stroke();

  // 車輪 2 つ
  ctx.beginPath();
  ctx.arc(-halfW * 0.55, halfH, wheelR, 0, Math.PI * 2);
  ctx.moveTo(halfW * 0.6 + wheelR, halfH);
  ctx.arc(halfW * 0.6, halfH, wheelR, 0, Math.PI * 2);
  ctx.stroke();

  ctx.restore();

  // 参考の地平線（破線、回転しない）
  ctx.save();
  ctx.strokeStyle = "#444";
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 4]);
  ctx.beginPath();
  ctx.moveTo(cx - w * 0.7, cy + h * 0.7);
  ctx.lineTo(cx + w * 0.7, cy + h * 0.7);
  ctx.stroke();
  ctx.restore();
}

// ---------- デジタルクリノメーターゲージ ----------
//
// 左右対称の2本サイドアーク:
//   右アーク: 3時を中心に ±range° のスパン (0 が 3時, 上下に値が増える)
//   左アーク: 9時を中心に対称配置
// 内側には傾きに応じて回転する5ドアSUVシルエットと水平基準線を表示。
// opts: { label, range, l1, l2, viewType: 'roll' | 'pitch' }
export function drawClinoGauge(canvas, value, opts) {
  const { ctx, w, h } = fitCanvas(canvas);
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, w, h);

  const range = opts.range;
  const L1 = opts.l1;
  const L2 = opts.l2;
  const viewType = opts.viewType || "roll";
  const val = value || 0;
  const valColor = alarmColor(val, L1, L2);
  // 画面上の回転角（時計回りが正）。側面図は右が前なので、
  // ピッチ + (のぼり) で前が上がるように符号を反転する
  const drawDeg = viewType === "pitch" ? -val : val;

  // ゲージ中心・半径
  const labelH = Math.max(13, h * 0.085);
  const numH = Math.max(18, h * 0.14);
  const topReserved = labelH + numH;
  const availH = h - topReserved;
  const cy = topReserved + availH * 0.5;
  // 円の外側に置く目盛りの数字まで枠内に収まる半径にする
  const tickFont = Math.max(9, Math.min(h * 0.044, w * 0.06));
  const labelRatio = 1.17;
  const radius = Math.min((w / 2 - tickFont * 0.65 - 2) / labelRatio, availH * 0.47);
  const cx = w / 2;

  // 放射グラデーション（オレンジグロー）
  const grd = ctx.createRadialGradient(cx, cy, radius * 0.12, cx, cy, radius * 0.88);
  grd.addColorStop(0, "rgba(155, 55, 5, 0.6)");
  grd.addColorStop(1, "rgba(15, 4, 0, 0)");
  ctx.fillStyle = grd;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fill();

  // 外周リング
  ctx.strokeStyle = "#222";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 1.05, 0, Math.PI * 2);
  ctx.stroke();

  // ---- 左右サイドアーク目盛り ----
  // 右アーク: canvas angle = d * π/180 (d>0 → 3時から時計回り = 下方向)
  // 左アーク: canvas angle = π - d * π/180 (d>0 → 9時から反時計回り = 上方向) → 対称
  ctx.font = `500 ${tickFont}px system-ui, -apple-system, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  for (let d = -range; d <= range; d += 5) {
    const absd = Math.abs(d);
    const long = absd % 10 === 0;
    const r1 = radius * (long ? 0.82 : 0.88);
    const r2 = radius;
    const col = long ? "#dd7733" : "#774422";
    ctx.strokeStyle = col;
    ctx.lineWidth = long ? 1.8 : 1;

    // 右アーク
    const aR = (d * Math.PI) / 180;
    ctx.beginPath();
    ctx.moveTo(cx + r1 * Math.cos(aR), cy + r1 * Math.sin(aR));
    ctx.lineTo(cx + r2 * Math.cos(aR), cy + r2 * Math.sin(aR));
    ctx.stroke();

    // 左アーク (対称)
    const aL = Math.PI - (d * Math.PI) / 180;
    ctx.beginPath();
    ctx.moveTo(cx + r1 * Math.cos(aL), cy + r1 * Math.sin(aL));
    ctx.lineTo(cx + r2 * Math.cos(aL), cy + r2 * Math.sin(aL));
    ctx.stroke();

    // 外側ラベル（10° 刻み）
    if (long) {
      const rLabel = radius * labelRatio;
      ctx.fillStyle = "#885533";
      ctx.fillText(String(absd), cx + rLabel * Math.cos(aR), cy + rLabel * Math.sin(aR));
      ctx.fillText(String(absd), cx + rLabel * Math.cos(aL), cy + rLabel * Math.sin(aL));
    }
  }

  // ---- 内側シーン（傾きに応じて回転） ----
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((drawDeg * Math.PI) / 180);

  // 水平基準線（オレンジ）
  const lineHalf = radius * 0.88;
  ctx.strokeStyle = "#FF6600";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-lineHalf, 0);
  ctx.lineTo(lineHalf, 0);
  ctx.stroke();

  // 端部縦ストッパー
  ctx.lineWidth = 1.5;
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(s * lineHalf, -radius * 0.055);
    ctx.lineTo(s * lineHalf, radius * 0.055);
    ctx.stroke();
  }

  // 車体シルエット
  const carSize = radius * 0.6;
  if (viewType === "roll") {
    drawCarRear(ctx, 0, radius * 0.1, carSize);
  } else {
    drawCarSide(ctx, 0, radius * 0.08, carSize * 1.5, carSize * 0.5);
  }

  ctx.restore();

  // ---- 角度インジケーター（右アーク上の三角） ----
  // 基準線の右端が着く位置 = canvas angle drawDeg * π/180
  const clamped = Math.max(-range, Math.min(range, drawDeg));
  const indA = (clamped * Math.PI) / 180;
  const indTipX = cx + radius * Math.cos(indA);
  const indTipY = cy + radius * Math.sin(indA);
  const indSize = Math.max(4, radius * 0.07);
  const perpA = indA + Math.PI / 2;

  ctx.fillStyle = valColor;
  ctx.beginPath();
  ctx.moveTo(indTipX, indTipY);
  ctx.lineTo(
    indTipX - indSize * Math.cos(indA) + indSize * 0.5 * Math.cos(perpA),
    indTipY - indSize * Math.sin(indA) + indSize * 0.5 * Math.sin(perpA),
  );
  ctx.lineTo(
    indTipX - indSize * Math.cos(indA) - indSize * 0.5 * Math.cos(perpA),
    indTipY - indSize * Math.sin(indA) - indSize * 0.5 * Math.sin(perpA),
  );
  ctx.closePath();
  ctx.fill();

  // ---- ラベル（上端）と数値 ----
  ctx.font = `600 ${labelH * 0.75}px system-ui, -apple-system, sans-serif`;
  ctx.fillStyle = "#888";
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.fillText(opts.label, cx, 3);

  ctx.font = `700 ${numH}px system-ui, -apple-system, sans-serif`;
  ctx.fillStyle = valColor;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.fillText(`${Math.round(val)}°`, cx, labelH);
}

// 5ドアSUV 後面シルエット（ROLL用）
function drawCarRear(ctx, cx, cy, size) {
  const bw = size * 0.82;  // 車体幅
  const bh = size * 0.52;  // 車体高
  const bx = cx - bw / 2;
  const by = cy - bh;

  ctx.strokeStyle = "#aaaaaa";
  ctx.lineWidth = 1.5;
  ctx.lineJoin = "round";

  // 車体外形（矩形）
  ctx.beginPath();
  ctx.rect(bx, by, bw, bh);
  ctx.stroke();

  // ルーフラック（上端に2本横線）
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(bx + bw * 0.12, by + bh * 0.06);
  ctx.lineTo(bx + bw * 0.88, by + bh * 0.06);
  ctx.moveTo(bx + bw * 0.12, by + bh * 0.12);
  ctx.lineTo(bx + bw * 0.88, by + bh * 0.12);
  ctx.stroke();

  // スペアタイヤ（後面中央、円）
  const spareR = size * 0.18;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy - bh * 0.45, spareR, 0, Math.PI * 2);
  ctx.stroke();
  // ハブ
  ctx.beginPath();
  ctx.arc(cx, cy - bh * 0.45, spareR * 0.3, 0, Math.PI * 2);
  ctx.stroke();

  // 後部テールランプ（左右）
  ctx.lineWidth = 1;
  const lampW = bw * 0.12;
  const lampH = bh * 0.12;
  for (const side of [-1, 1]) {
    const lx = cx + side * (bw / 2 - lampW) - (side > 0 ? lampW : 0);
    ctx.strokeRect(lx, by + bh * 0.78, lampW, lampH);
  }

  // タイヤ 4本
  const tireW = size * 0.16;
  const tireH = size * 0.22;
  const tireY = cy - tireH * 0.5;
  const tireXOff = bw / 2 + tireW * 0.3;
  ctx.lineWidth = 1.5;
  for (const side of [-1, 1]) {
    const tx = cx + side * tireXOff - (side > 0 ? tireW : 0);
    ctx.fillStyle = "#111";
    ctx.fillRect(tx, tireY, tireW, tireH);
    ctx.strokeStyle = "#aaaaaa";
    ctx.strokeRect(tx, tireY, tireW, tireH);
  }
}

// 5ドアSUV 側面シルエット（PITCH用）
function drawCarSide(ctx, cx, cy, w, h) {
  const halfW = w / 2;
  const halfH = h / 2;
  const wheelR = halfH * 0.6;

  ctx.strokeStyle = "#aaaaaa";
  ctx.lineWidth = 1.5;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  // 車体ボディ（ボックス型、前後ピラー垂直）
  ctx.beginPath();
  // リア下 → リア上 → ルーフ後 → ルーフ前 → フロントピラー → ボンネット → フロント先端下
  ctx.moveTo(cx - halfW, cy + halfH);          // リア下
  ctx.lineTo(cx - halfW, cy - halfH * 0.15);   // リア上（スペアタイヤ取り付け部）
  ctx.lineTo(cx - halfW * 0.6, cy - halfH);    // ルーフ後端
  ctx.lineTo(cx + halfW * 0.45, cy - halfH);   // ルーフ前端
  ctx.lineTo(cx + halfW, cy - halfH * 0.5);    // フロントピラー上部
  ctx.lineTo(cx + halfW, cy + halfH * 0.2);    // ボンネット前端
  ctx.lineTo(cx + halfW * 0.85, cy + halfH);   // フロント下
  ctx.stroke();

  // フロントバンパー下部のラインを閉じる
  ctx.beginPath();
  ctx.moveTo(cx - halfW, cy + halfH);
  ctx.lineTo(cx + halfW * 0.85, cy + halfH);
  ctx.stroke();

  // スペアタイヤ（リア後面）
  const spareR = halfH * 0.52;
  ctx.beginPath();
  ctx.arc(cx - halfW - spareR * 0.55, cy - halfH * 0.15 + spareR * 0.1, spareR, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx - halfW - spareR * 0.55, cy - halfH * 0.15 + spareR * 0.1, spareR * 0.32, 0, Math.PI * 2);
  ctx.stroke();

  // 前後タイヤ
  const frontWheelX = cx + halfW * 0.55;
  const rearWheelX = cx - halfW * 0.48;
  const wheelY = cy + halfH;
  ctx.lineWidth = 2;
  for (const wx of [frontWheelX, rearWheelX]) {
    ctx.beginPath();
    ctx.arc(wx, wheelY, wheelR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(wx, wheelY, wheelR * 0.38, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 2;
  }

  // ウィンドシールド（前ガラス）
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cx + halfW * 0.45, cy - halfH);
  ctx.lineTo(cx + halfW, cy - halfH * 0.5);
  ctx.stroke();
}

function alarmLevel(value, L1, L2) {
  const v = Math.abs(value);
  if (v >= L2) return 2;
  if (v >= L1) return 1;
  return 0;
}

function alarmColor(value, L1, L2) {
  const v = Math.abs(value);
  if (v < L1) return "#00FF88";
  if (v < L2) return "#FFCC00";
  return "#FF5050";
}

function drawWindArrow(ctx, cx, cy, windDir, carHeading, color, arrowLen) {
  // 車体基準の相対角 (風が吹いてくる方向)
  const rel = ((windDir - carHeading + 360) % 360) * Math.PI / 180;

  const sx = cx + Math.sin(rel) * arrowLen;
  const sy = cy - Math.cos(rel) * arrowLen;
  const ex = cx - Math.sin(rel) * arrowLen;
  const ey = cy + Math.cos(rel) * arrowLen;

  // 太い線 (グロー風)
  ctx.strokeStyle = color;
  ctx.lineWidth = 6;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(ex, ey);
  ctx.stroke();

  // 矢頭 (▲ 塗りつぶし)
  const tipX = ex;
  const tipY = ey;
  const headLen = arrowLen * 0.25;
  const wing = headLen * 0.5;
  // 軸方向ベクトル: (sin(rel), -cos(rel)) ※ tipは「-sin, +cos」方向、軸戻りは逆向き
  const baseX = tipX + Math.sin(rel) * headLen;
  const baseY = tipY - Math.cos(rel) * headLen;
  // 軸に垂直なベクトル
  const perpX = Math.cos(rel) * wing;
  const perpY = Math.sin(rel) * wing;

  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(tipX, tipY);
  ctx.lineTo(baseX + perpX, baseY + perpY);
  ctx.lineTo(baseX - perpX, baseY - perpY);
  ctx.closePath();
  ctx.fill();
}
