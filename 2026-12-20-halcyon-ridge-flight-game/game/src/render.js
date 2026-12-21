// Custom 3D software renderer on 2D Canvas: perspective projection, near-plane polygon
// clipping, painter's depth sorting, directional dawn lighting, detailed low-poly bush
// aircraft, airfield structures, glowing rings with beacon pillars & speed particles.

import { CARGO_ZONES, RUNWAY, SUN_DIR, getGroundElevation, shadeColor } from './world.js';
import { getActiveTarget } from './missions.js';

const NEAR = 1.15;

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function worldToCam(p, cam) {
  const dx = p.x - cam.x;
  const dy = p.y - cam.y;
  const dz = p.z - cam.z;
  return {
    x: dx * cam.right.x + dy * cam.right.y + dz * cam.right.z,
    y: dx * cam.up.x + dy * cam.up.y + dz * cam.up.z,
    z: dx * cam.fwd.x + dy * cam.fwd.y + dz * cam.fwd.z,
  };
}

function clipNearPlane(camVerts) {
  const out = [];
  const n = camVerts.length;
  for (let i = 0; i < n; i++) {
    const a = camVerts[i];
    const b = camVerts[(i + 1) % n];
    const aIn = a.z >= NEAR;
    const bIn = b.z >= NEAR;
    if (aIn && bIn) {
      out.push(b);
    } else if (aIn && !bIn) {
      const t = (NEAR - a.z) / (b.z - a.z);
      out.push({
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        z: NEAR,
      });
    } else if (!aIn && bIn) {
      const t = (NEAR - a.z) / (b.z - a.z);
      out.push({
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        z: NEAR,
      });
      out.push(b);
    }
  }
  return out;
}

export function projectPoint(worldPt, cam, width, height) {
  const vpX = width * 0.5;
  const vpY = cam.mode === 'cockpit' ? height * 0.35 : height * 0.47;
  const fovRad = ((cam.fovDeg || 54) * Math.PI) / 180;
  const focal = (height * 0.5) / Math.tan(fovRad * 0.5);
  const c = worldToCam(worldPt, cam);
  if (c.z < 0.2) {
    return { x: vpX, y: vpY, z: c.z, behind: true, camX: c.x, camY: c.y };
  }
  return {
    x: vpX + (c.x / c.z) * focal,
    y: vpY - (c.y / c.z) * focal,
    z: c.z,
    behind: false,
    camX: c.x,
    camY: c.y,
  };
}

function projectPolygon(verts, cam, vpX, vpY, focal, width, height) {
  const n = verts.length;
  const camVerts = new Array(n);
  let anyInFront = false;
  for (let i = 0; i < n; i++) {
    const c = worldToCam(verts[i], cam);
    camVerts[i] = c;
    if (c.z >= NEAR) anyInFront = true;
  }
  if (!anyInFront) return null;

  const clipped = clipNearPlane(camVerts);
  if (clipped.length < 3) return null;

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  const pts = new Array(clipped.length);
  for (let i = 0; i < clipped.length; i++) {
    const c = clipped[i];
    const invZ = focal / c.z;
    const sx = vpX + c.x * invZ;
    const sy = vpY - c.y * invZ;
    pts[i] = { x: sx, y: sy };
    if (sx < minX) minX = sx;
    if (sx > maxX) maxX = sx;
    if (sy < minY) minY = sy;
    if (sy > maxY) maxY = sy;
  }

  if (maxX < -40 || minX > width + 40 || maxY < -40 || minY > height + 40) {
    return null;
  }
  return pts;
}

