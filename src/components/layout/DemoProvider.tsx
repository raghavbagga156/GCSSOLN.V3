"use client";

import { useEffect } from "react";
import { useSettingsStore } from "@/stores/settings-store";
import { useFleetStore } from "@/stores/fleet-store";
import { useDroneManager } from "@/stores/drone-manager";
import { useAgentConnectionStore } from "@/stores/agent-connection-store";
import { useAgentSystemStore } from "@/stores/agent-system-store";
import { usePairingStore, type PairedDrone } from "@/stores/pairing-store";
import { useCommandFleetStore, type CommandCloudStatus } from "@/stores/command-fleet-store";
import { useNodeRegistryStore } from "@/stores/node-registry";
import { useGcsLocationStore } from "@/stores/gcs-location-store";
import { DEFAULT_CENTER } from "@/lib/map-constants";

const DEMO_AGENTS: PairedDrone[] = [
  {
    _id: "demo-agent-alpha",
    userId: "demo",
    deviceId: "demo-alpha",
    name: "Alpha Scout",
    apiKey: "demo",
    agentVersion: "0.9.10",
    board: "Reference Companion",
    tier: 3,
    os: "Linux",
    lastIp: "127.0.0.1",
    lastSeen: Date.now(),
    fcConnected: true,
    pairedAt: Date.now() - 86_400_000,
  },
  {
    _id: "demo-agent-bravo",
    userId: "demo",
    deviceId: "demo-bravo",
    name: "Bravo Survey",
    apiKey: "demo",
    agentVersion: "0.9.10",
    board: "Reference Companion",
    tier: 2,
    os: "Linux",
    lastIp: "127.0.0.1",
    lastSeen: Date.now(),
    fcConnected: true,
    pairedAt: Date.now() - 72_000_000,
  },
  {
    _id: "demo-agent-charlie",
    userId: "demo",
    deviceId: "demo-charlie",
    name: "Charlie Relay",
    apiKey: "demo",
    agentVersion: "0.9.10",
    board: "Ground Node",
    tier: 2,
    os: "Linux",
    lastIp: "127.0.0.1",
    lastSeen: Date.now() - 30_000,
    fcConnected: false,
    pairedAt: Date.now() - 60_000_000,
  },
  {
    _id: "demo-agent-delta",
    userId: "demo",
    deviceId: "demo-delta",
    name: "Delta Offline",
    apiKey: "demo",
    agentVersion: "0.9.8",
    board: "Reference Companion",
    tier: 1,
    os: "Linux",
    lastIp: "127.0.0.1",
    lastSeen: Date.now() - 120_000,
    fcConnected: false,
    pairedAt: Date.now() - 48_000_000,
  },
];

