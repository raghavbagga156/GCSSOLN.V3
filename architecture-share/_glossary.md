---

## 📚 Glossary — every acronym, in plain English

If a diagram used a term you didn't know, it's here.

| Term | Plain-English meaning |
|------|----------------------|
| **GCS** (Ground Control Station) | The "mission control" software on your computer. *This app is a GCS.* |
| **FC** (Flight Controller) | The small circuit board that is the drone's brain — runs the flight firmware, reads sensors, drives the motors. |
| **Firmware** | The software running *on* the flight controller. Four kinds are supported: **ArduPilot** and **PX4** (serious autonomous craft), **Betaflight** and **iNav** (racing/hobby quads). |
| **MAVLink** | The binary "language" ArduPilot and PX4 drones speak over the radio/cable. Compact, checksummed messages. |
| **MSP** (MultiWii Serial Protocol) | The equivalent binary language for Betaflight and iNav drones. |
| **`DroneProtocol`** | The app's universal translator. One set of commands; swappable adapters underneath turn them into MAVLink, MSP, or simulated responses. **The core idea of the whole system.** |
| **Adapter** | A piece of code that implements `DroneProtocol` for one specific language (MAVLink adapter, MSP adapter, mock/demo adapter). |
| **Telemetry** | The live stream of numbers coming down from the drone — altitude, GPS position, battery, attitude (tilt), etc. |
| **Ring buffer** | A fixed-size "conveyor belt" for storing telemetry. When full, the oldest reading drops off so memory never grows without limit during a long flight. |
| **Parameter / param** | One configurable setting on the flight controller (there can be over a thousand). The config screens read and write these. |
| **Arm / Armed** | "Armed" means the motors are live and the drone can fly. The app blocks dangerous setting changes while armed, for safety. |
| **Demo mode** | A built-in simulation: 5 fake drones with realistic data, no hardware needed. Used for trying the app and for development. |
| **ADOS Drone Agent** | A separate companion computer (written in Rust) that rides *on* the drone. It provides the long-range radio link, HD video, and lets the cloud reach the aircraft. |
| **Convex** | The cloud database/backend. Stores your fleet, missions, flight logs, and relays commands. *Optional* — only needed for cloud features. |
| **MQTT** | A lightweight messaging system used to stream live telemetry from a faraway drone to your browser through the cloud. |
| **WebSerial / WebUSB** | Browser features that let a web page talk to USB devices directly (Chrome/Edge only). This is how you connect a drone with a cable, with no driver install. |
| **WebSocket** | A live two-way internet connection between the browser and a server or drone. |
| **WHEP / WebRTC / fMP4 / MSE** | Different ways of getting live video into the browser with low delay. |
| **SITL** (Software In The Loop) | Running the real flight firmware as a *simulation* on a PC, with no physical drone — for testing. |
| **Zustand** | The library that holds the app's live state (the ~64 "stores" — drone state, mission state, settings, etc.) and updates the screen when it changes. |
| **Next.js / React** | The web framework and UI library the app is built with. |
| **Electron** | The technology that wraps the web app into a downloadable desktop program (.exe / .dmg / .AppImage). |
| **Geofence** | An invisible boundary on the map the drone is told not to cross. |
| **Waypoint** | A single point in a planned flight path. A mission is a list of waypoints. |
| **Pattern generator** | A tool that auto-fills a flight path over an area you draw — e.g. a lawnmower "survey" pattern for mapping, or an orbit for filming. |
| **PID tuning** | Adjusting the math that keeps the drone stable. The app can analyze flight data and suggest values, optionally with AI. |
| **DroneCAN / CAN** | A wiring/data standard for connecting smart peripherals (GPS, motors) to the flight controller over a shared bus. |
| **HMAC signing** | A security feature that cryptographically signs every command sent to the drone so an attacker can't inject fake commands. The secret key never leaves your browser. |

---

<p style="text-align:center;color:#9aa7b4;margin-top:3em">
<b>That's the whole system.</b><br>
One browser app · one universal translator · four drone firmwares · optional cloud · fully open-source.
</p>
