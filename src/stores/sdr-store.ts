/**
 * @module sdr-store
 * @description State for the SDR Spectrum Monitor. Holds the ring-buffered
 * spectrum history (for the waterfall), the latest detected signals, the tuned
 * band, and receiver-active state. Source-agnostic: the demo simulator or a
 * real SDR bridge both push frames via {@link pushFrame}.
 *
 * Follows project store conventions: plain `create`, no middleware, RingBuffer
 * for time-series, `clear()` for reset, selector access from components.
 * @license GPL-3.0-only
 */
import { create } from "zustand";
import { RingBuffer } from "@/lib/ring-buffer";
import {
  SDR_BANDS,
  type SpectrumFrame,
  type DetectedSignal,
  type SdrBand,
} from "@/lib/sdr/sdr-types";

/** Waterfall depth (rows of spectrum history retained). */
const WATERFALL_ROWS = 140;

interface SdrState {
  /** Bumped on every frame so selectors / the canvas re-render. */
  _version: number;
  /** Whether the receiver is powered on and sweeping. */
  active: boolean;
  /** Currently tuned band. */
  band: SdrBand;
  /** Ring-buffered spectrum frames (oldest → newest) for the waterfall. */
  frames: RingBuffer<SpectrumFrame>;
  /** Latest detected carriers, strongest first. */
  signals: DetectedSignal[];

  setActive: (active: boolean) => void;
  setBand: (bandId: string) => void;
  pushFrame: (frame: SpectrumFrame, signals: DetectedSignal[]) => void;
  clear: () => void;
}

export const useSdrStore = create<SdrState>((set, get) => ({
  _version: 0,
  active: false,
  band: SDR_BANDS[4], // default to 2.4 GHz (control + digital video)
  frames: new RingBuffer<SpectrumFrame>(WATERFALL_ROWS),
  signals: [],

  setActive: (active) => {
    if (!active) get().frames.clear();
    set((s) => ({ active, _version: s._version + 1 }));
  },

  setBand: (bandId) => {
    const band = SDR_BANDS.find((b) => b.id === bandId);
    if (!band) return;
    // Retuning invalidates the waterfall history (different span).
    get().frames.clear();
    set((s) => ({ band, signals: [], _version: s._version + 1 }));
  },

  pushFrame: (frame, signals) => {
    get().frames.push(frame);
    set((s) => ({ signals, _version: s._version + 1 }));
  },

  clear: () => {
    get().frames.clear();
    set((s) => ({ active: false, signals: [], _version: s._version + 1 }));
  },
}));
