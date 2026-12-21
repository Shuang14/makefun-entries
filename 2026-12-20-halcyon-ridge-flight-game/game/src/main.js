// Entry point, main simulation loop, deterministic ?shot= staging & window.__game state API.

import { RUNWAY, createWorld } from './world.js';
import {
  GEAR_HEIGHT,
  basisFromEuler,
  createCameraState,
  createPlaneState,
  snapCameraToPlane,
  stepFlight,
  syncPlaneDerived,
  updateCamera,
} from './flight.js';
import {
  MISSION_DEFS,
  createMissionState,
  resetPlaneForRunwayStart,
  stepMission,
  triggerCargoDrop,
} from './missions.js';
import { createRenderer } from './render.js';
import { renderHUD } from './hud.js';
import { createInput } from './input.js';
import { createAudio } from './audio.js';

const canvas = document.getElementById('game');
const statusEl = document.getElementById('status');
const ctx = canvas.getContext('2d');

const world = createWorld();
const renderer = createRenderer();
const audio = createAudio();

const state = {
  world,
  plane: createPlaneState(),
  camera: createCameraState(),
  mission: createMissionState(1),
  selectedMissionId: 1,
  screen: 'title', // 'title' | 'play'
  paused: false,
  frozenShot: null,
  time: 4.2,
  hitRegions: null,
  input: null,
};

function announce(msg) {
  if (statusEl) statusEl.textContent = msg;
}

function setupTitleVista() {
  const { plane, camera } = state;
  resetPlaneForRunwayStart(plane, 80);
  // Park aircraft heroically on Runway 36 right-foreground so it gleams clearly beside the left Title panel
  plane.x = 7.2;
  plane.y = GEAR_HEIGHT;
  plane.z = RUNWAY.zStart + 50;
  const b = basisFromEuler(338, 1.8, 0);
  plane.fwd = b.fwd;
  plane.up = b.up;
  plane.right = b.right;
  plane.rpm = 0.35;
  plane.propAngle = 0.68;
  syncPlaneDerived(plane);

  camera.mode = 'chase';
  camera.x = 4.2;
  camera.y = 5.2;
  camera.z = RUNWAY.zStart + 31;
  const cb = basisFromEuler(347, -2.2, 0);
  camera.fwd = cb.fwd;
  camera.up = cb.up;
  camera.right = cb.right;
  camera.fovDeg = 54;
}

function startMission(missionId = state.selectedMissionId) {
  state.selectedMissionId = missionId;
  state.mission = createMissionState(missionId);
  resetPlaneForRunwayStart(state.plane, state.mission.fuelStart);
  state.camera.mode = 'chase';
  snapCameraToPlane(state.camera, state.plane);
  state.screen = 'play';
  state.paused = false;
  state.frozenShot = null;
  announce(`Started ${state.mission.name}. Runway 36 cleared for takeoff.`);
}

function returnToTitle() {
  state.screen = 'title';
  state.paused = false;
  state.mission = createMissionState(state.selectedMissionId);
  setupTitleVista();
  announce('Halcyon Ridge: Dawn Sortie title screen.');
}

