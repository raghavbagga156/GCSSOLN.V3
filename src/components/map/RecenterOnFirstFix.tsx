/**
 * @module RecenterOnFirstFix
 * @description Recenters a Leaflet map onto the operator's location the first
 * time a GPS fix arrives. `MapContainer`'s `center` prop is only the initial
 * value, so an async geolocation fix would otherwise never move the view. This
 * fires exactly once per mount, and only for maps that rely on the default
 * center (the dashboard) — explicit-center maps (e.g. the planner) opt out via
 * `enabled={false}`. Robust: does nothing until location is enabled and a fix
 * exists.
 * @license GPL-3.0-only
 */

"use client";

import { useEffect, useRef } from "react";
import { useMap } from "react-leaflet";
import { useGcsLocationStore } from "@/stores/gcs-location-store";
import { useSettingsStore } from "@/stores/settings-store";

interface RecenterOnFirstFixProps {
  /** Only recenter maps using the default center; explicit-center maps pass false. */
  enabled?: boolean;
  /** Minimum zoom to apply on the first recenter. */
  zoom?: number;
}

export function RecenterOnFirstFix({ enabled = true, zoom = 16 }: RecenterOnFirstFixProps) {
  const map = useMap();
  const locationEnabled = useSettingsStore((s) => s.locationEnabled);
  const position = useGcsLocationStore((s) => s.position);
  const doneRef = useRef(false);

  useEffect(() => {
    if (!enabled || doneRef.current) return;
    if (!locationEnabled || !position) return;
    doneRef.current = true;
    map.setView([position.lat, position.lon], Math.max(map.getZoom(), zoom), {
      animate: true,
      duration: 0.6,
    });
  }, [enabled, locationEnabled, position, map, zoom]);

  return null;
}
