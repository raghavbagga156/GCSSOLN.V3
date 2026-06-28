/**
 * MockFlightEngine : Core simulation loop for demo mode.
 *
 * Writes directly to Zustand stores at a fixed tick rate. Components consume
 * store data identically whether mock or real.
 *
 * V3 "standby at home" behavior
 * -----------------------------
 * Demo drones do NOT auto-fly. They are anchored to the operator's location
 * (set via {@link MockFlightEngine.setBaseLocation} from the detected GPS fix,
 * falling back to `DEFAULT_CENTER`) and hold their position on the ground —
 * disarmed and idle — until the operator commands them. The primary drone
 * (`alpha-1`, index 0) sits exactly on the operator; the rest spread on a
 * small ring around it. This replaces the previous auto-flying demo so the GCS
 * opens centered on the operator with the aircraft parked at home.
 *
 * Each drone still gets a MockProtocol + MockTransport registered in
 * DroneManager via addDrone(), so the Configure tab, Flight Logs, and every
 * panel that depends on getSelectedProtocol() continue to work.
 */

import { DEMO_DRONES, type DemoDroneConfig } from "./drones";
import { MockProtocol } from "./mock-protocol";
import { INavMockProtocol } from "./inav-mock-protocol";
import { INAV_WP_ACTION, INAV_WP_FLAG_LAST } from "@/lib/protocol/msp/msp-decoders-inav";
import { MockTransport } from "./mock-transport";
import { BOOT_MESSAGES } from "./status-messages";
import { emitStandbyTelemetry } from "./engine-telemetry";
import { useFleetStore } from "@/stores/fleet-store";
import { useDroneStore } from "@/stores/drone-store";
import { useDroneManager } from "@/stores/drone-manager";
import { useDroneMetadataStore } from "@/stores/drone-metadata-store";
import {
  useNodeRegistryStore,
  resolveNodeId,
} from "@/stores/node-registry";
import { DEFAULT_CENTER } from "@/lib/map-constants";

/** Demo node id for a config id (the canonical `node:<id>`). */
const nid = (id: string): string => resolveNodeId(id);

type FcTelemetry = Parameters<
  ReturnType<typeof useNodeRegistryStore.getState>["updateFcTelemetry"]
>[1];

interface DroneSimState {
  /** Stable index into the fleet — drives the home-ring placement. */
  index: number;
  config: DemoDroneConfig;
  battery: number;
  tickCount: number;
  protocol: MockProtocol | INavMockProtocol;
  transport: MockTransport;
  /** Fixed parked heading, deg. */
  heading: number;
}

class MockFlightEngine {
  private intervalId: ReturnType<typeof setInterval> | null = null;
  private states: DroneSimState[] = [];
  private tickRate = 200;
  private running = false;
  /** Operator/home anchor for the demo fleet. Null → DEFAULT_CENTER. */
  private base: { lat: number; lon: number } | null = null;

  constructor() {
    this.states = DEMO_DRONES.map((cfg, i) => {
      const protocol = cfg.firmwareTag === "inav-copter"
        ? new INavMockProtocol({
            vehicleClass: "copter",
            missionWaypoints: [
              { number: 1, action: INAV_WP_ACTION.WAYPOINT,  lat: 12.925, lon: 77.600, altitude: 50, p1: 0, p2: 0, p3: 0, flag: 0 },
              { number: 2, action: INAV_WP_ACTION.WAYPOINT,  lat: 12.927, lon: 77.603, altitude: 55, p1: 0, p2: 0, p3: 0, flag: 0 },
              { number: 3, action: INAV_WP_ACTION.WAYPOINT,  lat: 12.929, lon: 77.600, altitude: 50, p1: 0, p2: 0, p3: 0, flag: 0 },
              { number: 4, action: INAV_WP_ACTION.JUMP,      lat: 0,      lon: 0,      altitude: 0,  p1: 1, p2: 2, p3: 0, flag: 0 },
              { number: 5, action: INAV_WP_ACTION.WAYPOINT,  lat: 12.927, lon: 77.597, altitude: 55, p1: 0, p2: 0, p3: 0, flag: 0 },
              { number: 6, action: INAV_WP_ACTION.RTH,       lat: 0,      lon: 0,      altitude: 0,  p1: 0, p2: 0, p3: 0, flag: INAV_WP_FLAG_LAST },
            ],
            safehomes: [
              { index: 0, enabled: true,  lat: 12.925, lon: 77.600 },
              { index: 1, enabled: false, lat: 12.930, lon: 77.605 },
            ],
            geozones: [
              { index: 0, enabled: true, shape: 1, type: 1, minAltitude: 0, maxAltitude: 12000, lat: 12.927, lon: 77.601, radius: 30000 },
            ],
          })
        : cfg.firmwareTag === "inav-plane"
        ? new INavMockProtocol({
            vehicleClass: "plane",
            missionWaypoints: [
              { number: 1, action: INAV_WP_ACTION.WAYPOINT, lat: 12.920, lon: 77.595, altitude: 80, p1: 0, p2: 0, p3: 0, flag: 0 },
              { number: 2, action: INAV_WP_ACTION.WAYPOINT, lat: 12.924, lon: 77.600, altitude: 85, p1: 0, p2: 0, p3: 0, flag: 0 },
              { number: 3, action: INAV_WP_ACTION.WAYPOINT, lat: 12.920, lon: 77.605, altitude: 80, p1: 0, p2: 0, p3: 0, flag: 0 },
              { number: 4, action: INAV_WP_ACTION.LAND,     lat: 12.920, lon: 77.595, altitude: 0,  p1: 0, p2: 0, p3: 0, flag: INAV_WP_FLAG_LAST },
            ],
            geozones: [
              { index: 0, enabled: true, shape: 0, type: 0, minAltitude: 0, maxAltitude: 5000,
                vertices: [
                  { lat: 12.916, lon: 77.593 }, { lat: 12.924, lon: 77.593 },
                  { lat: 12.924, lon: 77.607 }, { lat: 12.916, lon: 77.607 },
                ] },
            ],
          })
        : new MockProtocol(cfg.id === 'delta' ? 'px4' : 'ardupilot-copter');

      return {
        index: i,
        config: cfg,
        battery: cfg.batteryStart,
        tickCount: 0,
        protocol,
        transport: new MockTransport(),
        heading: (i * 47) % 360,
      };
    });
  }

