/**
 * @module BansheeRadarScope
 * @description Banshee MIL Radar scope — a military Radar Warning Receiver
 * (RWR) / PPI display rendered as a green-phosphor CRT.
 *
 * Own-ship sits at center. Hostile radar emitters are plotted by true
 * bearing; distance from center scales to threat (closer = more lethal). A
 * rotating sweep with a fading afterglow trail paints the scope, and blips
 * flare to full brightness as the sweep passes them, then decay like real
 * phosphor. Range rings, a bearing rose, and fire-control lock emphasis
 * complete the look.
 *
 * The SVG uses a fixed 1000×1000 logical viewBox and scales to fill its
 * container, so the same component works as a small inline scope or a
 * full-screen display.
 * @license GPL-3.0-only
 */
"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  useBansheeRadarStore,
  selectSortedEmitters,
} from "@/stores/banshee-radar-store";
import {
  type RwrEmitter,
  threatLevelForMode,
  threatHex,
  platformGlyph,
  modeLabel,
} from "@/lib/radar/banshee-types";
import { cn } from "@/lib/utils";

interface BansheeRadarScopeProps {
  /** Optional fixed pixel size. Omit to fill the parent (square). */
  size?: number;
  /** Seconds per full sweep revolution. */
  sweepPeriodSec?: number;
  /** Displayed maximum range in km (outer ring). */
  rangeScaleKm?: number;
  className?: string;
}

// Logical coordinate space — everything is authored against this, then the
// SVG scales to whatever pixel size the container gives it.
const VIEW = 1000;
const CX = VIEW / 2;
const CY = VIEW / 2;
const R = 460;

// Radar sweep / grid / own-ship color. Uses the app accent (theme blue) so the
// scope reads as a native GCS panel rather than a standalone green CRT. Threat
// blips keep their own status colors (amber/orange/red) for contrast.
const PHOSPHOR = "#3b82f6";

/** Convert (bearingDeg true, normRadius 0..1) to logical x/y. */
function toXY(bearingDeg: number, norm: number) {
  const rad = ((bearingDeg - 90) * Math.PI) / 180; // 0° = up (North)
  const dist = norm * R;
  return { x: CX + dist * Math.cos(rad), y: CY + dist * Math.sin(rad) };
}

/**
 * Normalized scope radius for an emitter. Emitters inside their lethal
 * envelope are pulled toward the center; everything else spreads out by raw
 * range against the displayed range scale.
 */
function scopeRadius(e: RwrEmitter, rangeScaleKm: number): number {
  if (e.lethalRangeKm > 0 && e.rangeKm <= e.lethalRangeKm) {
    return 0.1 + 0.4 * (e.rangeKm / e.lethalRangeKm);
  }
  return Math.min(1, 0.5 + 0.5 * (e.rangeKm / rangeScaleKm));
}

