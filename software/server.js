// =============================================================================
// server.js - the rover's control server (runs on the Pi with Node.js)
// =============================================================================
//
// This file is the switchboard. It has three jobs:
//   1. Create the drive and the watchdog, and connect them to each other.
//   2. Serve the control page (public/index.html) to the phone over HTTP.
//   3. Receive drive messages from the phone over a WebSocket and pass them on.
//
// It contains almost no logic of its own on purpose: the logic lives in
// drive.js and failsafe.js, where it can be tested on its own.
//
// The video is NOT handled here. A separate program (µStreamer on the Pi,
// dev/fake-camera.js on a PC) serves it on port 8080, and the page reads it
// directly. Keeping video and control apart means a video crash can never
// take away your ability to stop the rover.
//
// Run:  npm install   (once, downloads the "ws" package)
//       npm start     (start the server)
//       npm run dev   (same, but restarts when you edit a .js file)
//
// MESSAGE FORMAT (phone -> server), sent as JSON text:
//   { "type": "drive", "left": 1, "right": -1 }
//   left/right: track speed from -1 (full backward) to +1 (full forward).

// --- Imports -----------------------------------------------------------------
// "node:..." modules are built into Node. "ws" comes from node_modules
// (installed by npm install). "./..." are our own files.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { WebSocketServer } from 'ws';
import { Watchdog } from './failsafe.js';
import { createMockDrive } from './drive.js';

// --- Settings ----------------------------------------------------------------

// Port for the page and the WebSocket. Uses the PORT environment variable if
// set (e.g. `PORT=4000 npm start`), otherwise 3000. Environment variables are
// always text, so Number() converts it. `??` means "if the left side is
// missing (null or undefined), use the right side".
const PORT = Number(process.env.PORT ?? 3000);

// The page sends a message every 100 ms (HEARTBEAT_MS in index.html).
// After 500 ms without any message, the rover stops. That tolerates a few
// lost messages in a row (normal on wifi) but still stops within half a
// second. Keep this several times larger than the heartbeat interval.
const FAILSAFE_MS = 500;

// --- Wiring ------------------------------------------------------------------
// This is the one place to read to see how the parts fit together.
// The watchdog doesn't know what "stop" means; here we tell it.

const drive = createMockDrive();
const watchdog = new Watchdog(FAILSAFE_MS, () => drive.stop('failsafe: no heartbeat'));

// --- 1. HTTP: serve the page -------------------------------------------------

// Read the page ONCE at startup and keep it in memory, so every request is
// answered instantly without touching the SD card.
// Consequence: after editing index.html, restart the server.
// (npm run dev only restarts automatically when a .js file changes.)
//
// new URL('./public/index.html', import.meta.url) finds the file relative to
// THIS file, no matter which folder you started the server from.
// `await` at the top level of a module waits for the file before continuing.
const indexHtml = await readFile(new URL('./public/index.html', import.meta.url));

// createServer runs this function for every request the browser makes.
//   req = what the browser asked for (req.url is the path, e.g. "/")
//   res = how we answer
const httpServer = createServer((req, res) => {
  // A tiny "router": one known address gets the page, everything else 404.
  // To serve more files (a stylesheet, an icon), add more branches here.
  if (req.url === '/' || req.url === '/index.html') {
    // Content-Type tells the browser what it's receiving. Without it, some
    // browsers would show the HTML as plain text.
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(indexHtml);
  } else {
    res.writeHead(404).end('Not found');
  }
});

// --- 2. WebSocket: receive drive messages ------------------------------------

// Attach the WebSocket server to the HTTP server. A WebSocket starts as an
// ordinary HTTP request that asks to be "upgraded" to a permanent two-way
// connection, so both share port 3000 and the phone needs only one address.
const wss = new WebSocketServer({ server: httpServer });

// "connection" fires once for every phone that connects. `socket` is that
// phone's connection; the handlers below belong to that one phone.
wss.on('connection', (socket, req) => {
  console.log(`[ws] controller connected from ${req.socket.remoteAddress}`);

  // "message" fires for every message this phone sends.
  socket.on('message', (raw) => {
    // Messages arrive as raw text. JSON.parse turns them into an object.
    // Broken input would make JSON.parse throw an error; we catch it and
    // ignore the message, because crashing the server would leave the rover
    // in whatever state it was in.
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }

    // msg?.type reads "type" only if msg exists (protects against "null").
    if (msg?.type === 'drive') {
      // Every valid drive message proves the phone is alive.
      // Note the order: only VALID drive messages feed the watchdog, so
      // garbage can never keep the rover running.
      watchdog.feed();

      // Pass on only the two fields the drive needs, not the whole message.
      // drive.set() validates them itself (invalid values become 0).
      drive.set({ left: msg.left, right: msg.right });
    }
  });

  // "close" fires when the tab is closed or the connection is lost.
  // We KNOW the controller is gone, so stop right away instead of waiting
  // 500 ms for the watchdog.
  socket.on('close', () => {
    console.log('[ws] controller disconnected');
    watchdog.stop();
    drive.stop('controller disconnected');
  });
});

// KNOWN LIMITATION: all connected phones share one drive and one watchdog.
// Two phones would fight over the controls, and one closing its tab stops the
// rover even while the other is driving. Fine for a single operator.

// --- Start -------------------------------------------------------------------

// Open the port and start accepting connections. Without a host argument,
// it accepts connections from every network (not only from the Pi itself).
httpServer.listen(PORT, () => {
  console.log(`Rover control running: http://localhost:${PORT}`);
  console.log("On your phone, use the Pi's hostname or IP address instead of localhost.");
});

// --- Shutdown ----------------------------------------------------------------

// SIGINT is the signal Ctrl+C sends. Catching it lets us stop the tracks
// before the program exits. A crash or a power cut skips this, which is why
// the real motor hardware will also need to stop on its own when signals stop.
process.on('SIGINT', () => {
  watchdog.stop();
  drive.stop('server shutting down');
  process.exit(0);
});