  /**
   * Anchor the demo fleet to the operator's location. Index 0 (`alpha-1`)
   * sits exactly on it; the others spread on a small ring. Safe to call
   * before or after {@link start}; a call after start re-homes the fleet on
   * the next tick (and immediately re-seeds so the move isn't delayed).
   */
  setBaseLocation(lat: number, lon: number): void {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
    this.base = { lat, lon };
    if (this.running) this.seedFleet(Date.now());
  }

  /** Resolved home for a drone: operator anchor (idx 0) or a point on the ring. */
  private homeFor(index: number): { lat: number; lon: number } {
    const baseLat = this.base?.lat ?? DEFAULT_CENTER[0];
    const baseLon = this.base?.lon ?? DEFAULT_CENTER[1];
    if (index === 0) return { lat: baseLat, lon: baseLon };
    const ringDeg = 0.0007; // ~75 m
    const ang = (index - 1) * (Math.PI / 3) + 0.4; // up to six around the ring
    const latRad = (baseLat * Math.PI) / 180;
    const lonScale = Math.max(0.2, Math.cos(latRad));
    return {
      lat: baseLat + ringDeg * Math.cos(ang),
      lon: baseLon + (ringDeg / lonScale) * Math.sin(ang),
    };
  }

  start(intervalMs = 200): void {
    if (this.running) return;
    this.tickRate = intervalMs;
    this.running = true;

    const now = Date.now();

    // Seed the canonical node registry (the single fleet-identity write
    // target). FleetProjectionBridge projects the registry into the fleet
    // list, so a direct fleet write would be clobbered. Each demo drone gets
    // `"local"` presence + an attached FC + a standby telemetry seed so it
    // renders once, parked at home.
    this.seedFleet(now);

    const metadataStore = useDroneMetadataStore.getState();
    const thirtyDaysAgo = now - 30 * 24 * 60 * 60 * 1000;
    for (const cfg of DEMO_DRONES) {
      // Metadata is keyed by the fleet row id (the node id), so the drone
      // card's `profiles[drone.id]` display-name lookup resolves.
      metadataStore.ensureProfile(nid(cfg.id), {
        displayName: cfg.name, serial: `ALT-${cfg.id.toUpperCase()}`,
        computeModule: "RPi CM4", weightClass: "Micro",
        totalFlights: 47,
        totalHours: 23.4,
        enrolledAt: thirtyDaysAgo,
      });
    }

    useDroneStore.getState().selectDrone(nid("alpha-1"));

    const droneManager = useDroneManager.getState();
    for (const state of this.states) {
      const cfg = state.config;
      // Preserve the original managed-drone set: the flyers (now parked) plus
      // `delta`. Grounded `charlie` stays a fleet row without a managed proto.
      if (cfg.pathIndex < 0 && cfg.id !== 'delta') continue;
      const vehicleInfo = state.protocol.getVehicleInfo();
      droneManager.addDrone(nid(cfg.id), cfg.name, state.protocol, state.transport, vehicleInfo,
        { type: "websocket", url: "mock://demo" });
    }

    droneManager.selectDrone(nid("alpha-1"));

    const selectedState = this.states.find((s) => s.config.id === "alpha-1");
    if (selectedState && selectedState.protocol instanceof MockProtocol) {
      for (const msg of BOOT_MESSAGES) {
        selectedState.protocol.emitStatusText(msg.severity, msg.text);
      }
    }

    this.intervalId = setInterval(() => this.tick(), this.tickRate);
  }