function configureDeterministicShot(shotName) {
  state.frozenShot = shotName;
  state.paused = false;
  state.time = 12.4;

  if (shotName === 'title') {
    state.selectedMissionId = 1;
    state.mission = createMissionState(1);
    state.screen = 'title';
    setupTitleVista();
    return;
  }

  state.screen = 'play';

  if (shotName === 'cover') {
    // Chase view mid-flight: aircraft large in frame, runway + hangars + tower below-left, glowing Ring 1 ahead, full HUD
    state.selectedMissionId = 1;
    state.mission = createMissionState(1);
    state.mission.score = 350;
    state.mission.timer = 16.8;

    const p = state.plane;
    resetPlaneForRunwayStart(p, 68);
    p.x = 68;
    p.y = 48;
    p.z = -155;
    const b = basisFromEuler(353, 6.0, -17);
    p.fwd = b.fwd;
    p.up = b.up;
    p.right = b.right;
    const spd = 53.5; // ~104 kts
    p.vx = p.fwd.x * spd;
    p.vy = p.fwd.y * spd;
    p.vz = p.fwd.z * spd;
    p.throttle = 0.84;
    p.rpm = 0.88;
    p.propAngle = 0.72;
    p.flaps = 0;
    p.gearDown = true;
    p.aileron = -0.35;
    p.elevator = 0.22;
    p.onGround = false;
    p.airTime = 14;
    syncPlaneDerived(p);

    // Position chase camera close & slightly left-behind so aircraft gleams right-of-center & runway + tower sweep clearly below-left
    const cam = state.camera;
    cam.mode = 'chase';
    cam.x = p.x + 1.4;
    cam.y = p.y + 3.4;
    cam.z = p.z - 12.6;
    const tx = p.x - 4.2;
    const ty = p.y + 0.25;
    const tz = p.z + 18.0;
    const dx = tx - cam.x, dy = ty - cam.y, dz = tz - cam.z;
    const dl = Math.hypot(dx, dy, dz);
    cam.fwd = { x: dx / dl, y: dy / dl, z: dz / dl };
    // Horizon level camera right/up
    const rx = cam.fwd.z, rz = -cam.fwd.x;
    const rl = Math.hypot(rx, rz);
    cam.right = { x: rx / rl, y: 0, z: rz / rl };
    cam.up = {
      x: cam.fwd.y * cam.right.z - cam.fwd.z * cam.right.y,
      y: cam.fwd.z * cam.right.x - cam.fwd.x * cam.right.z,
      z: cam.fwd.x * cam.right.y - cam.fwd.y * cam.right.x,
    };
    cam.fovDeg = 52;
    return;
  }

  if (shotName === 'cockpit') {
    // Cockpit view: lit round analog instruments, glowing ring & valley terrain + river through windscreen
    state.selectedMissionId = 1;
    state.mission = createMissionState(1);
    state.mission.rings[0].passed = true;
    state.mission.ringIndex = 1;
    state.mission.score = 435;
    state.mission.timer = 29.6;

    const p = state.plane;
    resetPlaneForRunwayStart(p, 63);
    p.x = 36;
    p.y = 78;
    p.z = 815;
    const b = basisFromEuler(20, 2.2, 9.5);
    p.fwd = b.fwd;
    p.up = b.up;
    p.right = b.right;
    const spd = 57.6; // ~112 kts
    p.vx = p.fwd.x * spd;
    p.vy = p.fwd.y * spd;
    p.vz = p.fwd.z * spd;
    p.throttle = 0.82;
    p.rpm = 0.86;
    p.propAngle = 0.9;
    p.flaps = 0;
    p.gearDown = false;
    p.onGround = false;
    p.airTime = 24;
    syncPlaneDerived(p);

    state.camera.mode = 'cockpit';
    updateCamera(state.camera, p, 1.0, true);
    return;
  }

  if (shotName === 'landing') {
    // Low final approach to Runway 36: gear down, 30 deg flaps, PAPI & threshold ahead, HUD + objective
    state.selectedMissionId = 3;
    state.mission = createMissionState(3);
    for (const r of state.mission.rings) r.passed = true;
    state.mission.ringIndex = 3;
    state.mission.phase = 'land';
    state.mission.score = 1140;
    state.mission.timer = 64.2;

    const p = state.plane;
    resetPlaneForRunwayStart(p, 69);
    p.x = -2.2;
    p.y = 21.5;
    p.z = RUNWAY.zStart - 135; // 135m south of Runway 36 threshold on glide slope
    const b = basisFromEuler(0.8, -1.8, 1.2);
    p.fwd = b.fwd;
    p.up = b.up;
    p.right = b.right;
    const spd = 34.5; // ~67 kts final approach speed
    p.vx = p.fwd.x * spd;
    p.vy = -1.35; // gentle ~265 fpm descent
    p.vz = p.fwd.z * spd;
    p.throttle = 0.36;
    p.rpm = 0.50;
    p.propAngle = 0.48;
    p.flaps = 2; // 30 deg landing flaps
    p.gearDown = true;
    p.onGround = false;
    p.airTime = 58;
    syncPlaneDerived(p);

    const cam = state.camera;
    cam.mode = 'chase';
    cam.x = p.x - 0.6;
    cam.y = p.y + 3.5;
    cam.z = p.z - 13.4;
    const tx = 0;
    const ty = p.y - 1.4;
    const tz = p.z + 24;
    const dx = tx - cam.x, dy = ty - cam.y, dz = tz - cam.z;
    const dl = Math.hypot(dx, dy, dz);
    cam.fwd = { x: dx / dl, y: dy / dl, z: dz / dl };
    const rx = cam.fwd.z, rz = -cam.fwd.x;
    const rl = Math.hypot(rx, rz);
    cam.right = { x: rx / rl, y: 0, z: rz / rl };
    cam.up = {
      x: cam.fwd.y * cam.right.z - cam.fwd.z * cam.right.y,
      y: cam.fwd.z * cam.right.x - cam.fwd.x * cam.right.z,
      z: cam.fwd.x * cam.right.y - cam.fwd.y * cam.right.x,
    };
    cam.fovDeg = 52;
  }
}

