/**
 * @module sdr/page
 * @description SDR Spectrum Monitor — full-screen software-defined-radio
 * console. Live spectrum + waterfall, band presets, and a detected-signals
 * table that classifies carriers (telemetry / control / video / GNSS /
 * interference). Styled to match the rest of the GCS.
 *
 * The page owns the demo SDR source lifecycle so it works standalone; in a real
 * deployment, swap `sdrSim` for an RTL-SDR / HackRF bridge that calls
 * `useSdrStore.getState().pushFrame(...)`.
 * @license GPL-3.0-only
 */
"use client";

import { useEffect } from "react";
import { SpectrumAnalyzer } from "@/components/sdr/SpectrumAnalyzer";
import { useSdrStore } from "@/stores/sdr-store";
import {
  SDR_BANDS,
  signalColorClass,
  signalKindLabel,
  analyzeChannels,
  NOISE_FLOOR_DBM,
} from "@/lib/sdr/sdr-types";
import { sdrSim } from "@/lib/sdr/sdr-sim";
import { cn } from "@/lib/utils";

function Readout({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-bg-secondary px-3 py-2">
      <div className="text-[9px] uppercase tracking-widest text-text-tertiary">{label}</div>
      <div className="text-sm font-mono text-text-primary">{value}</div>
    </div>
  );
}