export function BansheeRadarScope({
  size,
  sweepPeriodSec = 4,
  rangeScaleKm = 150,
  className,
}: BansheeRadarScopeProps) {
  const version = useBansheeRadarStore((s) => s._version);
  const active = useBansheeRadarStore((s) => s.active);
  const emitters = useMemo(() => {
    void version;
    return selectSortedEmitters(useBansheeRadarStore.getState());
  }, [version]);

  // Animation: continuous sweep angle + a blink clock for critical blips.
  const [sweepDeg, setSweepDeg] = useState(0);
  const [blink, setBlink] = useState(false);
  const rafRef = useRef<number | null>(null);
  const lastBlinkRef = useRef(0);

  useEffect(() => {
    if (!active) return;
    let mounted = true;
    const degPerMs = 360 / (sweepPeriodSec * 1000);
    const loop = (t: number) => {
      if (!mounted) return;
      setSweepDeg((t * degPerMs) % 360);
      if (t - lastBlinkRef.current > 300) {
        lastBlinkRef.current = t;
        setBlink((b) => !b);
      }
      rafRef.current = requestAnimationFrame(loop);
    };
    rafRef.current = requestAnimationFrame(loop);
    return () => {
      mounted = false;
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [active, sweepPeriodSec]);

  // Afterglow trail: a fan of wedge segments trailing the sweep line.
  const TRAIL_DEG = 70;
  const TRAIL_SEGMENTS = 14;
  const trail = useMemo(() => {
    const segs: { path: string; opacity: number }[] = [];
    const step = TRAIL_DEG / TRAIL_SEGMENTS;
    for (let i = 0; i < TRAIL_SEGMENTS; i++) {
      const a0 = sweepDeg - i * step;
      const a1 = sweepDeg - (i + 1) * step;
      const p0 = toXY(a0, 1);
      const p1 = toXY(a1, 1);
      segs.push({
        path: `M ${CX} ${CY} L ${p0.x} ${p0.y} A ${R} ${R} 0 0 0 ${p1.x} ${p1.y} Z`,
        opacity: 0.18 * (1 - i / TRAIL_SEGMENTS),
      });
    }
    return segs;
  }, [sweepDeg]);

  const sweepEnd = toXY(sweepDeg, 1);
  const rings = [0.25, 0.5, 0.75, 1];

  const style = size ? { width: size, height: size } : undefined;

  return (
    <div
      className={cn("relative", size ? "inline-block" : "w-full h-full", className)}
      style={style}
    >
      <svg
        viewBox={`0 0 ${VIEW} ${VIEW}`}
        width="100%"
        height="100%"
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label={`Banshee radar scope: ${emitters.length} hostile emitters detected`}
        style={{ display: "block" }}
      >
        <defs>
          <radialGradient id="banshee-vignette" cx="50%" cy="50%" r="50%">
            <stop offset="60%" stopColor="#0a0c10" stopOpacity={0} />
            <stop offset="100%" stopColor="#05070b" stopOpacity={0.85} />
          </radialGradient>
          <filter id="banshee-glow" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="3" result="b" />
            <feMerge>
              <feMergeNode in="b" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Scope face */}
        <circle cx={CX} cy={CY} r={R} fill="#0d111a" stroke={PHOSPHOR} strokeWidth={2} strokeOpacity={0.5} />
        <circle cx={CX} cy={CY} r={R + 14} fill="none" stroke={PHOSPHOR} strokeWidth={1} strokeOpacity={0.25} />

        {/* Range rings + km labels */}
        {rings.map((ring) => (
          <g key={ring}>
            <circle
              cx={CX}
              cy={CY}
              r={R * ring}
              fill="none"
              stroke={PHOSPHOR}
              strokeWidth={1}
              strokeOpacity={0.22}
              strokeDasharray={ring === 1 ? undefined : "3 7"}
            />
            <text
              x={CX + 6}
              y={CY - R * ring + 16}
              fill={PHOSPHOR}
              fillOpacity={0.5}
              fontSize={15}
              fontFamily="monospace"
            >
              {Math.round(rangeScaleKm * ring)}
            </text>
          </g>
        ))}

        {/* Radial spokes every 30° + bearing rose every 30° */}
        {Array.from({ length: 12 }).map((_, i) => {
          const deg = i * 30;
          const inner = toXY(deg, 0.06);
          const outer = toXY(deg, 1);
          const labelPos = toXY(deg, 1.085);
          return (
            <g key={deg}>
              <line
                x1={inner.x}
                y1={inner.y}
                x2={outer.x}
                y2={outer.y}
                stroke={PHOSPHOR}
                strokeWidth={1}
                strokeOpacity={i % 3 === 0 ? 0.28 : 0.14}
              />
              <text
                x={labelPos.x}
                y={labelPos.y}
                fill={PHOSPHOR}
                fillOpacity={0.65}
                fontSize={i % 3 === 0 ? 20 : 15}
                fontFamily="monospace"
                fontWeight={i % 3 === 0 ? 700 : 400}
                textAnchor="middle"
                dominantBaseline="central"
              >
                {deg === 0 ? "N" : deg === 90 ? "E" : deg === 180 ? "S" : deg === 270 ? "W" : String(deg).padStart(3, "0")}
              </text>
            </g>
          );
        })}

        {/* Fine bearing ticks every 10° */}
        {Array.from({ length: 36 }).map((_, i) => {
          if (i % 3 === 0) return null;
          const deg = i * 10;
          const a = toXY(deg, 0.97);
          const b = toXY(deg, 1);
          return <line key={deg} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={PHOSPHOR} strokeWidth={1} strokeOpacity={0.3} />;
        })}

        {/* Sweep afterglow trail + leading edge */}
        {active && (
          <>
            {trail.map((seg, i) => (
              <path key={i} d={seg.path} fill={PHOSPHOR} fillOpacity={seg.opacity} />
            ))}
            <line x1={CX} y1={CY} x2={sweepEnd.x} y2={sweepEnd.y} stroke={PHOSPHOR} strokeWidth={2.5} filter="url(#banshee-glow)" />
          </>
        )}

        {/* Emitter blips with phosphor persistence */}
        {active &&
          emitters.map((e) => {
            const level = threatLevelForMode(e.mode);
            const hex = threatHex(level);
            const norm = scopeRadius(e, rangeScaleKm);
            const { x, y } = toXY(e.bearingDeg, norm);
            const critical = e.mode === "lock";

            // Phosphor glow: brightest just after the sweep passes the blip,
            // decaying over the next half-revolution.
            const since = (sweepDeg - e.bearingDeg + 360) % 360;
            const persistence = Math.max(0.28, 1 - since / 200);
            const glow = critical ? (blink ? 1 : 0.5) : persistence;
            const inEnvelope = e.lethalRangeKm > 0 && e.rangeKm <= e.lethalRangeKm;

            return (
              <g key={e.id} opacity={glow} filter="url(#banshee-glow)">
                {critical && <circle cx={x} cy={y} r={20} fill="none" stroke={hex} strokeWidth={2.5} />}
                {inEnvelope && (
                  <circle cx={x} cy={y} r={12} fill="none" stroke={hex} strokeWidth={1.25} strokeDasharray="2 3" />
                )}
                {/* Bearing leader line from center for high threats */}
                {(critical || inEnvelope) && (
                  <line x1={CX} y1={CY} x2={x} y2={y} stroke={hex} strokeWidth={1} strokeOpacity={0.25} />
                )}
                <text x={x} y={y} fill={hex} fontSize={26} fontFamily="monospace" textAnchor="middle" dominantBaseline="central">
                  {platformGlyph(e.platform)}
                </text>
                <text x={x} y={y + 24} fill={hex} fontSize={14} fontFamily="monospace" textAnchor="middle" dominantBaseline="central">
                  {modeLabel(e.mode)}
                </text>
                <text x={x} y={y + 40} fill={hex} fillOpacity={0.7} fontSize={12} fontFamily="monospace" textAnchor="middle" dominantBaseline="central">
                  {e.label}
                </text>
              </g>
            );
          })}

        {/* Own-ship marker at center */}
        <g filter="url(#banshee-glow)">
          <path d={`M ${CX} ${CY - 16} L ${CX + 11} ${CY + 12} L ${CX} ${CY + 5} L ${CX - 11} ${CY + 12} Z`} fill={PHOSPHOR} />
        </g>

        {/* CRT vignette overlay */}
        <circle cx={CX} cy={CY} r={R} fill="url(#banshee-vignette)" pointerEvents="none" />

        {!active && (
          <text x={CX} y={CY + 60} fill={PHOSPHOR} fillOpacity={0.5} fontSize={22} fontFamily="monospace" textAnchor="middle">
            RWR OFFLINE
          </text>
        )}
      </svg>
    </div>
  );
}
