/**
 * @module banshee/page
 * @description Threat Radar — full-screen Radar Warning Receiver (RWR / ESM)
 * console, styled to match the rest of the GCS (graphite surfaces, theme
 * tokens) rather than a standalone green CRT. A PPI scope flanked by a tactical
 * readout and a live threat table + warning log.
 *
 * The page owns the simulator lifecycle so it works standalone (not just in
 * global demo mode): the receiver powers on while mounted and off on leave.
 * In a real deployment, swap `bansheeSim` for an ESM/RWR (or SDR-derived)
 * telemetry bridge that calls `upsertEmitter` on the same store.
 * @license GPL-3.0-only
 */
"use client";

import { useEffect } from "react";
import { BansheeRadarScope } from "@/components/indicators/BansheeRadarScope";
import {
  useBansheeRadarStore,
  selectSortedEmitters,
} from "@/stores/banshee-radar-store";
import {
  threatLevelForMode,
  threatColorClass,
  platformGlyph,
  modeLabel,
} from "@/lib/radar/banshee-types";
import { bansheeSim } from "@/lib/radar/banshee-sim";

export default function BansheePage() {
  const version = useBansheeRadarStore((s) => s._version);
  const active = useBansheeRadarStore((s) => s.active);

  // Power the receiver on for the duration of this page. If a global demo
  // already started the sim, `start()` is a no-op (guarded internally).
  useEffect(() => {
    const startedHere = !bansheeSim.isRunning();
    if (startedHere) bansheeSim.start(400);
    return () => {
      if (startedHere) bansheeSim.stop();
    };
  }, []);

  void version; // re-render trigger for the readouts/tables below
  const emitters = active ? selectSortedEmitters(useBansheeRadarStore.getState()) : [];
  const warnings = useBansheeRadarStore.getState().warnings.last(20).reverse();

  const top = emitters[0];
  const topLevel = top ? threatLevelForMode(top.mode) : "nominal";
  const inEnvelopeCount = emitters.filter(
    (e) => e.lethalRangeKm > 0 && e.rangeKm <= e.lethalRangeKm,
  ).length;
  const lockCount = emitters.filter((e) => e.mode === "lock").length;

  return (
    <div className="relative flex-1 min-h-0 flex flex-col bg-bg-primary text-text-secondary overflow-hidden">
      {/* Header — matches the app's panel chrome */}
      <div className="shrink-0 flex items-center justify-between px-4 py-2 bg-bg-secondary border-b border-border-default">
        <div className="flex items-center gap-2">
          <span className="text-sm font-display font-semibold text-text-primary">Threat Radar</span>
          <span className="text-[10px] uppercase tracking-widest text-text-tertiary">RWR · ESM</span>
        </div>
        <div className="flex items-center gap-2 text-[11px] font-mono">
          <span className={active ? "text-status-success" : "text-text-tertiary"}>
            {active ? "● RECEIVER ACTIVE" : "○ OFFLINE"}
          </span>
        </div>
      </div>

      <div className="flex-1 flex min-h-0">
        {/* Scope */}
        <div className="relative flex-1 min-w-0 flex items-center justify-center p-4">
          <BansheeRadarScope sweepPeriodSec={4} rangeScaleKm={150} className="max-h-full" />

          {/* Corner HUD readouts overlaid on the scope frame */}
          <div className="absolute top-4 left-4 text-[11px] font-mono leading-tight">
            <div className="text-text-tertiary uppercase tracking-widest text-[9px]">Scan</div>
            <div className="text-text-secondary">4.0 s/rev · 360°</div>
            <div className="text-text-tertiary uppercase tracking-widest text-[9px] mt-2">Band cov</div>
            <div className="text-text-secondary">C — K</div>
          </div>

          <div className="absolute top-4 right-4 text-right text-[11px] font-mono leading-tight">
            <div className="text-text-tertiary uppercase tracking-widest text-[9px]">Contacts</div>
            <div className="text-lg leading-none text-text-primary">{emitters.length}</div>
            <div className="text-text-tertiary uppercase tracking-widest text-[9px] mt-2">In envelope</div>
            <div className={inEnvelopeCount ? "text-status-warning" : "text-text-secondary"}>{inEnvelopeCount}</div>
            <div className="text-text-tertiary uppercase tracking-widest text-[9px] mt-2">Locks</div>
            <div className={lockCount ? "text-status-error" : "text-text-secondary"}>{lockCount}</div>
          </div>

          <div className="absolute bottom-4 left-4 text-[11px] font-mono">
            <div className="text-text-tertiary uppercase tracking-widest text-[9px]">Priority threat</div>
            {top ? (
              <div className={threatColorClass(topLevel)}>
                {platformGlyph(top.platform)} {top.label} · {modeLabel(top.mode)} · {Math.round(top.bearingDeg)}°
              </div>
            ) : (
              <div className="text-text-tertiary">— none —</div>
            )}
          </div>

          <div className="absolute bottom-4 right-4 flex items-center gap-3 text-[10px] font-mono text-text-secondary">
            <span className="flex items-center gap-1"><span className="text-status-error">▲</span> SAM</span>
            <span className="flex items-center gap-1"><span className="text-status-warning">■</span> AAA</span>
            <span className="flex items-center gap-1"><span className="text-status-warning">◆</span> AIR</span>
            <span className="flex items-center gap-1"><span className="text-accent-primary">●</span> EW</span>
          </div>
        </div>

        {/* Tactical side rail */}
        <div className="shrink-0 w-[340px] border-l border-border-default flex flex-col min-h-0 bg-bg-secondary">
          <div className="px-3 py-2 border-b border-border-default text-[10px] uppercase tracking-widest text-text-tertiary">
            Threat table — {emitters.length} active
          </div>
          <div className="flex-1 overflow-auto">
            <table className="w-full text-[11px] font-mono">
              <thead className="sticky top-0 bg-bg-secondary">
                <tr className="text-text-tertiary text-left">
                  <th className="px-2 py-1 font-normal">Emitter</th>
                  <th className="px-2 py-1 font-normal">Mode</th>
                  <th className="px-2 py-1 font-normal text-right">Brg</th>
                  <th className="px-2 py-1 font-normal text-right">Rng</th>
                </tr>
              </thead>
              <tbody>
                {emitters.length === 0 && (
                  <tr>
                    <td colSpan={4} className="px-2 py-4 text-center text-text-tertiary">
                      {active ? "No emitters detected" : "Receiver offline"}
                    </td>
                  </tr>
                )}
                {emitters.map((e) => {
                  const level = threatLevelForMode(e.mode);
                  const inEnv = e.lethalRangeKm > 0 && e.rangeKm <= e.lethalRangeKm;
                  return (
                    <tr key={e.id} className="border-b border-border-default">
                      <td className={`px-2 py-1 ${threatColorClass(level)}`}>
                        <span className="mr-1">{platformGlyph(e.platform)}</span>
                        {e.label}
                        {inEnv && <span className="ml-1 text-[8px] text-status-error align-top">IN-RNG</span>}
                      </td>
                      <td className={`px-2 py-1 ${threatColorClass(level)}`}>{modeLabel(e.mode)}</td>
                      <td className="px-2 py-1 text-right text-text-secondary">{Math.round(e.bearingDeg)}°</td>
                      <td className="px-2 py-1 text-right text-text-secondary">{e.rangeKm.toFixed(0)}km</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="shrink-0 h-44 border-t border-border-default flex flex-col">
            <div className="px-3 py-1.5 text-[10px] uppercase tracking-widest text-text-tertiary">
              Warning log
            </div>
            <div className="flex-1 overflow-auto px-2 pb-2 font-mono">
              {warnings.length === 0 && (
                <p className="text-[10px] text-text-tertiary">No warnings.</p>
              )}
              {warnings.map((w, i) => (
                <div key={`${w.emitterId}-${w.ts}-${i}`} className={`text-[10px] ${threatColorClass(w.level)}`}>
                  <span className="text-text-tertiary mr-2">{new Date(w.ts).toLocaleTimeString()}</span>
                  {w.message}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