// Build detailed low-poly aircraft mesh in plane local coordinates
// (+X right wing, +Y canopy up, +Z nose forward)
function buildAircraftPolys(plane) {
  const polys = [];
  const pPos = plane;
  const { right, up, fwd } = plane;

  const toWorld = (lx, ly, lz) => ({
    x: pPos.x + right.x * lx + up.x * ly + fwd.x * lz,
    y: pPos.y + right.y * lx + up.y * ly + fwd.z * 0 + fwd.y * lz,
    z: pPos.z + right.z * lx + up.z * ly + fwd.z * lz,
  });

  const addFace = (localVerts, baseRGB, alpha = 1, emissive = null) => {
    const verts = localVerts.map((v) => toWorld(v[0], v[1], v[2]));
    let cx = 0, cy = 0, cz = 0;
    for (const v of verts) {
      cx += v.x; cy += v.y; cz += v.z;
    }
    cx /= verts.length; cy /= verts.length; cz /= verts.length;

    let color = emissive;
    if (!color) {
      const ux = verts[1].x - verts[0].x;
      const uy = verts[1].y - verts[0].y;
      const uz = verts[1].z - verts[0].z;
      const vx = verts[2].x - verts[0].x;
      const vy = verts[2].y - verts[0].y;
      const vz = verts[2].z - verts[0].z;
      let nx = uy * vz - uz * vy;
      let ny = uz * vx - ux * vz;
      let nz = ux * vy - uy * vx;
      // Ensure outward normal relative to local aircraft center
      const outX = cx - pPos.x;
      const outY = cy - pPos.y;
      const outZ = cz - pPos.z;
      if (nx * outX + ny * outY + nz * outZ < 0) {
        nx = -nx; ny = -ny; nz = -nz;
      }
      const l = Math.hypot(nx, ny, nz) || 1;
      const nrm = { x: nx / l, y: ny / l, z: nz / l };
      // Aircraft gloss lighting: sun diffuse + warm dawn sky dome fill so ivory/coral livery pops from chase view
      const sunDot = Math.max(0, nrm.x * SUN_DIR.x + nrm.y * SUN_DIR.y + nrm.z * SUN_DIR.z);
      const skyFill = 0.62 + 0.24 * clamp(nrm.y, -0.4, 1);
      const lr = clamp(skyFill * 0.96 + sunDot * 0.56, 0.42, 1.15);
      const lg = clamp(skyFill * 0.94 + sunDot * 0.48, 0.40, 1.12);
      const lb = clamp(skyFill * 0.98 + sunDot * 0.36, 0.44, 1.10);
      color = `rgb(${clamp(Math.round(baseRGB[0] * lr), 0, 255)},${clamp(Math.round(baseRGB[1] * lg), 0, 255)},${clamp(Math.round(baseRGB[2] * lb), 0, 255)})`;
    }
    polys.push({ verts, cx, cy, cz, color, alpha, noStroke: alpha < 0.95 });
  };

  const IVORY = [245, 238, 224];
  const CORAL = [224, 72, 54];
  const NAVY = [42, 58, 86];
  const GLASS = [118, 204, 238];
  const METAL = [68, 74, 86];
  const TIRE = [34, 38, 44];

  // Cross-sections along fuselage Z: [z, halfW, topY, botY]
  const secs = [
    [-3.65, 0.13, 0.24, -0.06], // 0 tailcone tip
    [-1.15, 0.44, 0.56, -0.36], // 1 aft cabin end
    [0.65, 0.56, 0.72, -0.46],  // 2 main cabin front / wing root
    [1.85, 0.52, 0.34, -0.44],  // 3 windscreen base / cowl firewall
    [3.45, 0.38, 0.24, -0.28],  // 4 nose cowling front
  ];

  for (let i = 0; i < secs.length - 1; i++) {
    const [z0, w0, t0, b0] = secs[i];
    const [z1, w1, t1, b1] = secs[i + 1];

    const topCol = i === 2 ? GLASS : i === 3 ? CORAL : IVORY;
    const sideCol = i === 3 ? CORAL : i === 1 ? IVORY : IVORY;
    const botCol = NAVY;

    // Top face
    addFace([[-w0, t0, z0], [w0, t0, z0], [w1, t1, z1], [-w1, t1, z1]], topCol);
    // Bottom face
    addFace([[-w0, b0, z0], [-w1, b1, z1], [w1, b1, z1], [w0, b0, z0]], botCol);
    // Right side (upper & lower cheatline split on cabin/tail)
    const m0 = (t0 + b0) * 0.48;
    const m1 = (t1 + b1) * 0.48;
    addFace(
      [[w0, m0, z0], [w0, t0, z0], [w1, t1, z1], [w1, m1, z1]],
      i === 1 ? GLASS : sideCol
    );
    addFace(
      [[w0, b0, z0], [w0, m0, z0], [w1, m1, z1], [w1, b1, z1]],
      i === 3 ? CORAL : NAVY
    );
    // Left side
    addFace(
      [[-w0, t0, z0], [-w0, m0, z0], [-w1, m1, z1], [-w1, t1, z1]],
      i === 1 ? GLASS : sideCol
    );
    addFace(
      [[-w0, m0, z0], [-w0, b0, z0], [-w1, b1, z1], [-w1, m1, z1]],
      i === 3 ? CORAL : NAVY
    );
  }

  // Cowling front plate & red spinner cone
  {
    const [zf, wf, tf, bf] = secs[4];
    addFace([[-wf, bf, zf], [wf, bf, zf], [wf, tf, zf], [-wf, tf, zf]], METAL);
    const tip = [0, 0.0, 4.12];
    const spR = 0.2;
    addFace([[-spR, -spR, zf], [spR, -spR, zf], tip], CORAL);
    addFace([[spR, -spR, zf], [spR, spR, zf], tip], CORAL);
    addFace([[spR, spR, zf], [-spR, spR, zf], tip], CORAL);
    addFace([[-spR, spR, zf], [-spR, -spR, zf], tip], CORAL);
  }

  // High-wing bush aircraft main wings with 3.5 deg dihedral
  for (const sgn of [-1, 1]) {
    const xRoot = sgn * 0.52;
    const xMid = sgn * 3.85;
    const xTip = sgn * 5.35;
    const yRootT = 0.72, yRootB = 0.58;
    const yMidT = 0.92, yMidB = 0.79;
    const yTipT = 1.02, yTipB = 0.92;

    // Main wing inboard/mid box (ivory)
    const ord = (a, b, c, d) => (sgn > 0 ? [a, b, c, d] : [b, a, d, c]);
    addFace(
      ord([xRoot, yRootT, 0.78], [xMid, yMidT, 0.66], [xMid, yMidT, -0.62], [xRoot, yRootT, -0.78]),
      IVORY
    );
    addFace(
      ord([xRoot, yRootB, -0.78], [xMid, yMidB, -0.62], [xMid, yMidB, 0.66], [xRoot, yRootB, 0.78]),
      NAVY
    );
    addFace(
      ord([xRoot, yRootB, 0.78], [xMid, yMidB, 0.66], [xMid, yMidT, 0.66], [xRoot, yRootT, 0.78]),
      CORAL
    );

    // Coral high-visibility wingtip panel
    addFace(
      ord([xMid, yMidT, 0.66], [xTip, yTipT, 0.44], [xTip, yTipT, -0.48], [xMid, yMidT, -0.62]),
      CORAL
    );
    addFace(
      ord([xMid, yMidB, -0.62], [xTip, yTipB, -0.48], [xTip, yTipB, 0.44], [xMid, yMidB, 0.66]),
      CORAL
    );

    // Deflecting inboard Flap (F key: 0, 15, 30 deg)
    const flapDrop = plane.flaps * 0.14;
    addFace(
      ord(
        [xRoot, yRootT - 0.04, -0.78],
        [sgn * 2.35, yRootT + 0.06, -0.70],
        [sgn * 2.35, yRootT + 0.04 - flapDrop, -1.08],
        [xRoot, yRootT - 0.06 - flapDrop, -1.14]
      ),
      CORAL
    );

    // Deflecting outboard Aileron
    const ailDef = (sgn > 0 ? -plane.aileron : plane.aileron) * 0.16;
    addFace(
      ord(
        [sgn * 2.45, yMidT - 0.03, -0.68],
        [xMid, yMidT - 0.01, -0.62],
        [xMid, yMidT - 0.02 + ailDef, -0.94],
        [sgn * 2.45, yMidT - 0.04 + ailDef, -0.98]
      ),
      IVORY
    );

    // Bush-plane diagonal wing lift strut
    addFace(
      ord(
        [sgn * 0.52, -0.36, 0.18],
        [sgn * 2.75, 0.78, 0.22],
        [sgn * 2.75, 0.78, 0.08],
        [sgn * 0.52, -0.36, 0.04]
      ),
      METAL
    );
  }

  // Horizontal Stabilizer & Deflecting Elevators
  const elevDef = -plane.elevator * 0.22;
  for (const sgn of [-1, 1]) {
    const ord = (a, b, c, d) => (sgn > 0 ? [a, b, c, d] : [b, a, d, c]);
    addFace(
      ord(
        [sgn * 0.12, 0.24, -2.85],
        [sgn * 1.72, 0.28, -3.18],
        [sgn * 1.72, 0.28, -3.65],
        [sgn * 0.12, 0.24, -3.62]
      ),
      IVORY
    );
    addFace(
      ord(
        [sgn * 0.14, 0.24, -3.62],
        [sgn * 1.68, 0.28, -3.65],
        [sgn * 1.62, 0.28 + elevDef, -3.98],
        [sgn * 0.14, 0.24 + elevDef, -3.96]
      ),
      CORAL
    );
  }

  // Vertical Stabilizer & Deflecting Rudder
  addFace(
    [[0.04, 0.22, -2.55], [0.04, 1.56, -3.28], [0.04, 1.56, -3.68], [0.04, 0.22, -3.65]],
    IVORY
  );
  addFace(
    [[-0.04, 0.22, -3.65], [-0.04, 1.56, -3.68], [-0.04, 1.56, -3.28], [-0.04, 0.22, -2.55]],
    IVORY
  );
  const rudX = -plane.rudder * 0.26;
  addFace(
    [[0, 0.22, -3.65], [0, 1.56, -3.68], [rudX, 1.50, -4.08], [rudX, 0.22, -4.05]],
    CORAL
  );

  // Landing Gear (Main struts + tires + nose gear when gearDown)
  if (plane.gearDown) {
    for (const sgn of [-1, 1]) {
      // Angled main gear spring strut
      addFace(
        [
          [sgn * 0.48, -0.42, 0.52],
          [sgn * 1.32, -1.72, 0.55],
          [sgn * 1.32, -1.72, 0.34],
          [sgn * 0.48, -0.42, 0.32],
        ],
        METAL
      );
      // Bush tire + fairing
      const wx = sgn * 1.36;
      addFace(
        [[wx, -1.52, 0.82], [wx, -1.52, 0.08], [wx, -2.04, 0.16], [wx, -2.04, 0.74]],
        TIRE
      );
      addFace(
        [
          [wx + sgn * 0.08, -1.46, 0.86],
          [wx + sgn * 0.08, -1.46, 0.06],
          [wx + sgn * 0.08, -1.76, 0.12],
          [wx + sgn * 0.08, -1.76, 0.8],
        ],
        CORAL
      );
    }
    // Nose gear strut & wheel
    addFace(
      [[-0.06, -0.35, 2.75], [0.06, -0.35, 2.75], [0.06, -1.74, 2.88], [-0.06, -1.74, 2.88]],
      METAL
    );
    addFace(
      [[0.08, -1.58, 3.12], [0.08, -1.58, 2.62], [0.08, -2.03, 2.68], [0.08, -2.03, 3.06]],
      TIRE
    );
  }

  // Spinning Propeller Blades & Translucent Motion-Blur Disc
  const propZ = 3.82;
  const pa = plane.propAngle;
  const cA = Math.cos(pa), sA = Math.sin(pa);
  const bLen = 1.34;
  const bWid = 0.11;
  addFace(
    [
      [-cA * bLen - sA * bWid, -sA * bLen + cA * bWid, propZ],
      [cA * bLen - sA * bWid, sA * bLen + cA * bWid, propZ],
      [cA * bLen + sA * bWid, sA * bLen - cA * bWid, propZ],
      [-cA * bLen + sA * bWid, -sA * bLen - cA * bWid, propZ],
    ],
    [32, 36, 44]
  );

  if (plane.rpm > 0.28) {
    const discPts = [];
    const segs = 12;
    for (let k = 0; k < segs; k++) {
      const a = (k / segs) * Math.PI * 2;
      discPts.push([Math.cos(a) * 1.32, Math.sin(a) * 1.32, propZ + 0.02]);
    }
    addFace(discPts, null, 0.2, 'rgba(225, 240, 255, 0.22)');
  }

  // Navigation & Strobe Light Points (returned alongside polygons)
  const navLights = [
    { pos: toWorld(-5.38, 1.0, 0.05), color: '#ff384c', halo: 'rgba(255,56,76,0.34)', r: 3.6 },
    { pos: toWorld(5.38, 1.0, 0.05), color: '#32ff7e', halo: 'rgba(50,255,126,0.34)', r: 3.6 },
    { pos: toWorld(0, 1.62, -3.66), color: '#ffffff', halo: 'rgba(255,255,255,0.38)', r: 3.2 },
  ];
  if (plane.gearDown) {
    navLights.push(
      { pos: toWorld(-2.5, 0.82, 0.74), color: '#fff6d6', halo: 'rgba(255,242,190,0.32)', r: 3.8 },
      { pos: toWorld(2.5, 0.82, 0.74), color: '#fff6d6', halo: 'rgba(255,242,190,0.32)', r: 3.8 }
    );
  }

  return { polys, navLights, toWorld };
}

