// Mission definitions, ring courses, cargo air-drop physics & scoring.
import { CARGO_ZONES, RUNWAY, getGroundElevation } from './world.js';
import { GEAR_HEIGHT, basisFromEuler, syncPlaneDerived } from './flight.js';

export const MISSION_DEFS = [
  {
    id: 1,
    key: '1',
    name: 'Ring Run',
    subtitle: '8-Ring Valley Circuit',
    fuelStart: 72,
    description:
      'Take off from Runway 36 and thread all 8 glowing sky rings around Halcyon Valley before your fuel runs dry.',
  },
  {
    id: 2,
    key: '2',
    name: 'Dawn Delivery',
    subtitle: 'Low-Pass Pickup & Air-Drop',
    fuelStart: 85,
    description:
      'Skim low (< 125 ft AGL) over West Meadow Depot to hook supplies, then press SPACE to air-drop onto Halcyon Town Pad.',
  },
  {
    id: 3,
    key: '3',
    name: 'Precision Landing',
    subtitle: 'Traffic Pattern & Graded Final',
    fuelStart: 80,
    description:
      'Take off, fly the 3-ring left traffic pattern, and grease a gentle gear-down landing onto Runway 36 (< 85 kts, < 650 fpm).',
  },
];

function makeRing(x, y, z, yawDeg, radius = 35) {
  const rad = (yawDeg * Math.PI) / 180;
  return {
    x,
    y,
    z,
    yawRad: rad,
    nx: Math.sin(rad),
    nz: Math.cos(rad),
    radius,
    passed: false,
  };
}

function buildMissionRings(missionId) {
  if (missionId === 1) {
    return [
      makeRing(0, 54, 540, 6),
      makeRing(145, 86, 1080, 42),
      makeRing(340, 102, 820, 165),
      makeRing(215, 72, 390, 205),
      makeRing(-35, 84, 65, 258),
      makeRing(-355, 112, 245, 315),
      makeRing(-310, 92, -235, 155),
      makeRing(-15, 58, -120, 38),
    ];
  }
  if (missionId === 2) {
    const py = getGroundElevation(CARGO_ZONES.pickup.x, CARGO_ZONES.pickup.z);
    return [
      // Low-pass pickup gate over West Meadow Depot
      makeRing(CARGO_ZONES.pickup.x, py + 22, CARGO_ZONES.pickup.z, 295, 38),
    ];
  }
  // Mission 3: 3-ring airfield pattern leading onto Runway 36 final
  return [
    makeRing(25, 68, 760, 345, 36),
    makeRing(-330, 106, 110, 180, 36),
    makeRing(-40, 66, -840, 15, 36),
  ];
}

export function resetPlaneForRunwayStart(plane, fuelStart = 80) {
  const basis = basisFromEuler(0, 0, 0);
  plane.x = 0;
  plane.y = GEAR_HEIGHT;
  plane.z = RUNWAY.zStart + 58;
  plane.vx = 0;
  plane.vy = 0;
  plane.vz = 0;
  plane.fwd = basis.fwd;
  plane.up = basis.up;
  plane.right = basis.right;

  plane.throttle = 0.0;
  plane.rpm = 0.24;
  plane.flaps = 1; // 15 deg takeoff flaps set
  plane.gearDown = true;
  plane.braking = false;
  plane.aileron = 0;
  plane.elevator = 0;
  plane.rudder = 0;
  plane.pitchRate = 0;
  plane.rollRate = 0;
  plane.yawRate = 0;

  plane.fuel = fuelStart;
  plane.hull = 100;
  plane.crashed = false;
  plane.crashReason = '';
  plane.onGround = true;
  plane.onRunway = true;
  plane.airTime = 0;
  plane.groundRollTime = 0;
  plane.stalling = false;
  plane.lowFuel = false;
  plane.lastTouchdown = null;
  plane.impactFlash = 0;

  syncPlaneDerived(plane);
}

export function createMissionState(missionId = 1) {
  const def = MISSION_DEFS.find((m) => m.id === missionId) || MISSION_DEFS[0];
  const rings = buildMissionRings(def.id);
  return {
    id: def.id,
    name: def.name,
    subtitle: def.subtitle,
    description: def.description,
    fuelStart: def.fuelStart,
    rings,
    ringIndex: 0,
    timer: 0,
    score: 0,
    phase: def.id === 2 ? 'pickup' : 'rings', // 'rings' | 'pickup' | 'deliver' | 'land'
    hasCargo: false,
    cargoDrops: 0,
    droppedCrate: null,
    lastDropDist: null,
    bannerText: '',
    bannerTimer: 0,
    outcome: null, // null | { won: boolean, title, subtitle, breakdown: [{label, value}], total }
    prevPlanePos: null,
  };
}

