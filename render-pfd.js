// PFD (Primary Flight Display) 描画モジュール
// Boeing/Airbus スタイルの ADI + テープ + HSI を Canvas 1 枚で描画する

import { windColor, degToDir16 } from "./render.js";

// ---------- カラーパレット ----------

const C = {
  bg:               "#1C1C1E",
  sky:              "#2B5FAB",
  ground:           "#7B4B1A",
  horizonLine:      "#FFFFFF",
  ladder:           "#FFFFFF",
  ladderLabel:      "#FFFFFF",
  planeSymbol:      "#FFFFFF",
  bankArc:          "#CCCCCC",
  bankPtr:          "#FFFFFF",
  tapeBackground:   "#101010",
  tapeBorder:       "#383838",
  tapeText:         "#AAAAAA",
  tapeValue:        "#00FF55",
  tapeTitle:        "#00AA33",
  headingPtr:       "#FF00FF",
  hsiRing:          "#2A2A2A",
  hsiText:          "#CCCCCC",
  hsiLabel:         "#FFFFFF",
  hsiCardinal:      "#00FFFF",
  windInfo:         "#00FF55",
  font:             "'B612 Mono', 'B612', 'Courier New', monospace",
};

// ---------- メイン描画エントリ ----------

export function drawPFD(canvas, { roll, pitch, carHeading, wind, altitude, gpsSpeedKmh, locationName }) {
  const dpr = window.devicePixelRatio || 1;
  const cssW = canvas.clientWidth  || canvas.offsetWidth  || 1;
  const cssH = canvas.clientHeight || canvas.offsetHeight || 1;

  if (canvas.width  !== Math.floor(cssW * dpr) ||
      canvas.height !== Math.floor(cssH * dpr)) {
    canvas.width  = Math.floor(cssW * dpr);
    canvas.height = Math.floor(cssH * dpr);
  }

  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const W = cssW;
  const H = cssH;
  const landscape = W > H;
  const gap = 2;

  // ---------- レイアウト計算 ----------

  let L; // layout object

  if (landscape) {
    const half    = W / 2;
    const ROLL_H  = Math.max(28, H * 0.13);
    const SPD_W   = half * 0.12;
    const ALT_W   = half * 0.12;
    const PIT_W   = half * 0.09;
    const ADI_X   = SPD_W + gap;
    const ADI_Y   = H * 0.03;
    const ADI_H   = H - ADI_Y - ROLL_H - gap * 2;
    const ADI_W   = half - SPD_W - ALT_W - PIT_W - gap * 4;
    L = {
      adiX: ADI_X, adiY: ADI_Y, adiW: ADI_W, adiH: ADI_H,
      spdX: 0,           spdY: ADI_Y, spdW: SPD_W, spdH: ADI_H,
      altX: ADI_X + ADI_W + gap, altY: ADI_Y, altW: ALT_W, altH: ADI_H,
      pitX: ADI_X + ADI_W + ALT_W + gap * 2, pitY: ADI_Y, pitW: PIT_W, pitH: ADI_H,
      rollX: 0, rollY: ADI_Y + ADI_H + gap, rollW: half, rollH: ROLL_H,
      rollCX: ADI_X + ADI_W / 2,
      hsiCX: W * 0.75,
      hsiCY: H * 0.50,
      hsiR:  Math.min(half * 0.38, H * 0.35),
    };
  } else {
    // portrait
    const ROLL_H  = Math.max(24, H * 0.06);
    const SPD_W   = W * 0.14;
    const ALT_W   = W * 0.12;
    const PIT_W   = W * 0.08;
    const ADI_X   = SPD_W + gap;
    const ADI_Y   = H * 0.02;
    const ADI_H   = H * 0.40 - ROLL_H;
    const ADI_W   = W - SPD_W - ALT_W - PIT_W - gap * 4;
    L = {
      adiX: ADI_X, adiY: ADI_Y, adiW: ADI_W, adiH: ADI_H,
      spdX: 0,           spdY: ADI_Y, spdW: SPD_W, spdH: ADI_H,
      altX: ADI_X + ADI_W + gap, altY: ADI_Y, altW: ALT_W, altH: ADI_H,
      pitX: ADI_X + ADI_W + ALT_W + gap * 2, pitY: ADI_Y, pitW: PIT_W, pitH: ADI_H,
      rollX: 0, rollY: ADI_Y + ADI_H + gap, rollW: W, rollH: ROLL_H,
      rollCX: ADI_X + ADI_W / 2,
      hsiCX: W / 2,
      hsiCY: H * 0.77,
      hsiR:  Math.min(W * 0.25, H * 0.18),
    };
  }

  const spd  = wind ? wind.speed     : null;
  const wdir = wind ? wind.direction : null;

  // ---------- 背景 ----------

  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, W, H);

  // ---------- 各パネル描画 ----------

  drawADI(ctx, L.adiX, L.adiY, L.adiW, L.adiH, roll || 0, pitch || 0);
  drawGpsTape(ctx, L.spdX, L.spdY, L.spdW, L.spdH, gpsSpeedKmh);
  drawAltitudeTape(ctx, L.altX, L.altY, L.altW, L.altH, altitude);
  drawPitchStrip(ctx, L.pitX, L.pitY, L.pitW, L.pitH, pitch || 0);
  drawRollTape(ctx, L.rollX, L.rollY, L.rollW, L.rollH, roll || 0, L.rollCX);
  drawHSI(ctx, L.hsiCX, L.hsiCY, L.hsiR, carHeading || 0, wdir, spd, locationName, H);
}

