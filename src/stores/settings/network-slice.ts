/**
 * Network slice for the persisted settings store. Owns connection-time
 * preferences: auto-reconnect on transport drop, auto-connect to last
 * device on page load, GCS-side location-sharing toggle.
 *
 * @license GPL-3.0-only
 */

import type { SettingsSliceFactory, SettingsStoreState } from "./types";

export const networkDefaults: Partial<SettingsStoreState> = {
  autoReconnect: true,
  autoConnectOnLoad: true,
  // V3: detect the operator's location on open by default (Vyorius-style).
  // The GCS centers the map on the operator and parks the aircraft at home.
  // Robust to denial — the map falls back to DEFAULT_CENTER when no fix.
  locationEnabled: true,
};

export const createNetworkActions: SettingsSliceFactory<
  Pick<
    SettingsStoreState,
    "setAutoReconnect" | "setAutoConnectOnLoad" | "setLocationEnabled"
  >
> = (set) => ({
  setAutoReconnect: (autoReconnect) => set({ autoReconnect }),
  setAutoConnectOnLoad: (autoConnectOnLoad) => set({ autoConnectOnLoad }),
  setLocationEnabled: (locationEnabled) => set({ locationEnabled }),
});
