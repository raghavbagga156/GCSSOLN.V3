/**
 * @module use-gcs-location
 * @description Lifecycle bridge between settings-store `locationEnabled` preference
 * and gcs-location-store runtime. Mount once in CommandShell. Also surfaces
 * operator-facing feedback: a one-time confirmation with the achieved accuracy
 * on first fix, and actionable guidance when the browser/OS won't provide one.
 * @license GPL-3.0-only
 */

"use client";

import { useEffect, useRef } from "react";
import { useSettingsStore } from "@/stores/settings-store";
import { useGcsLocationStore } from "@/stores/gcs-location-store";
import { useToast } from "@/components/ui/toast";

export function useGcsLocation() {
  const locationEnabled = useSettingsStore((s) => s.locationEnabled);
  const hasHydrated = useSettingsStore((s) => s._hasHydrated);
  const permission = useGcsLocationStore((s) => s.permission);
  const position = useGcsLocationStore((s) => s.position);
  const { toast } = useToast();

  const acquiredRef = useRef(false);
  const notifiedPermRef = useRef<string | null>(null);

  useEffect(() => {
    if (!hasHydrated) return;

    if (locationEnabled) {
      useGcsLocationStore.getState().initLocation();
    } else {
      useGcsLocationStore.getState().stopWatching();
    }
  }, [locationEnabled, hasHydrated]);

  // Stop watching if permission gets externally revoked
  useEffect(() => {
    if (permission === "denied") {
      useGcsLocationStore.getState().stopWatching();
    }
  }, [permission]);

  // First successful fix — confirm to the operator with the achieved accuracy.
  useEffect(() => {
    if (locationEnabled && position && !acquiredRef.current) {
      acquiredRef.current = true;
      toast(`Location locked — accuracy ±${Math.round(position.accuracy)} m`, "success");
    }
    if (!position) acquiredRef.current = false;
  }, [locationEnabled, position, toast]);

  // Actionable guidance when the browser/OS won't give us a fix.
  useEffect(() => {
    if (!locationEnabled) return;
    if (permission === notifiedPermRef.current) return;
    if (permission === "denied") {
      notifiedPermRef.current = "denied";
      toast(
        "Location blocked. Click the location icon in your browser's address bar, allow it, then reload.",
        "error",
      );
    } else if (permission === "unavailable") {
      notifiedPermRef.current = "unavailable";
      toast(
        "No location source. Turn on Windows Location (Settings → Privacy & security → Location) for precise positioning.",
        "warning",
      );
    } else {
      notifiedPermRef.current = permission;
    }
  }, [locationEnabled, permission, toast]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      useGcsLocationStore.getState().stopWatching();
    };
  }, []);
}
