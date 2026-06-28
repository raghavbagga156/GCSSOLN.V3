/**
 * @module banshee-types
 * @description Domain model for the Banshee MIL Radar — a Radar Warning
 * Receiver (RWR / ESM) that detects and classifies hostile radar emitters
 * around the vehicle (search, acquisition, track, and lock threats), the way
 * a military RWR scope does. Threat detection only — no weapon/launch state.
 *
 * Pure types + classification helpers. No store access, no side effects, so
 * the simulator, store, and scope can all share the same model.
 * @license GPL-3.0-only
 */

/**
 * Emitter mode, ordered from least to most dangerous. This is the
 * fundamental signal a real RWR derives from PRF / scan pattern.
 *
 * - `search`      — wide-area surveillance, scanning; you are not yet singled out
 * - `acquisition` — the emitter has narrowed onto your sector
 * - `track`       — single-target track (STT); a continuous lock-on is imminent
 * - `lock`        — fire-control lock; a weapons system is solving for you
 */
export type EmitterMode = "search" | "acquisition" | "track" | "lock";

/**
 * Platform the emitter is mounted on. Drives the scope symbol.
 *
 * - `sam`      — surface-to-air missile site (triangle)
 * - `aaa`      — anti-aircraft artillery / gun-dish (square)
 * - `airborne` — fighter / interceptor radar (diamond)
 * - `naval`    — ship-borne radar (chevron)
 * - `ground`   — generic ground surveillance / EW (circle)
 */
export type EmitterPlatform = "sam" | "aaa" | "airborne" | "naval" | "ground";

/** Coarse threat tier derived from {@link EmitterMode}. Drives scope color. */
export type ThreatLevel = "nominal" | "caution" | "warning" | "critical";

/** Radar frequency band (NATO/ECM letter bands), informational on the scope. */
export type RadarBand = "C" | "D" | "E/F" | "G/H" | "I/J" | "K";

/** A single detected hostile radar emitter (one "blip" on the RWR scope). */
export interface RwrEmitter {
  /** Stable identifier for the emitter track. */
  id: string;
  /** Short tactical label, e.g. "SA-10", "MIG-29", "FLAP LID". */
  label: string;
  platform: EmitterPlatform;
  mode: EmitterMode;
  /** Band the emitter transmits on (for the detail readout). */
  band: RadarBand;
  /** Bearing to the emitter in degrees true, 0 = North, clockwise. */
  bearingDeg: number;
  /**
   * Estimated slant range to the emitter, in kilometers. Range is an RWR
   * estimate (from signal strength + known emitter power), not a hard track.
   */
  rangeKm: number;
  /** Normalized received signal strength, 0 (faint) .. 1 (saturating). */
  signal: number;
  /**
   * Lethal envelope of the weapon system, in kilometers. When
   * `rangeKm <= lethalRangeKm` the emitter can engage — the scope rings it.
   */
  lethalRangeKm: number;
  /** Emitter is actively locked onto us (track/lock modes). */
  locked: boolean;
  /** Wall-clock ms this emitter was first detected. */
  firstSeen: number;
  /** Wall-clock ms of the most recent hit. Used to age out stale tracks. */
  lastSeen: number;
}

/** Map an emitter mode to its coarse threat tier. */
export function threatLevelForMode(mode: EmitterMode): ThreatLevel {
  switch (mode) {
    case "search":
      return "nominal";
    case "acquisition":
      return "caution";
    case "track":
      return "warning";
    case "lock":
      return "critical";
  }
}

/** Numeric priority for sorting/triage — higher is more urgent. */
export function threatPriority(e: RwrEmitter): number {
  const modeWeight: Record<EmitterMode, number> = {
    search: 0,
    acquisition: 1,
    track: 2,
    lock: 3,
  };
  // Inside the lethal envelope is a major escalation regardless of mode.
  const inEnvelope = e.lethalRangeKm > 0 && e.rangeKm <= e.lethalRangeKm ? 2 : 0;
  // Closer emitters edge out equal-mode peers.
  const proximity = e.lethalRangeKm > 0 ? Math.max(0, 1 - e.rangeKm / (e.lethalRangeKm * 3)) : 0;
  return modeWeight[e.mode] * 10 + inEnvelope * 5 + proximity;
}

/** Tailwind text-color token for a threat level (dark-theme status colors). */
export function threatColorClass(level: ThreatLevel): string {
  switch (level) {
    case "nominal":
      return "text-text-secondary";
    case "caution":
      return "text-status-warning";
    case "warning":
      return "text-status-warning";
    case "critical":
      return "text-status-error";
  }
}

/** Raw hex color for the threat level, for SVG/canvas fills on the scope. */
export function threatHex(level: ThreatLevel): string {
  switch (level) {
    case "nominal":
      return "#7c8a9c"; // muted slate
    case "caution":
      return "#e0b341"; // amber
    case "warning":
      return "#f08a24"; // orange
    case "critical":
      return "#ef4444"; // red
  }
}

/** Single-glyph scope symbol for an emitter platform. */
export function platformGlyph(platform: EmitterPlatform): string {
  switch (platform) {
    case "sam":
      return "▲";
    case "aaa":
      return "■";
    case "airborne":
      return "◆";
    case "naval":
      return "⏶";
    case "ground":
      return "●";
  }
}

/** Human-readable mode label for the readout. */
export function modeLabel(m: EmitterMode): string {
  switch (m) {
    case "search":
      return "SEARCH";
    case "acquisition":
      return "ACQ";
    case "track":
      return "TRACK";
    case "lock":
      return "LOCK";
  }
}
