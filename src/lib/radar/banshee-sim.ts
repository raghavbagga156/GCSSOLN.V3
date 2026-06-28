/**
 * @module banshee-sim
 * @description Demo-mode emitter generator for the Banshee MIL Radar.
 *
 * Stands in for a real ESM/RWR feed: it seeds a handful of hostile radar
 * emitters and evolves them each tick — bearings drift, ranges close and
 * open, and emitters escalate through search → acquisition → track → lock
 * and back down, so the scope shows believable threat behavior.
 *
 * Singleton with start/stop, mirroring `mock/engine.ts`'s shape so the
 * DemoProvider can drive it the same way. Writes straight to the store.
 * @license GPL-3.0-only
 */
import { useBansheeRadarStore } from "@/stores/banshee-radar-store";
import {
  type RwrEmitter,
  type EmitterMode,
  type EmitterPlatform,
  type RadarBand,
} from "@/lib/radar/banshee-types";
import { randomId } from "@/lib/utils";

/** Sim-only kinematic state layered on top of the shared emitter model. */
interface SimEmitter extends RwrEmitter {
  /** Bearing drift rate, deg/sec. */
  bearingRate: number;
  /** Range closure rate, km/sec (negative = closing). */
  rangeRate: number;
  /** Outer range bound this emitter orbits back out to, km. */
  outerKm: number;
  /** Ticks remaining in the current mode before re-rolling. */
  modeHold: number;
}

interface SeedSpec {
  label: string;
  platform: EmitterPlatform;
  band: RadarBand;
  lethalRangeKm: number;
  startRangeKm: number;
  startBearing: number;
}

// A small order of battle: long-range SAM, short-range SAM, point-defense
// gun system, a patrolling interceptor, and a ground EW node.
const SEEDS: SeedSpec[] = [
  { label: "SA-10 GRUMBLE", platform: "sam", band: "G/H", lethalRangeKm: 90, startRangeKm: 120, startBearing: 35 },
  { label: "SA-15 GAUNTLET", platform: "sam", band: "I/J", lethalRangeKm: 12, startRangeKm: 22, startBearing: 290 },
  { label: "ZSU-23 GUN DISH", platform: "aaa", band: "I/J", lethalRangeKm: 4, startRangeKm: 9, startBearing: 165 },
  { label: "MIG-29 SLOT BACK", platform: "airborne", band: "I/J", lethalRangeKm: 30, startRangeKm: 55, startBearing: 240 },
  { label: "BAR LOCK EW", platform: "ground", band: "E/F", lethalRangeKm: 0, startRangeKm: 140, startBearing: 80 },
];

/** Deterministic pseudo-noise in 0..1 (avoids Math.random for reproducibility). */
function jitter(seed: number): number {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

/** Decide the next engagement mode for an emitter. */
function nextMode(e: SimEmitter, tick: number): EmitterMode {
  // Pure EW / surveillance radars never get a weapons lock.
  if (e.platform === "ground") return "search";

  const inEnvelope = e.lethalRangeKm > 0 && e.rangeKm <= e.lethalRangeKm;
  const roll = jitter(tick * 3.1 + e.bearingDeg);

  if (!inEnvelope) {
    // Outside lethal range: mostly search, occasional acquisition sweep.
    return roll > 0.7 ? "acquisition" : "search";
  }

  // Inside lethal range: climb the ladder toward a fire-control lock.
  if (roll > 0.55) return "lock";
  if (roll > 0.3) return "track";
  return "acquisition";
}

/** Strip the sim-only fields before handing the emitter to the store. */
function toEmitter(e: SimEmitter): RwrEmitter {
  return {
    id: e.id,
    label: e.label,
    platform: e.platform,
    mode: e.mode,
    band: e.band,
    bearingDeg: e.bearingDeg,
    rangeKm: e.rangeKm,
    signal: e.signal,
    lethalRangeKm: e.lethalRangeKm,
    locked: e.locked,
    firstSeen: e.firstSeen,
    lastSeen: e.lastSeen,
  };
}

class BansheeSim {
  private intervalId: ReturnType<typeof setInterval> | null = null;
  private emitters: SimEmitter[] = [];
  private tick = 0;
  private running = false;

  /** Start the simulation. `ms` is the tick interval (default 500 ms). */
  start(ms = 500): void {
    if (this.running) return;
    this.running = true;

    const now = Date.now();
    this.emitters = SEEDS.map((seed, i) => ({
      id: `emitter-${i}-${randomId()}`,
      label: seed.label,
      platform: seed.platform,
      mode: "search" as EmitterMode,
      band: seed.band,
      bearingDeg: seed.startBearing,
      rangeKm: seed.startRangeKm,
      signal: 0.3,
      lethalRangeKm: seed.lethalRangeKm,
      locked: false,
      firstSeen: now,
      lastSeen: now,
      bearingRate: (jitter(i + 1) - 0.5) * 6,
      rangeRate: -(0.6 + jitter(i + 7) * 1.4),
      outerKm: Math.max(seed.startRangeKm, seed.lethalRangeKm * 1.6) + 20,
      modeHold: 4 + Math.floor(jitter(i + 3) * 8),
    }));

    useBansheeRadarStore.getState().setActive(true);
    this.intervalId = setInterval(() => this.step(ms), ms);
    this.step(ms);
  }

  stop(): void {
    if (this.intervalId) clearInterval(this.intervalId);
    this.intervalId = null;
    this.running = false;
    this.emitters = [];
    useBansheeRadarStore.getState().setActive(false);
  }

  isRunning(): boolean {
    return this.running;
  }

  private step(ms: number): void {
    const dt = ms / 1000;
    const now = Date.now();
    this.tick++;
    const store = useBansheeRadarStore.getState();

    for (const e of this.emitters) {
      // Evolve kinematics.
      e.bearingDeg = (e.bearingDeg + e.bearingRate * dt + 360) % 360;
      e.rangeKm = e.rangeKm + e.rangeRate * dt;

      // Orbit in toward, then back out from, a lower bound — never collide.
      const innerKm = e.lethalRangeKm * 0.4 + 2;
      if (e.rangeKm <= innerKm || e.rangeKm >= e.outerKm) {
        e.rangeKm = Math.min(Math.max(e.rangeKm, innerKm), e.outerKm);
        e.rangeRate = -e.rangeRate;
      }

      // Signal strength is mostly a function of closeness.
      const ref = Math.max(e.lethalRangeKm, 8);
      e.signal = Math.min(1, Math.max(0.12, 1.1 - e.rangeKm / (ref * 2.2)));

      // Re-roll engagement mode periodically.
      e.modeHold -= 1;
      if (e.modeHold <= 0) {
        e.modeHold = 5 + Math.floor(jitter(this.tick + e.bearingDeg) * 10);
        e.mode = nextMode(e, this.tick);
        e.locked = e.mode === "track" || e.mode === "lock";
      }

      e.lastSeen = now;
      store.upsertEmitter(toEmitter(e));
    }

    store.pruneStale(now);
  }
}

export const bansheeSim = new BansheeSim();
