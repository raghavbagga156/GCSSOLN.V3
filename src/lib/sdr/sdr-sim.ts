/**
 * @module sdr-sim
 * @description Demo-mode SDR source for the Spectrum Monitor. Synthesizes a
 * believable RF picture for the tuned band — a noise floor plus the carriers
 * you'd actually see (telemetry, RC control, video downlink, GNSS, the odd
 * interferer) — and evolves them each tick with drift and fading so the
 * spectrum + waterfall look alive.
 *
 * Stands in for a real RTL-SDR / HackRF bridge; a hardware bridge would call
 * `useSdrStore.getState().pushFrame(...)` with the same shapes. Singleton with
 * start/stop, mirroring mock/engine.ts + banshee-sim.ts so DemoProvider drives
 * it the same way.
 * @license GPL-3.0-only
 */
import { useSdrStore } from "@/stores/sdr-store";
import {
  NOISE_FLOOR_DBM,
  type SpectrumFrame,
  type DetectedSignal,
  type SignalKind,
} from "@/lib/sdr/sdr-types";

/** FFT bins per sweep. */
const BINS = 256;

interface Carrier {
  /** Offset from band center, MHz. */
  offsetMhz: number;
  /** Peak power above the noise floor, dB. */
  snrDb: number;
  /** Occupied bandwidth, MHz. */
  bwMhz: number;
  kind: SignalKind;
  label: string;
}

/** Per-band carrier templates — the usual occupants of each band. */
function carriersForBand(bandId: string): Carrier[] {
  switch (bandId) {
    case "433": return [
      { offsetMhz: -0.5, snrDb: 42, bwMhz: 0.25, kind: "telemetry", label: "SiK 433" },
    ];
    case "868": return [
      { offsetMhz: 0.4, snrDb: 38, bwMhz: 0.5, kind: "telemetry", label: "LoRa 868" },
    ];
    case "915": return [
      { offsetMhz: -6, snrDb: 40, bwMhz: 0.5, kind: "telemetry", label: "SiK 915" },
      { offsetMhz: 7, snrDb: 20, bwMhz: 1.2, kind: "interference", label: "ISM noise" },
    ];
    case "gnss": return [
      { offsetMhz: 0, snrDb: 13, bwMhz: 2, kind: "gnss", label: "GPS L1 C/A" },
    ];
    case "2g4": return [
      { offsetMhz: -28, snrDb: 46, bwMhz: 1.5, kind: "control", label: "RC 2.4G" },
      { offsetMhz: 6, snrDb: 50, bwMhz: 18, kind: "video", label: "OcuSync DL" },
      { offsetMhz: 30, snrDb: 28, bwMhz: 20, kind: "interference", label: "Wi-Fi ch11" },
    ];
    case "5g8": return [
      { offsetMhz: -20, snrDb: 52, bwMhz: 20, kind: "video", label: "FPV 5.8 A1" },
      { offsetMhz: 25, snrDb: 26, bwMhz: 20, kind: "interference", label: "FPV 5.8 B5" },
    ];
    default: return [];
  }
}

/** Deterministic pseudo-noise in 0..1 (avoids Math.random for reproducibility). */
function jitter(seed: number): number {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

class SdrSim {
  private intervalId: ReturnType<typeof setInterval> | null = null;
  private running = false;
  private tick = 0;

  start(ms = 250): void {
    if (this.running) return;
    this.running = true;
    useSdrStore.getState().setActive(true);
    this.intervalId = setInterval(() => this.step(), ms);
    this.step();
  }

  stop(): void {
    if (this.intervalId) clearInterval(this.intervalId);
    this.intervalId = null;
    this.running = false;
    useSdrStore.getState().setActive(false);
  }

  isRunning(): boolean {
    return this.running;
  }

  private step(): void {
    this.tick++;
    const store = useSdrStore.getState();
    const band = store.band;
    const binMhz = band.spanMhz / BINS;
    const startMhz = band.centerMhz - band.spanMhz / 2;

    // Noise floor with mild per-bin variation.
    const bins = new Array<number>(BINS);
    for (let i = 0; i < BINS; i++) {
      bins[i] = NOISE_FLOOR_DBM + (jitter(i + this.tick * 0.7) - 0.5) * 4;
    }

    const carriers = carriersForBand(band.id);
    const detected: DetectedSignal[] = [];
    for (let c = 0; c < carriers.length; c++) {
      const car = carriers[c];
      // Slow drift + fading so the picture looks live.
      const drift = Math.sin(this.tick * 0.05 + c) * (band.spanMhz * 0.004);
      const fade = 1 - 0.12 * (0.5 + 0.5 * Math.sin(this.tick * 0.08 + c * 1.7));
      const peakDbm = NOISE_FLOOR_DBM + car.snrDb * fade;
      const centerMhz = band.centerMhz + car.offsetMhz + drift;
      const centerBin = (centerMhz - startMhz) / binMhz;
      const sigmaBins = Math.max(1.2, (car.bwMhz / binMhz) / 2.355);
      for (let i = 0; i < BINS; i++) {
        const d = i - centerBin;
        const g = Math.exp(-(d * d) / (2 * sigmaBins * sigmaBins));
        const add = g * (peakDbm - NOISE_FLOOR_DBM);
        if (add > 0.5) {
          bins[i] = Math.max(bins[i], NOISE_FLOOR_DBM + add + (jitter(i + this.tick) - 0.5) * 2);
        }
      }
      detected.push({
        id: `sig-${band.id}-${c}`,
        freqMhz: centerMhz,
        powerDbm: peakDbm,
        bandwidthKhz: Math.round(car.bwMhz * 1000),
        snrDb: Math.round(car.snrDb * fade),
        kind: car.kind,
        label: car.label,
      });
    }

    const frame: SpectrumFrame = {
      timestamp: Date.now(),
      centerMhz: band.centerMhz,
      spanMhz: band.spanMhz,
      bins,
    };
    detected.sort((a, b) => b.powerDbm - a.powerDbm);
    store.pushFrame(frame, detected);
  }
}

export const sdrSim = new SdrSim();
