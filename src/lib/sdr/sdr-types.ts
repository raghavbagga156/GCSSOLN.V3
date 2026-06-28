/**
 * @module sdr-types
 * @description Domain model for the SDR Spectrum Monitor — a software-defined
 * radio view of the RF environment around the GCS. Pure types + helpers shared
 * by the store, the demo simulator, and the spectrum/waterfall renderer. No
 * store access, no side effects.
 *
 * Source-agnostic by design: the demo simulator today, a real RTL-SDR / HackRF
 * / Airspy bridge (WebUSB or a local sdr-bridge service) later — both just push
 * {@link SpectrumFrame}s + {@link DetectedSignal}s into the store.
 * @license GPL-3.0-only
 */

/** One captured power spectrum (a single sweep across the tuned span). */
export interface SpectrumFrame {
  timestamp: number;
  /** Center frequency of the sweep, MHz. */
  centerMhz: number;
  /** Total span covered, MHz (low edge = center - span/2). */
  spanMhz: number;
  /** Power per FFT bin in dBm, low → high frequency. */
  bins: number[];
}

/** Signal class inferred from where/how strong a detected carrier sits. */
export type SignalKind =
  | "telemetry"
  | "control"
  | "video"
  | "gnss"
  | "interference"
  | "unknown";

/** A detected carrier/peak in the current spectrum. */
export interface DetectedSignal {
  id: string;
  /** Peak center frequency, MHz. */
  freqMhz: number;
  /** Peak power, dBm. */
  powerDbm: number;
  /** Estimated occupied bandwidth, kHz. */
  bandwidthKhz: number;
  /** Signal-to-noise above the floor, dB. */
  snrDb: number;
  kind: SignalKind;
  /** Short human label, e.g. "SiK 433", "OcuSync DL". */
  label: string;
}

/** A preset RF band the operator can tune to. */
export interface SdrBand {
  id: string;
  label: string;
  centerMhz: number;
  spanMhz: number;
  /** What typically lives here, for the readout. */
  note: string;
}

/** Common UAV RF bands. Center/span chosen to frame the usual occupants. */
export const SDR_BANDS: SdrBand[] = [
  { id: "433",  label: "433 MHz",  centerMhz: 433.5,   spanMhz: 6,   note: "Long-range telemetry (SiK / LoRa)" },
  { id: "868",  label: "868 MHz",  centerMhz: 868,     spanMhz: 8,   note: "Telemetry (EU ISM)" },
  { id: "915",  label: "915 MHz",  centerMhz: 915,     spanMhz: 26,  note: "Telemetry (US ISM)" },
  { id: "gnss", label: "GNSS L1",  centerMhz: 1575.42, spanMhz: 4,   note: "GPS/GNSS L1 — spoof / jam watch" },
  { id: "2g4",  label: "2.4 GHz",  centerMhz: 2440,    spanMhz: 80,  note: "RC control + Wi-Fi / digital video" },
  { id: "5g8",  label: "5.8 GHz",  centerMhz: 5800,    spanMhz: 100, note: "Analog / digital FPV video" },
];

/** Noise floor used for SNR + waterfall scaling, dBm. */
export const NOISE_FLOOR_DBM = -103;
/** Top of the power scale, dBm. */
export const POWER_MAX_DBM = -20;

/** Occupancy of one sub-channel within the tuned band. */
export interface ChannelOccupancy {
  index: number;
  centerMhz: number;
  /** 0..1 fraction of the channel sitting above the detection threshold. */
  occupancy: number;
  /** Peak power in the channel, dBm. */
  peakDbm: number;
}

/** Result of {@link analyzeChannels}: per-channel occupancy + clearest pick. */
export interface ChannelAdvice {
  channels: ChannelOccupancy[];
  /** Index of the clearest (lowest-occupancy) channel. */
  bestIndex: number;
}

/**
 * Split a spectrum frame into `n` equal sub-channels and score how busy each
 * one is, then pick the clearest. Operates on raw spectrum data, so it works
 * identically for the demo source and a real SDR. Used by the clear-channel
 * advisor to recommend where to put a control/video link.
 */
export function analyzeChannels(frame: SpectrumFrame, n: number): ChannelAdvice {
  const bins = frame.bins;
  const perCh = Math.max(1, Math.floor(bins.length / n));
  const threshDbm = NOISE_FLOOR_DBM + 8; // ≥8 dB over floor counts as occupied
  const startMhz = frame.centerMhz - frame.spanMhz / 2;
  const binMhz = frame.spanMhz / bins.length;

  const channels: ChannelOccupancy[] = [];
  for (let c = 0; c < n; c++) {
    const lo = c * perCh;
    const hi = c === n - 1 ? bins.length : lo + perCh;
    let above = 0;
    let peak = -Infinity;
    for (let i = lo; i < hi; i++) {
      if (bins[i] > threshDbm) above++;
      if (bins[i] > peak) peak = bins[i];
    }
    const count = Math.max(1, hi - lo);
    channels.push({
      index: c,
      centerMhz: startMhz + ((lo + hi) / 2) * binMhz,
      occupancy: above / count,
      peakDbm: peak,
    });
  }

  let bestIndex = 0;
  for (let c = 1; c < channels.length; c++) {
    const cur = channels[c];
    const best = channels[bestIndex];
    if (cur.occupancy < best.occupancy || (cur.occupancy === best.occupancy && cur.peakDbm < best.peakDbm)) {
      bestIndex = c;
    }
  }
  return { channels, bestIndex };
}

/** Tailwind text token for a signal kind. */
export function signalColorClass(kind: SignalKind): string {
  switch (kind) {
    case "telemetry": return "text-accent-primary";
    case "control": return "text-status-success";
    case "video": return "text-accent-secondary";
    case "gnss": return "text-text-primary";
    case "interference": return "text-status-error";
    case "unknown": return "text-text-secondary";
  }
}

/** Human label for a signal kind. */
export function signalKindLabel(kind: SignalKind): string {
  switch (kind) {
    case "telemetry": return "TELEM";
    case "control": return "CONTROL";
    case "video": return "VIDEO";
    case "gnss": return "GNSS";
    case "interference": return "INTERF";
    case "unknown": return "UNKNOWN";
  }
}

/**
 * Map a power level (dBm) to a waterfall color along the classic SDR ramp:
 * floor → near-black blue, mid → cyan/green, hot → yellow/red. Returns an
 * `[r, g, b]` triple (0–255).
 */
export function powerToRgb(dbm: number): [number, number, number] {
  const t = Math.max(0, Math.min(1, (dbm - NOISE_FLOOR_DBM) / (POWER_MAX_DBM - NOISE_FLOOR_DBM)));
  const stops: [number, [number, number, number]][] = [
    [0.0, [8, 11, 18]],
    [0.25, [18, 64, 150]],
    [0.5, [20, 165, 165]],
    [0.7, [128, 200, 70]],
    [0.85, [240, 200, 70]],
    [1.0, [239, 68, 68]],
  ];
  for (let i = 1; i < stops.length; i++) {
    if (t <= stops[i][0]) {
      const [t0, c0] = stops[i - 1];
      const [t1, c1] = stops[i];
      const f = (t1 - t0) === 0 ? 0 : (t - t0) / (t1 - t0);
      return [
        Math.round(c0[0] + (c1[0] - c0[0]) * f),
        Math.round(c0[1] + (c1[1] - c0[1]) * f),
        Math.round(c0[2] + (c1[2] - c0[2]) * f),
      ];
    }
  }
  return stops[stops.length - 1][1];
}