// ---------- ADI (姿勢指示器) ----------

function drawADI(ctx, x, y, w, h, rollDeg, pitchDeg) {
  const pxPerDeg = h / 60;

  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();

  const cx = x + w / 2;
  const cy = y + h / 2;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((rollDeg * Math.PI) / 180);
  ctx.translate(0, pitchDeg * pxPerDeg);

  const diag = Math.sqrt(w * w + h * h);

  ctx.fillStyle = C.sky;
  ctx.fillRect(-diag, -diag * 2, diag * 2, diag * 2);

  ctx.fillStyle = C.ground;
  ctx.fillRect(-diag, 0, diag * 2, diag * 2);

  ctx.strokeStyle = C.horizonLine;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-diag, 0);
  ctx.lineTo(diag, 0);
  ctx.stroke();

  ctx.font = `bold ${Math.max(9, h * 0.048)}px ${C.font}`;
  ctx.textBaseline = "middle";

  for (let deg = -30; deg <= 30; deg += 5) {
    if (deg === 0) continue;
    const lineY = -deg * pxPerDeg;
    const major = deg % 10 === 0;
    const lineHalf = major ? w * 0.22 : w * 0.12;

    ctx.strokeStyle = C.ladder;
    ctx.lineWidth = major ? 1.5 : 1;
    ctx.beginPath();
    ctx.moveTo(-lineHalf, lineY);
    ctx.lineTo(lineHalf, lineY);
    ctx.stroke();

    const dropLen = h * 0.025;
    const dropDir = deg > 0 ? 1 : -1;
    ctx.beginPath();
    ctx.moveTo(-lineHalf, lineY);
    ctx.lineTo(-lineHalf, lineY + dropDir * dropLen);
    ctx.moveTo(lineHalf, lineY);
    ctx.lineTo(lineHalf, lineY + dropDir * dropLen);
    ctx.stroke();

    if (major) {
      ctx.fillStyle = C.ladderLabel;
      ctx.textAlign = "right";
      ctx.fillText(Math.abs(deg), -lineHalf - 5, lineY);
      ctx.textAlign = "left";
      ctx.fillText(Math.abs(deg), lineHalf + 5, lineY);
    }
  }

  ctx.restore();

  const arcR  = Math.min(w, h) * 0.44;
  const arcCY = cy;
  ctx.strokeStyle = C.bankArc;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(cx, arcCY, arcR, Math.PI, 2 * Math.PI);
  ctx.stroke();

  for (const deg of [10, 20, 30, 45, 60]) {
    for (const sign of [-1, 1]) {
      const a = -Math.PI / 2 + (deg * sign * Math.PI) / 180;
      const tickLen = deg % 30 === 0 ? 10 : 6;
      ctx.strokeStyle = C.bankArc;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cx + arcR * Math.cos(a), arcCY + arcR * Math.sin(a));
      ctx.lineTo(cx + (arcR - tickLen) * Math.cos(a), arcCY + (arcR - tickLen) * Math.sin(a));
      ctx.stroke();
    }
  }

  ctx.save();
  ctx.translate(cx, arcCY);
  ctx.rotate((rollDeg * Math.PI) / 180);
  ctx.fillStyle = C.bankPtr;
  ctx.beginPath();
  ctx.moveTo(0, -(arcR - 2));
  ctx.lineTo(-6, -(arcR - 14));
  ctx.lineTo(6, -(arcR - 14));
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  const symY  = cy;
  const wingW = w * 0.28;
  const wingH = h * 0.015;
  ctx.strokeStyle = C.planeSymbol;
  ctx.lineWidth   = Math.max(3, h * 0.025);
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(cx - wingW, symY);
  ctx.lineTo(cx - w * 0.06, symY);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx + w * 0.06, symY);
  ctx.lineTo(cx + wingW, symY);
  ctx.stroke();
  ctx.lineWidth = Math.max(2, h * 0.018);
  ctx.beginPath();
  ctx.moveTo(cx, symY - wingH * 2);
  ctx.lineTo(cx, symY + wingH * 2);
  ctx.stroke();
  ctx.fillStyle = C.planeSymbol;
  ctx.beginPath();
  ctx.arc(cx, symY, Math.max(3, h * 0.018), 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = "#444";
  ctx.lineWidth = 1;
  ctx.strokeRect(x, y, w, h);

  ctx.restore();
}

