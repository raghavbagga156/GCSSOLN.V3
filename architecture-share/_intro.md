# Altnautica Command — System Architecture

### A guided tour of how the whole system fits together

---

## 📖 What is this, in plain words?

**Altnautica Command is a "mission control" for drones that runs in a web browser.**

Think of the screen NASA uses to fly a rocket — maps, gauges, big red buttons, live video — except this one runs in Chrome, talks to small autonomous drones, and is open-source so anyone can use or extend it.

It does five big things:

| | What you do | Like… |
|---|---|---|
| 🔌 | **Connect** to a drone over USB, Wi-Fi, or the internet | Plugging in a game controller |
| 🛠️ | **Set up** the drone's flight computer — ~60 configuration screens | The settings menu on a complex camera |
| 🗺️ | **Plan a mission** by drawing a flight path on a map | Dropping pins in Google Maps |
| 🎮 | **Fly it** with a gamepad, and watch live telemetry and HD video | A flight simulator, but real |
| 🛰️ | **Manage a whole fleet** from anywhere over the cloud | A delivery-company dispatch board |

The clever part is **one app controls four totally different drone "brains"** (the ArduPilot, PX4, Betaflight, and iNav flight software) which all speak different languages. The app has a universal translator layer so the buttons on screen work the same no matter which drone is plugged in.

---

## 🎯 The one idea that explains everything

If you remember only one thing, remember this:

> **Nothing in the user interface ever talks to a drone directly. Everything goes through one "universal translator" called `DroneProtocol`.**

A button on screen says "take off." It doesn't know how to speak drone. It hands the request to `DroneProtocol`, and a swappable *adapter* underneath turns it into the right binary message for whichever drone is connected — or into nothing at all when you're in the simulated "demo mode."

This is why the same app can fly four different drone types, run a 5-drone simulation with no hardware, and add Bluetooth or satellite links later — **without changing a single screen.** Most of the diagrams below are really just showing this one idea from different angles.

---

## 🗺️ How to read the diagrams

There are **13 diagrams**. They zoom in progressively: the first shows the entire world the system lives in; later ones open up individual pieces. Use this key:

**Box colors:**

<div class="legend">
<span class="lg" style="background:#0b2545;border-color:#4a90d9">🔵 The app itself (the browser GCS &amp; desktop build)</span>
<span class="lg" style="background:#1e3a5f;border-color:#4a90d9">☁️ Cloud relay (optional servers in the middle)</span>
<span class="lg" style="background:#3a1e1e;border-color:#d94a4a">🔴 Physical hardware (the drone, its flight computer, sensors)</span>
<span class="lg" style="background:#3a2a0b;border-color:#d9a441">🟡 The "universal translator" core</span>
<span class="lg" style="background:#10331f;border-color:#3fae6a">🟢 Field mode / mission tooling</span>
<span class="lg" style="background:#23252b;border-color:#888">⚪ Outside services we optionally call</span>
</div>

**Arrows:**

- **Solid arrow** = data or commands actively flow this way.
- **Dotted arrow** = an optional, reactive, or "reads-from" relationship.
- **Thick arrow** = a primary, high-traffic connection.

**Diagram types you'll see:**

- **Flowcharts** — boxes and arrows showing how parts connect.
- **One sequence diagram** (§6) — read it top-to-bottom like a timeline; each arrow is one step in time.
- **One state machine** (§8) — circles are states a command can be in; arrows are transitions.
- **One ER diagram** (§9) — the shape of the cloud database tables.

**Suggested reading order if you're new:** §1 (the big picture) → §2 (the two ways to connect) → §3 (the app's layers) → then dip into whichever deep-dive interests you. Skip §4–§5 if you're not technical; they're for engineers.

---

## 🧭 The big picture in 4 sentences

1. **In the field**, your browser plugs straight into a drone (USB cable, Wi-Fi, or a small Rust "agent" computer riding on the aircraft) — no internet or account required.
2. **Across the internet**, an optional **cloud relay** (a message broker + a database called Convex + a video server) lets you reach and manage drones that are far away.
3. **On the aircraft**, a flight controller runs one of four firmwares and talks a binary protocol (MAVLink or MSP); the app's translator layer handles both.
4. **Everything is open-source and self-hostable** — you can run the whole cloud tier on your own servers, or skip it entirely and stay fully offline.

Now the detailed diagrams. 👇

---
