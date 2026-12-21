// World generation & static 3D scenery for Halcyon Ridge: Dawn Sortie.
// Coordinates: +X East, +Y Altitude (meters above runway), +Z North.

function mulberry32(seed) {
  let a = seed >>> 0;
  return function rand() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(e0, e1, x) {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

// Dawn sun positioned in the NNE sky (azimuth ~26 deg, elevation ~15.5 deg)
const sunAz = (26 * Math.PI) / 180;
const sunEl = (15.5 * Math.PI) / 180;
export const SUN_DIR = {
  x: Math.sin(sunAz) * Math.cos(sunEl),
  y: Math.sin(sunEl),
  z: Math.cos(sunAz) * Math.cos(sunEl),
};

export const RUNWAY = {
  x: 0,
  y: 0,
  zStart: -520,
  zEnd: 580,
  length: 1100,
  width: 38,
  headingDeg: 0,
};

export const CARGO_ZONES = {
  pickup: { x: -460, z: 540, radius: 68, label: 'WEST MEADOW DEPOT' },
  drop: { x: 155, z: 585, radius: 62, label: 'HALCYON TOWN PAD' },
};

export function getRiverCenter(z) {
  return 295 + 130 * Math.sin(z * 0.00135 + 0.35) + 52 * Math.cos(z * 0.0031 - 0.6);
}

export function getRiverHalfWidth(z) {
  return 34 + 8 * Math.sin(z * 0.0022 + 1.1);
}

// Continuous deterministic heightfield (meters)
export function getTerrainHeight(x, z) {
  // Airfield flatten zone around x=0, z in [-580, 650]
  const dxAir = Math.abs(x);
  const dzAir = z < -560 ? -560 - z : z > 640 ? z - 640 : 0;
  const distAir = Math.hypot(Math.max(0, dxAir - 95), dzAir);
  const airMask = smoothstep(0, 290, distAir);

  // Rolling hills base
  let h =
    34 * Math.sin(x * 0.0017 + 0.5) * Math.cos(z * 0.0015 - 0.3) +
    24 * Math.sin((x + z) * 0.0026 + 1.2) +
    16 * Math.cos((x - z * 0.8) * 0.0041 - 0.7) +
    9 * Math.sin(x * 0.0083) * Math.sin(z * 0.0079) +
    28;

  if (h < 2) h = 2 + h * 0.15;

  // Keep valley center gentle, rise toward hills & alpine peaks
  const radial = Math.hypot(x, z - 80);
  const valleyBowl = smoothstep(450, 1750, radial);
  h = h * (0.32 + 0.85 * valleyBowl);

  // Outer snow-capped mountain ring
  if (radial > 1480) {
    const mFrac = smoothstep(1480, 3450, radial);
    const angle = Math.atan2(x, z - 80);
    const ridge1 = Math.abs(Math.sin(angle * 5.0 + radial * 0.0019));
    const ridge2 = Math.abs(Math.cos(angle * 8.0 - radial * 0.0025 + 0.9));
    const peakNoise =
      0.56 * ridge1 +
      0.36 * ridge2 +
      0.20 * Math.sin(x * 0.0034) * Math.cos(z * 0.0032);
    const northPass = 1 - 0.24 * Math.exp(-Math.pow(angle / 0.20, 2));
    h += Math.pow(mFrac, 1.35) * (340 + 420 * peakNoise) * northPass;
  }

  // Flatten cargo pickup meadow (x=-460, z=540) to a pleasant smooth bench (~16m)
  const dPick = Math.hypot(x - CARGO_ZONES.pickup.x, z - CARGO_ZONES.pickup.z);
  if (dPick < 220) {
    const mPick = smoothstep(75, 220, dPick);
    h = lerp(16, h, mPick);
  }

  // Flatten Halcyon town shelf (x=155, z=585) to ~9m
  const dTown = Math.hypot(x - 150, (z - 585) * 0.65);
  if (dTown < 260) {
    const mTown = smoothstep(110, 260, dTown);
    h = lerp(8.5, h, mTown);
  }

  h *= airMask;

  // Carve Halcyon River channel east of airfield
  const rx = getRiverCenter(z);
  const rw = getRiverHalfWidth(z);
  const dr = Math.abs(x - rx);
  if (dr < rw + 95) {
    const bankT = smoothstep(rw * 0.72, rw + 95, dr);
    h = lerp(-3.4, Math.min(h, 4 + h * 0.45), bankT);
  }

  return h;
}

export function getGroundElevation(x, z) {
  const h = getTerrainHeight(x, z);
  // Water surface sits at -1.2m
  return h < -1.2 ? -1.2 : h;
}

export function isOverWater(x, z) {
  return getTerrainHeight(x, z) < -1.15;
}

function rgbStr(r, g, b) {
  return `rgb(${clamp(Math.round(r), 0, 255)},${clamp(Math.round(g), 0, 255)},${clamp(Math.round(b), 0, 255)})`;
}

export function shadeColor(baseRGB, normal, dist = 0, isSnow = false) {
  const ndotl = clamp(
    normal.x * SUN_DIR.x + normal.y * SUN_DIR.y + normal.z * SUN_DIR.z,
    -0.25,
    1
  );
  const sunTerm = Math.max(0, ndotl);
  const skyTerm = 0.5 + 0.5 * clamp(normal.y, 0, 1);

  let r, g, b;
  if (isSnow) {
    // High-albedo alpine snowpack reflects dawn sky even on shaded faces
    const lr = clamp(0.78 + 0.14 * skyTerm + 0.22 * sunTerm, 0.76, 1.04);
    const lg = clamp(0.79 + 0.13 * skyTerm + 0.18 * sunTerm, 0.77, 1.02);
    const lb = clamp(0.88 + 0.10 * skyTerm + 0.08 * sunTerm, 0.85, 1.02);
    r = baseRGB[0] * lr;
    g = baseRGB[1] * lg;
    b = baseRGB[2] * lb;
  } else {
    // Dawn warm sunlight + cool twilight ambient shadow
    const lightR = 0.46 * skyTerm + 0.86 * sunTerm;
    const lightG = 0.47 * skyTerm + 0.74 * sunTerm;
    const lightB = 0.58 * skyTerm + 0.56 * sunTerm;
    r = baseRGB[0] * lightR;
    g = baseRGB[1] * lightG;
    b = baseRGB[2] * lightB;
  }

  // Subtle distance dawn atmospheric haze (preserves crisp snow-cap contrast)
  if (dist > 1900) {
    const fog = clamp((dist - 1900) / 5600, 0, isSnow ? 0.14 : 0.24);
    r = lerp(r, 228, fog);
    g = lerp(g, 182, fog);
    b = lerp(b, 178, fog);
  }
  return rgbStr(r, g, b);
}

function computeQuadNormal(p0, p1, p2, p3) {
  const ux = p2.x - p0.x;
  const uy = p2.y - p0.y;
  const uz = p2.z - p0.z;
  const vx = p1.x - p3.x;
  const vy = p1.y - p3.y;
  const vz = p1.z - p3.z;
  // Cross product v x u so +Y is upward for CCW/grid layout
  let nx = vy * uz - vz * uy;
  let ny = vz * ux - vx * uz;
  let nz = vx * uy - vy * ux;
  if (ny < 0) {
    nx = -nx;
    ny = -ny;
    nz = -nz;
  }
  const len = Math.hypot(nx, ny, nz) || 1;
  return { x: nx / len, y: ny / len, z: nz / len };
}

function pickTerrainBaseRGB(cx, cz, avgY, slopeY) {
  const rx = getRiverCenter(cz);
  const rw = getRiverHalfWidth(cz);
  const dr = Math.abs(cx - rx);

  // Riverbank sand & pebbles
  if (avgY < 2.2 && dr < rw + 36) {
    return [196, 176, 134];
  }

  // High alpine snow caps crowning the upper peaks above dark alpine granite flanks
  const snowLine = 315 + 28 * Math.sin(cx * 0.0035 + cz * 0.0032);
  if (avgY > snowLine) {
    if (slopeY < 0.44 && avgY < snowLine + 75) return { rgb: [82, 88, 110], snow: false };
    return { rgb: [252, 248, 246], snow: true };
  }
  // Sub-alpine slate-granite mountain flanks & scree transition
  if (avgY > 105) {
    const t = smoothstep(105, snowLine, avgY);
    if (slopeY < 0.76) return { rgb: [78, 84, 106], snow: false };
    return {
      rgb: [
        lerp(76, 104, t),
        lerp(112, 108, t),
        lerp(76, 126, t),
      ],
      snow: false,
    };
  }

  // Airfield mowed turf apron
  if (Math.abs(cx) < 135 && cz > -600 && cz < 660) {
    const stripe = ((Math.floor((cz + 700) / 70) + Math.floor((cx + 210) / 70)) & 1) === 0;
    return stripe ? [92, 148, 78] : [82, 138, 72];
  }

  // Varied patchwork farmland & rolling meadows on gentler valley slopes
  if (avgY < 72 && slopeY > 0.86) {
    const cellX = Math.floor((cx + 4200) / 230);
    const cellZ = Math.floor((cz + 4200) / 260);
    const h = ((cellX * 73856093) ^ (cellZ * 19349663)) >>> 0;
    const kind = h % 7;
    if (kind === 0) return [158, 152, 76];  // golden dawn hayfield
    if (kind === 1) return [76, 136, 74];   // lush clover pasture
    if (kind === 2) return [106, 148, 78];  // spring meadow
    if (kind === 3) return [126, 112, 78];  // warm tilled earth / stubble
    if (kind === 4) return [68, 122, 68];   // deep orchard green
    if (kind === 5) return [118, 156, 84];  // sunlit rye grass
    return [86, 140, 76];
  }

  // Upland hills & forest slopes
  if (slopeY < 0.78) {
    return [104, 106, 102]; // rocky limestone bluff
  }
  const altT = smoothstep(55, 175, avgY);
  return [
    lerp(82, 74, altT),
    lerp(136, 112, altT),
    lerp(72, 76, altT),
  ];
}

function buildBoxFaces(cx, baseY, cz, sx, sy, sz, yaw, wallRGB, roofRGB, pitchRoofH = 0) {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const hx = sx * 0.5;
  const hz = sz * 0.5;
  const toW = (lx, ly, lz) => ({
    x: cx + lx * c + lz * s,
    y: baseY + ly,
    z: cz - lx * s + lz * c,
  });

  const b0 = toW(-hx, 0, -hz);
  const b1 = toW(hx, 0, -hz);
  const b2 = toW(hx, 0, hz);
  const b3 = toW(-hx, 0, hz);
  const t0 = toW(-hx, sy, -hz);
  const t1 = toW(hx, sy, -hz);
  const t2 = toW(hx, sy, hz);
  const t3 = toW(-hx, sy, hz);

  const faces = [];
  const pushFace = (verts, rgb) => {
    const n = computeQuadNormal(
      verts[0],
      verts[1],
      verts[2],
      verts.length > 3 ? verts[3] : verts[2]
    );
    // Outward normal for vertical walls
    let mx = 0, my = 0, mz = 0;
    for (const v of verts) { mx += v.x; my += v.y; mz += v.z; }
    mx /= verts.length; my /= verts.length; mz /= verts.length;
    const outX = mx - cx;
    const outY = my - (baseY + sy * 0.45);
    const outZ = mz - cz;
    const ux = verts[1].x - verts[0].x, uy = verts[1].y - verts[0].y, uz = verts[1].z - verts[0].z;
    const vx = verts[2].x - verts[0].x, vy = verts[2].y - verts[0].y, vz = verts[2].z - verts[0].z;
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    if (nx * outX + ny * outY + nz * outZ < 0) {
      nx = -nx; ny = -ny; nz = -nz;
    }
    const len = Math.hypot(nx, ny, nz) || 1;
    const norm = { x: nx / len, y: ny / len, z: nz / len };
    void n;
    faces.push({
      verts,
      color: shadeColor(rgb, norm, 0),
      cx: mx,
      cy: my,
      cz: mz,
    });
  };

  pushFace([b0, b1, t1, t0], wallRGB);
  pushFace([b1, b2, t2, t1], wallRGB);
  pushFace([b2, b3, t3, t2], wallRGB);
  pushFace([b3, b0, t0, t3], wallRGB);

  if (pitchRoofH > 0) {
    const rFront = toW(0, sy + pitchRoofH, -hz);
    const rBack = toW(0, sy + pitchRoofH, hz);
    pushFace([t0, t3, rBack, rFront], roofRGB);
    pushFace([t1, rFront, rBack, t2], roofRGB);
    pushFace([t0, rFront, t1], wallRGB);
    pushFace([t2, rBack, t3], wallRGB);
  } else {
    pushFace([t0, t1, t2, t3], roofRGB);
  }
  return faces;
}

export function createWorld() {
  const rand = mulberry32(20261219);

  // 1. Precompute seamlessly stitched terrain mesh:
  // Inner valley grid [-1470, 1470] at 70m spacing (42x42 = 1764 quads)
  // Outer mountain grid [-4410, 4410] at 210m spacing (skipping inner [-1470, 1470])
  const INNER_EXT = 1470;
  const INNER_STEP = 70;
  const OUTER_EXT = 4410;
  const OUTER_STEP = 210;

  const terrainQuads = [];
  const waterQuads = [];

  const innerN = Math.round((INNER_EXT * 2) / INNER_STEP);
  const innerPts = [];
  for (let iz = 0; iz <= innerN; iz++) {
    const z = -INNER_EXT + iz * INNER_STEP;
    const row = [];
    for (let ix = 0; ix <= innerN; ix++) {
      const x = -INNER_EXT + ix * INNER_STEP;
      let y = getTerrainHeight(x, z);
      // Stitch boundary linearly to 210m outer grid vertices so zero T-junction gaps exist
      if (ix === 0 || ix === innerN) {
        const z0 = Math.floor((z + OUTER_EXT) / OUTER_STEP) * OUTER_STEP - OUTER_EXT;
        const z1 = z0 + OUTER_STEP;
        const t = (z - z0) / OUTER_STEP;
        y = lerp(getTerrainHeight(x, z0), getTerrainHeight(x, z1), t);
      } else if (iz === 0 || iz === innerN) {
        const x0 = Math.floor((x + OUTER_EXT) / OUTER_STEP) * OUTER_STEP - OUTER_EXT;
        const x1 = x0 + OUTER_STEP;
        const t = (x - x0) / OUTER_STEP;
        y = lerp(getTerrainHeight(x0, z), getTerrainHeight(x1, z), t);
      }
      row.push({ x, y, z });
    }
    innerPts.push(row);
  }

  for (let iz = 0; iz < innerN; iz++) {
    for (let ix = 0; ix < innerN; ix++) {
      const p0 = innerPts[iz][ix];
      const p1 = innerPts[iz][ix + 1];
      const p2 = innerPts[iz + 1][ix + 1];
      const p3 = innerPts[iz + 1][ix];
      const cx = (p0.x + p2.x) * 0.5;
      const cz = (p0.z + p2.z) * 0.5;
      const avgY = (p0.y + p1.y + p2.y + p3.y) * 0.25;
      const normal = computeQuadNormal(p0, p1, p2, p3);
      const picked = pickTerrainBaseRGB(cx, cz, avgY, normal.y);
      const baseRGB = Array.isArray(picked) ? picked : picked.rgb;
      const isSnow = !Array.isArray(picked) && Boolean(picked.snow);
      const dist = Math.hypot(cx, cz) * 0.35;
      terrainQuads.push({
        verts: [p0, p1, p2, p3],
        cx,
        cy: avgY,
        cz,
        radius: 62,
        color: shadeColor(baseRGB, normal, dist, isSnow),
      });

      // Add sparkling river water quad where terrain dips below water level (-1.2m)
      if (p0.y < -0.5 || p1.y < -0.5 || p2.y < -0.5 || p3.y < -0.5) {
        const rx = getRiverCenter(cz);
        const rw = getRiverHalfWidth(cz);
        if (Math.abs(cx - rx) < rw + 42) {
          const wy = -1.15;
          const shimmer = 0.5 + 0.5 * Math.sin(cz * 0.025 + cx * 0.04);
          const waterRGB = [
            lerp(64, 156, shimmer * 0.45),
            lerp(128, 178, shimmer * 0.38),
            lerp(176, 206, shimmer * 0.35),
          ];
          waterQuads.push({
            verts: [
              { x: p0.x, y: wy, z: p0.z },
              { x: p1.x, y: wy, z: p1.z },
              { x: p2.x, y: wy, z: p2.z },
              { x: p3.x, y: wy, z: p3.z },
            ],
            cx,
            cy: wy + 0.2,
            cz,
            radius: 62,
            color: rgbStr(waterRGB[0], waterRGB[1], waterRGB[2]),
          });
        }
      }
    }
  }

  // Outer mountain grid
  const outerN = Math.round((OUTER_EXT * 2) / OUTER_STEP);
  const outerPts = [];
  for (let iz = 0; iz <= outerN; iz++) {
    const z = -OUTER_EXT + iz * OUTER_STEP;
    const row = [];
    for (let ix = 0; ix <= outerN; ix++) {
      const x = -OUTER_EXT + ix * OUTER_STEP;
      row.push({ x, y: getTerrainHeight(x, z), z });
    }
    outerPts.push(row);
  }

  for (let iz = 0; iz < outerN; iz++) {
    for (let ix = 0; ix < outerN; ix++) {
      const p0 = outerPts[iz][ix];
      const p2 = outerPts[iz + 1][ix + 1];
      if (
        p0.x >= -INNER_EXT &&
        p2.x <= INNER_EXT &&
        p0.z >= -INNER_EXT &&
        p2.z <= INNER_EXT
      ) {
        continue;
      }
      const p1 = outerPts[iz][ix + 1];
      const p3 = outerPts[iz + 1][ix];
      const cx = (p0.x + p2.x) * 0.5;
      const cz = (p0.z + p2.z) * 0.5;
      const avgY = (p0.y + p1.y + p2.y + p3.y) * 0.25;
      const normal = computeQuadNormal(p0, p1, p2, p3);
      const picked = pickTerrainBaseRGB(cx, cz, avgY, normal.y);
      const baseRGB = Array.isArray(picked) ? picked : picked.rgb;
      const isSnow = !Array.isArray(picked) && Boolean(picked.snow);
      const radialDist = Math.hypot(cx, cz);
      terrainQuads.push({
        verts: [p0, p1, p2, p3],
        cx,
        cy: avgY,
        cz,
        radius: 190,
        color: shadeColor(baseRGB, normal, radialDist * 0.85, isSnow),
      });
    }
  }

  // 2. Runway, Taxiways, Markings & Lights
  const runwayPolys = [];
  const runwayLights = [];

  const slabCount = 22;
  const slabLen = RUNWAY.length / slabCount;
  const hw = RUNWAY.width * 0.5;
  const shw = hw + 3.2;

  for (let i = 0; i < slabCount; i++) {
    const z0 = RUNWAY.zStart + i * slabLen;
    const z1 = z0 + slabLen;
    const cz = (z0 + z1) * 0.5;
    // Paved shoulder
    runwayPolys.push({
      verts: [
        { x: -shw, y: 0.04, z: z0 },
        { x: shw, y: 0.04, z: z0 },
        { x: shw, y: 0.04, z: z1 },
        { x: -shw, y: 0.04, z: z1 },
      ],
      cx: 0,
      cy: 0.04,
      cz,
      layerOffset: 12,
      color: '#393f4a',
    });
    // Main asphalt strip
    runwayPolys.push({
      verts: [
        { x: -hw, y: 0.07, z: z0 },
        { x: hw, y: 0.07, z: z0 },
        { x: hw, y: 0.07, z: z1 },
        { x: -hw, y: 0.07, z: z1 },
      ],
      cx: 0,
      cy: 0.07,
      cz,
      layerOffset: 18,
      color: i % 2 === 0 ? '#262a33' : '#292e38',
    });
    // White side edge stripes
    for (const sgn of [-1, 1]) {
      const ex0 = sgn * (hw - 1.5);
      const ex1 = sgn * (hw - 0.65);
      runwayPolys.push({
        verts: [
          { x: Math.min(ex0, ex1), y: 0.1, z: z0 },
          { x: Math.max(ex0, ex1), y: 0.1, z: z0 },
          { x: Math.max(ex0, ex1), y: 0.1, z: z1 },
          { x: Math.min(ex0, ex1), y: 0.1, z: z1 },
        ],
        cx: sgn * (hw - 1.1),
        cy: 0.1,
        cz,
        layerOffset: 24,
        color: '#e5e9f0',
      });
      // Edge lights
      runwayLights.push({
        x: sgn * (hw + 1.8),
        y: 0.45,
        z: z0 + 4,
        color: '#fff1c2',
        size: 1.5,
      });
    }
  }

  // West Apron & Taxiways
  const apronSpecs = [
    { x0: -96, x1: -36, z0: -335, z1: -70, c: '#313640' },
    { x0: -36, x1: -hw, z0: -315, z1: -285, c: '#2d323c' },
    { x0: -36, x1: -hw, z0: -118, z1: -88, c: '#2d323c' },
  ];
  for (const ap of apronSpecs) {
    runwayPolys.push({
      verts: [
        { x: ap.x0, y: 0.05, z: ap.z0 },
        { x: ap.x1, y: 0.05, z: ap.z0 },
        { x: ap.x1, y: 0.05, z: ap.z1 },
        { x: ap.x0, y: 0.05, z: ap.z1 },
      ],
      cx: (ap.x0 + ap.x1) * 0.5,
      cy: 0.05,
      cz: (ap.z0 + ap.z1) * 0.5,
      layerOffset: 14,
      color: ap.c,
    });
  }

  // Threshold piano-key bars (south & north ends)
  for (const zBase of [RUNWAY.zStart + 18, RUNWAY.zEnd - 44]) {
    for (let k = -4; k <= 4; k++) {
      if (k === 0) continue;
      const bx = k * 3.4;
      runwayPolys.push({
        verts: [
          { x: bx - 1.05, y: 0.11, z: zBase },
          { x: bx + 1.05, y: 0.11, z: zBase },
          { x: bx + 1.05, y: 0.11, z: zBase + 26 },
          { x: bx - 1.05, y: 0.11, z: zBase + 26 },
        ],
        cx: bx,
        cy: 0.11,
        cz: zBase + 13,
        layerOffset: 26,
        color: '#f2f5fa',
      });
    }
  }

  // Aiming-point touchdown blocks
  for (const zAim of [RUNWAY.zStart + 150, RUNWAY.zEnd - 188]) {
    for (const sgn of [-1, 1]) {
      const bx = sgn * 8.8;
      runwayPolys.push({
        verts: [
          { x: bx - 2.6, y: 0.11, z: zAim },
          { x: bx + 2.6, y: 0.11, z: zAim },
          { x: bx + 2.6, y: 0.11, z: zAim + 38 },
          { x: bx - 2.6, y: 0.11, z: zAim + 38 },
        ],
        cx: bx,
        cy: 0.11,
        cz: zAim + 19,
        layerOffset: 26,
        color: '#eef2f8',
      });
    }
  }

  // Centreline dashes
  for (let z = RUNWAY.zStart + 64; z < RUNWAY.zEnd - 68; z += 44) {
    runwayPolys.push({
      verts: [
        { x: -0.65, y: 0.11, z },
        { x: 0.65, y: 0.11, z },
        { x: 0.65, y: 0.11, z: z + 24 },
        { x: -0.65, y: 0.11, z: z + 24 },
      ],
      cx: 0,
      cy: 0.11,
      cz: z + 12,
      layerOffset: 26,
      color: '#f5f7fc',
    });
  }

  // Threshold green lights, departure red lights & PAPI slope lights
  for (let x = -hw + 2; x <= hw - 2; x += 4.5) {
    runwayLights.push({ x, y: 0.4, z: RUNWAY.zStart + 2, color: '#39ff88', size: 1.7 });
    runwayLights.push({ x, y: 0.4, z: RUNWAY.zEnd - 2, color: '#ff4d5a', size: 1.7 });
  }
  // 4-box PAPI left of touchdown zone
  for (let p = 0; p < 4; p++) {
    runwayLights.push({
      x: -hw - 7 - p * 3.2,
      y: 0.55,
      z: RUNWAY.zStart + 155,
      color: p < 2 ? '#ffffff' : '#ff3b3b',
      size: 2.1,
    });
  }

  // 3. Airfield Buildings: 2 Hangars, Control Tower & Windsock
  const structures = [];

  // Hangar 1 & Hangar 2 along West Apron
  for (const hz of [-275, -185]) {
    const hFaces = buildBoxFaces(-72, 0, hz, 34, 11, 44, 0, [212, 218, 226], [178, 72, 62], 4.6);
    // Open dark hangar bay facing East (+X toward runway) + warm lit floor slab
    hFaces.push({
      verts: [
        { x: -54.8, y: 0.2, z: hz - 15 },
        { x: -54.8, y: 0.2, z: hz + 15 },
        { x: -54.8, y: 8.8, z: hz + 15 },
        { x: -54.8, y: 8.8, z: hz - 15 },
      ],
      color: '#1e222c',
      cx: -54.6,
      cy: 4.5,
      cz: hz,
    });
    hFaces.push({
      verts: [
        { x: -64, y: 0.14, z: hz - 14 },
        { x: -52, y: 0.14, z: hz - 14 },
        { x: -52, y: 0.14, z: hz + 14 },
        { x: -64, y: 0.14, z: hz + 14 },
      ],
      color: '#f2b866',
      cx: -58,
      cy: 0.14,
      cz: hz,
    });
    structures.push({ cx: -72, cy: 7, cz: hz, radius: 34, faces: hFaces });
  }

  // Control Tower at x=-66, z=-105
  {
    const tx = -66;
    const tz = -105;
    const towerFaces = [
      ...buildBoxFaces(tx, 0, tz, 11, 19, 11, 0, [222, 218, 212], [110, 116, 126], 0),
      // Catwalk deck
      ...buildBoxFaces(tx, 19, tz, 15.5, 1.4, 15.5, 0, [82, 88, 98], [98, 104, 114], 0),
      // Blue-tinted glass observation cab
      ...buildBoxFaces(tx, 20.4, tz, 13.4, 5.2, 13.4, 0, [118, 196, 232], [194, 68, 58], 1.8),
    ];
    structures.push({ cx: tx, cy: 14, cz: tz, radius: 28, faces: towerFaces });
    runwayLights.push({ x: tx, y: 28.5, z: tz, color: '#7dffb3', size: 2.8, beacon: true });
  }

  // Windsock data (rendered dynamically with gentle breeze wave in render.js)
  const windsock = { x: 29, y: 0, z: -415, mastHeight: 8.5 };

  // 4. Halcyon Town (houses, village chapel & river bridge)
  const housePalettes = [
    { wall: [238, 226, 206], roof: [184, 82, 62] },
    { wall: [226, 232, 238], roof: [84, 98, 122] },
    { wall: [242, 216, 186], roof: [162, 74, 58] },
    { wall: [216, 226, 212], roof: [138, 92, 64] },
  ];

  for (let i = 0; i < 28; i++) {
    const row = Math.floor(i / 7);
    const col = i % 7;
    const hx = 82 + row * 36 + (rand() - 0.5) * 16;
    const hz = 360 + col * 64 + (rand() - 0.5) * 24;
    const rx = getRiverCenter(hz);
    if (Math.abs(hx - rx) < getRiverHalfWidth(hz) + 24) continue;
    // Keep clear of town cargo drop pad (155, 585, r=62)
    if (Math.hypot(hx - CARGO_ZONES.drop.x, hz - CARGO_ZONES.drop.z) < 64) continue;

    const hy = getTerrainHeight(hx, hz);
    const sx = 11 + rand() * 7;
    const sz = 12 + rand() * 8;
    const sy = 5.5 + rand() * 3.5;
    const yaw = (rand() - 0.5) * 0.55;
    const pal = housePalettes[i % housePalettes.length];
    structures.push({
      cx: hx,
      cy: hy + sy * 0.6,
      cz: hz,
      radius: 18,
      faces: buildBoxFaces(hx, hy - 0.4, hz, sx, sy, sz, yaw, pal.wall, pal.roof, 3.4),
    });
  }

  // Town Chapel with tall steeple
  {
    const cx = 92;
    const cz = 585;
    const cy = getTerrainHeight(cx, cz);
    const chapelFaces = [
      ...buildBoxFaces(cx, cy - 0.4, cz, 14, 8, 24, 0.1, [244, 236, 222], [154, 68, 58], 4.5),
      ...buildBoxFaces(cx, cy + 7.5, cz - 8, 6, 12, 6, 0.1, [240, 232, 218], [92, 106, 128], 6.5),
    ];
    structures.push({ cx, cy: cy + 12, cz, radius: 26, faces: chapelFaces });
  }

  // Stone/Timber Bridge across Halcyon River near z = 585
  {
    const bz = 585;
    const rx = getRiverCenter(bz);
    const span = getRiverHalfWidth(bz) * 2 + 34;
    const bridgeFaces = [
      ...buildBoxFaces(rx, 1.8, bz, span, 1.6, 11, 0, [156, 146, 136], [112, 108, 106], 0),
      ...buildBoxFaces(rx - span * 0.26, -3.5, bz, 4.5, 5.5, 10, 0, [132, 126, 120], [132, 126, 120], 0),
      ...buildBoxFaces(rx + span * 0.26, -3.5, bz, 4.5, 5.5, 10, 0, [132, 126, 120], [132, 126, 120], 0),
    ];
    structures.push({ cx: rx, cy: 2, cz: bz, radius: span * 0.6, faces: bridgeFaces });
  }

  // 5. Scattered 3D Trees (clear of runway, river, town pad & pickup center)
  const trees = [];
  let attempts = 0;
  while (trees.length < 245 && attempts < 1600) {
    attempts++;
    const tx = (rand() - 0.5) * 2700;
    const tz = (rand() - 0.45) * 2800;
    // Clear of runway & approach corridor
    if (Math.abs(tx) < 125 && tz > -880 && tz < 920) continue;
    // Clear of river
    const rx = getRiverCenter(tz);
    if (Math.abs(tx - rx) < getRiverHalfWidth(tz) + 18) continue;
    // Clear of cargo pickup & town drop centers
    if (Math.hypot(tx - CARGO_ZONES.pickup.x, tz - CARGO_ZONES.pickup.z) < 76) continue;
    if (Math.hypot(tx - CARGO_ZONES.drop.x, tz - CARGO_ZONES.drop.z) < 115) continue;

    const ty = getTerrainHeight(tx, tz);
    if (ty < 0.5 || ty > 215) continue;

    const height = 11 + rand() * 11;
    const radius = height * (0.34 + rand() * 0.1);
    const pine = ty > 48 || rand() > 0.38;
    const shade = 0.85 + rand() * 0.3;
    trees.push({
      x: tx,
      y: ty,
      z: tz,
      height,
      radius,
      pine,
      litColor: pine
        ? rgbStr(58 * shade, 118 * shade, 68 * shade)
        : rgbStr(86 * shade, 148 * shade, 72 * shade),
      darkColor: pine
        ? rgbStr(34 * shade, 78 * shade, 54 * shade)
        : rgbStr(52 * shade, 98 * shade, 54 * shade),
    });
  }

  // 6. Layered 3D Dawn Clouds
  const clouds = [];
  for (let i = 0; i < 32; i++) {
    const angle = (i / 32) * Math.PI * 2 + (rand() - 0.5) * 0.22;
    const dist = 650 + rand() * 2500;
    const cx = Math.sin(angle) * dist;
    const cz = Math.cos(angle) * dist + 150;
    const cy = 285 + rand() * 210;
    const scale = 55 + rand() * 75;
    clouds.push({
      x: cx,
      y: cy,
      z: cz,
      rx: scale * (1.2 + rand() * 0.5),
      ry: scale * (0.34 + rand() * 0.14),
      rz: scale * (0.85 + rand() * 0.4),
      drift: 2.2 + rand() * 2.5,
    });
  }

  return {
    terrainQuads,
    waterQuads,
    runwayPolys,
    runwayLights,
    structures,
    windsock,
    trees,
    clouds,
  };
}