  /** Re-seed every drone's presence + standby telemetry at its current home. */
  private seedFleet(now: number): void {
    const registry = useNodeRegistryStore.getState();
    for (const state of this.states) {
      const cfg = state.config;
      const id = nid(cfg.id);
      registry.upsertPresence(
        id,
        {
          deviceId: cfg.id,
          name: cfg.name,
          profile: "drone",
          cloudPosture: "local",
          cloudDeviceId: cfg.id,
          lastHeartbeat: now,
        },
        "local",
      );
      registry.attachFc(id, id);
      registry.updateFcTelemetry(id, this.standbyTelemetry(state, now));
    }
  }

  /**
   * Full FC telemetry snapshot for a drone parked at home: disarmed, idle,
   * on the ground (alt 0), zero speed, with a solid GPS fix (except the
   * offline `maintenance` drone, which reports no fix).
   */
  private standbyTelemetry(state: DroneSimState, now: number): FcTelemetry {
    const cfg = state.config;
    const home = this.homeFor(state.index);
    const offline = cfg.status === "maintenance";
    return {
      status: offline ? "maintenance" : "idle",
      flightMode: cfg.flightMode,
      armState: "disarmed",
      healthScore: cfg.healthScore,
      lastHeartbeat: now,
      position: {
        timestamp: now,
        lat: home.lat,
        lon: home.lon,
        alt: 0,
        relativeAlt: 0,
        heading: state.heading,
        groundSpeed: 0,
        airSpeed: 0,
        climbRate: 0,
      },
      battery: {
        timestamp: now,
        voltage: 22.2 * (state.battery / 100),
        current: 0,
        remaining: state.battery,
        consumed: (100 - state.battery) * 22,
      },
      gps: {
        timestamp: now,
        fixType: offline ? 0 : 3,
        satellites: offline ? 0 : 17,
        hdop: 0.9,
        lat: home.lat,
        lon: home.lon,
        alt: 10,
      },
    };
  }

  stop(): void {
    if (this.intervalId) { clearInterval(this.intervalId); this.intervalId = null; }
    this.running = false;
  }

  tick(): void {
    const registry = useNodeRegistryStore.getState();
    const fleetStore = useFleetStore.getState();
    const selectedId = useDroneStore.getState().selectedId;
    const now = Date.now();

    for (const state of this.states) {
      state.tickCount++;
      const cfg = state.config;
      const offline = cfg.status === "maintenance";
      const home = this.homeFor(state.index);

      // Hold at home. Re-emit each tick so a late GPS rebase
      // (setBaseLocation) re-homes the fleet and the reads stay fresh — but
      // position never advances, so nothing moves on the map.
      const position = {
        timestamp: now,
        lat: home.lat,
        lon: home.lon,
        alt: 0,
        relativeAlt: 0,
        heading: state.heading,
        groundSpeed: 0,
        airSpeed: 0,
        climbRate: 0,
      };
      const battery = {
        timestamp: now,
        voltage: 22.2 * (state.battery / 100),
        current: 0,
        remaining: state.battery,
        consumed: (100 - state.battery) * 22,
      };
      const gps = {
        timestamp: now,
        fixType: offline ? 0 : 3,
        satellites: offline ? 0 : 17,
        hdop: 0.9,
        lat: home.lat,
        lon: home.lon,
        alt: 10,
      };

      registry.updateFcTelemetry(nid(cfg.id), {
        lastHeartbeat: now,
        position,
        battery,
        gps,
      });

      // Keep the selected drone's HUD populated with a truthful standby
      // picture (level attitude, zero speed, healthy sensors, disarmed).
      if (nid(cfg.id) === selectedId && state.protocol instanceof MockProtocol && !offline) {
        emitStandbyTelemetry({
          tickCount: state.tickCount,
          protocol: state.protocol,
          position,
          battery,
          gps,
          heading: state.heading,
          batteryPct: state.battery,
          flightMode: cfg.flightMode,
        });
      }
    }

    fleetStore.touch();
  }

  isRunning(): boolean {
    return this.running;
  }
}

/** Singleton mock engine instance. */
export const mockEngine = new MockFlightEngine();