const input = createInput(canvas, {
  onAnyInteraction() {
    audio.ensureStarted();
  },
  onKeyPress(code) {
    if (state.screen === 'title') {
      if (code === 'Digit1') state.selectedMissionId = 1;
      else if (code === 'Digit2') state.selectedMissionId = 2;
      else if (code === 'Digit3') state.selectedMissionId = 3;
      else if (code === 'Enter' || code === 'NumpadEnter') {
        startMission(state.selectedMissionId);
      }
      return;
    }

    // Outcome debrief screen shortcuts
    if (state.mission && state.mission.outcome) {
      if (code === 'KeyR' || code === 'Enter' || code === 'NumpadEnter') {
        startMission(state.selectedMissionId);
      } else if (code === 'Digit1') {
        startMission(1);
      } else if (code === 'Digit2') {
        startMission(2);
      } else if (code === 'Digit3') {
        startMission(3);
      } else if (code === 'KeyM' || code === 'Escape') {
        returnToTitle();
      }
      return;
    }

    // Active flight shortcuts
    if (code === 'KeyC') {
      state.camera.mode = state.camera.mode === 'chase' ? 'cockpit' : 'chase';
      updateCamera(state.camera, state.plane, 0.016, true);
    } else if (code === 'KeyF') {
      state.plane.flaps = (state.plane.flaps + 1) % 3;
    } else if (code === 'KeyG') {
      if (!state.plane.onGround) {
        state.plane.gearDown = !state.plane.gearDown;
      }
    } else if (code === 'Space') {
      if (!state.paused) {
        triggerCargoDrop(state.mission, state.plane, audio);
      }
    } else if (code === 'KeyP' || code === 'Escape') {
      state.paused = !state.paused;
    } else if (code === 'KeyR') {
      startMission(state.selectedMissionId);
    } else if (code === 'KeyM' && state.paused) {
      returnToTitle();
    }
  },
  onPointerDown(x, y) {
    if (state.screen === 'title') {
      if (state.hitRegions) {
        for (const hr of state.hitRegions) {
          if (x >= hr.x && x <= hr.x + hr.w && y >= hr.y && y <= hr.y + hr.h) {
            if (hr.type === 'mission') {
              if (state.selectedMissionId === hr.id) {
                startMission(hr.id);
              } else {
                state.selectedMissionId = hr.id;
              }
              return true;
            }
            if (hr.type === 'start') {
              startMission(state.selectedMissionId);
              return true;
            }
          }
        }
      }
      startMission(state.selectedMissionId);
      return true;
    }

    if (state.mission && state.mission.outcome) {
      startMission(state.selectedMissionId);
      return true;
    }
    return false;
  },
});

