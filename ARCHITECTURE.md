# Altnautica Command — System Architecture

> **Open-source, browser-based Ground Control Station (GCS) for software-defined drones.**
> ArduPilot · PX4 · Betaflight · iNav — one unified `DroneProtocol` adapter, in the browser.
>
> Next.js 16 · React 19 · Zustand 5 · TypeScript (strict) · Electron 41 · Convex (optional cloud)
> ~98K LOC TypeScript · ~60 FC panels · 83 MAVLink decoders · 65 iNav decoders · ~64 ring-buffered stores

---

## Table of contents

1. [System context (the whole ecosystem)](#1-system-context)
2. [Connection modes — local-first vs cloud](#2-connection-modes)
3. [Browser application — layered architecture](#3-browser-application-layered-architecture)
4. [The protocol stack (the heart of the system)](#4-the-protocol-stack)
5. [Transport layer](#5-transport-layer)
6. [Telemetry data flow — bytes to pixels](#6-telemetry-data-flow)
7. [Cloud relay topology](#7-cloud-relay-topology)
8. [Command queue lifecycle](#8-command-queue-lifecycle)
9. [Convex data model](#9-convex-data-model)
10. [Firmware flashing pipeline](#10-firmware-flashing-pipeline)
11. [Mission planning pipeline](#11-mission-planning-pipeline)
12. [Desktop (Electron) process model](#12-desktop-electron-process-model)
13. [Deployment topology](#13-deployment-topology)
14. [Module map](#14-module-map)

---

## 1. System context

The 30,000-foot view: a browser GCS at the center, talking to drones either **directly** (field mode) or **through a cloud relay** (fleet mode), pairing with the Rust onboard **ADOS Drone Agent**, and drawing on a handful of optional external services.

```mermaid
graph TB
    OP(["👤 Operator<br/>browser or desktop app"])

    subgraph EDGE["🛩️  THE AIRCRAFT / GROUND NODE"]
        AGENT["🤖 ADOS Drone Agent<br/><i>Rust onboard companion</i><br/>long-range link · HD video · mesh · plugins"]
        FC["🚁 Flight Controller<br/>ArduPilot · PX4 · Betaflight · iNav<br/><i>MAVLink v2 / MSP v1·v2</i>"]
        PERIPH["🔌 Peripherals<br/>GPS · IMU · baro · camera<br/>WFB radio · CAN/DroneCAN nodes"]
    end

    subgraph APP["🖥️  ALTNAUTICA COMMAND  (Next.js 16, port 4000)"]
        GCS["Browser GCS<br/>React 19 · Zustand · Leaflet · Cesium"]
        DESK["Electron 41 wrapper<br/><i>(native WebSerial/WebUSB distribution)</i>"]
    end

    subgraph RELAY["☁️  CLOUD RELAY  (optional · self-hostable end-to-end)"]
        CONVEX["Convex backend<br/>auth · fleet · missions · pairing<br/>plugins · signing keys · ADS-B"]
        MQTT["MQTT broker (Mosquitto)<br/>+ MQTT→Convex bridge<br/><i>via Cloudflare Tunnel :9001</i>"]
        VIDEO["Video relay<br/>RTSP/WHEP → WebSocket fMP4 (ffmpeg)"]
    end

    subgraph EXT["🌐  EXTERNAL SERVICES  (all optional)"]
        ELEV["Open Elevation<br/><i>terrain following</i>"]
        CESIUM["Cesium Ion<br/><i>3D tiles + imagery</i>"]
        GROQ["Groq LLM<br/><i>AI PID tuning</i>"]
        GH["GitHub API<br/><i>PX4 firmware releases</i>"]
        TILES["Map tile providers<br/><i>OSM / ArcGIS / satellite</i>"]
    end

    OP --> GCS
    OP --> DESK
    DESK -. embeds .-> GCS

    GCS == "① direct: WebSerial (USB)" ==> FC
    GCS == "① direct: WebSocket (MAVLink)" ==> FC
    GCS == "① direct: HTTP/WS (LAN)" ==> AGENT
    GCS == "② cloud: reactive queries" ==> CONVEX
    GCS == "② cloud: MQTT (telemetry)" ==> MQTT
    GCS == "② cloud: fMP4 video" ==> VIDEO

    AGENT --- FC
    AGENT --- PERIPH
    AGENT -- "heartbeat + telemetry" --> MQTT
    AGENT -- "HD video" --> VIDEO
    MQTT --> CONVEX

    GCS --> ELEV
    GCS --> CESIUM
    GCS --> GROQ
    GCS --> GH
    GCS --> TILES

    classDef app fill:#0b2545,stroke:#4a90d9,color:#fff
    classDef relay fill:#1e3a5f,stroke:#4a90d9,color:#fff
    classDef hw fill:#3a1e1e,stroke:#d94a4a,color:#fff
    classDef ext fill:#23252b,stroke:#888,color:#ddd
    class GCS,DESK app
    class CONVEX,MQTT,VIDEO relay
    class FC,AGENT,PERIPH hw
    class ELEV,CESIUM,GROQ,GH,TILES ext
```

**The defining idea:** the browser is local-first. Field operations need *no* cloud account and work fully offline; the cloud relay is a pure overlay for reaching drones across networks and managing a fleet — and every piece of it can run on your own servers.

---

## 2. Connection modes

Mode selection is **automatic**, keyed off `window.location.protocol` (see `isDemoMode()` / cloud-mode detection in `src/lib/utils.ts`):

- **Plain HTTP / Electron → FIELD MODE** — the browser drives hardware directly.
- **HTTPS → CLOUD MODE** — commands and telemetry route through the relay (a browser can't open raw serial to a drone three networks away).

```mermaid
graph LR
    subgraph DECIDE["Mode resolution"]
        Q{"window.location<br/>.protocol ?"}
    end
    Q -- "http: / electron" --> FIELD
    Q -- "https:" --> CLOUD

    subgraph FIELD["🟢 FIELD MODE — local-first, offline-capable"]
        F1["WebSerial → USB flight controller"]
        F2["WebSocket → MAVLink endpoint / SITL bridge"]
        F3["HTTP + WS → ADOS agent on the LAN<br/><i>(mDNS / hostname / IP)</i>"]
    end

    subgraph CLOUD["🔵 CLOUD MODE — fleet, cross-network"]
        C1["Convex reactive queries<br/><i>fleet state, commands, missions</i>"]
        C2["MQTT over Cloudflare Tunnel<br/><i>live telemetry @ ≥2 Hz</i>"]
        C3["Video relay (WHEP/WebSocket)<br/><i>HD downlink</i>"]
    end

    classDef f fill:#10331f,stroke:#3fae6a,color:#fff
    classDef c fill:#0b2545,stroke:#4a90d9,color:#fff
    class F1,F2,F3 f
    class C1,C2,C3 c
```

There is also a third mode for development and UI work: **DEMO MODE** (`NEXT_PUBLIC_DEMO_MODE=true` or `?demo=true`), which swaps the real protocol for `src/mock/mock-protocol.ts` driven by `src/mock/engine.ts` — five simulated drones with realistic flight data, no hardware.

---

## 3. Browser application — layered architecture

A strict adapter architecture: UI never touches wire formats. Everything funnels through the `DroneProtocol` interface.

```mermaid
graph TB
    subgraph L1["① PRESENTATION  ·  src/app  +  src/components"]
        direction LR
        ROUTES["App Router routes<br/>/ · /plan · /flight · /simulate<br/>/command · /flight-logs · /hud · /pair"]
        UIPANELS["~60 FC config panels · indicators · HUD<br/>Leaflet maps · Cesium 3D · charts (uPlot/Recharts)<br/>vision overlays · planner · fleet grid"]
    end

    subgraph L2["② INTERACTION  ·  src/hooks"]
        HOOKS["usePanelParams · useArmedLock · useUnsavedGuard<br/>useTelemetryFreshness · input/gamepad hooks"]
    end

    subgraph L3["③ STATE  ·  src/stores  (~64 Zustand stores)"]
        direction LR
        DM["drone-manager<br/><i>ManagedDrone, select,<br/>bridgeTelemetry()</i>"]
        TELE["telemetry-store<br/><i>RingBuffer&lt;T&gt; attitude,<br/>GPS, battery, EKF…</i>"]
        DOMAIN["mission · planner · pattern · geofence<br/>rally · signing · settings · agent-connection<br/>ground-station · fleet · vision · …"]
    end

    subgraph L4["④ PROTOCOL ABSTRACTION  ·  src/lib/protocol/types/core.ts"]
        IFACE["DroneProtocol interface<br/><b>every FC operation goes through here</b>"]
    end

    subgraph L5["⑤ ADAPTERS  ·  src/lib/protocol"]
        direction LR
        MAVA["mavlink-adapter<br/><i>MAVLink v2</i>"]
        MSPA["msp-adapter<br/><i>MSP v1/v2, iNav</i>"]
        MOCKA["mock-protocol<br/><i>demo mode</i>"]
    end

    subgraph L6["⑥ TRANSPORT  ·  src/lib/protocol/transport"]
        TR["WebSerial · WebSocket · MQTT-MAVLink<br/>BLE · CAN · SLCAN · WebUSB (flashing)"]
    end

    subgraph SIDE["DOMAIN LIBRARIES  ·  src/lib"]
        LIBS["patterns · drawing · terrain · formats (KML/CSV/.plan)<br/>analysis (FFT/PID) · flight-analysis · video (MSE/WebRTC)<br/>ai · dataflash/ulog/tlog parsers · validation · transforms"]
    end

    L1 --> L2 --> L3 --> L4 --> L5 --> L6
    LIBS -.feeds.-> L3
    L6 ==> HW(["🚁 Flight Controller / Agent"])

    classDef pres fill:#0b2545,stroke:#4a90d9,color:#fff
    classDef state fill:#1e3a5f,stroke:#4a90d9,color:#fff
    classDef proto fill:#3a2a0b,stroke:#d9a441,color:#fff
    classDef lib fill:#23252b,stroke:#888,color:#ddd
    class ROUTES,UIPANELS pres
    class DM,TELE,DOMAIN state
    class IFACE,MAVA,MSPA,MOCKA proto
    class LIBS lib
```

**Non-negotiable rules baked into this architecture** (from `CLAUDE.md`):

| Rule | Why |
|------|-----|
| Always go through `DroneProtocol` | The adapter pattern *is* the architecture — one UI, four firmwares + mock. |
| FC panels use `usePanelParams` | Batched load, retry, dirty tracking, RAM write, flash commit — never raw `getParameter()`. |
| Telemetry uses `RingBuffer<T>` | 30 min @ 10 Hz = 18,000 entries/channel; unbounded arrays leak memory. |
| Everything works in demo mode | Every feature mockable in `src/mock/`. |
| Safety guards mandatory | `use-armed-lock` blocks writes while armed; `use-unsaved-guard` warns on dirty nav. |

---

## 4. The protocol stack

This is the densest and most important subsystem: a unified abstraction over two completely different wire protocols (binary MAVLink v2 and MSP v1/v2), plus firmware-specific behavior, plus optional HMAC frame signing.

```mermaid
graph TB
    CORE["<b>DroneProtocol</b> interface<br/>src/lib/protocol/types/core.ts<br/><i>getParameter · setParameter · onAttitude · sendCommand · uploadMission · …</i>"]

    subgraph MAV["MAVLink v2 path  ·  src/lib/protocol"]
        direction TB
        MADAPT["mavlink-adapter.ts<br/><i>+ split: callbacks · commands · params · missions · logs · frame-handlers</i>"]
        MPARSE["mavlink-parser.ts<br/>CRC_EXTRA map · frame decoder<br/>83 message decoders"]
        MENC["mavlink-encoder.ts<br/><i>encoders/: frame · control · mission · params · ekf-source · peripheral</i>"]
        MSIGN["mavlink-signer.ts<br/>HMAC-SHA256 · non-extractable<br/>Web Crypto key · SETUP_SIGNING"]
        MMSG["messages/: telemetry · mission · calibration<br/>nav-safety · peripheral · vision · vehicle-info"]
        MHAND["handlers/: telemetry · calibration · nav-safety<br/>can · info · debug · vision"]
    end

    subgraph MSP["MSP v1/v2 path  ·  src/lib/protocol/msp"]
        direction TB
        SADAPT["msp-adapter.ts<br/><i>+ split: commands · params · telemetry · inav</i>"]
        SCODEC["msp-codec.ts · msp-parser.ts<br/>MSPv1 + MSPv2 framing"]
        SDEC["~65 decoders: status · sensors · motor<br/>config · inav · ext · blackbox"]
        SENC["msp-encoders · msp-encoders-inav<br/>~15 encoders · name-based settings"]
        SPOLL["msp-telemetry-poller · msp-serial-queue"]
    end

    subgraph FW["Firmware handlers  ·  src/lib/protocol/firmware"]
        AP["ardupilot.ts"]
        PX["px4.ts"]
        BF["betaflight.ts"]
        IN["inav.ts"]
        GEN["generic-handler.ts"]
    end

    DETECT["detector.ts<br/><i>auto-detect firmware + protocol</i>"]
    QUEUE["command-queue.ts<br/><i>ack tracking, retry</i>"]
    MOCK["src/mock/mock-protocol.ts<br/><i>full impl for demo mode</i>"]

    CORE --> MADAPT
    CORE --> SADAPT
    CORE --> MOCK
    MADAPT --> MPARSE & MENC & MSIGN
    MPARSE --> MMSG --> MHAND
    SADAPT --> SCODEC --> SDEC & SENC
    SADAPT --> SPOLL
    MADAPT -.uses.-> FW
    SADAPT -.uses.-> FW
    DETECT -.selects.-> MADAPT & SADAPT
    MADAPT --> QUEUE

    classDef core fill:#3a2a0b,stroke:#d9a441,color:#fff
    classDef mav fill:#0b2545,stroke:#4a90d9,color:#fff
    classDef msp fill:#10331f,stroke:#3fae6a,color:#fff
    classDef fw fill:#2a1133,stroke:#a86fd9,color:#fff
    class CORE core
    class MADAPT,MPARSE,MENC,MSIGN,MMSG,MHAND mav
    class SADAPT,SCODEC,SDEC,SENC,SPOLL msp
    class AP,PX,BF,IN,GEN fw
```

**MAVLink signing** is a standout security feature: HMAC-SHA256 on every outbound MAVLink v2 frame, the 32-byte key held only in the browser as a non-extractable Web Crypto key, enrolled with the FC once via `SETUP_SIGNING`. Flip "require mode" and the FC rejects any unsigned command.

---

## 5. Transport layer

The adapters are transport-agnostic. The same MAVLink adapter runs over USB serial, a WebSocket, MQTT, BLE, or a CAN forward — selected per connection.

```mermaid
graph LR
    ADAPT["DroneProtocol adapter"]

    subgraph T["src/lib/protocol/transport"]
        WSER["webserial.ts<br/><i>USB · Chrome/Edge only</i>"]
        WSOCK["websocket.ts<br/><i>MAVLink-over-WS / SITL</i>"]
        MQTTT["mqtt-mavlink.ts<br/><i>cloud relay telemetry</i>"]
        BLE["ble.ts<br/><i>Bluetooth LE</i>"]
        CANT["can-transport.ts<br/>mavlink-can-forward<br/><i>DroneCAN</i>"]
        SLCAN["slcan.ts<br/>slcan-flash-arbiter<br/><i>CAN over serial</i>"]
    end

    ADAPT --> WSER & WSOCK & MQTTT & BLE & CANT & SLCAN

    WSER --> H1["🚁 FC over USB"]
    WSOCK --> H2["🚁 MAVLink endpoint"]
    MQTTT --> H3["☁️ MQTT broker"]
    BLE --> H4["🚁 BLE device"]
    CANT --> H5["🔌 CAN bus / DroneCAN"]
    SLCAN --> H6["🔌 CAN via serial"]

    classDef t fill:#1e3a5f,stroke:#4a90d9,color:#fff
    class WSER,WSOCK,MQTTT,BLE,CANT,SLCAN t
```

> WebSerial / WebUSB are Chromium-only (Chrome/Edge 89+). Firefox and Safari get WebSocket connections only. The Electron desktop build exists primarily to give every OS native serial/USB access.

---

## 6. Telemetry data flow

How a raw byte off the wire becomes a number on a gauge — and why memory stays bounded across a multi-hour flight.

```mermaid
sequenceDiagram
    autonumber
    participant FC as 🚁 Flight Controller
    participant TR as Transport (WebSerial/WS/MQTT)
    participant P as mavlink-parser
    participant A as mavlink-adapter
    participant B as bridgeTelemetry()<br/>(drone-manager)
    participant S as telemetry-store<br/>RingBuffer&lt;T&gt;
    participant C as React component<br/>(selector subscription)

    FC->>TR: binary MAVLink v2 frame
    TR->>P: byte stream
    P->>P: frame sync + CRC_EXTRA validate
    P->>P: decodePayload() → typed message
    P->>A: emit decoded message
    A->>A: fan out to onAttitude / onGps / onBattery callbacks
    A->>B: callback fires
    B->>S: ringBuffer.push(sample)  (fixed capacity)
    Note over S: oldest sample evicted<br/>memory never grows
    S-->>C: selector (s) => s.field
    C->>C: re-render only subscribed fields
    Note over C: useTelemetryFreshness()<br/>flags stale data
```

Key invariants:
- **CRC_EXTRA must match the MAVLink XML** or every frame for that message silently fails CRC and is dropped.
- **`RingBuffer.toArray()` copies** — never call in a render path without memoization.
- **Zustand selectors** subscribe to single fields, not the whole store, to avoid re-render storms.

---

## 7. Cloud relay topology

When a drone is across networks, the agent pushes state to the cloud and the GCS reads it reactively. Telemetry rides MQTT; durable state and commands ride Convex.

```mermaid
graph TB
    subgraph AIR["🛩️ Aircraft"]
        AG["ADOS Drone Agent (Rust)"]
    end

    subgraph CF["☁️ Cloudflare"]
        TUN["Cloudflare Tunnel<br/>wss://mqtt.altnautica.com/mqtt"]
    end

    subgraph BROKER["MQTT (tools/mqtt-bridge)"]
        MOSQ["Mosquitto broker<br/>:9001 WebSocket / MQTTv5"]
        BRIDGE["MQTT→Convex bridge<br/><i>relays heartbeats + telemetry</i>"]
    end

    subgraph CVX["Convex backend (convex/)"]
        STATUS["cmd_droneStatus<br/><i>heartbeat, resources, radio, video, nav…</i>"]
        CMDS["cmd_droneCommands<br/><i>command queue w/ leases</i>"]
        DRONES["cmd_drones<br/><i>paired fleet (denormalized pills)</i>"]
    end

    subgraph VR["Video relay (tools/video-relay)"]
        FF["ffmpeg<br/>RTSP/WHEP → WebSocket fMP4"]
    end

    subgraph GCS["🖥️ Browser GCS"]
        MQB["MqttBridge.tsx<br/><i>browser mqtt.js client</i>"]
        CSB["CloudStatusBridge.tsx<br/><i>Convex reactive query → agent store</i>"]
        MSE["mse-player.ts<br/><i>MediaSource Extensions, avc1.640029</i>"]
        WRTC["webrtc-client.ts<br/><i>WHEP low-latency path</i>"]
    end

    AG -- "heartbeat / telemetry (MQTT)" --> TUN --> MOSQ
    MOSQ --> BRIDGE --> STATUS
    AG -- "HD video (RTSP/WHEP)" --> FF
    MOSQ -. live telemetry .-> MQB
    STATUS -. reactive .-> CSB
    CMDS -. reactive .-> CSB
    DRONES -. reactive .-> CSB
    FF --> MSE
    FF --> WRTC
    GCS -- "enqueue command" --> CMDS --> AG

    classDef air fill:#3a1e1e,stroke:#d94a4a,color:#fff
    classDef cloud fill:#1e3a5f,stroke:#4a90d9,color:#fff
    classDef gcs fill:#0b2545,stroke:#4a90d9,color:#fff
    class AG air
    class TUN,MOSQ,BRIDGE,STATUS,CMDS,DRONES,FF cloud
    class MQB,CSB,MSE,WRTC gcs
```

---

## 8. Command queue lifecycle

Cloud commands aren't fire-and-forget — `cmd_droneCommands` is a leased work queue so a crashed agent doesn't strand a command, and non-idempotent commands aren't blindly re-run.

```mermaid
stateDiagram-v2
    [*] --> pending: GCS enqueues command
    pending --> delivering: agent claims row<br/>(claimedAt + lease, attempts++)
    delivering --> completed: agent acks success
    delivering --> failed: agent acks failure
    delivering --> pending: lease expires<br/>(agent crashed/disconnected)<br/>row reclaimable (bounded by attempts)
    completed --> [*]: retention cron sweeps<br/>by_status_completedAt
    failed --> [*]: retention cron sweeps
```

---

## 9. Convex data model

25 tables: 7 auth (from `@convex-dev/auth`) + 18 custom. `cmd_*` tables are GCS-exclusive; the rest are shared/duplicated from the website project for OSS independence.

```mermaid
erDiagram
    AUTH ||--o{ profiles : "userId"
    profiles ||--o{ comments : authors
    profiles ||--o{ community_items : authors

    cmd_drones ||--|| cmd_droneStatus : "deviceId (heartbeat)"
    cmd_drones ||--o{ cmd_droneCommands : "deviceId (queue)"
    cmd_drones ||--o{ cmd_flightLogs : "user fleet"
    cmd_flightLogs ||--|| cmd_flightLogAggregates : "denormalized totals"

    cmd_drones {
        string userId
        string deviceId
        string name
        string apiKey
        string profile "drone|ground-station|compute|lite"
        string role "direct|relay|receiver"
        string cloudPosture "local|cloud|self_hosted"
        array installedPluginIds
    }
    cmd_droneStatus {
        string deviceId
        object radio "WFB link snapshot"
        object navigation "GPS-denied / VIO"
        object manualConnectionUrls
        array services
        array peripheralStates
        any telemetry
    }
    cmd_droneCommands {
        string deviceId
        string command
        string status "pending|delivering|completed|failed"
        number claimedAt "lease"
        number attempts
    }
    cmd_flightLogs {
        string clientId
        object adherence
        object geofenceSnapshot
        array phases
        object weatherSnapshot
        object sunMoon
    }
```

**Table groups:**

| Group | Tables | Purpose |
|-------|--------|---------|
| Auth | `authTables` (7) | `@convex-dev/auth` accounts/sessions |
| Pairing & fleet | `cmd_drones`, `cmd_pairingRequests`, `cmd_radioPairing` | Device enrollment, pairing codes |
| Cloud relay | `cmd_droneStatus`, `cmd_droneCommands` | Heartbeat + leased command queue |
| Flights | `cmd_flightLogs`, `cmd_flightLogAggregates` | Forensic flight records + fast totals |
| Missions/prefs | `cmd_missions`, `cmd_connectionPresets`, `cmd_preferences`, `cmd_ai_usage` | User data sync |
| Plugins | `cmd_plugins*`, plugin archives/jobs/tokens | Extensions registry & install jobs |
| Signing | `cmd_signingKeys`, `cmd_signingEvents`, `operatorHmacSecrets` | MAVLink signing key custody |
| Community | `profiles`, `comments`, `community_*`, `changelog_*` | Public-facing site features |

---

## 10. Firmware flashing pipeline

WebUSB DFU and serial bootloader flashing, with board auto-detection — no external flasher tool.

```mermaid
graph LR
    UI["FC Firmware panel"] --> DET["board auto-detect<br/>serial-bootloader-ids<br/>board-profiles.ts"]
    DET --> FETCH["fetch firmware<br/>ArduPilot · PX4 (GitHub API)<br/>Betaflight · iNav manifests"]
    FETCH --> PARSE["parse image<br/>apj-parser · hex-parser<br/>px4-parser"]
    PARSE --> FLASH{"flash transport"}
    FLASH -->|STM32 DFU| DFU["stm32-dfu-flash<br/>WebUSB"]
    FLASH -->|STM32 serial| SER["stm32-serial-flash"]
    FLASH -->|Rockchip| RK["rockchip-bootrom"]
    FLASH -->|CAN node| CAN["dronecan-ota<br/>ap-periph"]
    DFU & SER & RK & CAN --> DONE["✅ verify + reboot"]

    classDef f fill:#2a1133,stroke:#a86fd9,color:#fff
    class DFU,SER,RK,CAN f
```

---

## 11. Mission planning pipeline

Draw on a map → generate a pattern → follow terrain → validate → upload. Pattern generators are **pure functions** (config in, waypoints out — no side effects, fully testable).

```mermaid
graph LR
    DRAW["draw boundary<br/>drawing-manager (Leaflet)<br/>geo-utils: area/centroid/clip"]
    GEN["pattern generators (src/lib/patterns)<br/>survey · orbit · corridor · SAR<br/>structure-scan · landing · vtol-landing"]
    GSD["GSD calculator<br/>camera footprint + spacing"]
    TERR["terrain provider<br/>Open Elevation + LRU cache"]
    FENCE["geofence + rally<br/>geofence-store · rally-store"]
    VAL["mission-validator<br/>pre-upload checks"]
    IO["mission-io<br/>KML/KMZ · CSV · .waypoints · .plan"]
    UP["upload via DroneProtocol<br/>(MAVLink mission protocol)"]

    DRAW --> GEN --> GSD
    GEN --> TERR
    GEN --> FENCE
    GSD --> VAL
    TERR --> VAL
    FENCE --> VAL
    IO -.import/export.-> GEN
    VAL --> UP

    classDef m fill:#10331f,stroke:#3fae6a,color:#fff
    class DRAW,GEN,GSD,TERR,FENCE,VAL,IO,UP m
```

---

## 12. Desktop (Electron) process model

The desktop build wraps the same Next.js app — no second codebase. It forks the standalone server and points a `BrowserWindow` at it.

```mermaid
graph TB
    subgraph MAIN["Main process  ·  electron/"]
        M["main.ts<br/><i>app lifecycle</i>"]
        SRV["server.ts<br/>forks Next.js standalone<br/>on 127.0.0.1:4000"]
        WIN["window.ts<br/>BrowserWindow"]
        UPD["updater.ts<br/>electron-updater"]
        PERM["permissions.ts<br/>serial/USB grants"]
    end
    PRELOAD["preload.ts<br/><i>context bridge</i>"]
    REND["Renderer<br/>= the Next.js GCS"]

    M --> SRV
    M --> WIN
    M --> UPD
    WIN --> PRELOAD --> REND
    REND -- "http://127.0.0.1:4000" --> SRV
    REND --> PERM

    classDef e fill:#0b2545,stroke:#4a90d9,color:#fff
    class M,SRV,WIN,UPD,PERM,PRELOAD,REND e
```

> Always `127.0.0.1`, never `localhost` — macOS may resolve `localhost` to IPv6 `::1` while the standalone server binds IPv4 only. The standalone server serves `/_next/static/*` natively, so no HTTP proxy layer is needed.

---

## 13. Deployment topology

Three distribution targets from one codebase, plus a self-hostable relay tier.

```mermaid
graph TB
    SRC["📦 Single TypeScript codebase<br/>(Next.js 16 App Router)"]

    SRC --> WEB["🌐 Hosted web app<br/>command.altnautica.com"]
    SRC --> DOCKER["🐳 Self-hosted Docker<br/>multi-stage · Node 22 alpine<br/>standalone · :4000 · non-root"]
    SRC --> DESKTOP["💻 Electron desktop<br/>.dmg / .exe / .AppImage<br/>(electron-builder)"]

    subgraph RELAYTIER["☁️ Self-hostable relay tier (tools/)"]
        D1["Convex deployment"]
        D2["MQTT bridge (Docker Compose)"]
        D3["Video relay (Docker Compose)"]
        D4["SITL launcher (TCP↔WS bridge)"]
    end

    WEB -.optional.-> RELAYTIER
    DOCKER -.optional.-> RELAYTIER

    CLI["🛠️ npm run cli<br/>setup · dev · demo · sitl · services · prod · deploy"]
    CLI -.drives.-> SRC
    CLI -.manages.-> RELAYTIER

    classDef s fill:#3a2a0b,stroke:#d9a441,color:#fff
    classDef d fill:#0b2545,stroke:#4a90d9,color:#fff
    classDef r fill:#1e3a5f,stroke:#4a90d9,color:#fff
    class SRC s
    class WEB,DOCKER,DESKTOP d
    class D1,D2,D3,D4 r
```

---

## 14. Module map

Top-level repository layout:

```
gcssoln2/
├── src/
│   ├── app/                  Next.js App Router routes + /api route handlers
│   │   └── api/              ados-manifest · firmware · px4 · betaflight ·
│   │                         pid-analysis · auth · lan-pair · manifest
│   ├── components/           ~30 domains: fc/ (17 panel groups) · planner ·
│   │                         flight · simulation · command · dashboard ·
│   │                         fleet · vision · hud · indicators · ui · …
│   ├── stores/               ~64 Zustand stores (domain slices under
│   │                         ground-station/ · settings/ · agent-connection/)
│   ├── hooks/                usePanelParams · useArmedLock · useUnsavedGuard · …
│   ├── lib/
│   │   ├── protocol/         ★ MAVLink + MSP adapters, parsers, encoders,
│   │   │                       signer, firmware/, transport/, messages/, types/
│   │   ├── patterns/         7 pure-function mission pattern generators
│   │   ├── analysis/         FFT · PID scoring · motor analysis · step response
│   │   ├── flight-analysis/  phase detection · wind · vibration · adherence
│   │   ├── video/            MSE player · WebRTC/WHEP · SEI parser
│   │   ├── agent/            ADOS agent client · capabilities · vision · pairing
│   │   ├── formats/ drawing/ terrain/ validation/ transforms/  mission tooling
│   │   └── dataflash/ ulog/ tlog/                              log parsers
│   ├── mock/                 demo-mode engine + mock protocol + mock params
│   ├── data/  i18n.ts        static data + internationalization
├── convex/                   ★ Cloud backend — 25 tables, cmd_* functions,
│                               auth, crons, http actions, plugin registry
├── electron/                 Desktop wrapper: main · window · server · updater
├── cli/                      Interactive dev/ops CLI (commands/, lib/)
├── tools/
│   ├── sitl/                 ArduPilot SITL + TCP↔WebSocket bridge
│   ├── mqtt-bridge/          Mosquitto + MQTT→Convex bridge (Docker Compose)
│   ├── video-relay/          RTSP→WebSocket fMP4 relay (ffmpeg, Docker Compose)
│   └── selfhost/             self-hosting helpers
├── locales/  public/         translations + static assets (incl. Cesium)
├── Dockerfile                multi-stage self-hosted web server image
└── electron-builder.yml      desktop packaging config
```

### Firmware support matrix

| Firmware | Protocol | Status |
|----------|----------|--------|
| ArduPilot (Copter/Plane/Rover/Sub) | MAVLink v2 | Full |
| PX4 | MAVLink v2 | Full |
| Betaflight | MSP v1/v2 | Full |
| iNav | MSP v1/v2 | Full |

### Tech stack

| Layer | Technology |
|-------|-----------|
| Framework | Next.js 16 (App Router, Turbopack) |
| UI | React 19, Tailwind v4 |
| State | Zustand 5 (ring-buffered telemetry) |
| Maps / 3D | Leaflet + react-leaflet · CesiumJS |
| Protocol | Custom MAVLink v2 + MSP v1/v2 binary codecs |
| Transport | WebSocket · WebSerial · WebUSB · MQTT · BLE · CAN |
| Backend | Convex (optional cloud) |
| Desktop | Electron 41 |
| Language | TypeScript (strict) |

---

<sub>Generated from source inspection of the gcssoln2 repository (`altnautica-command` v0.34.4, GPL-3.0-only). Diagrams render on GitHub, in VS Code with a Mermaid extension, or at mermaid.live.</sub>
