/**
 * @module SpectrumAnalyzer
 * @description Canvas renderer for the SDR Spectrum Monitor: a live power
 * spectrum across the top and a scrolling waterfall (spectrogram, newest at
 * top) below. Reads ring-buffered frames from the sdr-store and repaints on
 * each new frame. DPR-aware and themed to the app palette.
 * @license GPL-3.0-only
 */
"use client";

import { useEffect, useRef } from "react";
import { useSdrStore } from "@/stores/sdr-store";
import { NOISE_FLOOR_DBM, POWER_MAX_DBM, powerToRgb } from "@/lib/sdr/sdr-types";
import { cn } from "@/lib/utils";

export function SpectrumAnalyzer({ className }: { className?: string }) {
  const version = useSdrStore((s) => s._version);
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const offRef = useRef<HTMLCanvasElement | null>(null);
  const dimsRef = useRef({ w: 0, h: 0, dpr: 1 });

  function draw() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const { w, h, dpr } = dimsRef.current;
    if (w === 0 || h === 0) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const st = useSdrStore.getState();
    const frames = st.frames.toArray();
    const band = st.band;

    ctx.fillStyle = "#0a0c10";
    ctx.fillRect(0, 0, w, h);

    const specH = Math.floor(h * 0.42);
    const wfTop = specH + 1;
    const wfH = h - wfTop;

    // --- spectrum dB grid ---
    const dbTop = POWER_MAX_DBM;
    const dbBot = NOISE_FLOOR_DBM - 3;
    const yForDb = (db: number) => specH - ((db - dbBot) / (dbTop - dbBot)) * specH;
    ctx.strokeStyle = "rgba(148,165,180,0.10)";
    ctx.fillStyle = "#5d6878";
    ctx.font = "10px JetBrains Mono, monospace";
    ctx.lineWidth = 1;
    for (let db = -100; db <= -20; db += 20) {
      const y = yForDb(db);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
      ctx.fillText(`${db}`, 2, y - 2);
    }

    // --- center marker ---
    ctx.strokeStyle = "rgba(148,165,180,0.22)";
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(w / 2, 0);
    ctx.lineTo(w / 2, specH);
    ctx.stroke();
    ctx.setLineDash([]);

    // --- spectrum trace (latest frame) ---
    const latest = frames[frames.length - 1];
    if (latest && latest.bins.length) {
      const bins = latest.bins;
      const n = bins.length;
      const xFor = (i: number) => (i / (n - 1)) * w;
      const yFor = (i: number) => Math.max(0, Math.min(specH, yForDb(bins[i])));

      ctx.beginPath();
      ctx.moveTo(0, specH);
      for (let i = 0; i < n; i++) ctx.lineTo(xFor(i), yFor(i));
      ctx.lineTo(w, specH);
      ctx.closePath();
      ctx.fillStyle = "rgba(59,130,246,0.14)";
      ctx.fill();

      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const x = xFor(i);
        const y = yFor(i);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = "#3b82f6";
      ctx.lineWidth = 1.25;
      ctx.stroke();
    }

    // --- waterfall ---
    if (frames.length) {
      const n = frames[0].bins.length;
      const rows = frames.length;
      let off = offRef.current;
      if (!off) {
        off = document.createElement("canvas");
        offRef.current = off;
      }
      off.width = n;
      off.height = rows;
      const octx = off.getContext("2d");
      if (octx) {
        const img = octx.createImageData(n, rows);
        for (let r = 0; r < rows; r++) {
          // Newest frame at the top of the waterfall.
          const frame = frames[rows - 1 - r];
          const fbins = frame.bins;
          for (let i = 0; i < n; i++) {
            const [cr, cg, cb] = powerToRgb(fbins[i]);
            const idx = (r * n + i) * 4;
            img.data[idx] = cr;
            img.data[idx + 1] = cg;
            img.data[idx + 2] = cb;
            img.data[idx + 3] = 255;
          }
        }
        octx.putImageData(img, 0, 0);
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(off, 0, wfTop, w, wfH);
      }
    }

    // --- separator + frequency axis ---
    ctx.strokeStyle = "rgba(148,165,180,0.18)";
    ctx.beginPath();
    ctx.moveTo(0, specH + 0.5);
    ctx.lineTo(w, specH + 0.5);
    ctx.stroke();

    ctx.fillStyle = "#9aa5b4";
    ctx.font = "10px JetBrains Mono, monospace";
    const start = band.centerMhz - band.spanMhz / 2;
    for (let k = 0; k <= 4; k++) {
      const frac = k / 4;
      const mhz = start + band.spanMhz * frac;
      const x = frac * w;
      ctx.textAlign = k === 0 ? "left" : k === 4 ? "right" : "center";
      ctx.fillText(mhz >= 1000 ? mhz.toFixed(1) : mhz.toFixed(2), x === 0 ? 2 : x === w ? w - 2 : x, h - 3);
    }
    ctx.textAlign = "left";
  }

  // Size the canvas to its container (DPR-aware) and repaint on resize.
  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const ro = new ResizeObserver(() => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = wrap.clientWidth;
      const h = wrap.clientHeight;
      canvas.width = Math.max(1, Math.floor(w * dpr));
      canvas.height = Math.max(1, Math.floor(h * dpr));
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      dimsRef.current = { w, h, dpr };
      draw();
    });
    ro.observe(wrap);
    return () => ro.disconnect();
  }, []);

  // Repaint whenever a new frame arrives.
  useEffect(() => {
    draw();
  }, [version]);

  return (
    <div ref={wrapRef} className={cn("relative overflow-hidden border border-border-default bg-bg-primary", className)}>
      <canvas ref={canvasRef} className="block" />
    </div>
  );
}