export function getActiveTarget(mission) {
  if (mission.id === 1) {
    const r = mission.rings[mission.ringIndex];
    if (!r) return null;
    return {
      x: r.x,
      y: r.y,
      z: r.z,
      label: `RING ${mission.ringIndex + 1}/${mission.rings.length}`,
      kind: 'ring',
    };
  }
  if (mission.id === 2) {
    if (!mission.hasCargo) {
      const py = getGroundElevation(CARGO_ZONES.pickup.x, CARGO_ZONES.pickup.z);
      return {
        x: CARGO_ZONES.pickup.x,
        y: py + 20,
        z: CARGO_ZONES.pickup.z,
        label: 'PICKUP FIELD',
        kind: 'pickup',
      };
    }
    const dy = getGroundElevation(CARGO_ZONES.drop.x, CARGO_ZONES.drop.z);
    return {
      x: CARGO_ZONES.drop.x,
      y: dy + 16,
      z: CARGO_ZONES.drop.z,
      label: 'DROP ZONE (SPACE)',
      kind: 'drop',
    };
  }
  // Mission 3
  if (mission.phase === 'rings') {
    const r = mission.rings[mission.ringIndex];
    if (r) {
      return {
        x: r.x,
        y: r.y,
        z: r.z,
        label: `PATTERN ${mission.ringIndex + 1}/${mission.rings.length}`,
        kind: 'ring',
      };
    }
  }
  return {
    x: RUNWAY.x,
    y: 5,
    z: RUNWAY.zStart + 165,
    label: 'RWY 36 TOUCHDOWN',
    kind: 'runway',
  };
}

export function getObjectiveText(mission, plane) {
  if (mission.id === 1) {
    if (plane.onGround && mission.ringIndex === 0 && plane.speedKts < 42) {
      return 'Throttle up (W) and pull back (Down Arrow) to take off toward Ring 1/8';
    }
    return `Fly through Ring ${Math.min(mission.ringIndex + 1, mission.rings.length)} of ${mission.rings.length} before fuel runs out`;
  }
  if (mission.id === 2) {
    if (!mission.hasCargo) {
      if (plane.onGround && plane.speedKts < 42) {
        return 'Take off (W + Down Arrow) and fly NW to West Meadow Depot for low-pass pickup';
      }
      return 'Make a low pass (< 125 ft AGL) through West Meadow Depot to hook supply cargo';
    }
    if (mission.droppedCrate && mission.droppedCrate.active) {
      return 'Cargo parachute descending — watch drop zone impact!';
    }
    return 'Fly over Halcyon Town Pad and press SPACE to air-drop the supply crate';
  }
  // Mission 3
  if (mission.phase === 'rings') {
    if (plane.onGround && mission.ringIndex === 0 && plane.speedKts < 42) {
      return 'Take off from Runway 36 and enter the 3-ring valley traffic pattern';
    }
    return `Circle through pattern Ring ${mission.ringIndex + 1} of ${mission.rings.length}`;
  }
  if (!plane.onGround) {
    const gearHint = !plane.gearDown ? ' [LOWER GEAR: G]' : '';
    const flapHint = plane.flaps < 2 ? ' [FLAPS: F]' : '';
    return `Align with Runway 36 & touch down gently (< 85 kts, < 650 fpm)${gearHint}${flapHint}`;
  }
  return `Hold B to brake smoothly on Runway 36 below 18 kts (${Math.round(plane.speedKts)} kts)`;
}

function showBanner(mission, text, duration = 3.0) {
  mission.bannerText = text;
  mission.bannerTimer = duration;
}

export function triggerCargoDrop(mission, plane, audio) {
  if (mission.id !== 2 || !mission.hasCargo) return false;
  if (plane.onGround) {
    showBanner(mission, 'CLIMB AIRBORNE BEFORE DROPPING CARGO', 2.2);
    return false;
  }
  mission.hasCargo = false;
  mission.cargoDrops += 1;
  mission.droppedCrate = {
    x: plane.x - plane.up.x * 1.6,
    y: plane.y - 1.8,
    z: plane.z - plane.up.z * 1.6,
    vx: plane.vx * 0.68,
    vy: Math.min(plane.vy, -2.5),
    vz: plane.vz * 0.68,
    active: true,
  };
  showBanner(mission, 'CARGO AWAY! CHUTE DEPLOYED', 2.5);
  if (audio) audio.playChime(520);
  return true;
}