state.input = input;

function resizeCanvas() {
  const w = Math.max(640, window.innerWidth || 1280);
  const h = Math.max(360, window.innerHeight || 720);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
}

window.addEventListener('resize', resizeCanvas);
resizeCanvas();

// Check URL query for deterministic screenshot mode (?shot=cover|cockpit|title|landing)
const params = new URLSearchParams(window.location.search);
const shotParam = params.get('shot');
if (shotParam && ['cover', 'cockpit', 'title', 'landing'].includes(shotParam)) {
  configureDeterministicShot(shotParam);
} else {
  setupTitleVista();
}

// Expose state & helpers on window.__game for automated verification
window.__game = {
  state,
  startMission,
  returnToTitle,
  configureDeterministicShot,
  step(seconds = 1 / 60) {
    const steps = Math.max(1, Math.round(seconds / (1 / 60)));
    const dt = 1 / 60;
    const controls = input.sampleFlightControls();
    for (let i = 0; i < steps; i++) {
      if (state.screen !== 'play' || state.paused || state.mission.outcome) break;
      state.time += dt;
      const events = [];
      stepFlight(state.plane, controls, world, dt, events);
      stepMission(state.mission, state.plane, events, dt, audio);
      updateCamera(state.camera, state.plane, dt, false);
    }
    renderer.renderScene(ctx, canvas.width, canvas.height, state);
    state.hitRegions = renderHUD(ctx, canvas.width, canvas.height, state);
  },
  getSnapshot() {
    return {
      screen: state.screen,
      paused: state.paused,
      shot: state.frozenShot,
      cameraMode: state.camera.mode,
      missionId: state.mission.id,
      missionName: state.mission.name,
      ringIndex: state.mission.ringIndex,
      score: state.mission.score,
      timer: state.mission.timer,
      x: state.plane.x,
      y: state.plane.y,
      z: state.plane.z,
      speedKts: state.plane.speedKts,
      altFeet: state.plane.altFeet,
      headingDeg: state.plane.headingDeg,
      pitchDeg: state.plane.pitchDeg,
      bankDeg: state.plane.bankDeg,
      throttle: state.plane.throttle,
      fuel: state.plane.fuel,
      hull: state.plane.hull,
      flaps: state.plane.flaps,
      gearDown: state.plane.gearDown,
      onGround: state.plane.onGround,
      crashed: state.plane.crashed,
      outcome: state.mission.outcome,
    };
  },
};

let lastTs = performance.now();
const FIXED_DT = 1 / 60;
let accumulator = 0;

function frame(ts) {
  resizeCanvas();
  const rawDt = Math.min(0.08, Math.max(0, (ts - lastTs) / 1000));
  lastTs = ts;

  if (!state.frozenShot) {
    if (state.screen === 'title') {
      state.time += rawDt;
      state.plane.propAngle = (state.plane.propAngle + rawDt * 11) % (Math.PI * 200);
      audio.update(state.plane, false, rawDt);
    } else if (!state.paused && !state.mission.outcome) {
      accumulator += rawDt;
      const controls = input.sampleFlightControls();
      while (accumulator >= FIXED_DT) {
        state.time += FIXED_DT;
        const events = [];
        stepFlight(state.plane, controls, world, FIXED_DT, events);
        stepMission(state.mission, state.plane, events, FIXED_DT, audio);
        updateCamera(state.camera, state.plane, FIXED_DT, false);
        accumulator -= FIXED_DT;
        if (state.mission.outcome) break;
      }
      audio.update(state.plane, true, rawDt);
    } else {
      audio.update(state.plane, false, rawDt);
    }
  }

  renderer.renderScene(ctx, canvas.width, canvas.height, state);
  state.hitRegions = renderHUD(ctx, canvas.width, canvas.height, state);

  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