export default function SdrPage() {
  const version = useSdrStore((s) => s._version);
  const active = useSdrStore((s) => s.active);
  const band = useSdrStore((s) => s.band);
  const signals = useSdrStore((s) => s.signals);
  const setBand = useSdrStore((s) => s.setBand);

  // Power the receiver on for the duration of this page. If a global demo
  // already started the sim, `start()` is a no-op (guarded internally).
  useEffect(() => {
    const startedHere = !sdrSim.isRunning();
    if (startedHere) sdrSim.start(250);
    return () => {
      if (startedHere) sdrSim.stop();
    };
  }, []);

  void version; // re-render trigger for the readouts/table below
  const peak = signals[0];
  const latestFrame = useSdrStore.getState().frames.latest();
  const advice = latestFrame ? analyzeChannels(latestFrame, 8) : null;
  const bestChannel = advice ? advice.channels[advice.bestIndex] : null;

  return (
    <div className="relative flex-1 min-h-0 flex flex-col bg-bg-primary text-text-secondary overflow-hidden">
      {/* Header */}
      <div className="shrink-0 flex items-center justify-between px-4 py-2 bg-bg-secondary border-b border-border-default">
        <div className="flex items-center gap-2">
          <span className="text-sm font-display font-semibold text-text-primary">SDR Spectrum Monitor</span>
          <span className="text-[10px] uppercase tracking-widest text-text-tertiary">RF awareness</span>
        </div>
        <span className={cn("text-[11px] font-mono", active ? "text-status-success" : "text-text-tertiary")}>
          {active ? "● RECEIVING" : "○ OFFLINE"}
        </span>
      </div>

      {/* Band selector */}
      <div className="shrink-0 flex items-center gap-1.5 px-4 py-2 border-b border-border-default overflow-x-auto scrollbar-hide">
        {SDR_BANDS.map((b) => (
          <button
            key={b.id}
            onClick={() => setBand(b.id)}
            className={cn(
              "px-2.5 py-1 text-[11px] font-mono border whitespace-nowrap transition-colors",
              b.id === band.id
                ? "border-accent-primary text-accent-primary bg-accent-primary/10"
                : "border-border-default text-text-secondary hover:text-text-primary",
            )}
          >
            {b.label}
          </button>
        ))}
        <span className="ml-2 text-[11px] text-text-tertiary truncate">{band.note}</span>
      </div>

      <div className="flex-1 flex min-h-0">
        {/* Analyzer */}
        <div className="flex-1 min-w-0 p-3">
          <SpectrumAnalyzer className="w-full h-full" />
        </div>

        {/* Side rail */}
        <div className="shrink-0 w-[320px] border-l border-border-default flex flex-col min-h-0 bg-bg-secondary">
          <div className="grid grid-cols-2 gap-px bg-border-default">
            <Readout label="Center" value={`${band.centerMhz.toFixed(2)} MHz`} />
            <Readout label="Span" value={`${band.spanMhz} MHz`} />
            <Readout label="Noise floor" value={`${NOISE_FLOOR_DBM} dBm`} />
            <Readout label="Peak" value={peak ? `${peak.powerDbm.toFixed(0)} dBm` : "—"} />
          </div>

          {/* Clear-channel advisor — recommends the quietest sub-channel */}
          {advice && bestChannel && (
            <div className="border-y border-border-default">
              <div className="px-3 py-2 text-[10px] uppercase tracking-widest text-text-tertiary">
                Clear-channel advisor
              </div>
              <div className="px-3 pb-3">
                <div className="text-[11px] font-mono text-status-success mb-2">
                  ✓ Clearest: ch{bestChannel.index + 1} · {bestChannel.centerMhz.toFixed(1)} MHz · {Math.round(bestChannel.occupancy * 100)}% used
                </div>
                <div className="flex items-end gap-0.5 h-10">
                  {advice.channels.map((ch) => (
                    <div
                      key={ch.index}
                      className="flex-1 flex flex-col justify-end"
                      title={`ch${ch.index + 1} · ${ch.centerMhz.toFixed(1)} MHz · ${Math.round(ch.occupancy * 100)}% used`}
                    >
                      <div
                        className={cn(
                          "w-full rounded-sm transition-all",
                          ch.index === advice.bestIndex
                            ? "bg-status-success"
                            : ch.occupancy > 0.4
                              ? "bg-status-error/70"
                              : ch.occupancy > 0.15
                                ? "bg-status-warning/70"
                                : "bg-accent-primary/40",
                        )}
                        style={{ height: `${Math.max(6, ch.occupancy * 100)}%` }}
                      />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          <div className="px-3 py-2 border-b border-border-default text-[10px] uppercase tracking-widest text-text-tertiary">
            Detected signals — {signals.length}
          </div>
          <div className="flex-1 overflow-auto">
            <table className="w-full text-[11px] font-mono">
              <thead className="sticky top-0 bg-bg-secondary">
                <tr className="text-text-tertiary text-left">
                  <th className="px-2 py-1 font-normal">Signal</th>
                  <th className="px-2 py-1 font-normal text-right">Freq</th>
                  <th className="px-2 py-1 font-normal text-right">Pwr</th>
                  <th className="px-2 py-1 font-normal text-right">SNR</th>
                </tr>
              </thead>
              <tbody>
                {signals.length === 0 && (
                  <tr>
                    <td colSpan={4} className="px-2 py-4 text-center text-text-tertiary">
                      {active ? "Scanning…" : "Receiver offline"}
                    </td>
                  </tr>
                )}
                {signals.map((s) => (
                  <tr key={s.id} className="border-b border-border-default">
                    <td className="px-2 py-1">
                      <span className={cn("mr-1", signalColorClass(s.kind))}>●</span>
                      <span className="text-text-primary">{s.label}</span>
                      <span className="ml-1 text-[8px] text-text-tertiary align-top">{signalKindLabel(s.kind)}</span>
                    </td>
                    <td className="px-2 py-1 text-right text-text-secondary">{s.freqMhz.toFixed(2)}</td>
                    <td className="px-2 py-1 text-right text-text-secondary">{s.powerDbm.toFixed(0)}</td>
                    <td className="px-2 py-1 text-right text-text-secondary">{s.snrDb}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="shrink-0 px-3 py-2 border-t border-border-default text-[10px] text-text-tertiary leading-relaxed">
            Demo RF source. Wire a real RTL-SDR / HackRF bridge to{" "}
            <span className="text-text-secondary font-mono">useSdrStore.pushFrame</span> to go live.
          </div>
        </div>
      </div>
    </div>
  );
}
