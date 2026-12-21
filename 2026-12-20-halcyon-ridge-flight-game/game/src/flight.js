// 6-DOF bush-aircraft aerodynamics, landing gear, fuel, damage & camera controller.
import { RUNWAY, getGroundElevation, isOverWater } from './world.js';

export const GEAR_HEIGHT = 2.05;
const GRAVITY = 9.81;
const MPS_TO_KTS = 1.94384;
const M_TO_FT = 3.28084;
const MPS_TO_FPM = 196.85;

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function dot(a, b) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function cross(a, b) {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function norm(v) {
  const l = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / l, y: v.y / l, z: v.z / l };
}

export function basisFromEuler(headingDeg, pitchDeg, bankDeg) {
  const yaw = (headingDeg * Math.PI) / 180;
  const pitch = (pitchDeg * Math.PI) / 180;
  const bank = (bankDeg * Math.PI) / 180;

  const sy = Math.sin(yaw), cy = Math.cos(yaw);
  const sp = Math.sin(pitch), cp = Math.cos(pitch);
  const sb = Math.sin(bank), cb = Math.cos(bank);

  const f1 = { x: sy, y: 0, z: cy };
  const r1 = { x: cy, y: 0, z: -sy };
  const u1 = { x: 0, y: 1, z: 0 };

  const fwd = norm({
    x: f1.x * cp + u1.x * sp,
    y: f1.y * cp + u1.y * sp,
    z: f1.z * cp + u1.z * sp,
  });
  const u2 = {
    x: u1.x * cp - f1.x * sp,
    y: u1.y * cp - f1.y * sp,
    z: u1.z * cp - f1.z * sp,
  };
  const right = norm({
    x: r1.x * cb - u2.x * sb,
    y: r1.y * cb - u2.y * sb,
    z: r1.z * cb - u2.z * sb,
  });
  const up = norm(cross(fwd, right));
  return { fwd, up, right };
}

export function isOnRunwayStrip(x, z, margin = 2.5) {
  return (
    Math.abs(x - RUNWAY.x) <= RUNWAY.width * 0.5 + margin &&
    z >= RUNWAY.zStart - 12 &&
    z <= RUNWAY.zEnd + 12
  );
}

export function createPlaneState() {
  const basis = basisFromEuler(0, 0, 0);
  return {
    x: 0,
    y: GEAR_HEIGHT,
    z: RUNWAY.zStart + 58,
    vx: 0,
    vy: 0,
    vz: 0,
    fwd: basis.fwd,
    up: basis.up,
    right: basis.right,

    throttle: 0.0,
    rpm: 0.22,
    propAngle: 0,
    flaps: 1, // 0 = 0 deg, 1 = 15 deg T/O, 2 = 30 deg LAND
    gearDown: true,
    braking: false,

    aileron: 0,
    elevator: 0,
    rudder: 0,

    pitchRate: 0,
    rollRate: 0,
    yawRate: 0,

    fuel: 100,
    hull: 100,
    crashed: false,
    crashReason: '',

    onGround: true,
    onRunway: true,
    airTime: 0,
    groundRollTime: 0,

    speedMps: 0,
    speedKts: 0,
    altMeters: GEAR_HEIGHT,
    altFeet: Math.round(GEAR_HEIGHT * M_TO_FT),
    aglMeters: 0,
    vsiFpm: 0,
    headingDeg: 0,
    pitchDeg: 0,
    bankDeg: 0,
    aoaDeg: 0,
    gLoad: 1,
    stalling: false,
    lowFuel: false,

    lastTouchdown: null,
    impactFlash: 0,
  };
}

export function createCameraState() {
  return {
    mode: 'chase', // 'chase' | 'cockpit'
    x: 0,
    y: 7.5,
    z: RUNWAY.zStart + 38,
    fwd: { x: 0, y: -0.1, z: 1 },
    up: { x: 0, y: 1, z: 0 },
    right: { x: 1, y: 0, z: 0 },
    lagFwd: { x: 0, y: 0, z: 1 },
    lagUp: { x: 0, y: 1, z: 0 },
    fovDeg: 55,
  };
}

