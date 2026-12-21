// Cockpit 5-instrument dashboard, always-on flight HUD, radar minimap,
// target direction arrow, and Title / Pause / Debrief overlays.

import { CARGO_ZONES, RUNWAY } from './world.js';
import { MISSION_DEFS, getActiveTarget, getObjectiveText } from './missions.js';
import { projectPoint } from './render.js';

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function roundRectPath(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function cardinalFromDeg(deg) {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return dirs[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
}

function formatTimer(sec) {
  const mins = Math.floor(sec / 60);
  const rem = sec - mins * 60;
  const mm = String(mins).padStart(2, '0');
  const ss = rem < 10 ? `0${rem.toFixed(1)}` : rem.toFixed(1);
  return `${mm}:${ss}`;
}

function drawGaugeBezel(ctx, cx, cy, r, label) {
  // Outer shadow & metallic rim
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r + 7, 0, Math.PI * 2);
  ctx.fillStyle = '#111621';
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = '#3c4659';
  ctx.stroke();

  // Warm backlit dial face
  const grad = ctx.createRadialGradient(cx, cy - r * 0.2, r * 0.08, cx, cy, r);
  grad.addColorStop(0, '#222b3d');
  grad.addColorStop(0.82, '#161c29');
  grad.addColorStop(1, '#0e131d');
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = grad;
  ctx.fill();

  // Subtle warm amber instrument rim glow
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = 'rgba(255, 206, 128, 0.34)';
  ctx.stroke();

  // 4 corner mounting screws
  for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    ctx.beginPath();
    ctx.arc(cx + sx * (r + 1.5) * 0.78, cy + sy * (r + 1.5) * 0.78, 2.4, 0, Math.PI * 2);
    ctx.fillStyle = '#475266';
    ctx.fill();
  }

  if (label) {
    ctx.fillStyle = '#b9c7dc';
    ctx.font = '700 9.5px "Trebuchet MS", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(label, cx, cy + r * 0.49);
  }
  ctx.restore();
}

function drawNeedle(ctx, cx, cy, angleRad, len, tailLen, color = '#ffebd2', width = 2.8) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angleRad);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, tailLen);
  ctx.lineTo(0, -len);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, 5.2, 0, Math.PI * 2);
  ctx.fillStyle = '#2d3748';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = color;
  ctx.stroke();
  ctx.restore();
}