export function DemoProvider() {
  const demoMode = useSettingsStore((s) => s.demoMode);
  const hasHydrated = useSettingsStore((s) => s._hasHydrated);

  useEffect(() => {
    if (!hasHydrated || !demoMode) return;

    let mounted = true;
    let engine:
      | {
          start: (ms: number) => void;
          stop: () => void;
          setBaseLocation: (lat: number, lon: number) => void;
        }
      | undefined;
    let unsubLocation: (() => void) | undefined;

    import("@/mock/engine").then((mod) => {
      if (!mounted) return;
      engine = mod.mockEngine;
      engine.start(200);

      // Anchor the parked demo fleet to the operator's real location. Use a
      // fix we already have; otherwise watch for the first one. Robust to
      // denied / unavailable geolocation — the engine keeps DEFAULT_CENTER.
      const applyBase = (lat: number, lon: number) => engine?.setBaseLocation(lat, lon);
      const existing = useGcsLocationStore.getState().position;
      if (existing) {
        applyBase(existing.lat, existing.lon);
      } else {
        unsubLocation = useGcsLocationStore.subscribe((s) => {
          if (s.position) {
            applyBase(s.position.lat, s.position.lon);
            unsubLocation?.();
            unsubLocation = undefined;
          }
        });
        // Make sure the geolocation watch is running even if the settings
        // bridge hasn't mounted yet (safe to call repeatedly — startWatching
        // guards against duplicate watchers).
        void useGcsLocationStore.getState().initLocation();
      }
    });

    // Banshee threat radar (RWR) demo emitter feed. Dynamic-imported so the
    // simulator never loads in production code paths.
    let bansheeSim: { start: (ms: number) => void; stop: () => void } | undefined;
    import("@/lib/radar/banshee-sim").then((mod) => {
      if (!mounted) return;
      bansheeSim = mod.bansheeSim;
      bansheeSim.start(500);
    });

    // SDR spectrum monitor demo source (same dynamic-import pattern).
    let sdrSim: { start: (ms: number) => void; stop: () => void } | undefined;
    import("@/lib/sdr/sdr-sim").then((mod) => {
      if (!mounted) return;
      sdrSim = mod.sdrSim;
      sdrSim.start(250);
    });

    // Auto-connect the agent store in demo mode
    useAgentConnectionStore.getState().connect("mock://demo");
    usePairingStore.getState().setPairedDrones(DEMO_AGENTS);

    const updateCommandFleetDemo = () => {
      const now = Date.now();
      // Park the cloud nodes on a small ring around the operator's location
      // (or DEFAULT_CENTER until a fix arrives). Nothing moves — standby.
      const loc = useGcsLocationStore.getState().position;
      const baseLat = loc?.lat ?? DEFAULT_CENTER[0];
      const baseLon = loc?.lon ?? DEFAULT_CENTER[1];
      const lonScale = Math.max(0.2, Math.cos((baseLat * Math.PI) / 180));
      const statuses: CommandCloudStatus[] = DEMO_AGENTS.map((agent, index) => {
        const age = index === 2 ? 30_000 : index === 3 ? 120_000 : 0;
        const ang = index * (Math.PI / 2) + 0.9;
        const ringDeg = 0.001; // ~110 m
        return {
          deviceId: agent.deviceId,
          version: agent.agentVersion,
          uptimeSeconds: 7_200 + index * 900,
          boardName: agent.board,
          boardTier: agent.tier,
          boardSoc: index === 2 ? "ground-node" : "companion",
          boardArch: "arm64",
          cpuPercent: 28 + index * 11,
          memoryPercent: 42 + index * 7,
          diskPercent: 31 + index * 4,
          temperature: 44 + index * 2,
          fcConnected: !!agent.fcConnected,
          fcPort: agent.fcConnected ? "/dev/ttyACM0" : "",
          fcBaud: agent.fcConnected ? 115200 : 0,
          services: [
            { name: "ados-api", status: index === 3 ? "stopped" : "running" },
            { name: "ados-mavlink", status: agent.fcConnected ? "running" : "stopped" },
            { name: "ados-video", status: index < 2 ? "stopped" : "stopped" },
          ],
          lastIp: agent.lastIp,
          videoState: "stopped",
          videoWhepPort: 0,
          mavlinkWsPort: agent.fcConnected ? 8765 : 0,
          telemetry: {
            armed: false,
            mode: "",
            position: {
              lat: baseLat + ringDeg * Math.cos(ang),
              lon: baseLon + (ringDeg / lonScale) * Math.sin(ang),
              alt_rel: 0,
              heading: (80 + index * 30) % 360,
            },
            velocity: {
              groundspeed: 0,
            },
            battery: {
              voltage: 15.8 - index * 0.4,
              remaining: Math.max(18, 86 - index * 17),
            },
            gps: {
              fix_type: index < 2 ? 3 : 0,
              satellites: index < 2 ? 16 - index : 0,
            },
            last_update: now - age,
          },
          updatedAt: now - age,
        };
      });
      useCommandFleetStore.getState().setCloudStatuses(statuses);
      for (const status of statuses) {
        if (status.telemetry) {
          useCommandFleetStore.getState().setTelemetry(status.deviceId, status.telemetry);
        }
      }
      usePairingStore.getState().setPairedDrones(
        DEMO_AGENTS.map((agent, index) => ({
          ...agent,
          lastSeen: now - (index === 2 ? 30_000 : index === 3 ? 120_000 : 0),
        })),
      );
    };

    updateCommandFleetDemo();
    const demoFleetInterval = setInterval(updateCommandFleetDemo, 2000);

    return () => {
      mounted = false;
      unsubLocation?.();
      clearInterval(demoFleetInterval);
      engine?.stop();
      bansheeSim?.stop();
      sdrSim?.stop();
      useAgentConnectionStore.getState().disconnect();
      // `disconnect()` already clears the agent system store, but call
      // it again explicitly so a future refactor of the connection store
      // can't silently re-introduce a stale mock status on the screen.
      useAgentSystemStore.getState().clear();
      useDroneManager.getState().clear();
      useFleetStore.getState().setDrones([]);
      useFleetStore.getState().clearAlerts();
      usePairingStore.getState().clear();
      useCommandFleetStore.getState().clear();
      // The demo seeds the node registry (the single fleet write target);
      // clear it too so toggling demo off leaves no ghost rows for the
      // FleetProjectionBridge to re-project.
      useNodeRegistryStore.getState().clear();
    };
  }, [demoMode, hasHydrated]);

  return null;
}