export function syncPlaneDerived(plane) {
  const speedMps = Math.hypot(plane.vx, plane.vy, plane.vz);
  plane.speedMps = speedMps;
  plane.speedKts = speedMps * MPS_TO_KTS;

  const groundY = getGroundElevation(plane.x, plane.z);
  const gearOffset = plane.gearDown ? GEAR_HEIGHT : 0.85;
  plane.altMeters = plane.y;
  plane.altFeet = Math.max(0, Math.round((plane.y - GEAR_HEIGHT) * M_TO_FT));
  plane.aglMeters = Math.max(0, plane.y - groundY - gearOffset);
  plane.vsiFpm = plane.vy * MPS_TO_FPM;

  // Heading 0..360 (0 = North +Z, 90 = East +X)
  const hRad = Math.atan2(plane.fwd.x, plane.fwd.z);
  plane.headingDeg = ((hRad * 180) / Math.PI + 360) % 360;

  // Pitch (-90..+90)
  plane.pitchDeg = (Math.asin(clamp(plane.fwd.y, -1, 1)) * 180) / Math.PI;

  // Bank (-180..+180, positive = right wing down)
  const horizRight = cross({ x: 0, y: 1, z: 0 }, plane.fwd);
  const hrLen = Math.hypot(horizRight.x, horizRight.y, horizRight.z);
  if (hrLen > 1e-4) {
    const hr = { x: horizRight.x / hrLen, y: horizRight.y / hrLen, z: horizRight.z / hrLen };
    const hu = cross(plane.fwd, hr);
    const sinB = -dot(plane.right, hu);
    const cosB = dot(plane.right, hr);
    plane.bankDeg = (Math.atan2(sinB, cosB) * 180) / Math.PI;
  } else {
    plane.bankDeg = 0;
  }

  plane.onRunway = isOnRunwayStrip(plane.x, plane.z, 3.0);
  plane.lowFuel = plane.fuel < 20;
}

export function snapCameraToPlane(camera, plane) {
  camera.lagFwd = { ...plane.fwd };
  camera.lagUp = { ...plane.up };
  updateCamera(camera, plane, 1.0, true);
}

export function updateCamera(camera, plane, dt, instant = false) {
  if (camera.mode === 'cockpit') {
    const buffet = plane.stalling && !plane.onGround ? Math.sin(plane.propAngle * 1.9) * 0.035 : 0;
    camera.x = plane.x + plane.fwd.x * 0.35 + plane.up.x * (1.08 + buffet);
    camera.y = plane.y + plane.fwd.y * 0.35 + plane.up.y * (1.08 + buffet);
    camera.z = plane.z + plane.fwd.z * 0.35 + plane.up.z * (1.08 + buffet);
    camera.fwd = { ...plane.fwd };
    camera.up = { ...plane.up };
    camera.right = { ...plane.right };
    camera.fovDeg = 58;
    return;
  }

  // Smooth lagged chase camera
  const rate = instant ? 1 : 1 - Math.exp(-dt * 5.6);
  camera.lagFwd = norm({
    x: camera.lagFwd.x + (plane.fwd.x - camera.lagFwd.x) * rate,
    y: camera.lagFwd.y + (plane.fwd.y - camera.lagFwd.y) * rate,
    z: camera.lagFwd.z + (plane.fwd.z - camera.lagFwd.z) * rate,
  });
  const worldUpMix = 0.62;
  const targetUp = norm({
    x: plane.up.x * (1 - worldUpMix),
    y: plane.up.y * (1 - worldUpMix) + worldUpMix,
    z: plane.up.z * (1 - worldUpMix),
  });
  camera.lagUp = norm({
    x: camera.lagUp.x + (targetUp.x - camera.lagUp.x) * rate,
    y: camera.lagUp.y + (targetUp.y - camera.lagUp.y) * rate,
    z: camera.lagUp.z + (targetUp.z - camera.lagUp.z) * rate,
  });

  const distBack = 16.8 + clamp(plane.speedKts / 140, 0, 1) * 2.4;
  const heightUp = 4.5;
  let cx = plane.x - camera.lagFwd.x * distBack + camera.lagUp.x * heightUp;
  let cy = plane.y - camera.lagFwd.y * distBack + camera.lagUp.y * heightUp;
  let cz = plane.z - camera.lagFwd.z * distBack + camera.lagUp.z * heightUp;

  const minGround = getGroundElevation(cx, cz) + 2.2;
  if (cy < minGround) cy = minGround;

  camera.x = cx;
  camera.y = cy;
  camera.z = cz;

  // Look slightly ahead of aircraft CG so plane sits heroically in lower-center frame
  const lookTarget = {
    x: plane.x + plane.fwd.x * 8.5 + plane.up.x * 1.05,
    y: plane.y + plane.fwd.y * 8.5 + plane.up.y * 1.05,
    z: plane.z + plane.fwd.z * 8.5 + plane.up.z * 1.05,
  };
  camera.fwd = norm({
    x: lookTarget.x - cx,
    y: lookTarget.y - cy,
    z: lookTarget.z - cz,
  });
  camera.right = norm(cross(camera.lagUp, camera.fwd));
  camera.up = norm(cross(camera.fwd, camera.right));
  camera.fovDeg = 53;
}

