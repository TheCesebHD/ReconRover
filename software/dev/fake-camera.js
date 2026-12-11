// Fake camera for developing on a PC (Windows, macOS, Linux) without the Pi.
//
// It imitates what µStreamer will do on the Pi: serve an MJPEG stream at
//   http://<host>:8080/stream
// so the control page can't tell the difference.
//
// Run in a second terminal:  npm run fake-camera
//
// How MJPEG over HTTP works:
// The response never ends. Its content type is "multipart/x-mixed-replace",
// which tells the browser: "I'll keep sending parts, each one replaces the
// previous one". Each part is a single JPEG image. Send ~15 per second and
// an ordinary <img> tag shows it as video. No video player needed.

import { createServer } from 'node:http';
import { readdir, readFile } from 'node:fs/promises';

const PORT = Number(process.env.CAMERA_PORT ?? 8080);
const FPS = 15;
const BOUNDARY = 'frame'; // marker the browser uses to split the parts

// Load all test frames into memory once.
const dir = new URL('./frames/', import.meta.url);
const names = (await readdir(dir)).filter((n) => n.endsWith('.jpg')).sort();
const frames = await Promise.all(names.map((n) => readFile(new URL(n, dir))));
console.log(`[camera] loaded ${frames.length} test frames`);

const server = createServer((req, res) => {
  if (req.url !== '/stream') {
    res.writeHead(404).end('Not found. The stream is at /stream');
    return;
  }

  console.log(`[camera] viewer connected from ${req.socket.remoteAddress}`);
  res.writeHead(200, {
    'Content-Type': `multipart/x-mixed-replace; boundary=${BOUNDARY}`,
    'Cache-Control': 'no-cache, no-store',
    // The control page (port 3000) reads this stream (port 8080) with fetch().
    // Different port = different "origin" to the browser, which blocks it
    // unless the stream explicitly allows it (CORS). On the Pi, µStreamer
    // needs the matching option (--allow-origin).
    'Access-Control-Allow-Origin': '*',
    Connection: 'close',
  });

  let i = 0;
  const timer = setInterval(() => {
    const jpg = frames[i];
    i = (i + 1) % frames.length;
    res.write(`--${BOUNDARY}\r\nContent-Type: image/jpeg\r\nContent-Length: ${jpg.length}\r\n\r\n`);
    res.write(jpg);
    res.write('\r\n');
  }, 1000 / FPS);

  // Viewer left (tab closed, page reloaded): stop sending to them.
  req.on('close', () => {
    clearInterval(timer);
    console.log('[camera] viewer disconnected');
  });
});

server.listen(PORT, () => {
  console.log(`[camera] fake stream: http://localhost:${PORT}/stream`);
  console.log('[camera] Ctrl+C here to simulate the camera dying');
});