// ---------- GPS 速度テープ（左） ----------

function drawGpsTape(ctx, x, y, w, h, speedKmh) {
  const hasData = speedKmh != null;
  const v       = hasData ? speedKmh : 0;
  const halfRange  = 30;
  const pxPerUnit  = h / (halfRange * 2);
  const tickAreaX  = x + w * 0.52;
  const tickAreaW  = w - (tickAreaX - x);

  ctx.fillStyle = C.tapeBackground;
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = C.tapeBorder;
  ctx.lineWidth = 1;
  ctx.strokeRect(x, y, w, h);

  ctx.font = `bold ${Math.max(8, h * 0.042)}px ${C.font}`;
  ctx.fillStyle = C.tapeTitle;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.fillText("SPD", x + w / 2, y + 2);

  if (hasData) {
    ctx.font = `${Math.max(7, h * 0.036)}px ${C.font}`;
    ctx.fillStyle = C.tapeText;

    const topVal = v + halfRange;
    const botVal = Math.max(0, v - halfRange);
    const startV = Math.floor(botVal / 10) * 10;
    const endV   = Math.ceil(topVal / 10) * 10;

    for (let val = startV; val <= endV; val += 10) {
      if (val < 0) continue;
      const vy = y + h / 2 - (val - v) * pxPerUnit;
      if (vy < y + 2 || vy > y + h - 2) continue;

      const major   = val % 20 === 0;
      const tickLen = major ? tickAreaW * 0.55 : tickAreaW * 0.3;
      ctx.strokeStyle = major ? "#888" : "#555";
      ctx.lineWidth   = major ? 1.5 : 1;
      ctx.beginPath();
      ctx.moveTo(tickAreaX + tickAreaW - tickLen, vy);
      ctx.lineTo(tickAreaX + tickAreaW, vy);
      ctx.stroke();

      if (major) {
        ctx.textAlign = "right";
        ctx.textBaseline = "middle";
        ctx.fillText(String(val), tickAreaX - 2, vy);
      }
    }

    const margin = 2;
    const boxH = Math.max(18, h * 0.10);
    const boxW = w - margin;
    const boxY = y + h / 2 - boxH / 2;
    ctx.fillStyle = "#000";
    ctx.fillRect(x + margin, boxY, boxW, boxH);
    ctx.strokeStyle = C.tapeValue;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x + margin, boxY, boxW, boxH);

    const arrowSz = boxH * 0.32;
    ctx.fillStyle = C.tapeValue;
    ctx.beginPath();
    ctx.moveTo(x + margin + boxW, y + h / 2);
    ctx.lineTo(x + margin + boxW + arrowSz, y + h / 2 - arrowSz * 0.6);
    ctx.lineTo(x + margin + boxW + arrowSz, y + h / 2 + arrowSz * 0.6);
    ctx.closePath();
    ctx.fill();

    const spdFontSize = Math.min(Math.max(9, h * 0.072), (boxW - 6) / 2.60);
    ctx.font = `bold ${spdFontSize}px ${C.font}`;
    ctx.fillStyle = C.tapeValue;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(Math.round(v)).padStart(3, "0"), x + margin + boxW / 2, y + h / 2);
  } else {
    ctx.font = `bold ${Math.max(9, h * 0.072)}px ${C.font}`;
    ctx.fillStyle = C.tapeText;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("---", x + w / 2, y + h / 2);
  }
}

// ---------- 高度テープ（右） ----------