function buildFinalBreakdown(mission, plane, baseItems) {
  const fuelBonus = Math.round(plane.fuel * 6);
  const hullBonus = Math.round(plane.hull * 5);
  const timeBonus = Math.max(0, Math.round((210 - mission.timer) * 4));
  const items = [
    ...baseItems,
    { label: `Fuel Reserve (${Math.round(plane.fuel)}%)`, value: fuelBonus },
    { label: `Airframe Integrity (${Math.round(plane.hull)}%)`, value: hullBonus },
    { label: `Speed Bonus (${mission.timer.toFixed(1)}s)`, value: timeBonus },
  ];
  const total = items.reduce((acc, it) => acc + it.value, 0);
  mission.score = total;
  return { items, total };
}

export function stepMission(mission, plane, flightEvents, dt, audio) {
  if (mission.outcome) return;

  mission.timer += dt;
  if (mission.bannerTimer > 0) {
    mission.bannerTimer = Math.max(0, mission.bannerTimer - dt);
  }

  // Handle crash loss immediately
  if (plane.crashed) {
    if (audio) audio.playCrash();
    mission.outcome = {
      won: false,
      title: 'SORTIE LOST — AIRCRAFT CRASHED',
      subtitle: plane.crashReason || 'Terrain Impact',
      breakdown: [
        { label: 'Mission Score Earned', value: mission.score },
        { label: 'Flight Time', value: `${mission.timer.toFixed(1)}s` },
      ],
      total: mission.score,
    };
    return;
  }

  // Handle touchdown feedback
  for (const ev of flightEvents) {
    if (ev.type === 'touchdown') {
      const td = ev.touchdown;
      if (audio) audio.playTouchdown(ev.damage > 0);
      if (mission.id === 3 && mission.phase === 'land' && td.onRunway) {
        showBanner(
          mission,
          `${td.grade} TOUCHDOWN! ${td.sinkFpm} FPM @ ${td.speedKts} KTS — BRAKE (B)`,
          3.5
        );
      } else if (ev.damage > 0) {
        showBanner(mission, `HARD CONTACT (-${ev.damage}% HULL)`, 2.5);
      }
    }
  }

  // Fuel exhaustion check (when stuck on ground with 0 fuel & stopped)
  if (plane.fuel <= 0 && plane.onGround && plane.speedKts < 6) {
    mission.outcome = {
      won: false,
      title: 'OUT OF FUEL',
      subtitle: 'Engine flamed out before mission objectives were completed.',
      breakdown: [
        { label: 'Objectives Score', value: mission.score },
        { label: 'Airframe Integrity', value: `${Math.round(plane.hull)}%` },
      ],
      total: mission.score,
    };
    return;
  }

  // Check ring pass detection for Missions 1 & 3
  if (
    (mission.id === 1 || (mission.id === 3 && mission.phase === 'rings')) &&
    mission.ringIndex < mission.rings.length
  ) {
    const ring = mission.rings[mission.ringIndex];
    const dist = Math.hypot(plane.x - ring.x, plane.y - ring.y, plane.z - ring.z);
    if (dist <= ring.radius + 9.5) {
      ring.passed = true;
      const accuracyBonus = Math.max(0, Math.round((1 - dist / (ring.radius + 10)) * 150));
      const pts = 300 + accuracyBonus;
      mission.score += pts;
      mission.ringIndex += 1;
      if (audio) audio.playChime(540 + mission.ringIndex * 48);

      if (mission.id === 1) {
        if (mission.ringIndex >= mission.rings.length) {
          const { items, total } = buildFinalBreakdown(mission, plane, [
            { label: `All 8 Rings Cleared + Center Bonus`, value: mission.score },
          ]);
          mission.outcome = {
            won: true,
            title: 'MISSION COMPLETE — RING RUN',
            subtitle: 'All 8 Halcyon Valley sky beacons cleared!',
            breakdown: items,
            total,
          };
          return;
        }
        showBanner(
          mission,
          `RING ${mission.ringIndex}/${mission.rings.length} CLEARED (+${pts})`,
          2.2
        );
      } else if (mission.id === 3) {
        if (mission.ringIndex >= mission.rings.length) {
          mission.phase = 'land';
          plane.lastTouchdown = null; // require fresh landing after pattern!
          showBanner(mission, 'PATTERN COMPLETE — CLEARED TO LAND RWY 36', 3.5);
        } else {
          showBanner(
            mission,
            `PATTERN GATE ${mission.ringIndex}/${mission.rings.length} (+${pts})`,
            2.2
          );
        }
      }
    }
  }

  // Mission 2: Dawn Delivery pickup & parachute crate physics
  if (mission.id === 2) {
    if (!mission.hasCargo && (!mission.droppedCrate || !mission.droppedCrate.active)) {
      const pZone = CARGO_ZONES.pickup;
      const hDist = Math.hypot(plane.x - pZone.x, plane.z - pZone.z);
      if (hDist <= pZone.radius && plane.aglMeters <= 40 && !plane.crashed) {
        mission.hasCargo = true;
        mission.phase = 'deliver';
        mission.rings[0].passed = true;
        mission.score += 500;
        showBanner(mission, 'SUPPLY CRATE HOOKED! FLY TO HALCYON TOWN PAD', 3.4);
        if (audio) audio.playChime(660);
      }
    }

    if (mission.droppedCrate && mission.droppedCrate.active) {
      const c = mission.droppedCrate;
      // Parachute drag slows horizontal drift & caps descent around 14 m/s
      c.vx *= Math.exp(-dt * 0.85);
      c.vz *= Math.exp(-dt * 0.85);
      c.vy = Math.max(-14.5, c.vy - 9.81 * dt * 0.65);
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.z += c.vz * dt;

      const gy = getGroundElevation(c.x, c.z) + 0.9;
      if (c.y <= gy) {
        c.y = gy;
        c.active = false;
        const dZone = CARGO_ZONES.drop;
        const errDist = Math.hypot(c.x - dZone.x, c.z - dZone.z);
        mission.lastDropDist = errDist;

        if (errDist <= dZone.radius) {
          if (audio) audio.playChime(840);
          const bullseye = errDist <= 20 ? 1200 : errDist <= 40 ? 900 : 650;
          const tag = errDist <= 20 ? 'BULLSEYE' : errDist <= 40 ? 'ON TARGET' : 'DROP ZONE';
          const { items, total } = buildFinalBreakdown(mission, plane, [
            { label: 'Low-Pass Depot Pickup', value: 500 },
            { label: `${tag} Delivery (${errDist.toFixed(1)}m from center)`, value: bullseye },
          ]);
          mission.outcome = {
            won: true,
            title: 'MISSION COMPLETE — DAWN DELIVERY',
            subtitle: `Supplies delivered ${errDist.toFixed(1)}m from Halcyon Town Pad center!`,
            breakdown: items,
            total,
          };
          return;
        } else {
          // Allow re-pickup at depot!
          mission.phase = 'pickup';
          mission.rings[0].passed = false;
          showBanner(
            mission,
            `MISSED PAD BY ${Math.round(errDist)}m — RETURN TO WEST MEADOW DEPOT`,
            3.8
          );
          if (audio) audio.playTouchdown(true);
        }
      }
    }
  }

  // Mission 3: Precision Landing completion check
  if (mission.id === 3 && mission.phase === 'land') {
    const td = plane.lastTouchdown;
    if (plane.onGround && plane.onRunway && td && td.onRunway && plane.speedKts < 18) {
      if (!td.gearDown) {
        mission.outcome = {
          won: false,
          title: 'DISQUALIFIED — GEAR-UP LANDING',
          subtitle: 'Forgot to extend landing gear (G) before Runway 36 touchdown.',
          breakdown: [{ label: 'Pattern Score', value: mission.score }],
          total: mission.score,
        };
        return;
      }
      if (audio) audio.playChime(880);
      const { items, total } = buildFinalBreakdown(mission, plane, [
        { label: '3-Ring Traffic Pattern', value: mission.score },
        {
          label: `${td.grade} Touchdown (${td.sinkFpm} fpm, ${td.speedKts} kts)`,
          value: td.score,
        },
      ]);
      mission.outcome = {
        won: true,
        title: `MISSION COMPLETE — ${td.grade} LANDING`,
        subtitle: `Touched down at ${td.sinkFpm} fpm and ${td.speedKts} kts on Runway 36!`,
        breakdown: items,
        total,
      };
    }
  }

  mission.prevPlanePos = { x: plane.x, y: plane.y, z: plane.z };
}