// Cockpit forward engine cowling + whisper-subtle prop shimmer outside windscreen
function buildCockpitNosePolys(plane) {
  const polys = [];
  const { right, up, fwd } = plane;
  const toWorld = (lx, ly, lz) => ({
    x: plane.x + right.x * lx + up.x * ly + fwd.x * lz,
    y: plane.y + right.y * lx + up.y * ly + fwd.y * lz,
    z: plane.z + right.z * lx + up.z * ly + fwd.z * lz,
  });

  // Sleek red/ivory upper engine cowling peeking cleanly above the cockpit glareshield
  const cowl = [
    [-0.46, 0.28, 1.85],
    [0.46, 0.28, 1.85],
    [0.35, 0.22, 3.45],
    [-0.35, 0.22, 3.45],
  ].map((v) => toWorld(v[0], v[1], v[2]));
  polys.push({
    verts: cowl,
    color: '#d84a38',
    alpha: 1,
  });

  const stripe = [
    [-0.09, 0.29, 1.86],
    [0.09, 0.29, 1.86],
    [0.06, 0.23, 3.45],
    [-0.06, 0.23, 3.45],
  ].map((v) => toWorld(v[0], v[1], v[2]));
  polys.push({
    verts: stripe,
    color: '#f5eee0',
    alpha: 1,
  });

  // Delicate high-RPM prop blur shimmer disc (never obstructs rings/terrain ahead)
  const propZ = 3.85;
  const disc = [];
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    disc.push(toWorld(Math.cos(a) * 1.18, Math.sin(a) * 1.18 - 0.12, propZ));
  }
  polys.push({
    verts: disc,
    color: 'rgba(240, 248, 255, 0.07)',
    alpha: 0.07,
    noStroke: true,
  });

  return polys;
}

