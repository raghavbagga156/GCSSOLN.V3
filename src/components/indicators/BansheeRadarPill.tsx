/**
 * @module BansheeRadarPill
 * @description Compact top-bar pill for the Banshee MIL Radar (RWR). Shows
 * the live hostile-emitter count, colored by the highest current threat, and
 * opens a popover listing each emitter with bearing / range / mode. Fires a
 * warning toast when an emitter newly achieves a fire-control lock.
 *
 * Mirrors the TrafficPill (ADS-B) pattern so it sits naturally alongside it.
 * @license GPL-3.0-only
 */
"use client";

import { useEffect, useRef, useState } from "react";
import {
  useBansheeRadarStore,
  selectSortedEmitters,
} from "@/stores/banshee-radar-store";
import {
  threatLevelForMode,
  threatColorClass,
  platformGlyph,
  modeLabel,
  type ThreatLevel,
} from "@/lib/radar/banshee-types";
import { useToast } from "@/components/ui/toast";

const PILL_STYLE: Record<ThreatLevel, string> = {
  nominal: "bg-bg-secondary border-border-default text-text-secondary",
  caution: "bg-status-warning/10 border-status-warning/30 text-status-warning",
  warning: "bg-status-warning/15 border-status-warning/40 text-status-warning",
  critical: "bg-status-error/15 border-status-error/50 text-status-error",
};

export function BansheeRadarPill() {
  const version = useBansheeRadarStore((s) => s._version);
  const active = useBansheeRadarStore((s) => s.active);
  const { toast } = useToast();

  const [open, setOpen] = useState(false);
  const pillRef = useRef<HTMLButtonElement>(null);
  // Track which emitters already fired a critical toast, by id+mode.
  const alertedRef = useRef<Set<string>>(new Set());

  const emitters = active ? selectSortedEmitters(useBansheeRadarStore.getState()) : [];

  // Highest current threat sets the pill color.
  const topLevel: ThreatLevel = emitters.length
    ? threatLevelForMode(emitters[0].mode)
    : "nominal";

  // Critical-event toasts (fire-control lock).
  useEffect(() => {
    if (!active) return;
    const current = selectSortedEmitters(useBansheeRadarStore.getState());
    for (const e of current) {
      if (e.mode === "lock") {
        const key = `${e.id}:${e.mode}`;
        if (!alertedRef.current.has(key)) {
          alertedRef.current.add(key);
          toast(
            `RADAR LOCK — ${e.label} at ${Math.round(e.bearingDeg)}°`,
            "error",
          );
        }
      }
    }
    // Forget ids that are no longer locked so re-locks re-alert.
    const liveKeys = new Set(
      current
        .filter((e) => e.mode === "lock")
        .map((e) => `${e.id}:${e.mode}`),
    );
    for (const key of alertedRef.current) {
      if (!liveKeys.has(key)) alertedRef.current.delete(key);
    }
  }, [version, active, toast]);

  // Close popover on outside click.
  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: PointerEvent) {
      if (!pillRef.current?.closest("[data-banshee-pill]")?.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  if (!active || emitters.length === 0) return null;

  return (
    <div className="relative" data-banshee-pill="">
      <button
        ref={pillRef}
        onClick={() => setOpen((v) => !v)}
        aria-label={`Banshee radar: ${emitters.length} hostile emitters`}
        aria-expanded={open}
        aria-haspopup="listbox"
        className={`flex items-center gap-1 px-2 py-0.5 text-[10px] font-mono border cursor-pointer transition-colors hover:brightness-125 ${PILL_STYLE[topLevel]}`}
      >
        RWR: {emitters.length}
      </button>

      {open && (
        <div className="absolute top-full right-0 mt-1 z-50 w-64 bg-bg-secondary border border-border-default shadow-lg p-2">
          <p className="text-[9px] text-text-tertiary mb-1 uppercase tracking-wider">
            Hostile emitters
          </p>
          {emitters.map((e) => {
            const level = threatLevelForMode(e.mode);
            return (
              <div
                key={e.id}
                className="flex items-start justify-between gap-3 py-1 border-b border-border-default last:border-0"
              >
                <span className={`text-[10px] font-mono ${threatColorClass(level)}`}>
                  <span className="mr-1">{platformGlyph(e.platform)}</span>
                  {e.label}
                </span>
                <div className="text-right shrink-0">
                  <div className={`text-[9px] font-mono ${threatColorClass(level)}`}>
                    {modeLabel(e.mode)}
                  </div>
                  <div className="text-[9px] text-text-tertiary">
                    {Math.round(e.bearingDeg)}° · {e.rangeKm.toFixed(1)} km
                  </div>
                  <div className="text-[9px] text-text-tertiary">{e.band} band</div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