function rotateBasis(plane, dPitch, dRoll, dYaw) {
  let { fwd, up, right } = plane;

  if (Math.abs(dPitch) > 1e-7) {
    const c = Math.cos(dPitch), s = Math.sin(dPitch);
    const nf = { x: fwd.x * c + up.x * s, y: fwd.y * c + up.y * s, z: fwd.z * c + up.z * s };
    const nu = { x: up.x * c - fwd.x * s, y: up.y * c - fwd.y * s, z: up.z * c - fwd.z * s };
    fwd = nf; up = nu;
  }
  if (Math.abs(dRoll) > 1e-7) {
    const c = Math.cos(dRoll), s = Math.sin(dRoll);
    const nr = { x: right.x * c - up.x * s, y: right.y * c - up.y * s, z: right.z * c - up.z * s };
    const nu = { x: up.x * c + right.x * s, y: up.y * c + right.y * s, z: up.z * c + right.z * s };
    right = nr; up = nu;
  }
  if (Math.abs(dYaw) > 1e-7) {
    const c = Math.cos(dYaw), s = Math.sin(dYaw);
    const nf = { x: fwd.x * c + right.x * s, y: fwd.y * c + right.y * s, z: fwd.z * c + right.z * s };
    const nr = { x: right.x * c - fwd.x * s, y: right.y * c - fwd.y * s, z: right.z * c - fwd.z * s };
    fwd = nf; right = nr;
  }

  // Re-orthonormalize every step
  plane.fwd = norm(fwd);
  plane.right = norm(cross(up, plane.fwd));
  plane.up = norm(cross(plane.fwd, plane.right));
}