function drawHorizonSky(ctx, cam, width, height, vpX, vpY, focal) {
  // Determine screen roll angle and horizon pitch offset from camera basis
  const rollAngle = Math.atan2(cam.right.y, cam.up.y);
  const pitchOffset = (cam.fwd.y / Math.max(0.25, Math.hypot(cam.fwd.x, cam.fwd.z))) * focal;

  ctx.save();
  ctx.translate(vpX, vpY);
  ctx.rotate(rollAngle);

  const diag = Math.hypot(width, height) * 1.45;
  const horizonY = pitchOffset;

  const skyGrad = ctx.createLinearGradient(0, horizonY - diag * 0.65, 0, horizonY + diag * 0.45);
  skyGrad.addColorStop(0.0, '#162244');
  skyGrad.addColorStop(0.26, '#2e4172');
  skyGrad.addColorStop(0.46, '#7b6894');
  skyGrad.addColorStop(0.56, '#e28f73');
  skyGrad.addColorStop(0.60, '#ffd498'); // dawn horizon glow
  skyGrad.addColorStop(0.63, '#cfa68a'); // distant valley haze below horizon
  skyGrad.addColorStop(1.0, '#5a6e58');

  ctx.fillStyle = skyGrad;
  ctx.fillRect(-diag, -diag, diag * 2, diag * 2);
  ctx.restore();

  // Project glowing dawn sun disc & atmospheric corona
  const sunWorld = {
    x: cam.x + SUN_DIR.x * 6000,
    y: cam.y + SUN_DIR.y * 6000,
    z: cam.z + SUN_DIR.z * 6000,
  };
  const sp = projectPoint(sunWorld, cam, width, height);
  if (!sp.behind && sp.x > -300 && sp.x < width + 300 && sp.y > -300 && sp.y < height + 300) {
    const outerR = height * 0.34;
    const g1 = ctx.createRadialGradient(sp.x, sp.y, 4, sp.x, sp.y, outerR);
    g1.addColorStop(0, 'rgba(255, 250, 224, 0.92)');
    g1.addColorStop(0.12, 'rgba(255, 218, 148, 0.52)');
    g1.addColorStop(0.42, 'rgba(255, 158, 104, 0.18)');
    g1.addColorStop(1, 'rgba(255, 140, 96, 0)');
    ctx.fillStyle = g1;
    ctx.beginPath();
    ctx.arc(sp.x, sp.y, outerR, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#fffdf0';
    ctx.beginPath();
    ctx.arc(sp.x, sp.y, height * 0.028, 0, Math.PI * 2);
    ctx.fill();
  }
}

export function createRenderer() {
  // Deterministic 3D wind particles pool around aircraft
  const windMotes = [];
  for (let i = 0; i < 42; i++) {
    windMotes.push({
      ox: ((i * 73) % 100) * 0.44 - 22,
      oy: ((i * 41) % 100) * 0.24 - 10,
      oz: ((i * 59) % 100) * 0.65 - 12,
    });
  }

  function renderScene(ctx, width, height, state) {
    const { world, plane, camera, mission, time } = state;
    const vpX = width * 0.5;
    const vpY = camera.mode === 'cockpit' ? height * 0.35 : height * 0.47;
    const fovRad = ((camera.fovDeg || 54) * Math.PI) / 180;
    const focal = (height * 0.5) / Math.tan(fovRad * 0.5);

    // 1. Horizon-aligned dawn gradient sky & sun
    drawHorizonSky(ctx, camera, width, height, vpX, vpY, focal);

    // Painter's queue: { pts, dist, color, alpha, noStroke, circle }
    const queue = [];

    const pushPoly = (verts, cx, cy, cz, color, bias = 0, alpha = 1, noStroke = false) => {
      const dx = cx - camera.x;
      const dy = cy - camera.y;
      const dz = cz - camera.z;
      // Quick forward half-space check with generous margin
      const fwdDot = dx * camera.fwd.x + dy * camera.fwd.y + dz * camera.fwd.z;
      if (fwdDot < -160) return;
      const pts = projectPolygon(verts, camera, vpX, vpY, focal, width, height);
      if (!pts) return;
      const dist = Math.hypot(dx, dy, dz) - bias;
      queue.push({ pts, dist, color, alpha, noStroke });
    };

    // 2. Terrain & River Water Quads
    for (let i = 0; i < world.terrainQuads.length; i++) {
      const q = world.terrainQuads[i];
      const dx = q.cx - camera.x;
      const dy = q.cy - camera.y;
      const dz = q.cz - camera.z;
      const fwdDot = dx * camera.fwd.x + dy * camera.fwd.y + dz * camera.fwd.z;
      if (fwdDot < -q.radius * 1.35) continue;
      const pts = projectPolygon(q.verts, camera, vpX, vpY, focal, width, height);
      if (!pts) continue;
      queue.push({
        pts,
        dist: Math.hypot(dx, dy, dz),
        color: q.color,
        alpha: 1,
        noStroke: false,
      });
    }

    for (let i = 0; i < world.waterQuads.length; i++) {
      const wq = world.waterQuads[i];
      pushPoly(wq.verts, wq.cx, wq.cy, wq.cz, wq.color, 9, 1, false);
    }

    // 3. Runway, Taxiways, Thresholds & Centreline Markings
    for (let i = 0; i < world.runwayPolys.length; i++) {
      const rp = world.runwayPolys[i];
      pushPoly(rp.verts, rp.cx, rp.cy, rp.cz, rp.color, rp.layerOffset, 1, false);
    }

    // Runway & Tower Lights (close & mid range)
    for (let i = 0; i < world.runwayLights.length; i++) {
      const lt = world.runwayLights[i];
      const dx = lt.x - camera.x;
      const dy = lt.y - camera.y;
      const dz = lt.z - camera.z;
      const d = Math.hypot(dx, dy, dz);
      if (d > 1500) continue;
      const p = projectPoint(lt, camera, width, height);
      if (p.behind || p.x < -20 || p.x > width + 20 || p.y < -20 || p.y > height + 20) continue;
      const pulse = lt.beacon ? 0.65 + 0.35 * Math.sin(time * 5.2) : 1;
      const rad = clamp((lt.size * focal) / (p.z * 3.8), 1.4, 7.5) * pulse;
      queue.push({
        circle: { x: p.x, y: p.y, r: rad, color: lt.color },
        dist: d - 29,
      });
    }

    // 4. Airfield Buildings, Town Houses, Chapel & Bridge
    for (let i = 0; i < world.structures.length; i++) {
      const st = world.structures[i];
      const dx = st.cx - camera.x;
      const dy = st.cy - camera.y;
      const dz = st.cz - camera.z;
      const d = Math.hypot(dx, dy, dz);
      if (d > 2900) continue;
      if (dx * camera.fwd.x + dy * camera.fwd.y + dz * camera.fwd.z < -st.radius * 1.5) continue;
      for (let f = 0; f < st.faces.length; f++) {
        const face = st.faces[f];
        pushPoly(face.verts, face.cx, face.cy, face.cz, face.color, 26, 1, false);
      }
    }

    // Animated Windsock beside Runway 36 threshold
    {
      const ws = world.windsock;
      const dWs = Math.hypot(ws.x - camera.x, ws.z - camera.z);
      if (dWs < 1400) {
        // White mast
        pushPoly(
          [
            { x: ws.x - 0.16, y: 0, z: ws.z },
            { x: ws.x + 0.16, y: 0, z: ws.z },
            { x: ws.x + 0.14, y: ws.mastHeight, z: ws.z },
            { x: ws.x - 0.14, y: ws.mastHeight, z: ws.z },
          ],
          ws.x,
          ws.mastHeight * 0.5,
          ws.z,
          '#eef2f7',
          28,
          1,
          false
        );
        // 4 orange/white fluttering cone segments blowing gently ENE
        for (let s = 0; s < 4; s++) {
          const t0 = s / 4;
          const t1 = (s + 1) / 4;
          const sway0 = Math.sin(time * 4.2 + s * 0.7) * 0.22 * t0;
          const sway1 = Math.sin(time * 4.2 + (s + 1) * 0.7) * 0.22 * t1;
          const x0 = ws.x + t0 * 4.2;
          const x1 = ws.x + t1 * 4.2;
          const z0 = ws.z + sway0 + t0 * 1.1;
          const z1 = ws.z + sway1 + t1 * 1.1;
          const y0 = ws.mastHeight - 0.2 - t0 * 0.65;
          const y1 = ws.mastHeight - 0.2 - t1 * 0.65;
          const r0 = 0.62 * (1 - t0 * 0.62);
          const r1 = 0.62 * (1 - t1 * 0.62);
          const col = s % 2 === 0 ? '#ff6b2b' : '#f7f9fc';
          pushPoly(
            [
              { x: x0, y: y0 + r0, z: z0 },
              { x: x1, y: y1 + r1, z: z1 },
              { x: x1, y: y1 - r1, z: z1 },
              { x: x0, y: y0 - r0, z: z0 },
            ],
            (x0 + x1) * 0.5,
            (y0 + y1) * 0.5,
            (z0 + z1) * 0.5,
            col,
            29,
            1,
            false
          );
        }
      }
    }

    // 5. Scattered 3D Trees
    for (let i = 0; i < world.trees.length; i++) {
      const tr = world.trees[i];
      const dx = tr.x - camera.x;
      const dy = tr.y - camera.y;
      const dz = tr.z - camera.z;
      const d = Math.hypot(dx, dy, dz);
      if (d > 1750) continue;
      if (dx * camera.fwd.x + dy * camera.fwd.y + dz * camera.fwd.z < -25) continue;

      const r = tr.radius;
      const base = tr.y + tr.height * 0.16;
      const tip = { x: tr.x, y: tr.y + tr.height, z: tr.z };
      const pN = { x: tr.x, y: base, z: tr.z + r };
      const pE = { x: tr.x + r, y: base, z: tr.z };
      const pS = { x: tr.x, y: base, z: tr.z - r };
      const pW = { x: tr.x - r, y: base, z: tr.z };

      // Trunk
      pushPoly(
        [
          { x: tr.x - 0.45, y: tr.y - 0.3, z: tr.z },
          { x: tr.x + 0.45, y: tr.y - 0.3, z: tr.z },
          { x: tr.x + 0.35, y: base + 1.0, z: tr.z },
          { x: tr.x - 0.35, y: base + 1.0, z: tr.z },
        ],
        tr.x,
        tr.y + 1,
        tr.z,
        '#5c4332',
        20,
        1,
        false
      );
      // Sunlit NE/NW faces & shaded SE/SW faces
      pushPoly([pN, pE, tip], tr.x + r * 0.3, base + tr.height * 0.4, tr.z + r * 0.3, tr.litColor, 22);
      pushPoly([pW, pN, tip], tr.x - r * 0.3, base + tr.height * 0.4, tr.z + r * 0.3, tr.litColor, 22);
      pushPoly([pE, pS, tip], tr.x + r * 0.3, base + tr.height * 0.4, tr.z - r * 0.3, tr.darkColor, 22);
      pushPoly([pS, pW, tip], tr.x - r * 0.3, base + tr.height * 0.4, tr.z - r * 0.3, tr.darkColor, 22);
    }

    // 6. Layered 3D Dawn Clouds
    for (let i = 0; i < world.clouds.length; i++) {
      const cl = world.clouds[i];
      const cx = cl.x + Math.sin(time * 0.03 + i) * 18;
      const cy = cl.y;
      const cz = cl.z;
      const dx = cx - camera.x;
      const dy = cy - camera.y;
      const dz = cz - camera.z;
      if (dx * camera.fwd.x + dy * camera.fwd.y + dz * camera.fwd.z < -cl.rx * 2) continue;

      // Two layered low-poly cloud slabs (warm apricot underside + cream-rose upper crown)
      const makeOct = (ox, oy, oz, rx, rz) => {
        const pts = [];
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2;
          pts.push({ x: ox + Math.cos(a) * rx, y: oy, z: oz + Math.sin(a) * rz });
        }
        return pts;
      };
      pushPoly(
        makeOct(cx, cy - cl.ry * 0.3, cz, cl.rx, cl.rz),
        cx,
        cy - 4,
        cz,
        'rgba(244, 186, 158, 0.84)',
        0,
        0.84,
        true
      );
      pushPoly(
        makeOct(cx - cl.rx * 0.08, cy + cl.ry * 0.32, cz + cl.rz * 0.06, cl.rx * 0.78, cl.rz * 0.76),
        cx,
        cy + 4,
        cz,
        'rgba(255, 240, 226, 0.90)',
        2,
        0.9,
        true
      );
    }

    // 7. Cargo Pickup & Town Drop Target Zones
    {
      // Always render Halcyon Town Drop Pad bullseye target rings on the ground
      const dz = CARGO_ZONES.drop;
      const gy = getGroundElevation(dz.x, dz.z) + 0.18;
      const drawGroundDisc = (x, y, z, r, col, bias, alpha = 0.88) => {
        const pts = [];
        for (let k = 0; k < 12; k++) {
          const a = (k / 12) * Math.PI * 2;
          pts.push({ x: x + Math.cos(a) * r, y, z: z + Math.sin(a) * r });
        }
        pushPoly(pts, x, y, z, col, bias, alpha, true);
      };
      drawGroundDisc(dz.x, gy, dz.z, 46, 'rgba(235, 92, 56, 0.82)', 22);
      drawGroundDisc(dz.x, gy + 0.05, dz.z, 30, 'rgba(250, 244, 232, 0.88)', 24);
      drawGroundDisc(dz.x, gy + 0.1, dz.z, 15, 'rgba(255, 174, 48, 0.95)', 26);

      if (mission && mission.id === 2) {
        const pz = CARGO_ZONES.pickup;
        const py = getGroundElevation(pz.x, pz.z) + 0.2;
        drawGroundDisc(pz.x, py, pz.z, 42, 'rgba(56, 226, 138, 0.42)', 22);
        // Supply crate waiting at pickup depot
        if (!mission.hasCargo && (!mission.droppedCrate || !mission.droppedCrate.active)) {
          pushPoly(
            [
              { x: pz.x - 3, y: py, z: pz.z - 3 },
              { x: pz.x + 3, y: py, z: pz.z - 3 },
              { x: pz.x + 3, y: py + 4.5, z: pz.z - 3 },
              { x: pz.x - 3, y: py + 4.5, z: pz.z - 3 },
            ],
            pz.x,
            py + 2.2,
            pz.z,
            '#ff9f2e',
            30
          );
        }
        // Descending parachute & supply crate
        if (mission.droppedCrate && mission.droppedCrate.active) {
          const c = mission.droppedCrate;
          pushPoly(
            [
              { x: c.x - 2.2, y: c.y - 1.5, z: c.z },
              { x: c.x + 2.2, y: c.y - 1.5, z: c.z },
              { x: c.x + 2.2, y: c.y + 1.5, z: c.z },
              { x: c.x - 2.2, y: c.y + 1.5, z: c.z },
            ],
            c.x,
            c.y,
            c.z,
            '#ff8c24',
            35
          );
          drawGroundDisc(c.x, c.y + 7.5, c.z, 6.2, 'rgba(255, 246, 224, 0.92)', 36);
        }
      }
    }

    // 8. Target Sky Rings & Active Beacon Pillar of Light
    if (mission) {
      const rings = mission.rings || [];
      for (let i = 0; i < rings.length; i++) {
        if (mission.id === 1 && i > mission.ringIndex + 2) continue;
        if (mission.id === 3 && mission.phase === 'land') continue;
        const ring = rings[i];
        const isActive =
          (mission.id === 1 && i === mission.ringIndex) ||
          (mission.id === 3 && mission.phase === 'rings' && i === mission.ringIndex) ||
          (mission.id === 2 && !mission.hasCargo && i === 0);

        const segs = 14;
        const rIn = ring.radius - (isActive ? 4.2 : 3.0);
        const rOut = ring.radius + (isActive ? 4.2 : 3.0);
        // Basis perpendicular to ring normal (nx, 0, nz)
        const rx = ring.nz;
        const rz = -ring.nx;

        const pulse = 0.84 + 0.16 * Math.sin(time * 4.5);
        const colMain = ring.passed
          ? 'rgba(72, 226, 136, 0.32)'
          : isActive
            ? `rgba(255, 214, 72, ${0.92 * pulse})`
            : 'rgba(104, 216, 255, 0.65)';
        const colAlt = ring.passed
          ? 'rgba(54, 188, 112, 0.26)'
          : isActive
            ? `rgba(255, 246, 172, ${0.96 * pulse})`
            : 'rgba(168, 236, 255, 0.58)';

        for (let s = 0; s < segs; s++) {
          const a0 = (s / segs) * Math.PI * 2;
          const a1 = ((s + 1) / segs) * Math.PI * 2;
          const c0 = Math.cos(a0), s0 = Math.sin(a0);
          const c1 = Math.cos(a1), s1 = Math.sin(a1);

          const v0 = { x: ring.x + rx * c0 * rIn, y: ring.y + s0 * rIn, z: ring.z + rz * c0 * rIn };
          const v1 = { x: ring.x + rx * c0 * rOut, y: ring.y + s0 * rOut, z: ring.z + rz * c0 * rOut };
          const v2 = { x: ring.x + rx * c1 * rOut, y: ring.y + s1 * rOut, z: ring.z + rz * c1 * rOut };
          const v3 = { x: ring.x + rx * c1 * rIn, y: ring.y + s1 * rIn, z: ring.z + rz * c1 * rIn };

          const mx = (v0.x + v2.x) * 0.5;
          const my = (v0.y + v2.y) * 0.5;
          const mz = (v0.z + v2.z) * 0.5;
          pushPoly(
            [v0, v1, v2, v3],
            mx,
            my,
            mz,
            s % 2 === 0 ? colMain : colAlt,
            26,
            1,
            true
          );
        }

        // Translucent glowing energy portal membrane inside active ring
        if (isActive) {
          const portalPts = [];
          for (let s = 0; s < segs; s++) {
            const a = (s / segs) * Math.PI * 2;
            portalPts.push({
              x: ring.x + rx * Math.cos(a) * rIn,
              y: ring.y + Math.sin(a) * rIn,
              z: ring.z + rz * Math.cos(a) * rIn,
            });
          }
          pushPoly(
            portalPts,
            ring.x,
            ring.y,
            ring.z,
            'rgba(255, 232, 128, 0.14)',
            25,
            0.14,
            true
          );
        }
      }

      // Vertical Beacon Pillar of Light on the current active objective!
      const target = getActiveTarget(mission);
      if (target) {
        const gy = getGroundElevation(target.x, target.z);
        const topY = target.y + 250;
        // Camera-facing billboard quad for vertical beacon pillar
        const toCamX = camera.x - target.x;
        const toCamZ = camera.z - target.z;
        const len = Math.hypot(toCamX, toCamZ) || 1;
        const bx = (-toCamZ / len);
        const bz = (toCamX / len);

        const outerW = target.kind === 'runway' ? 11 : 13;
        const innerW = outerW * 0.42;
        const outerCol =
          target.kind === 'runway'
            ? 'rgba(72, 245, 168, 0.16)'
            : target.kind === 'drop'
              ? 'rgba(255, 146, 64, 0.19)'
              : 'rgba(255, 224, 102, 0.18)';
        const innerCol =
          target.kind === 'runway'
            ? 'rgba(170, 255, 220, 0.28)'
            : 'rgba(255, 248, 196, 0.30)';

        pushPoly(
          [
            { x: target.x - bx * outerW, y: gy, z: target.z - bz * outerW },
            { x: target.x + bx * outerW, y: gy, z: target.z + bz * outerW },
            { x: target.x + bx * outerW * 0.5, y: topY, z: target.z + bz * outerW * 0.5 },
            { x: target.x - bx * outerW * 0.5, y: topY, z: target.z - bz * outerW * 0.5 },
          ],
          target.x,
          target.y + 40,
          target.z,
          outerCol,
          23,
          1,
          true
        );
        pushPoly(
          [
            { x: target.x - bx * innerW, y: gy, z: target.z - bz * innerW },
            { x: target.x + bx * innerW, y: gy, z: target.z + bz * innerW },
            { x: target.x + bx * innerW * 0.4, y: topY, z: target.z + bz * innerW * 0.4 },
            { x: target.x - bx * innerW * 0.4, y: topY, z: target.z - bz * innerW * 0.4 },
          ],
          target.x,
          target.y + 40,
          target.z,
          innerCol,
          24,
          1,
          true
        );

        // Sleek two-wing approach guide bars leading onto Runway 36 threshold
        if (target.kind === 'runway') {
          for (let g = 0; g < 3; g++) {
            const gz = RUNWAY.zStart - 72 + g * 68;
            if (Math.hypot(camera.x, camera.z - gz) < 55) continue;
            const gyGate = 9.5 - g * 3.2;
            const hw = 8.5;
            // Left & right convex chevron bars
            pushPoly(
              [
                { x: -hw, y: gyGate, z: gz },
                { x: -1.2, y: gyGate + 1.1, z: gz + 9 },
                { x: -1.2, y: gyGate + 0.3, z: gz + 5.5 },
                { x: -hw, y: gyGate - 0.7, z: gz - 2.5 },
              ],
              -hw * 0.5,
              gyGate,
              gz,
              'rgba(92, 250, 178, 0.58)',
              27,
              1,
              true
            );
            pushPoly(
              [
                { x: 1.2, y: gyGate + 1.1, z: gz + 9 },
                { x: hw, y: gyGate, z: gz },
                { x: hw, y: gyGate - 0.7, z: gz - 2.5 },
                { x: 1.2, y: gyGate + 0.3, z: gz + 5.5 },
              ],
              hw * 0.5,
              gyGate,
              gz,
              'rgba(92, 250, 178, 0.58)',
              27,
              1,
              true
            );
          }
        }
      }
    }

    // 9. Aircraft Projected Ground Shadow + Detailed Low-Poly Aircraft
    if (camera.mode === 'chase') {
      const groundY = getGroundElevation(plane.x, plane.z) + 0.14;
      const shadowAlpha = clamp(0.46 - plane.aglMeters * 0.0032, 0.08, 0.46);
      const shadowScale = clamp(1 - plane.aglMeters * 0.004, 0.45, 1.0);
      const shPts = [];
      const fwdH = { x: plane.fwd.x, z: plane.fwd.z };
      const fLen = Math.hypot(fwdH.x, fwdH.z) || 1;
      const fx = fwdH.x / fLen, fz = fwdH.z / fLen;
      const rx = fz, rz = -fx;
      // Cruciform aircraft shadow silhouette on terrain/runway
      const sil = [
        [0, 4.0], [0.6, 1.0], [5.1, 0.5], [5.1, -0.5], [0.6, -0.7],
        [0.4, -3.1], [1.6, -3.5], [1.6, -3.9], [-1.6, -3.9], [-1.6, -3.5],
        [-0.4, -3.1], [-0.6, -0.7], [-5.1, -0.5], [-5.1, 0.5], [-0.6, 1.0],
      ];
      for (const [lx, lz] of sil) {
        shPts.push({
          x: plane.x + (rx * lx + fx * lz) * shadowScale,
          y: groundY,
          z: plane.z + (rz * lx + fz * lz) * shadowScale,
        });
      }
      pushPoly(
        shPts,
        plane.x,
        groundY,
        plane.z,
        `rgba(16, 20, 32, ${shadowAlpha.toFixed(2)})`,
        33,
        shadowAlpha,
        true
      );

      // Aircraft 3D polygons (keep ground-clearance bias so wheels/wings never clip under runway)
      const planeDist = Math.hypot(
        plane.x - camera.x,
        plane.y - camera.y,
        plane.z - camera.z
      );
      const { polys, navLights } = buildAircraftPolys(plane);
      for (let i = 0; i < polys.length; i++) {
        const ap = polys[i];
        const pts = projectPolygon(ap.verts, camera, vpX, vpY, focal, width, height);
        if (!pts) continue;
        const subDist = Math.hypot(
          ap.cx - camera.x,
          ap.cy - camera.y,
          ap.cz - camera.z
        );
        // Preserve exact intra-aircraft polygon depth ordering while biasing above ground slabs
        queue.push({
          pts,
          dist: planeDist - 42 + (subDist - planeDist),
          color: ap.color,
          alpha: ap.alpha,
          noStroke: ap.noStroke,
        });
      }

      for (const nl of navLights) {
        const p = projectPoint(nl.pos, camera, width, height);
        if (!p.behind) {
          const subDist = Math.hypot(
            nl.pos.x - camera.x,
            nl.pos.y - camera.y,
            nl.pos.z - camera.z
          );
          queue.push({
            navLight: { x: p.x, y: p.y, r: nl.r, color: nl.color, halo: nl.halo },
            dist: planeDist - 42.3 + (subDist - planeDist),
          });
        }
      }
    } else {
      // Cockpit view: draw forward nose cowling & spinning prop outside windscreen
      const nosePolys = buildCockpitNosePolys(plane);
      for (const np of nosePolys) {
        const pts = projectPolygon(np.verts, camera, vpX, vpY, focal, width, height);
        if (!pts) continue;
        queue.push({
          pts,
          dist: -100, // always closest outside windscreen
          color: np.color,
          alpha: np.alpha,
          noStroke: np.noStroke,
        });
      }
    }

    // 10. Painter's back-to-front sort & draw
    queue.sort((a, b) => b.dist - a.dist);

    ctx.lineJoin = 'round';
    ctx.lineWidth = 0.85;

    for (let i = 0; i < queue.length; i++) {
      const item = queue[i];
      if (item.circle) {
        const c = item.circle;
        ctx.fillStyle = c.color;
        ctx.beginPath();
        ctx.arc(c.x, c.y, c.r, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }
      if (item.navLight) {
        const nl = item.navLight;
        ctx.fillStyle = nl.halo;
        ctx.beginPath();
        ctx.arc(nl.x, nl.y, nl.r * 2.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = nl.color;
        ctx.beginPath();
        ctx.arc(nl.x, nl.y, nl.r, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }

      const pts = item.pts;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let k = 1; k < pts.length; k++) {
        ctx.lineTo(pts[k].x, pts[k].y);
      }
      ctx.closePath();
      ctx.fillStyle = item.color;
      ctx.fill();
      if (!item.noStroke) {
        ctx.strokeStyle = item.color;
        ctx.stroke();
      }
    }

    // 11. High-speed slipstream wind streaks (> 65 kts)
    if (plane.speedKts > 65) {
      const intensity = clamp((plane.speedKts - 65) / 65, 0, 1);
      ctx.save();
      ctx.strokeStyle = `rgba(255, 250, 238, ${(0.28 * intensity).toFixed(2)})`;
      ctx.lineWidth = 1.4;
      for (let i = 0; i < windMotes.length; i++) {
        const m = windMotes[i];
        const zCycle = 28 - (((time * plane.speedMps * 0.85 + i * 7.3) % 34 + 34) % 34);
        const w0 = {
          x: camera.x + camera.right.x * m.ox + camera.up.x * m.oy + camera.fwd.x * zCycle,
          y: camera.y + camera.right.y * m.ox + camera.up.y * m.oy + camera.fwd.y * zCycle,
          z: camera.z + camera.right.z * m.ox + camera.up.z * m.oy + camera.fwd.z * zCycle,
        };
        const len = 1.4 + intensity * 2.6;
        const w1 = {
          x: w0.x + camera.fwd.x * len,
          y: w0.y + camera.fwd.y * len,
          z: w0.z + camera.fwd.z * len,
        };
        const p0 = projectPoint(w0, camera, width, height);
        const p1 = projectPoint(w1, camera, width, height);
        if (!p0.behind && !p1.behind && Math.hypot(p0.x - vpX, p0.y - vpY) > 75) {
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p1.x, p1.y);
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    // Impact / damage red vignette flash
    if (plane.impactFlash > 0.01) {
      ctx.fillStyle = `rgba(255, 52, 42, ${(plane.impactFlash * 0.36).toFixed(2)})`;
      ctx.fillRect(0, 0, width, height);
    }
  }

  return { renderScene };
}