function drawAltitudeTape(ctx, x, y, w, h, altM) {
  const hasData   = altM != null;
  const v         = hasData ? altM : 0;
  const halfRange = 200;
  const pxPerUnit = h / (halfRange * 2);
  const tickAreaW = w * 0.4;

  ctx.fillStyle = C.tapeBackground;
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = C.tapeBorder;
  ctx.lineWidth = 1;
  ctx.strokeRect(x, y, w, h);

  ctx.font = `bold ${Math.max(8, h * 0.042)}px ${C.font}`;
  ctx.fillStyle = C.tapeTitle;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.fillText("ALT", x + w / 2, y + 2);

  if (hasData) {
    const topVal = v + halfRange;
    const botVal = v - halfRange;
    const startV = Math.floor(botVal / 50) * 50;
    const endV   = Math.ceil(topVal / 50) * 50;

    ctx.font = `${Math.max(7, h * 0.036)}px ${C.font}`;
    ctx.fillStyle = C.tapeText;

    for (let val = startV; val <= endV; val += 50) {
      const vy = y + h / 2 - (val - v) * pxPerUnit;
      if (vy < y + 2 || vy > y + h - 2) continue;

      const major   = val % 100 === 0;
      const tickLen = major ? tickAreaW * 0.55 : tickAreaW * 0.3;
      ctx.strokeStyle = major ? "#888" : "#555";
      ctx.lineWidth   = major ? 1.5 : 1;
      ctx.beginPath();
      ctx.moveTo(x, vy);
      ctx.lineTo(x + tickLen, vy);
      ctx.stroke();

      if (major && vy > y + h * 0.13) {
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(String(val), x + tickAreaW + 4, vy);
      }
    }

    const margin = 2;
    const boxH = Math.max(18, h * 0.10);
    const boxW = w - margin;
    const boxY = y + h / 2 - boxH / 2;
    const bx   = x + margin;
    ctx.fillStyle = "#000";
    ctx.fillRect(bx, boxY, boxW, boxH);
    ctx.strokeStyle = C.tapeValue;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(bx, boxY, boxW, boxH);

    const arrowSz = boxH * 0.32;
    ctx.fillStyle = C.tapeValue;
    ctx.beginPath();
    ctx.moveTo(bx, y + h / 2);
    ctx.lineTo(bx - arrowSz, y + h / 2 - arrowSz * 0.6);
    ctx.lineTo(bx - arrowSz, y + h / 2 + arrowSz * 0.6);
    ctx.closePath();
    ctx.fill();

    const altFontSize = Math.min(Math.max(9, h * 0.072), (boxW - 6) / 2.60);
    ctx.font = `bold ${altFontSize}px ${C.font}`;
    ctx.fillStyle = C.tapeValue;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(Math.round(v)).padStart(4, "0"), bx + boxW / 2, y + h / 2);
  } else {
    ctx.font = `bold ${Math.max(9, h * 0.072)}px ${C.font}`;
    ctx.fillStyle = C.tapeText;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("----", x + w / 2, y + h / 2);
  }
}

// ---------- ピッチ角ストリップ（ALT 右の縦バー） ----------

function drawPitchStrip(ctx, x, y, w, h, pitchDeg) {
  const range     = 30;
  const pxPerDeg  = h / (range * 2);
  const tickW     = w * 0.42;

  ctx.fillStyle = C.tapeBackground;
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = C.tapeBorder;
  ctx.lineWidth = 1;
  ctx.strokeRect(x, y, w, h);

  ctx.font = `bold ${Math.max(7, h * 0.038)}px ${C.font}`;
  ctx.fillStyle = C.tapeTitle;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.fillText("PIT", x + w / 2, y + 2);

  // 目盛り（左端から右方向）
  ctx.font = `${Math.max(6, h * 0.030)}px ${C.font}`;
  ctx.fillStyle = C.tapeText;

  for (let deg = -range; deg <= range; deg += 10) {
    const vy = y + h / 2 - deg * pxPerDeg;
    if (vy < y + 2 || vy > y + h - 2) continue;

    ctx.strokeStyle = deg === 0 ? "#888" : "#555";
    ctx.lineWidth   = deg === 0 ? 1.5 : 1;
    ctx.beginPath();
    ctx.moveTo(x, vy);
    ctx.lineTo(x + tickW, vy);
    ctx.stroke();

    if (deg !== 0) {
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      ctx.fillText((deg > 0 ? "+" : "") + deg, x + w - 2, vy);
    }
  }

  // 警告ゾーン（PITストリップ右側）
  const zoneX = x + tickW + 2;
  const zoneW = w - tickW - 2;
  // 黄：±20-30° のゾーン全域に目盛り（横）と直交する縦1本線
  // 目盛り中央 x = x + tickW / 2 を通る
  const pitLineX = x + tickW / 2;
  for (const sign of [1, -1]) {
    const ya = y + h / 2 - sign * 20 * pxPerDeg;
    const yb = y + h / 2 - sign * 30 * pxPerDeg;
    const top = Math.max(Math.min(ya, yb), y + 1);
    const bot = Math.min(Math.max(ya, yb), y + h - 1);
    ctx.strokeStyle = "#FFCC00";
    ctx.lineWidth = 2;
    if (bot - top >= 2) {
      ctx.beginPath();
      ctx.moveTo(pitLineX, top);
      ctx.lineTo(pitLineX, bot);
      ctx.stroke();
    }
    // ±20° 境界ブラケット: 水平線を pitLineX まで引き、そこで折れ曲がる
    const vy = Math.max(Math.min(ya, y + h - 2), y + 2);
    ctx.beginPath();
    ctx.moveTo(x, vy);
    ctx.lineTo(pitLineX, vy);
    ctx.lineTo(pitLineX, vy + (sign > 0 ? -5 : 5));
    ctx.stroke();
  }
  // 赤：±30° 〜 テープ端、ブロック高さ50%・上端揃え＋境界線
  for (const sign of [1, -1]) {
    const y30 = y + h / 2 - sign * 30 * pxPerDeg;
    const top = Math.max(sign > 0 ? y : Math.min(y30, y + h - 1), y + 1);
    const bot = Math.min(sign > 0 ? Math.min(y30, y + h - 1) : y + h, y + h - 1);
    if (bot - top >= 2) {
      ctx.fillStyle = "rgba(255,80,80,0.18)";
      ctx.fillRect(zoneX, top, zoneW, bot - top);
      ctx.fillStyle = "rgba(255,80,80,0.75)";
      for (let vy = top; vy + 1 <= bot; vy += 6) {
        ctx.fillRect(zoneX, vy, zoneW, 2);
      }
    }
    const vy = Math.max(Math.min(y30, y + h - 2), y + 2);
    ctx.strokeStyle = "#FF5050";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, vy);
    ctx.lineTo(x + w, vy);
    ctx.stroke();
  }

  // 現在値ポインタ（左端から右向き三角）
  const clamped   = Math.max(-range, Math.min(range, pitchDeg));
  const indY      = y + h / 2 - clamped * pxPerDeg;
  const valColor  = alarmColor(pitchDeg, 20, 30);
  const arrowSz   = Math.min(w * 0.3, 8);

  ctx.fillStyle = valColor;
  ctx.beginPath();
  ctx.moveTo(x, indY);
  ctx.lineTo(x + arrowSz, indY - arrowSz * 0.6);
  ctx.lineTo(x + arrowSz, indY + arrowSz * 0.6);
  ctx.closePath();
  ctx.fill();

  // 数値（下部）
  const numFontSize = Math.max(8, h * 0.052);
  ctx.font = `bold ${numFontSize}px ${C.font}`;
  ctx.fillStyle = valColor;
  ctx.textAlign = "center";
  ctx.textBaseline = "bottom";
  const pitSign = pitchDeg >= 0 ? "+" : "-";
  ctx.fillText(`${pitSign}${String(Math.abs(Math.round(pitchDeg))).padStart(3, "0")}`, x + w / 2, y + h - 2);
}