function drawCockpitDashboard(ctx, width, height, plane, mission) {
  const glareTop = Math.round(height * 0.625);
  const panelTop = Math.round(height * 0.665);

  ctx.save();

  // 1. Windscreen frame pillars & overhead canopy bow
  ctx.fillStyle = '#171c26';
  // Left A-pillar
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(58, 0);
  ctx.lineTo(28, glareTop + 18);
  ctx.lineTo(0, glareTop + 18);
  ctx.closePath();
  ctx.fill();

  // Right A-pillar
  ctx.beginPath();
  ctx.moveTo(width, 0);
  ctx.lineTo(width - 58, 0);
  ctx.lineTo(width - 28, glareTop + 18);
  ctx.lineTo(width, glareTop + 18);
  ctx.closePath();
  ctx.fill();

  // Top canopy arch
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(width, 0);
  ctx.lineTo(width, 16);
  ctx.quadraticCurveTo(width * 0.5, 4, 0, 16);
  ctx.closePath();
  ctx.fill();

  // Windscreen inner bevel highlight (single-piece wraparound panoramic Plexiglas windscreen)
  ctx.strokeStyle = 'rgba(165, 195, 228, 0.24)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(56, 12);
  ctx.lineTo(28, glareTop + 12);
  ctx.moveTo(width - 56, 12);
  ctx.lineTo(width - 28, glareTop + 12);
  ctx.stroke();

  // 2. Curved Matte Glareshield Eyebrow
  const gGrad = ctx.createLinearGradient(0, glareTop - 16, 0, panelTop + 8);
  gGrad.addColorStop(0, '#2a3345');
  gGrad.addColorStop(0.45, '#1b2230');
  gGrad.addColorStop(1, '#10151f');
  ctx.fillStyle = gGrad;
  ctx.beginPath();
  ctx.moveTo(0, glareTop + 14);
  ctx.quadraticCurveTo(width * 0.5, glareTop - 22, width, glareTop + 14);
  ctx.lineTo(width, panelTop + 12);
  ctx.lineTo(0, panelTop + 12);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = 'rgba(255, 212, 148, 0.25)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, glareTop + 14);
  ctx.quadraticCurveTo(width * 0.5, glareTop - 22, width, glareTop + 14);
  ctx.stroke();

  // 3. Main Lower Instrument Panel Slab
  const pGrad = ctx.createLinearGradient(0, panelTop, 0, height);
  pGrad.addColorStop(0, '#232b3b');
  pGrad.addColorStop(1, '#141923');
  ctx.fillStyle = pGrad;
  ctx.fillRect(0, panelTop + 4, width, height - panelTop);

  ctx.strokeStyle = '#384357';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(16, panelTop + 5);
  ctx.lineTo(width - 16, panelTop + 5);
  ctx.stroke();

  // Glareshield Annunciator Warning Strip
  const annY = glareTop + 2;
  const annunciators = [
    { label: 'STALL', on: plane.stalling, color: '#ff4757' },
    { label: 'LOW FUEL', on: plane.lowFuel, color: '#ffa502' },
    {
      label: plane.gearDown ? 'GEAR DN' : 'GEAR UP',
      on: true,
      color: plane.gearDown ? '#2ed573' : '#ffa502',
    },
    {
      label: `FLAPS ${plane.flaps * 15}°`,
      on: plane.flaps > 0,
      color: '#54d2ff',
    },
    {
      label: mission && mission.hasCargo ? 'CARGO LOCK' : plane.braking ? 'BRAKES' : 'GEN OK',
      on: Boolean((mission && mission.hasCargo) || plane.braking),
      color: mission && mission.hasCargo ? '#ffd452' : '#ff6b81',
    },
  ];
  const annW = 86;
  const annGap = 10;
  const annTotalW = annunciators.length * annW + (annunciators.length - 1) * annGap;
  let annX = width * 0.5 - annTotalW * 0.5;
  for (const an of annunciators) {
    roundRectPath(ctx, annX, annY, annW, 20, 4);
    ctx.fillStyle = an.on ? 'rgba(20, 26, 38, 0.95)' : 'rgba(16, 20, 28, 0.8)';
    ctx.fill();
    ctx.lineWidth = 1.3;
    ctx.strokeStyle = an.on ? an.color : '#323c4e';
    ctx.stroke();

    ctx.font = '700 10px "Trebuchet MS", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = an.on ? an.color : '#556278';
    ctx.fillText(an.label, annX + annW * 0.5, annY + 13.5);
    annX += annW + annGap;
  }

  // 4. Five Lit Round Analog Aviation Instruments
  const cy = Math.round(panelTop + (height - panelTop) * 0.53);
  const r = Math.min(76, Math.round((height - panelTop) * 0.37), Math.round(width * 0.068));
  const xs = [
    width * 0.145,
    width * 0.322,
    width * 0.50,
    width * 0.678,
    width * 0.855,
  ];

  // --- Gauge 1: AIRSPEED (0..180 KTS) ---
  {
    const cx = xs[0];
    drawGaugeBezel(ctx, cx, cy, r, 'AIRSPEED');
    const startA = -Math.PI * 0.8;
    const spanA = Math.PI * 1.6;
    const ktsToA = (k) => startA + clamp(k / 180, 0, 1) * spanA;

    // Color arcs (white flap range, green normal, yellow caution, redline)
    const drawArc = (k0, k1, col, rad, lw) => {
      ctx.beginPath();
      ctx.arc(cx, cy, rad, ktsToA(k0) - Math.PI * 0.5, ktsToA(k1) - Math.PI * 0.5);
      ctx.strokeStyle = col;
      ctx.lineWidth = lw;
      ctx.stroke();
    };
    drawArc(35, 85, '#f1f5f9', r - 11, 3.5);
    drawArc(46, 135, '#2ed573', r - 6, 4.5);
    drawArc(135, 162, '#ffa502', r - 6, 4.5);
    drawArc(162, 180, '#ff4757', r - 6, 5);

    ctx.fillStyle = '#ffe9c4';
    ctx.font = '700 10px "Trebuchet MS", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let k = 0; k <= 180; k += 20) {
      const a = ktsToA(k) - Math.PI * 0.5;
      const x0 = cx + Math.cos(a) * (r - 14);
      const y0 = cy + Math.sin(a) * (r - 14);
      const x1 = cx + Math.cos(a) * (r - 4);
      const y1 = cy + Math.sin(a) * (r - 4);
      ctx.strokeStyle = '#ffdca8';
      ctx.lineWidth = k % 40 === 0 ? 2 : 1.1;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
      if (k % 40 === 0 || k === 60 || k === 100 || k === 140) {
        ctx.fillText(String(k), cx + Math.cos(a) * (r - 25), cy + Math.sin(a) * (r - 25));
      }
    }

    // Digital knots sub-readout
    roundRectPath(ctx, cx - 23, cy + r * 0.16, 46, 17, 3);
    ctx.fillStyle = '#0d121b';
    ctx.fill();
    ctx.fillStyle = '#7effb2';
    ctx.font = '700 11px monospace';
    ctx.fillText(`${Math.round(plane.speedKts)} KT`, cx, cy + r * 0.16 + 9);

    drawNeedle(ctx, cx, cy, ktsToA(plane.speedKts), r - 12, 12, '#fff3d6', 2.8);
  }

  // --- Gauge 2: ARTIFICIAL HORIZON (Attitude Indicator) ---
  {
    const cx = xs[1];
    drawGaugeBezel(ctx, cx, cy, r, '');
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r - 5, 0, Math.PI * 2);
    ctx.clip();

    ctx.translate(cx, cy);
    ctx.rotate((-plane.bankDeg * Math.PI) / 180);
    const pitchPx = clamp(plane.pitchDeg * 1.55, -r * 0.85, r * 0.85);

    // Sky half
    ctx.fillStyle = '#2d7dd2';
    ctx.fillRect(-r * 1.5, -r * 2 + pitchPx, r * 3, r * 2);
    // Earth half
    ctx.fillStyle = '#8c5332';
    ctx.fillRect(-r * 1.5, pitchPx, r * 3, r * 2);
    // Horizon line
    ctx.strokeStyle = '#fff8e8';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(-r * 1.4, pitchPx);
    ctx.lineTo(r * 1.4, pitchPx);
    ctx.stroke();

    // Pitch ladder bars (+/-10, +/-20 deg)
    ctx.strokeStyle = 'rgba(255, 248, 232, 0.85)';
    ctx.lineWidth = 1.4;
    ctx.fillStyle = '#fff8e8';
    ctx.font = '700 8px sans-serif';
    ctx.textAlign = 'center';
    for (const deg of [-20, -10, 10, 20]) {
      const py = pitchPx - deg * 1.55;
      const hw = Math.abs(deg) === 20 ? 18 : 12;
      ctx.beginPath();
      ctx.moveTo(-hw, py);
      ctx.lineTo(hw, py);
      ctx.stroke();
    }
    ctx.restore();

    // Bank index ticks along top inner rim
    ctx.save();
    ctx.translate(cx, cy);
    ctx.strokeStyle = '#ffe5b4';
    ctx.lineWidth = 1.6;
    for (const bDeg of [-60, -45, -30, -15, 0, 15, 30, 45, 60]) {
      const a = ((bDeg - 90) * Math.PI) / 180;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * (r - 12), Math.sin(a) * (r - 12));
      ctx.lineTo(Math.cos(a) * (r - 5), Math.sin(a) * (r - 5));
      ctx.stroke();
    }
    // Fixed bright amber aircraft gull-wing reference bars
    ctx.strokeStyle = '#ffb142';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-28, 0);
    ctx.lineTo(-9, 0);
    ctx.lineTo(-5, 6);
    ctx.moveTo(28, 0);
    ctx.lineTo(9, 0);
    ctx.lineTo(5, 6);
    ctx.stroke();
    ctx.fillStyle = '#ffb142';
    ctx.beginPath();
    ctx.arc(0, 0, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // --- Gauge 3: ALTIMETER (Feet) ---
  {
    const cx = xs[2];
    drawGaugeBezel(ctx, cx, cy, r, 'ALT FT');
    ctx.fillStyle = '#ffe9c4';
    ctx.font = '700 11px "Trebuchet MS", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (let i = 0; i < 50; i++) {
      const a = (i / 50) * Math.PI * 2 - Math.PI * 0.5;
      const major = i % 5 === 0;
      ctx.strokeStyle = '#ffdca8';
      ctx.lineWidth = major ? 2 : 1;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * (r - (major ? 14 : 9)), cy + Math.sin(a) * (r - (major ? 14 : 9)));
      ctx.lineTo(cx + Math.cos(a) * (r - 4), cy + Math.sin(a) * (r - 4));
      ctx.stroke();
      if (major) {
        const num = i / 5;
        ctx.fillText(String(num), cx + Math.cos(a) * (r - 24), cy + Math.sin(a) * (r - 24));
      }
    }

    const thousandsA = ((plane.altFeet % 10000) / 10000) * Math.PI * 2;
    const hundredsA = ((plane.altFeet % 1000) / 1000) * Math.PI * 2;
    drawNeedle(ctx, cx, cy, thousandsA, r * 0.52, 8, '#ffb142', 4.2);
    drawNeedle(ctx, cx, cy, hundredsA, r - 13, 12, '#fff5dc', 2.4);

    // Digital feet sub-window drawn over needle hub tail so digits are always crisp
    roundRectPath(ctx, cx - 23, cy + r * 0.16, 46, 17, 3);
    ctx.fillStyle = '#0d121b';
    ctx.fill();
    ctx.strokeStyle = 'rgba(126, 255, 178, 0.35)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#7effb2';
    ctx.font = '700 10.5px monospace';
    ctx.fillText(`${plane.altFeet}F`, cx, cy + r * 0.16 + 9);
  }

  // --- Gauge 4: HEADING COMPASS (Directional Gyro) ---
  {
    const cx = xs[3];
    drawGaugeBezel(ctx, cx, cy, r, '');
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((-plane.headingDeg * Math.PI) / 180);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let deg = 0; deg < 360; deg += 10) {
      const a = ((deg - 90) * Math.PI) / 180;
      const major = deg % 30 === 0;
      ctx.strokeStyle = '#ffdca8';
      ctx.lineWidth = major ? 2 : 1;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * (r - (major ? 14 : 9)), Math.sin(a) * (r - (major ? 14 : 9)));
      ctx.lineTo(Math.cos(a) * (r - 4), Math.sin(a) * (r - 4));
      ctx.stroke();

      if (major) {
        let lbl = String(deg / 10);
        if (deg === 0) lbl = 'N';
        else if (deg === 90) lbl = 'E';
        else if (deg === 180) lbl = 'S';
        else if (deg === 270) lbl = 'W';

        ctx.save();
        ctx.translate(Math.cos(a) * (r - 24), Math.sin(a) * (r - 24));
        ctx.rotate((deg * Math.PI) / 180);
        ctx.fillStyle = deg === 0 ? '#ff6b6b' : '#ffe9c4';
        ctx.font = deg % 90 === 0 ? '700 11px sans-serif' : '700 9px sans-serif';
        ctx.fillText(lbl, 0, 0);
        ctx.restore();
      }
    }
    ctx.restore();

    // Fixed plane silhouette & top orange lubber index
    ctx.save();
    ctx.translate(cx, cy);
    ctx.strokeStyle = '#ffb142';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(0, -16);
    ctx.lineTo(0, 15);
    ctx.moveTo(-14, -2);
    ctx.lineTo(14, -2);
    ctx.moveTo(-6, 12);
    ctx.lineTo(6, 12);
    ctx.stroke();

    ctx.fillStyle = '#ff7f50';
    ctx.beginPath();
    ctx.moveTo(0, -r + 4);
    ctx.lineTo(-5, -r + 12);
    ctx.lineTo(5, -r + 12);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // --- Gauge 5: FUEL & ENGINE RPM ---
  {
    const cx = xs[4];
    drawGaugeBezel(ctx, cx, cy, r, 'FUEL / RPM');
    // Upper fuel arc (-135 deg to -45 deg around top -> angle from -0.72*PI to +0.72*PI)
    const startA = -Math.PI * 0.72;
    const spanA = Math.PI * 1.44;
    const fuelToA = (f) => startA + clamp(f / 100, 0, 1) * spanA;

    const drawFuelArc = (f0, f1, col) => {
      ctx.beginPath();
      ctx.arc(cx, cy, r - 8, fuelToA(f0) - Math.PI * 0.5, fuelToA(f1) - Math.PI * 0.5);
      ctx.strokeStyle = col;
      ctx.lineWidth = 5;
      ctx.stroke();
    };
    drawFuelArc(0, 20, '#ff4757');
    drawFuelArc(20, 45, '#ffa502');
    drawFuelArc(45, 100, '#2ed573');

    ctx.fillStyle = '#ffe9c4';
    ctx.font = '700 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const [f, lbl] of [[0, 'E'], [50, '1/2'], [100, 'F']]) {
      const a = fuelToA(f) - Math.PI * 0.5;
      ctx.fillText(lbl, cx + Math.cos(a) * (r - 22), cy + Math.sin(a) * (r - 22));
    }

    // RPM sub-bar window
    roundRectPath(ctx, cx - 28, cy + r * 0.16, 56, 17, 3);
    ctx.fillStyle = '#0d121b';
    ctx.fill();
    ctx.fillStyle = '#54d2ff';
    ctx.font = '700 10px monospace';
    ctx.fillText(`${Math.round(900 + plane.rpm * 1750)} RPM`, cx, cy + r * 0.16 + 9);

    drawNeedle(ctx, cx, cy, fuelToA(plane.fuel), r - 14, 10, '#fff3d6', 2.8);
  }

  ctx.restore();
}

