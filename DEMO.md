# Demo Guide — Altnautica Command (ADOS Mission Control)

This is a **demo build** of the open-source Ground Control Station, pre-wired to
launch with a simulated fleet so you can walk through the product with no
hardware connected.

## Launch (one click)

- **Double-click `start-demo.bat`**, or run `start-demo.ps1` in PowerShell.

It installs dependencies on first run, starts the app on
**http://localhost:4000**, and opens your browser to the populated dashboard.
Use **Chrome or Edge** (some features use WebSerial, which is Chromium-only).

> The demo URL is `http://localhost:4000/?demo=true`. The `?demo=true` flag
> guarantees demo mode even if the toggle was switched off in a previous session.

## What's already there

5+ simulated drones with live, streaming telemetry — no setup needed:

| Drone | Notes |
|-------|-------|
| Alpha-1 | ArduCopter, selected on load, flying a live path |
| Bravo-2 | ArduCopter, in mission |
| Charlie | Ground / relay node |
| Delta | PX4 |
| Echo-5 | ArduCopter |
| Foxtrot / Golf | iNav copter + fixed-wing |

The first-run onboarding/disclaimer is auto-skipped in demo mode, so launch lands
straight on the dashboard.

## Suggested walkthrough (top nav)

1. **Dashboard** — the live command view. Pick a drone in the left list; watch the
   attitude HUD, altitude/speed/battery, GPS, and the satellite map track it in
   real time. Open the per-drone detail tabs: **Overview, Parameters, Configure,
   Flights**, plus **Agent / System / Black Box / Plugins**.
2. **Plan** — mission planning on the map: draw an area, generate survey / orbit /
   corridor patterns, validate, and review waypoints.
3. **Simulate** — the simulation surface for the fleet.
4. **Logs** — flight logs / black-box history with curated past flights.

Everything updates live because the mock flight engine streams telemetry into the
same stores the real hardware path uses.

## Stopping

Press **Ctrl+C** in the launcher window (or close it).

---

### What was changed from upstream for this demo
- `scripts/copy-cesium.mjs` + `package.json` — cross-platform Cesium asset copy
  (the original used Unix `rm`/`cp`, which fail on Windows), so `npm run dev`
  works here.
- `next.config.ts` — `allowedDevOrigins` for `127.0.0.1` / `localhost`.
- `src/stores/settings/display-slice.ts` — demo mode skips first-run onboarding +
  disclaimer.
- `start-demo.ps1` / `start-demo.bat` — one-click launcher.