// ---------- ロール角テープ（底辺水平スクロール） ----------

function drawRollTape(ctx, x, y, w, h, rollDeg, centerX) {
  const range     = 40;
  const visibleW  = w * 0.82;
  const pxPerDeg  = visibleW / (range * 2);
  const cx        = centerX != null ? centerX : x + w / 2;
  const tickY     = y + h * 0.44;
  const tickAreaH = h * 0.46;

  ctx.fillStyle = C.tapeBackground;
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = C.tapeBorder;
  ctx.lineWidth = 1;
  ctx.strokeRect(x, y, w, h);

  // スクロール目盛り
  ctx.save();
  ctx.beginPath();
  ctx.rect(x + 2, y, w - 4, h);
  ctx.clip();

  ctx.font = `${Math.max(7, h * 0.22)}px ${C.font}`;
  ctx.fillStyle = C.tapeText;

  for (let deg = -range - 10; deg <= range + 10; deg += 5) {
    const drawX = cx + (deg - rollDeg) * pxPerDeg;
    if (drawX < x + 4 || drawX > x + w - 4) continue;

    const major   = deg % 10 === 0;
    const tickLen = major ? tickAreaH * 0.65 : tickAreaH * 0.38;
    ctx.strokeStyle = major ? "#888" : "#555";
    ctx.lineWidth   = major ? 1.5 : 1;
    ctx.beginPath();
    ctx.moveTo(drawX, tickY);
    ctx.lineTo(drawX, tickY + tickLen);
    ctx.stroke();

    if (major && deg !== 0) {
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.fillText(String(Math.abs(deg)), drawX, tickY + tickLen + 1);
    }
  }

  // 警告ゾーン（ROLLテープ）
  const zoneTop = tickY;
  const zoneBot = tickY + tickAreaH;
  const blockH  = (zoneBot - zoneTop) * 0.5; // 上端揃え・高さ50%
  // 黄：±25-35° のゾーン全域に目盛り（縦）と直交する横1本線
  // major tick 中央 y = tickY + tickAreaH * 0.65 / 2
  const rollLineY = tickY + tickAreaH * 0.65 / 2;
  for (const sign of [-1, 1]) {
    const xa = cx + (sign * 25 - rollDeg) * pxPerDeg;
    const xb = cx + (sign * 35 - rollDeg) * pxPerDeg;
    const left  = Math.max(Math.min(xa, xb), x + 1);
    const right = Math.min(Math.max(xa, xb), x + w - 1);
    ctx.strokeStyle = "#FFCC00";
    ctx.lineWidth = 2;
    if (right - left >= 2) {
      ctx.beginPath();
      ctx.moveTo(left, rollLineY);
      ctx.lineTo(right, rollLineY);
      ctx.stroke();
    }
    // ±25° 境界ブラケット: rollLineY で黄線と接続し目盛り下端まで伸びる
    const tickBot = tickY + tickAreaH * 0.65;
    const vx = Math.max(Math.min(xa, x + w - 2), x + 2);
    ctx.beginPath();
    ctx.moveTo(vx + (sign > 0 ? 5 : -5), rollLineY);
    ctx.lineTo(vx, rollLineY);
    ctx.lineTo(vx, tickBot);
    ctx.stroke();
  }
  // 赤：±35° 〜 テープ端、ブロック高さ50%・上端揃え＋境界線
  for (const sign of [-1, 1]) {
    const x35 = cx + (sign * 35 - rollDeg) * pxPerDeg;
    const left  = Math.max(sign > 0 ? Math.min(x35, x + w - 1) : x, x + 1);
    const right = Math.min(sign > 0 ? x + w : Math.min(x35, x + w - 1), x + w - 1);
    if (right - left >= 2) {
      ctx.fillStyle = "rgba(255,80,80,0.18)";
      ctx.fillRect(left, zoneTop, right - left, zoneBot - zoneTop);
      ctx.fillStyle = "rgba(255,80,80,0.75)";
      for (let vx = left; vx + 1 <= right; vx += 6) {
        ctx.fillRect(vx, zoneTop, 3, blockH);
      }
    }
    const vx = Math.max(Math.min(x35, x + w - 2), x + 2);
    ctx.strokeStyle = "#FF5050";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(vx, tickY);
    ctx.lineTo(vx, zoneBot);
    ctx.stroke();
  }

  ctx.restore();

  // 固定中央カーソル（▼ マゼンタ、上から）
  const cursorH = h * 0.32;
  ctx.fillStyle = C.headingPtr;
  ctx.beginPath();
  ctx.moveTo(cx, tickY - 1);
  ctx.lineTo(cx - 5, tickY - cursorH);
  ctx.lineTo(cx + 5, tickY - cursorH);
  ctx.closePath();
  ctx.fill();

  // 現在値カーソル（▲ 緑、下から）
  const tickBot = tickY + tickAreaH * 0.65;
  ctx.fillStyle = C.tapeValue;
  ctx.beginPath();
  ctx.moveTo(cx, tickBot + 1);
  ctx.lineTo(cx - 5, tickBot + cursorH);
  ctx.lineTo(cx + 5, tickBot + cursorH);
  ctx.closePath();
  ctx.fill();

  // 現在値ボックス
  const rollSign = rollDeg >= 0 ? "+" : "-";
  const valText  = rollSign + String(Math.abs(Math.round(rollDeg))).padStart(3, "0");
  const numFontH = Math.max(8, h * 0.30);
  ctx.font = `bold ${numFontH}px ${C.font}`;
  const tw   = ctx.measureText(valText).width;
  const bxW  = tw + 10;
  const bxH  = numFontH + 4;
  const bxX  = cx - bxW / 2;
  const bxY  = y + 1;

  const rollColor = alarmColor(rollDeg, 25, 35);
  ctx.fillStyle = "#000";
  ctx.fillRect(bxX, bxY, bxW, bxH);
  ctx.strokeStyle = rollColor;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(bxX, bxY, bxW, bxH);
  ctx.fillStyle   = rollColor;
  ctx.textAlign   = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(valText, cx, bxY + bxH / 2);

  // "ROLL" ラベル（右端）
  ctx.font = `${Math.max(6, h * 0.18)}px ${C.font}`;
  ctx.fillStyle = C.tapeTitle;
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  ctx.fillText("ROLL", x + w - 4, bxY + bxH / 2);
}