function drawMinimap(ctx, x, y, size, plane, mission) {
  ctx.save();
  roundRectPath(ctx, x, y, size, size, 12);
  ctx.fillStyle = 'rgba(13, 20, 34, 0.80)';
  ctx.fill();
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = 'rgba(130, 195, 255, 0.38)';
  ctx.stroke();

  ctx.save();
  roundRectPath(ctx, x + 2, y + 2, size - 4, size - 4, 10);
  ctx.clip();

  const cx = x + size * 0.5;
  const cy = y + size * 0.5;
  // Map scale: +/- 1700m across radar box centered gently around valley/plane
  const mapCenterX = clamp(plane.x * 0.4, -500, 500);
  const mapCenterZ = clamp(plane.z * 0.4 + 100, -500, 650);
  const scale = (size * 0.44) / 1450;

  const toMap = (wx, wz) => ({
    mx: cx + (wx - mapCenterX) * scale,
    my: cy - (wz - mapCenterZ) * scale, // +Z North is UP on minimap
  });

  // Subtle radar range rings
  ctx.strokeStyle = 'rgba(110, 165, 220, 0.15)';
  ctx.lineWidth = 1;
  for (const rr of [size * 0.2, size * 0.38]) {
    ctx.beginPath();
    ctx.arc(cx, cy, rr, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Halcyon River ribbon on minimap
  ctx.strokeStyle = 'rgba(78, 168, 228, 0.45)';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  for (let wz = -1800; wz <= 2000; wz += 180) {
    const wx = 295 + 130 * Math.sin(wz * 0.00135 + 0.35);
    const p = toMap(wx, wz);
    if (wz === -1800) ctx.moveTo(p.mx, p.my);
    else ctx.lineTo(p.mx, p.my);
  }
  ctx.stroke();

  // Runway strip
  const r0 = toMap(RUNWAY.x, RUNWAY.zStart);
  const r1 = toMap(RUNWAY.x, RUNWAY.zEnd);
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 4.5;
  ctx.beginPath();
  ctx.moveTo(r0.mx, r0.my);
  ctx.lineTo(r1.mx, r1.my);
  ctx.stroke();

  // Mission Rings & Waypoints
  if (mission) {
    const rings = mission.rings || [];
    for (let i = 0; i < rings.length; i++) {
      const rg = rings[i];
      const mp = toMap(rg.x, rg.z);
      const active =
        (mission.id === 1 && i === mission.ringIndex) ||
        (mission.id === 3 && mission.phase === 'rings' && i === mission.ringIndex) ||
        (mission.id === 2 && !mission.hasCargo && i === 0);

      ctx.beginPath();
      ctx.arc(mp.mx, mp.my, active ? 5.2 : 3.4, 0, Math.PI * 2);
      ctx.fillStyle = rg.passed
        ? 'rgba(46, 213, 115, 0.45)'
        : active
          ? '#ffd452'
          : '#54d2ff';
      ctx.fill();
      if (active) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
    }

    if (mission.id === 2) {
      const dp = toMap(CARGO_ZONES.drop.x, CARGO_ZONES.drop.z);
      ctx.strokeStyle = mission.hasCargo ? '#ff9f43' : 'rgba(255,159,67,0.5)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(dp.mx, dp.my, 5.5, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // Aircraft marker & heading nose vector
  const pp = toMap(plane.x, plane.z);
  const hRad = (plane.headingDeg * Math.PI) / 180;
  ctx.save();
  ctx.translate(pp.mx, pp.my);
  ctx.rotate(hRad);

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, -18);
  ctx.stroke();

  ctx.fillStyle = '#ff6b6b';
  ctx.beginPath();
  ctx.moveTo(0, -7);
  ctx.lineTo(5.5, 5.5);
  ctx.lineTo(0, 3);
  ctx.lineTo(-5.5, 5.5);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();

  ctx.restore();

  // North label
  ctx.fillStyle = '#9fb3c8';
  ctx.font = '700 10px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('N', x + size * 0.5, y + 12);
  ctx.restore();
}

function drawTargetDirectionIndicator(ctx, width, height, state) {
  const { plane, camera, mission, time } = state;
  if (!mission || mission.outcome) return;
  const target = getActiveTarget(mission);
  if (!target) return;

  const distM = Math.round(
    Math.hypot(target.x - plane.x, target.y - plane.y, target.z - plane.z)
  );
  const p = projectPoint(target, camera, width, height);

  const vpX = width * 0.5;
  const vpY = camera.mode === 'cockpit' ? height * 0.34 : height * 0.44;
  const maxBottom = camera.mode === 'cockpit' ? height * 0.56 : height - 70;

  const inFrame =
    !p.behind &&
    p.x > 85 &&
    p.x < width - 85 &&
    p.y > 95 &&
    p.y < maxBottom;

  ctx.save();
  const accent =
    target.kind === 'runway'
      ? '#5ef5a8'
      : target.kind === 'drop'
        ? '#ffa94d'
        : '#ffd95e';

  if (inFrame) {
    // Draw crisp HUD target diamond / bracket + downward direction chevron above target
    const bob = Math.sin(time * 5) * 3.5;
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2;
    const s = 16;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y - s);
    ctx.lineTo(p.x + s, p.y);
    ctx.lineTo(p.x, p.y + s);
    ctx.lineTo(p.x - s, p.y);
    ctx.closePath();
    ctx.stroke();

    // Direction arrow chevron pointing into the target
    const ay = p.y - s - 14 + bob;
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.moveTo(p.x, ay + 9);
    ctx.lineTo(p.x - 7, ay);
    ctx.lineTo(p.x + 7, ay);
    ctx.closePath();
    ctx.fill();

    // Distance pill
    roundRectPath(ctx, p.x - 46, p.y + s + 6, 92, 19, 5);
    ctx.fillStyle = 'rgba(12, 18, 30, 0.78)';
    ctx.fill();
    ctx.fillStyle = accent;
    ctx.font = '700 11px "Trebuchet MS", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${target.label} · ${distM}m`, p.x, p.y + s + 19);
  } else {
    // Off-screen / peripheral directional arrow orbiting around screen flight center
    const angle = Math.atan2(-p.camY, p.camX);
    const radX = Math.min(width * 0.34, 340);
    const radY = camera.mode === 'cockpit' ? height * 0.19 : height * 0.27;
    const ax = vpX + Math.cos(angle) * radX;
    const ay = clamp(vpY + Math.sin(angle) * radY, 108, maxBottom - 16);

    ctx.save();
    ctx.translate(ax, ay);
    ctx.rotate(angle);
    ctx.fillStyle = accent;
    ctx.strokeStyle = '#101622';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(18, 0);
    ctx.lineTo(-9, -11);
    ctx.lineTo(-4, 0);
    ctx.lineTo(-9, 11);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    roundRectPath(ctx, ax - 48, ay + 15, 96, 19, 5);
    ctx.fillStyle = 'rgba(12, 18, 30, 0.84)';
    ctx.fill();
    ctx.fillStyle = accent;
    ctx.font = '700 11px "Trebuchet MS", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${distM}m`, ax, ay + 28.5);
  }
  ctx.restore();
}

export function renderHUD(ctx, width, height, state) {
  const { plane, camera, mission, screen, paused, input, time } = state;

  // In cockpit mode, render cockpit windscreen frame, glareshield & 5 lit round instruments first
  if (camera.mode === 'cockpit' && screen !== 'title') {
    drawCockpitDashboard(ctx, width, height, plane, mission);
  }

  // On title screen, draw the dedicated Title Overlay over the live 3D dawn airfield scene
  if (screen === 'title') {
    return drawTitleOverlay(ctx, width, height, state);
  }

  // Target direction arrow & distance reticle
  drawTargetDirectionIndicator(ctx, width, height, state);

  // Virtual mouse-steer indicator when mouse drag steering is engaged
  if (input && input.mouse && input.mouse.active) {
    const cx = width * 0.5;
    const cy = camera.mode === 'cockpit' ? height * 0.34 : height * 0.47;
    const mx = cx + input.mouse.normX * 110;
    const my = cy + input.mouse.normY * 85;
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 224, 130, 0.65)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy, 8, 0, Math.PI * 2);
    ctx.moveTo(cx, cy);
    ctx.lineTo(mx, my);
    ctx.stroke();
    ctx.fillStyle = '#ffd95e';
    ctx.beginPath();
    ctx.arc(mx, my, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // --- ALWAYS-ON FLIGHT HUD ---
  ctx.save();

  // 1. Top-Left Primary Flight Data (Big Readable Speed & Altitude + Bars)
  roundRectPath(ctx, 16, 14, 244, 184, 11);
  ctx.fillStyle = 'rgba(13, 20, 34, 0.78)';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(138, 198, 255, 0.34)';
  ctx.stroke();

  // Big Speed & Altitude numbers
  ctx.textAlign = 'left';
  ctx.fillStyle = '#8fb2d6';
  ctx.font = '700 10px "Trebuchet MS", sans-serif';
  ctx.fillText('AIRSPEED', 28, 31);
  ctx.fillText('ALTITUDE', 144, 31);

  ctx.fillStyle = '#ffffff';
  ctx.font = '800 28px "Trebuchet MS", sans-serif';
  ctx.fillText(`${Math.round(plane.speedKts)}`, 28, 59);
  ctx.fillStyle = '#6ad4ff';
  ctx.font = '700 12px "Trebuchet MS", sans-serif';
  ctx.fillText('KTS', 84, 58);

  ctx.fillStyle = '#ffffff';
  ctx.font = '800 28px "Trebuchet MS", sans-serif';
  ctx.fillText(`${plane.altFeet}`, 144, 59);
  ctx.fillStyle = '#7effb2';
  ctx.font = '700 12px "Trebuchet MS", sans-serif';
  ctx.fillText('FT', 216, 58);

  // Throttle, Fuel & Hull Bars
  const bars = [
    {
      label: 'THR',
      pct: Math.round(plane.throttle * 100),
      color: '#54d2ff',
      y: 78,
    },
    {
      label: 'FUEL',
      pct: Math.round(plane.fuel),
      color: plane.fuel < 20 ? '#ff4757' : plane.fuel < 40 ? '#ffa502' : '#ffd452',
      y: 104,
    },
    {
      label: 'HULL',
      pct: Math.round(plane.hull),
      color: plane.hull < 35 ? '#ff4757' : plane.hull < 65 ? '#ffa502' : '#2ed573',
      y: 130,
    },
  ];

  for (const b of bars) {
    ctx.fillStyle = '#9bb6d4';
    ctx.font = '700 11px "Trebuchet MS", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(b.label, 28, b.y + 11);

    const bx = 68;
    const bw = 136;
    const bh = 12;
    roundRectPath(ctx, bx, b.y, bw, bh, 4);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.11)';
    ctx.fill();

    const fillW = Math.max(0, (bw * clamp(b.pct, 0, 100)) / 100);
    if (fillW > 1) {
      roundRectPath(ctx, bx, b.y, fillW, bh, 4);
      ctx.fillStyle = b.color;
      ctx.fill();
    }

    ctx.fillStyle = '#e6eef8';
    ctx.font = '700 11px monospace';
    ctx.textAlign = 'right';
    ctx.fillText(`${b.pct}%`, 247, b.y + 10.5);
  }

  // Flaps / Gear / Brake / View compact status row
  const pills = [
    {
      text: `FLAPS ${plane.flaps * 15}° [F]`,
      active: plane.flaps > 0,
      col: '#54d2ff',
    },
    {
      text: plane.gearDown ? 'GEAR DN [G]' : 'GEAR UP [G]',
      active: plane.gearDown,
      col: '#2ed573',
    },
    {
      text: camera.mode === 'cockpit' ? 'COCKPIT [C]' : 'CHASE [C]',
      active: true,
      col: '#ffd452',
    },
  ];
  let px = 26;
  for (const pl of pills) {
    roundRectPath(ctx, px, 160, 72, 24, 5);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.fill();
    ctx.fillStyle = pl.active ? pl.col : '#8ea4be';
    ctx.font = '700 9.5px "Trebuchet MS", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(pl.text, px + 36, 175.5);
    px += 76;
  }

  // 2. Top-Center Big Heading Compass Readout + Mission Objective Line
  const hdg = Math.round(plane.headingDeg) % 360;
  const hdgStr = String(hdg).padStart(3, '0');
  const card = cardinalFromDeg(hdg);

  roundRectPath(ctx, width * 0.5 - 88, 14, 176, 44, 10);
  ctx.fillStyle = 'rgba(13, 20, 34, 0.80)';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(255, 214, 110, 0.42)';
  ctx.stroke();

  ctx.fillStyle = '#9bb6d4';
  ctx.font = '700 10px "Trebuchet MS", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('HDG', width * 0.5 - 74, 39);

  ctx.fillStyle = '#ffd95e';
  ctx.font = '800 26px "Trebuchet MS", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`${hdgStr}°`, width * 0.5 - 6, 44);

  ctx.fillStyle = '#ffffff';
  ctx.font = '700 14px "Trebuchet MS", sans-serif';
  ctx.fillText(card, width * 0.5 + 56, 42);

  // Mission Objective Bar (measured dynamically so long text never overflows its pill)
  if (mission) {
    const objText = getObjectiveText(mission, plane);
    const fullObj = `${mission.name.toUpperCase()} · ${objText}`;
    ctx.font = '700 12.5px "Trebuchet MS", sans-serif';
    const measuredW = ctx.measureText(fullObj).width;
    const objW = Math.min(width - 460, Math.max(380, measuredW + 38));
    roundRectPath(ctx, width * 0.5 - objW * 0.5, 64, objW, 30, 8);
    ctx.fillStyle = 'rgba(13, 20, 34, 0.80)';
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = 'rgba(130, 198, 255, 0.34)';
    ctx.stroke();

    ctx.fillStyle = '#ffd452';
    ctx.textAlign = 'center';
    ctx.fillText(fullObj, width * 0.5, 83.5);
  }

  // 3. Top-Right Score, Timer & Minimap
  const rightX = width - 178;
  roundRectPath(ctx, rightX, 14, 162, 58, 10);
  ctx.fillStyle = 'rgba(13, 20, 34, 0.78)';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(138, 198, 255, 0.34)';
  ctx.stroke();

  ctx.fillStyle = '#8fb2d6';
  ctx.font = '700 10px "Trebuchet MS", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('SCORE', rightX + 12, 30);
  ctx.fillText('TIME', rightX + 92, 30);

  ctx.fillStyle = '#ffd95e';
  ctx.font = '800 20px "Trebuchet MS", sans-serif';
  ctx.fillText(`${mission ? mission.score : 0}`, rightX + 12, 55);

  ctx.fillStyle = '#ffffff';
  ctx.font = '700 17px monospace';
  ctx.fillText(formatTimer(mission ? mission.timer : 0), rightX + 86, 54);

  drawMinimap(ctx, rightX, 80, 162, plane, mission);

  // 4. Warning Banners (STALL / LOW FUEL) & Mission Event Toast
  const blink = Math.sin(time * 11) > -0.2;
  if ((plane.stalling || (plane.lowFuel && plane.fuel > 0)) && blink && !mission?.outcome) {
    const msg = plane.stalling ? 'STALL WARNING — PUSH NOSE DOWN / ADD POWER' : 'LOW FUEL RESERVE';
    const col = plane.stalling ? '#ff4757' : '#ffa502';
    roundRectPath(ctx, width * 0.5 - 190, 102, 380, 28, 7);
    ctx.fillStyle = 'rgba(24, 12, 18, 0.88)';
    ctx.fill();
    ctx.strokeStyle = col;
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.fillStyle = col;
    ctx.font = '800 13px "Trebuchet MS", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(msg, width * 0.5, 120.5);
  } else if (mission && mission.bannerTimer > 0 && !mission.outcome) {
    roundRectPath(ctx, width * 0.5 - 210, 102, 420, 28, 7);
    ctx.fillStyle = 'rgba(14, 26, 38, 0.86)';
    ctx.fill();
    ctx.strokeStyle = '#5ef5a8';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#7effb2';
    ctx.font = '800 13px "Trebuchet MS", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(mission.bannerText, width * 0.5, 120.5);
  }

  ctx.restore();

  // 5. Pause or Win/Lose Debrief Modal
  if (mission && mission.outcome) {
    return drawOutcomeOverlay(ctx, width, height, mission.outcome);
  }
  if (paused) {
    return drawPauseOverlay(ctx, width, height);
  }
  return null;
}

function drawTitleOverlay(ctx, width, height, state) {
  const { selectedMissionId } = state;
  ctx.save();

  // Subtle top & left gradient vignette so dawn airfield, plane, tower & mountains shine behind!
  const vig = ctx.createLinearGradient(0, 0, width * 0.72, 0);
  vig.addColorStop(0, 'rgba(11, 16, 30, 0.76)');
  vig.addColorStop(0.75, 'rgba(11, 16, 30, 0.34)');
  vig.addColorStop(1, 'rgba(11, 16, 30, 0.06)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, width, height);

  const panelX = 44;
  const panelY = 36;
  const panelW = Math.min(610, width - 88);
  const panelH = height - 72;

  roundRectPath(ctx, panelX, panelY, panelW, panelH, 18);
  ctx.fillStyle = 'rgba(13, 19, 34, 0.82)';
  ctx.fill();
  ctx.lineWidth = 1.8;
  ctx.strokeStyle = 'rgba(255, 206, 122, 0.44)';
  ctx.stroke();

  // Header badge & Title
  ctx.fillStyle = '#ffb36b';
  ctx.font = '800 12px "Trebuchet MS", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('HALCYON VALLEY AIRFIELD · RUNWAY 36 · 05:45 DAWN', panelX + 28, panelY + 34);

  ctx.fillStyle = '#fff7e8';
  ctx.font = '900 38px "Trebuchet MS", sans-serif';
  ctx.fillText('HALCYON RIDGE', panelX + 26, panelY + 74);

  ctx.fillStyle = '#ffd166';
  ctx.font = '800 22px "Trebuchet MS", sans-serif';
  ctx.fillText('DAWN SORTIE', panelX + 28, panelY + 102);

  // Mission Cards (keys 1 / 2 / 3 or click)
  const hitRegions = [];
  let cy = panelY + 124;
  const cardW = panelW - 56;
  const cardH = 92;

  for (const m of MISSION_DEFS) {
    const sel = m.id === selectedMissionId;
    roundRectPath(ctx, panelX + 28, cy, cardW, cardH, 11);
    ctx.fillStyle = sel ? 'rgba(255, 198, 92, 0.17)' : 'rgba(255, 255, 255, 0.05)';
    ctx.fill();
    ctx.lineWidth = sel ? 2.2 : 1.2;
    ctx.strokeStyle = sel ? '#ffd166' : 'rgba(155, 185, 220, 0.24)';
    ctx.stroke();

    // Key badge
    roundRectPath(ctx, panelX + 42, cy + 14, 28, 26, 6);
    ctx.fillStyle = sel ? '#ffd166' : '#263248';
    ctx.fill();
    ctx.fillStyle = sel ? '#121826' : '#cbd5e1';
    ctx.font = '800 14px "Trebuchet MS", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(m.key, panelX + 56, cy + 32);

    ctx.textAlign = 'left';
    ctx.fillStyle = sel ? '#fff8e7' : '#dce6f2';
    ctx.font = '800 17px "Trebuchet MS", sans-serif';
    ctx.fillText(m.name, panelX + 82, cy + 30);
    const nameW = ctx.measureText(m.name).width;

    ctx.fillStyle = sel ? '#ffd166' : '#89a4c2';
    ctx.font = '700 12px "Trebuchet MS", sans-serif';
    ctx.fillText(`·  ${m.subtitle}`, panelX + 90 + nameW, cy + 30);

    // Wrap description into 2 clean lines
    ctx.fillStyle = '#b9cbe0';
    ctx.font = '500 12.5px "Trebuchet MS", sans-serif';
    const words = m.description.split(' ');
    let line1 = '', line2 = '';
    for (const w of words) {
      if ((line1 + w).length < 66) line1 += (line1 ? ' ' : '') + w;
      else line2 += (line2 ? ' ' : '') + w;
    }
    ctx.fillText(line1, panelX + 42, cy + 56);
    if (line2) ctx.fillText(line2, panelX + 42, cy + 74);

    hitRegions.push({ type: 'mission', id: m.id, x: panelX + 28, y: cy, w: cardW, h: cardH });
    cy += cardH + 11;
  }

  // Controls Reference Box
  const ctrlY = cy + 6;
  roundRectPath(ctx, panelX + 28, ctrlY, cardW, 96, 10);
  ctx.fillStyle = 'rgba(9, 14, 24, 0.62)';
  ctx.fill();

  ctx.fillStyle = '#9bb6d4';
  ctx.font = '700 11px "Trebuchet MS", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('FLIGHT CONTROLS', panelX + 42, ctrlY + 20);

  ctx.fillStyle = '#e2ecf7';
  ctx.font = '600 12px "Trebuchet MS", sans-serif';
  ctx.fillText('W/S or Shift/Ctrl: Throttle   ·   Arrows / Mouse Drag: Pitch & Roll', panelX + 42, ctrlY + 42);
  ctx.fillText('A/D: Rudder   ·   F: Flaps   ·   G: Gear   ·   B: Wheel Brake   ·   Space: Cargo', panelX + 42, ctrlY + 62);
  ctx.fillText('C: Cockpit / Chase View   ·   1/2/3: Select Mission   ·   P/Esc: Pause   ·   R: Restart', panelX + 42, ctrlY + 82);

  // Launch CTA Button
  const btnY = panelY + panelH - 64;
  roundRectPath(ctx, panelX + 28, btnY, cardW, 46, 11);
  const btnGrad = ctx.createLinearGradient(panelX + 28, btnY, panelX + 28 + cardW, btnY);
  btnGrad.addColorStop(0, '#ff9f43');
  btnGrad.addColorStop(1, '#ffd166');
  ctx.fillStyle = btnGrad;
  ctx.fill();

  ctx.fillStyle = '#131a29';
  ctx.font = '900 17px "Trebuchet MS", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('PRESS ENTER OR CLICK TO TAKE FLIGHT', panelX + 28 + cardW * 0.5, btnY + 29);

  hitRegions.push({ type: 'start', x: panelX + 28, y: btnY, w: cardW, h: 46 });

  ctx.restore();
  return hitRegions;
}

function drawOutcomeOverlay(ctx, width, height, outcome) {
  ctx.save();
  ctx.fillStyle = 'rgba(10, 14, 24, 0.64)';
  ctx.fillRect(0, 0, width, height);

  const mw = 520;
  const mh = 365;
  const mx = width * 0.5 - mw * 0.5;
  const my = height * 0.5 - mh * 0.5;

  roundRectPath(ctx, mx, my, mw, mh, 16);
  ctx.fillStyle = 'rgba(14, 21, 36, 0.94)';
  ctx.fill();
  ctx.lineWidth = 2.2;
  ctx.strokeStyle = outcome.won ? '#2ed573' : '#ff4757';
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = outcome.won ? '#7effb2' : '#ff6b81';
  ctx.font = '900 24px "Trebuchet MS", sans-serif';
  ctx.fillText(outcome.title, width * 0.5, my + 46);

  ctx.fillStyle = '#cbd5e1';
  ctx.font = '600 14px "Trebuchet MS", sans-serif';
  ctx.fillText(outcome.subtitle, width * 0.5, my + 74);

  // Score breakdown rows
  let ry = my + 114;
  for (const row of outcome.breakdown) {
    ctx.textAlign = 'left';
    ctx.fillStyle = '#9fb3c8';
    ctx.font = '600 14px "Trebuchet MS", sans-serif';
    ctx.fillText(row.label, mx + 44, ry);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 14px monospace';
    ctx.fillText(typeof row.value === 'number' ? `+${row.value}` : String(row.value), mx + mw - 44, ry);
    ry += 30;
  }

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(mx + 44, my + mh - 104);
  ctx.lineTo(mx + mw - 44, my + mh - 104);
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffd166';
  ctx.font = '800 18px "Trebuchet MS", sans-serif';
  ctx.fillText('TOTAL SORTIE SCORE', mx + 44, my + mh - 74);

  ctx.textAlign = 'right';
  ctx.font = '900 22px monospace';
  ctx.fillText(String(outcome.total), mx + mw - 44, my + mh - 73);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#94a3b8';
  ctx.font = '700 13px "Trebuchet MS", sans-serif';
  ctx.fillText(
    'Press [R] or [ENTER] to Fly Again   ·   [1/2/3] Switch Mission   ·   [M] Title Screen',
    width * 0.5,
    my + mh - 28
  );

  ctx.restore();
  return [{ type: 'restart', x: mx, y: my, w: mw, h: mh }];
}

function drawPauseOverlay(ctx, width, height) {
  ctx.save();
  ctx.fillStyle = 'rgba(10, 14, 24, 0.55)';
  ctx.fillRect(0, 0, width, height);

  const mw = 400;
  const mh = 185;
  const mx = width * 0.5 - mw * 0.5;
  const my = height * 0.5 - mh * 0.5;

  roundRectPath(ctx, mx, my, mw, mh, 14);
  ctx.fillStyle = 'rgba(14, 21, 36, 0.92)';
  ctx.fill();
  ctx.lineWidth = 1.8;
  ctx.strokeStyle = '#ffd166';
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#fff8e7';
  ctx.font = '900 24px "Trebuchet MS", sans-serif';
  ctx.fillText('FLIGHT PAUSED', width * 0.5, my + 54);

  ctx.fillStyle = '#cbd5e1';
  ctx.font = '600 14px "Trebuchet MS", sans-serif';
  ctx.fillText('[P] or [ESC] Resume Flight', width * 0.5, my + 98);
  ctx.fillText('[R] Restart Mission   ·   [M] Return to Title', width * 0.5, my + 128);

  ctx.restore();
  return null;
}
