# Rover control server

Control software for a small airsoft recon rover (mostly indoor field). Version 0.4.

## Hardware (decided)
- Raspberry Pi 3B, running **64-bit** Raspberry Pi OS Lite (Node 24+ has no 32-bit ARM builds)
- Logitech C920 USB webcam (revision 046d:08e5: MJPEG up to 1080p30, no built-in H.264)
- **Tracked chassis** (tank steering: two tracks, no steering wheel)
- Controlled from a smartphone browser over wifi; the Pi will host its own hotspot at the field
- Known issue: the current bench power supply causes occasional under-voltage (camera resets); to be fixed with a proper supply

## Architecture
- `server.js`: serves `public/index.html` and receives drive messages over a WebSocket (`ws`), same port (3000).
- Message format (phone -> server): `{ "type": "drive", "left": <-1..1>, "right": <-1..1> }`. Each value is one track's speed: +1 full forward, -1 full backward, 0 stop. Buttons currently send only -1/0/+1; numbers leave room for proportional speed.
- `drive.js`: drive layer, the only place that controls the tracks. Interface: `set({ left, right })`, `stop(reason)`, `current`. `toTrackValue()` turns any invalid input into 0 and clamps to -1..1. Currently a mock that logs; a motor version with the same interface will replace it.
- `failsafe.js`: watchdog. Page sends a heartbeat every 100 ms; 500 ms of silence stops both tracks. Disconnect also stops immediately.
- Video is **not** served by `server.js`: a separate MJPEG streamer runs on port 8080 at `/stream`.
  - On the Pi: µStreamer, e.g. `ustreamer --device=/dev/video0 --format=JPEG --encoder=HW --resolution=640x480 --desired-fps=30 --host=0.0.0.0 --port=8080 --allow-origin='*'`
  - On the dev PC (Windows): `npm run fake-camera` serves a looping test pattern the same way.
  - The page reads the stream with `fetch()`, cuts out each JPEG, counts frames, and shows "NO VIDEO" after 1 s without a frame (a plain `<img>` would silently freeze).
- `public/index.html`: landscape, video fills the screen, controls overlaid. Left thumb ▲▼ = left track, right thumb ▲▼ = right track. Per track, the last pressed button wins; releasing falls back to the other if still held.

## Dev workflow (Windows)
- Terminal 1: `npm run dev`  ·  Terminal 2: `npm run fake-camera`
- Open `http://localhost:3000` (desktop browser: device mode, landscape) or the PC's IP from the phone.
- After editing `index.html`, restart the server (it's read once at startup).

## Parking lot (not now)
- Proportional speed (sliders/joysticks instead of buttons)
- Access control: anyone on the network can drive; multiple phones share one drive
- Hotspot mode on the Pi for the field
- Starting server and streamer automatically at boot (systemd services)

## Rules
- Safety first: any unknown input, error or lost connection must result in STOP.
- The failsafe and input validation must stay covered by tests (`npm test`).
- Keep dependencies minimal; the Pi 3 is weak.
- Comment generously, aimed at junior developers: explain what and why, JSDoc on functions.
- The developer is learning: explain what changed and the reasoning behind it.
- Don't assume: if a request is unclear, ask before changing anything.

## How to work with me
- I'm getting back into coding after ~5 years: explain what you change and the reasoning behind it, not just the code.
- Comment generously, aimed at junior developers (what and why, JSDoc on functions).
- Don't assume: if a request is unclear, ask before changing anything.
- Work in small steps: run `npm test` after each change and commit often.
- Deploy flow: change on the PC → commit → push → on the Pi `git pull` and restart the server. Never edit on the Pi.

## Status (Dec 2026)
- Phase 1 done: live video + track control from the phone, running on the Pi.
- Open: long-press menu fix (v0.4.1) to verify on the phone.
- Known issue: bench power supply too weak (under-voltage, occasional camera resets).