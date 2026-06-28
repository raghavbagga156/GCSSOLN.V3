/**
 * @module banshee-radar-store
 * @description State for the Banshee MIL Radar (Radar Warning Receiver).
 *
 * Holds the set of currently-detected hostile radar emitters plus a
 * ring-buffered log of lock warnings. Emitters are upserted by the
 * detection source (the demo simulator today, a real ESM/RWR feed later) and
 * aged out when they go quiet.
 *
 * Follows the project store conventions: plain `create`, no middleware,
 * RingBuffer for time-series, `clear()` for connection reset, and selector
 * access from components.
 * @license GPL-3.0-only
 */
import { create } from "zustand";
import { RingBuffer } from "@/lib/ring-buffer";
import {
  type RwrEmitter,
  type ThreatLevel,
  threatLevelForMode,
} from "@/lib/radar/banshee-types";

/** Drop an emitter from the scope after this long without a fresh hit. */
const STALE_MS = 6_000;
/** Hard cap on simultaneous tracks rendered (RWR scopes declutter, too). */
const MAX_EMITTERS = 24;
/** Capacity of the warning event log. */
const WARNING_LOG_CAPACITY = 64;

/** A single notable RWR event (new fire-control lock, etc.) for the warning log. */
export interface RwrWarning {
  ts: number;
  emitterId: string;
  label: string;
  level: ThreatLevel;
  message: string;
}

interface BansheeRadarState {
  /** Bumped on every emitter mutation so selectors re-render. */
  _version: number;
  /** Whether the RWR is powered on and listening. */
  active: boolean;
  /** Live emitter tracks, keyed by id. */
  emitters: Map<string, RwrEmitter>;
  /** Ring-buffered log of fire-control lock warnings. */
  warnings: RingBuffer<RwrWarning>;

  /** Power the receiver on/off. Off clears all tracks. */
  setActive: (active: boolean) => void;
  /** Insert or update an emitter track (refreshes `lastSeen`). */
  upsertEmitter: (emitter: RwrEmitter) => void;
  /** Remove a specific emitter track. */
  removeEmitter: (id: string) => void;
  /** Drop tracks not heard from within {@link STALE_MS} of `now`. */
  pruneStale: (now: number) => void;
  /** Append a warning to the log. */
  pushWarning: (warning: RwrWarning) => void;
  /** Reset everything (connection / demo teardown). */
  clear: () => void;
}

export const useBansheeRadarStore = create<BansheeRadarState>((set, get) => ({
  _version: 0,
  active: false,
  emitters: new Map(),
  warnings: new RingBuffer<RwrWarning>(WARNING_LOG_CAPACITY),

  setActive: (active) => {
    if (!active) {
      get().emitters.clear();
    }
    set((s) => ({ active, _version: s._version + 1 }));
  },

  upsertEmitter: (emitter) => {
    const emitters = get().emitters;
    const prev = emitters.get(emitter.id);

    // Fire a warning when an emitter newly escalates to a fire-control lock.
    const becameCritical =
      emitter.mode === "lock" && (!prev || prev.mode !== emitter.mode);
    if (becameCritical) {
      get().pushWarning({
        ts: emitter.lastSeen,
        emitterId: emitter.id,
        label: emitter.label,
        level: threatLevelForMode(emitter.mode),
        message: `LOCK — ${emitter.label} bearing ${Math.round(emitter.bearingDeg)}°`,
      });
    }

    emitters.set(emitter.id, emitter);

    // Declutter: if over cap, evict the lowest-signal, longest-stale track.
    if (emitters.size > MAX_EMITTERS) {
      let weakestId: string | null = null;
      let weakestScore = Infinity;
      for (const [id, e] of emitters) {
        const score = e.signal + e.lastSeen / 1e13;
        if (score < weakestScore) {
          weakestScore = score;
          weakestId = id;
        }
      }
      if (weakestId) emitters.delete(weakestId);
    }

    set((s) => ({ _version: s._version + 1 }));
  },

  removeEmitter: (id) => {
    if (get().emitters.delete(id)) {
      set((s) => ({ _version: s._version + 1 }));
    }
  },

  pruneStale: (now) => {
    const emitters = get().emitters;
    let changed = false;
    for (const [id, e] of emitters) {
      if (now - e.lastSeen > STALE_MS) {
        emitters.delete(id);
        changed = true;
      }
    }
    if (changed) set((s) => ({ _version: s._version + 1 }));
  },

  pushWarning: (warning) => {
    get().warnings.push(warning);
    set((s) => ({ _version: s._version + 1 }));
  },

  clear: () => {
    get().emitters.clear();
    get().warnings.clear();
    set((s) => ({ active: false, _version: s._version + 1 }));
  },
}));

/**
 * Snapshot the live emitters as an array, sorted most-urgent first.
 * Allocates — call from a memoized context, not a hot render path.
 */
export function selectSortedEmitters(state: BansheeRadarState): RwrEmitter[] {
  return Array.from(state.emitters.values()).sort((a, b) => {
    // Critical-first, then closest.
    const al = threatLevelForMode(a.mode);
    const bl = threatLevelForMode(b.mode);
    const order: Record<ThreatLevel, number> = {
      critical: 0,
      warning: 1,
      caution: 2,
      nominal: 3,
    };
    if (order[al] !== order[bl]) return order[al] - order[bl];
    return a.rangeKm - b.rangeKm;
  });
}