// ---------- HSI (水平状況指示器) ----------

function drawHSI(ctx, cx, cy, r, carHeading, windDir, windSpd, locationName, canvasH) {
  ctx.fillStyle = C.hsiRing;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#444";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.97, 0, Math.PI * 2);
  ctx.clip();

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((-carHeading * Math.PI) / 180);

  for (let deg = 0; deg < 360; deg += 5) {
    const rad   = (deg * Math.PI) / 180;
    const major = deg % 10 === 0;
    const outer = r * 0.95;
    const inner = major ? r * 0.82 : r * 0.88;
    ctx.strokeStyle = major ? "#666" : "#444";
    ctx.lineWidth   = major ? 1.5 : 1;
    ctx.beginPath();
    ctx.moveTo(outer * Math.sin(rad), -outer * Math.cos(rad));
    ctx.lineTo(inner * Math.sin(rad), -inner * Math.cos(rad));
    ctx.stroke();
  }

  const cardinals = {
    0: "N", 45: "NE", 90: "E", 135: "SE",
    180: "S", 225: "SW", 270: "W", 315: "NW",
  };
  const labelR  = r * 0.70;

  ctx.font = `bold ${Math.max(9, r * 0.15)}px ${C.font}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  for (const [degStr, label] of Object.entries(cardinals)) {
    const deg  = Number(degStr);
    const rad  = (deg * Math.PI) / 180;
    const isCard = ["N", "S", "E", "W"].includes(label);
    ctx.fillStyle = isCard ? C.hsiCardinal : C.hsiLabel;
    ctx.fillText(label, labelR * Math.sin(rad), -labelR * Math.cos(rad));
  }

  ctx.restore();

  if (windDir != null && windSpd != null) {
    const relAngle = ((windDir - carHeading + 360) % 360);
    const relRad   = (relAngle * Math.PI) / 180;
    const arrowR   = r * 0.88;
    const color    = windColor(windSpd);

    // 風は上風側(sx/sy)から下風側(ex/ey)へ向かう矢印
    // relRad は「風が吹いてくる方向」なので、矢頭はその逆（下風側）
    const sx = cx + Math.sin(relRad) * arrowR;
    const sy = cy - Math.cos(relRad) * arrowR;
    const ex = cx - Math.sin(relRad) * arrowR;
    const ey = cy + Math.cos(relRad) * arrowR;

    ctx.strokeStyle = color;
    ctx.lineWidth   = Math.max(2, r * 0.04);
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(ex, ey);
    ctx.stroke();

    const headLen = r * 0.14;
    const wing    = headLen * 0.45;
    // 矢頭の根本は tip(ex/ey) から上風方向(+sin/-cos)へ headLen 戻った位置
    const bx = ex + Math.sin(relRad) * headLen;
    const by = ey - Math.cos(relRad) * headLen;
    const px =  Math.cos(relRad) * wing;
    const py =  Math.sin(relRad) * wing;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(ex, ey);
    ctx.lineTo(bx + px, by + py);
    ctx.lineTo(bx - px, by - py);
    ctx.closePath();
    ctx.fill();
  }

  // 車体シンボル（5ドアSUV 俯瞰図）
  {
    // 実寸: 全長3890mm / 全幅1645mm / ホイールベース2590mm
    // 前後オーバーハング各約650mm（前16.7% / 後16.7%）
    const L  = r * 0.165;      // 車体半長（3890mm の半分）
    const BW = L * 0.423;      // 車体半幅（1645/3890 ≈ 0.423）
    const FW = BW * 0.92;      // フロントバンパー半幅（わずかに細め）
    const RW = BW * 0.78;      // ルーフ内側半幅（ピラー内端）

    // y座標（前方=-L, 後方=+L）
    const yFF = -L;             // フロントバンパー前端
    const yFH = -L * 0.67;     // Aピラー根元（前端から16.7% = 前軸直上）
    const yWS = -L * 0.57;     // フロントウィンドシールド上端
    const yBP = -L * 0.18;     // Bピラー（前ドア後端 ≈ 前端から41%）
    const yCP = +L * 0.24;     // Cピラー（後ドア後端 ≈ 前端から62%）
    const yRW = +L * 0.68;     // リアウィンドシールド上端
    const yRH = +L * 0.82;     // Dピラー下端
    const yRR = +L;             // リアバンパー後端

    // 前後軸（前端・後端から各650mm ≈ 16.7%）
    const yFA = -L * 0.67;     // 前軸
    const yRA = +L * 0.67;     // 後軸

    const tW = L * 0.13;       // タイヤ厚み（ボディ外への張り出し）
    const tL = L * 0.32;       // タイヤ長さ（前後方向）

    ctx.save();
    ctx.translate(cx, cy);

    // ===== ボディアウトライン（フードのみわずかに細い台形）=====
    ctx.beginPath();
    ctx.moveTo(-FW, yFF);
    ctx.lineTo( FW, yFF);
    ctx.lineTo( BW, yFH);
    ctx.lineTo( BW, yRR);
    ctx.lineTo(-BW, yRR);
    ctx.lineTo(-BW, yFH);
    ctx.closePath();
    ctx.fillStyle = "#1A1A1A";
    ctx.fill();
    ctx.strokeStyle = "#CCCCCC";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // ===== ピラー・ウィンドウ詳細線 =====
    ctx.strokeStyle = "#777777";
    ctx.lineWidth = 0.9;

    // Aピラー左右（斜め）
    ctx.beginPath(); ctx.moveTo(-FW, yFH); ctx.lineTo(-RW, yWS); ctx.stroke();
    ctx.beginPath(); ctx.moveTo( FW, yFH); ctx.lineTo( RW, yWS); ctx.stroke();
    // フロントウィンドシールド上端
    ctx.beginPath(); ctx.moveTo(-RW, yWS); ctx.lineTo(RW, yWS); ctx.stroke();

    // Bピラー左右（太め：5ドアの中心構造材）
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(-BW, yBP); ctx.lineTo(-RW, yBP); ctx.stroke();
    ctx.beginPath(); ctx.moveTo( BW, yBP); ctx.lineTo( RW, yBP); ctx.stroke();

    // Cピラー左右（後ドア後端）
    ctx.lineWidth = 1.0;
    ctx.beginPath(); ctx.moveTo(-BW, yCP); ctx.lineTo(-RW, yCP); ctx.stroke();
    ctx.beginPath(); ctx.moveTo( BW, yCP); ctx.lineTo( RW, yCP); ctx.stroke();

    // リアウィンドシールド上端
    ctx.lineWidth = 0.9;
    ctx.beginPath(); ctx.moveTo(-RW, yRW); ctx.lineTo(RW, yRW); ctx.stroke();
    // Dピラー左右（斜め）
    ctx.beginPath(); ctx.moveTo(-RW, yRW); ctx.lineTo(-BW * 0.90, yRH); ctx.stroke();
    ctx.beginPath(); ctx.moveTo( RW, yRW); ctx.lineTo( BW * 0.90, yRH); ctx.stroke();

    // ===== タイヤ 4本 =====
    ctx.fillStyle = "#444444";
    ctx.strokeStyle = "#888888";
    ctx.lineWidth = 0.8;
    for (const [side, axleY] of [[-1, yFA], [1, yFA], [-1, yRA], [1, yRA]]) {
      const tx = side < 0 ? -BW - tW : BW;
      const ty = axleY - tL / 2;
      ctx.fillRect(tx, ty, tW, tL);
      ctx.strokeRect(tx, ty, tW, tL);
    }

    // ===== 前方マーカー（小三角）=====
    ctx.fillStyle = "#DDDDDD";
    ctx.beginPath();
    ctx.moveTo(0,          yFF - tW * 0.9);
    ctx.lineTo(-FW * 0.38, yFF + tL * 0.15);
    ctx.lineTo( FW * 0.38, yFF + tL * 0.15);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }

  ctx.restore();

  const idxR    = r;
  const tipX    = cx;
  const tipY    = cy - idxR;
  ctx.fillStyle = C.headingPtr;
  ctx.beginPath();
  ctx.moveTo(tipX, tipY + 4);
  ctx.lineTo(tipX - 6, tipY + 14);
  ctx.lineTo(tipX + 6, tipY + 14);
  ctx.closePath();
  ctx.fill();

  const hdgText = String(Math.round(carHeading)).padStart(3, "0");
  ctx.font  = `bold ${Math.max(10, r * 0.165)}px ${C.font}`;
  const tw  = ctx.measureText(hdgText).width;
  const bxW = tw + 12;
  const bxH = r * 0.25 + 4;
  const bxX = cx - bxW / 2;
  const bxY = cy - idxR - bxH - 2;
  ctx.fillStyle   = "#000";
  ctx.fillRect(bxX, bxY, bxW, bxH);
  ctx.strokeStyle = C.headingPtr;
  ctx.lineWidth   = 1.5;
  ctx.strokeRect(bxX, bxY, bxW, bxH);
  ctx.fillStyle   = C.headingPtr;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(hdgText, cx, bxY + bxH / 2);

  const infoFontSize = Math.max(9, r * 0.135);
  ctx.font = `${infoFontSize}px ${C.font}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  let infoY = cy + r + 4;

  if (windDir != null && windSpd != null) {
    const dir = degToDir16(windDir);
    const pad = 3 - dir.length;
    const lp = Math.floor(pad / 2);
    const dirPadded = " ".repeat(lp) + dir + " ".repeat(pad - lp);
    const label = `${dirPadded} ${windSpd.toFixed(1)}m/s`;
    ctx.fillStyle = windColor(windSpd);
    ctx.fillText(label, cx, infoY);
    infoY += infoFontSize + 2;
  }

  if (locationName && locationName !== "--" && (canvasH == null || infoY + infoFontSize <= canvasH)) {
    ctx.fillStyle = C.hsiText;
    ctx.fillText(locationName, cx, infoY);
  }
}

// ---------- ユーティリティ ----------

function alarmColor(value, L1, L2) {
  const v = Math.abs(value);
  if (v < L1) return "#00FF88";
  if (v < L2) return "#FFCC00";
  return "#FF5050";
}