export function stepFlight(plane, controls, world, dt, events) {
  if (plane.crashed) {
    plane.impactFlash = Math.max(0, plane.impactFlash - dt * 1.5);
    return;
  }

  plane.impactFlash = Math.max(0, plane.impactFlash - dt * 2.2);

  // 1. Throttle & Fuel burn
  plane.throttle = clamp(plane.throttle + controls.throttleDelta * dt, 0, 1);
  plane.braking = Boolean(controls.brake);

  const hasFuel = plane.fuel > 0;
  if (hasFuel) {
    const burnRate = 0.08 + 0.46 * plane.throttle; // % per sec (~3 min full power)
    plane.fuel = Math.max(0, plane.fuel - burnRate * dt);
  }
  const targetRpm = hasFuel ? 0.22 + 0.78 * plane.throttle : Math.min(0.18, plane.speedKts / 120);
  plane.rpm += (targetRpm - plane.rpm) * (1 - Math.exp(-dt * 4.2));
  plane.propAngle = (plane.propAngle + plane.rpm * 48 * dt) % (Math.PI * 200);

  // 2. Smooth control surface deflections
  const surfRate = 1 - Math.exp(-dt * 11);
  plane.elevator += (clamp(controls.pitch, -1, 1) - plane.elevator) * surfRate;
  plane.aileron += (clamp(controls.roll, -1, 1) - plane.aileron) * surfRate;
  plane.rudder += (clamp(controls.yaw, -1, 1) - plane.rudder) * surfRate;

  // 3. Airflow & Aerodynamic Forces
  const vel = { x: plane.vx, y: plane.vy, z: plane.vz };
  const speed = Math.hypot(vel.x, vel.y, vel.z);
  const vFwd = dot(vel, plane.fwd);
  const vUp = dot(vel, plane.up);
  const vSide = dot(vel, plane.right);

  // Control authority scales smoothly with dynamic airflow + propwash
  const airflow = clamp((Math.max(vFwd, 0) + plane.rpm * 11) / 34, 0.15, 1.3);

  // Angle of attack (radians)
  const rawAlpha = speed > 3 ? Math.atan2(-vUp, Math.max(vFwd, 3.5)) : 0;
  const wingIncidence = 0.062; // ~3.55 deg built-in incidence
  const flapAlphaBoost = plane.flaps * 0.042;
  const alphaEff = rawAlpha + wingIncidence + flapAlphaBoost;
  plane.aoaDeg = (rawAlpha * 180) / Math.PI;

  const alphaCrit = 0.275 + plane.flaps * 0.015; // ~16 deg
  const stallSpeedKts = plane.flaps === 2 ? 35 : plane.flaps === 1 ? 40 : 46;

  let cl = 0;
  let stallFactor = 0;
  if (Math.abs(alphaEff) <= alphaCrit) {
    cl = 4.85 * alphaEff;
  } else {
    const sign = Math.sign(alphaEff);
    const over = clamp((Math.abs(alphaEff) - alphaCrit) / 0.24, 0, 1);
    stallFactor = over;
    const peak = 4.85 * alphaCrit;
    cl = sign * peak * (1 - 0.56 * over * over);
  }

  plane.stalling =
    !plane.onGround &&
    plane.aglMeters > 2.5 &&
    (stallFactor > 0.08 || (plane.speedKts < stallSpeedKts && plane.throttle < 0.75));

  // Ground effect lift cushion & drag reduction within 11m wingspan
  const groundY = getGroundElevation(plane.x, plane.z);
  const gearOffset = plane.gearDown ? GEAR_HEIGHT : 0.85;
  const agl = Math.max(0, plane.y - groundY - gearOffset);
  const ge = 1 + 0.19 * Math.pow(clamp(1 - agl / 11.5, 0, 1), 1.6);

  // Dynamic pressure factor (STOL high-lift bush wing)
  const kQ = 0.0132 * Math.max(vFwd, 0) * Math.max(vFwd, 0);
  const liftAccel = kQ * cl * ge;

  // Parasitic + flap + gear + induced + stall drag
  const cd0 =
    0.027 +
    plane.flaps * 0.015 +
    (plane.gearDown ? 0.008 : 0) +
    stallFactor * 0.16;
  const cdInduced = (cl * cl) / (Math.PI * 7.2 * ge);
  const dragAccel = 0.0115 * speed * speed * (cd0 + cdInduced);

  // Sideforce weathervane damping (fuselage resists sideslip)
  const sideAccel = -vSide * clamp(speed * 0.095, 0.4, 4.8);

  // Propeller thrust (punchy STOL static thrust for brisk runway liftoff, tapers at cruise)
  const thrustPower = hasFuel ? Math.pow(plane.throttle, 1.04) : 0;
  const propEff = clamp(1.18 - speed / 118, 0.30, 1.18);
  const maxThrustAccel = 10.6; // m/s^2
  const thrustAccel = maxThrustAccel * thrustPower * propEff;

  // Sum accelerations in world space
  let ax = plane.fwd.x * thrustAccel;
  let ay = plane.fwd.y * thrustAccel - GRAVITY;
  let az = plane.fwd.z * thrustAccel;

  // Lift acts perpendicular to airflow in symmetry plane (primarily along plane.up)
  ax += plane.up.x * liftAccel + plane.right.x * sideAccel;
  ay += plane.up.y * liftAccel + plane.right.y * sideAccel;
  az += plane.up.z * liftAccel + plane.right.z * sideAccel;

  if (speed > 0.05) {
    ax -= (vel.x / speed) * dragAccel;
    ay -= (vel.y / speed) * dragAccel;
    az -= (vel.z / speed) * dragAccel;
  }

  plane.gLoad = clamp(liftAccel / GRAVITY, -1.5, 5.0);

  // 4. Angular Rates (Pitch, Roll, Yaw)
  const targetPitchRate =
    plane.elevator * 1.18 * airflow -
    stallFactor * 0.52 - // natural nose-drop in stall
    rawAlpha * 0.38 * clamp(speed / 35, 0, 1); // pitch weathervane stability

  // Gentle wings-level dihedral stability when stick is neutral & gently banked
  const bankRad = (plane.bankDeg * Math.PI) / 180;
  const dihedralRestore =
    Math.abs(plane.aileron) < 0.05 && Math.abs(plane.bankDeg) < 34
      ? -Math.sin(bankRad) * 0.36
      : 0;
  const targetRollRate = (plane.aileron * 1.85 + dihedralRestore) * airflow;

  // Coordinated bank-to-turn yaw + rudder + nosewheel steering on ground
  const turnCoordYaw =
    !plane.onGround && speed > 10
      ? (GRAVITY * Math.sin(bankRad) * Math.cos((plane.pitchDeg * Math.PI) / 180)) /
        Math.max(speed, 18)
      : 0;
  const noseWheelYaw = plane.onGround ? plane.rudder * clamp(speed / 12, 0.2, 1.15) * 0.95 : 0;
  const targetYawRate =
    turnCoordYaw +
    plane.rudder * 0.78 * airflow +
    noseWheelYaw -
    (vSide / Math.max(speed, 15)) * 0.65;

  const angSmooth = 1 - Math.exp(-dt * 8.5);
  plane.pitchRate += (targetPitchRate - plane.pitchRate) * angSmooth;
  plane.rollRate += (targetRollRate - plane.rollRate) * angSmooth;
  plane.yawRate += (targetYawRate - plane.yawRate) * angSmooth;

  if (plane.onGround) {
    // Keep wings level on landing gear & prevent pitching tail underground
    plane.rollRate -= bankRad * 5.5 * dt;
    if (plane.pitchDeg > 15 && plane.pitchRate > 0) plane.pitchRate *= 0.4;
    if (plane.pitchDeg < -2 && plane.pitchRate < 0) plane.pitchRate = 0;
  }

  rotateBasis(
    plane,
    plane.pitchRate * dt,
    plane.rollRate * dt,
    plane.yawRate * dt
  );

  // 5. Integrate Velocity & Position
  plane.vx += ax * dt;
  plane.vy += ay * dt;
  plane.vz += az * dt;

  plane.x += plane.vx * dt;
  plane.y += plane.vy * dt;
  plane.z += plane.vz * dt;

  // Soft boundary turn-back at edge of 4.1km valley
  const maxBound = 4050;
  if (Math.abs(plane.x) > maxBound) {
    plane.x = Math.sign(plane.x) * maxBound;
    plane.vx *= -0.4;
  }
  if (Math.abs(plane.z) > maxBound) {
    plane.z = Math.sign(plane.z) * maxBound;
    plane.vz *= -0.4;
  }

  // 6. Structure collisions (Hangars & Control Tower)
  if (world && world.structures) {
    for (let i = 0; i < 3 && i < world.structures.length; i++) {
      const st = world.structures[i];
      const dx = plane.x - st.cx;
      const dz = plane.z - st.cz;
      const hitR = i === 2 ? 10 : 21;
      const topY = i === 2 ? 27 : 14.5;
      if (Math.hypot(dx, dz) < hitR && plane.y < topY) {
        plane.hull = 0;
        plane.crashed = true;
        plane.crashReason = i === 2 ? 'Collided with Airfield Control Tower' : 'Struck Airfield Hangar';
        plane.impactFlash = 1;
        if (events) events.push({ type: 'crash', reason: plane.crashReason });
        syncPlaneDerived(plane);
        return;
      }
    }
  }

  // 7. Ground / Water Contact, Landing Grading & Roll Friction
  const newGroundY = getGroundElevation(plane.x, plane.z);
  const contactY = newGroundY + (plane.gearDown ? GEAR_HEIGHT : 0.85);
  const overWater = isOverWater(plane.x, plane.z);
  const wasOnGround = plane.onGround;

  if (plane.y <= contactY) {
    const sinkMps = Math.max(0, -plane.vy);
    const sinkFpm = Math.round(sinkMps * MPS_TO_FPM);
    const onRwy = isOnRunwayStrip(plane.x, plane.z, 3.0);

    syncPlaneDerived(plane);

    if (overWater) {
      plane.y = contactY;
      plane.hull = 0;
      plane.crashed = true;
      plane.crashReason = 'Ditched into Halcyon River';
      plane.impactFlash = 1;
      if (events) events.push({ type: 'crash', reason: plane.crashReason });
      return;
    }

    // Touchdown event after real flight (> 1.4s airborne)
    if (!wasOnGround && plane.airTime > 1.4) {
      if (
        sinkMps > 9.2 ||
        plane.pitchDeg < -22 ||
        Math.abs(plane.bankDeg) > 45
      ) {
        plane.hull = 0;
        plane.crashed = true;
        plane.crashReason = `Severe Impact (${sinkFpm} fpm sink)`;
        plane.impactFlash = 1;
        if (events) events.push({ type: 'crash', reason: plane.crashReason });
        return;
      }

      let damage = 0;
      if (!plane.gearDown) {
        damage += 38;
      }
      if (!onRwy && sinkMps > 2.4) {
        damage += Math.round((sinkMps - 2.0) * 14);
      } else if (sinkMps > 3.5) {
        damage += Math.round((sinkMps - 3.2) * 17);
      }

      if (damage > 0) {
        plane.hull = Math.max(0, plane.hull - damage);
        plane.impactFlash = clamp(damage / 45, 0.3, 1);
        if (plane.hull <= 0) {
          plane.crashed = true;
          plane.crashReason = !plane.gearDown
            ? 'Airframe Destroyed in Gear-Up Belly Impact'
            : 'Hull Structural Failure on Hard Landing';
          if (events) events.push({ type: 'crash', reason: plane.crashReason });
          return;
        }
      }

      // Grade touchdown
      let grade = 'ROUGH';
      let score = 250;
      if (onRwy && plane.gearDown) {
        if (sinkMps <= 1.75 && plane.speedKts <= 78 && Math.abs(plane.bankDeg) <= 9) {
          grade = 'BUTTER';
          score = 1000;
        } else if (sinkMps <= 3.4 && plane.speedKts <= 94 && Math.abs(plane.bankDeg) <= 16) {
          grade = 'GREASER';
          score = 750;
        } else {
          grade = 'HARD';
          score = 400;
        }
      }

      plane.lastTouchdown = {
        onRunway: onRwy,
        gearDown: plane.gearDown,
        sinkFpm,
        speedKts: Math.round(plane.speedKts),
        bankDeg: Math.round(Math.abs(plane.bankDeg)),
        grade,
        score,
      };
      if (events) {
        events.push({
          type: 'touchdown',
          touchdown: plane.lastTouchdown,
          damage,
        });
      }
    }

    plane.y = contactY;
    if (plane.vy < 0) plane.vy = 0;
    plane.onGround = true;
    plane.airTime = 0;
    plane.groundRollTime += dt;

    // Level out bank & clamp negative pitch on ground gear
    if (Math.abs(plane.bankDeg) > 0.3 || plane.pitchDeg < 0) {
      const targetPitch = Math.max(0, plane.pitchDeg);
      const b = basisFromEuler(plane.headingDeg, targetPitch, plane.bankDeg * Math.exp(-dt * 9));
      plane.fwd = b.fwd;
      plane.up = b.up;
      plane.right = b.right;
    }

    // Rolling resistance, wheel brakes (B), off-field grass drag & gear-up scrape
    const brakeDecel =
      (onRwy ? 0.35 : 2.4) +
      (plane.braking ? 9.8 : 0) +
      (!plane.gearDown ? 11.5 : 0);
    const hSpeed = Math.hypot(plane.vx, plane.vz);
    if (hSpeed > 0.01) {
      // Align wheel tracking gradually with aircraft heading
      const fwdH = norm({ x: plane.fwd.x, y: 0, z: plane.fwd.z });
      const newSpeed = Math.max(0, hSpeed - brakeDecel * dt);
      const trackMix = 1 - Math.exp(-dt * 5.5);
      const curDirX = plane.vx / hSpeed;
      const curDirZ = plane.vz / hSpeed;
      const dir = norm({
        x: curDirX + (fwdH.x - curDirX) * trackMix,
        y: 0,
        z: curDirZ + (fwdH.z - curDirZ) * trackMix,
      });
      plane.vx = dir.x * newSpeed;
      plane.vz = dir.z * newSpeed;
    } else {
      plane.vx = 0;
      plane.vz = 0;
    }

    // Rough off-runway high-speed roll wears hull slightly
    if (!onRwy && hSpeed > 26) {
      plane.hull = Math.max(0, plane.hull - dt * 4.5);
      if (plane.hull <= 0) {
        plane.crashed = true;
        plane.crashReason = 'Undercarriage Collapsed on Rough Terrain';
        plane.impactFlash = 1;
        if (events) events.push({ type: 'crash', reason: plane.crashReason });
        return;
      }
    }
  } else {
    plane.onGround = false;
    plane.airTime += dt;
    plane.groundRollTime = 0;
  }

  syncPlaneDerived(plane);
}
