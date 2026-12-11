// =============================================================================
// Tests for the safety-critical parts: the drive layer and the watchdog.
// Run with:  npm test
// =============================================================================
//
// HOW A TEST IS BUILT
// -------------------
// test('description', fn) registers one test. Inside, every test follows
// the same three steps ("arrange, act, assert"):
//   1. Arrange: build what you need (a drive, a watchdog, fake functions).
//   2. Act:     do the thing you want to test.
//   3. Assert:  check the result. assert.equal / assert.deepEqual fail the
//               test with your message if actual and expected differ.
//
// FAKE CLOCK
// ----------
// t.mock.timers.enable(...) replaces the real clock with a fake one, and
// t.mock.timers.tick(ms) moves it forward instantly. So a 500 ms timeout is
// tested in microseconds, gives the same result every time, and can be
// checked at exactly 499 and 500 ms, which real time never could.
//
// mock.fn() creates a fake function that records how often it was called.

import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { Watchdog } from '../failsafe.js';
import { createMockDrive, toTrackValue } from '../drive.js';

// A logger that prints nothing, so test output stays clean.
const silent = () => {};

// -----------------------------------------------------------------------------
// Watchdog
// -----------------------------------------------------------------------------

test('watchdog fires after the timeout if nobody feeds it', (t) => {
  // Arrange
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const onTimeout = mock.fn();
  const dog = new Watchdog(500, onTimeout);

  // Act + assert: just before the timeout nothing happens, exactly at it, it fires.
  dog.feed();
  t.mock.timers.tick(499);
  assert.equal(onTimeout.mock.callCount(), 0, 'should not fire early');
  t.mock.timers.tick(1);
  assert.equal(onTimeout.mock.callCount(), 1, 'should fire at 500 ms');
});

test('feeding the watchdog regularly keeps it from firing', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const onTimeout = mock.fn();
  const dog = new Watchdog(500, onTimeout);

  // Simulate 2 seconds of heartbeats, one every 100 ms, like the phone sends.
  for (let i = 0; i < 20; i++) {
    dog.feed();
    t.mock.timers.tick(100);
  }

  assert.equal(onTimeout.mock.callCount(), 0);
});

test('stop() cancels the watchdog without firing', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const onTimeout = mock.fn();
  const dog = new Watchdog(500, onTimeout);

  dog.feed();
  dog.stop();
  t.mock.timers.tick(1000);

  assert.equal(onTimeout.mock.callCount(), 0);
  assert.equal(dog.armed, false);
});

// -----------------------------------------------------------------------------
// Drive: input validation
// -----------------------------------------------------------------------------

test('valid speeds pass through unchanged', () => {
  assert.equal(toTrackValue(1), 1);
  assert.equal(toTrackValue(-1), -1);
  assert.equal(toTrackValue(0), 0);
  assert.equal(toTrackValue(0.5), 0.5);
});

test('speeds outside -1..+1 are limited to that range', () => {
  assert.equal(toTrackValue(5), 1);
  assert.equal(toTrackValue(-7), -1);
});

test('anything that is not a usable number becomes 0 (stop)', () => {
  // Everything a broken or malicious message could contain.
  for (const bad of ['forward', '1', null, undefined, NaN, Infinity, {}, [], true]) {
    assert.equal(toTrackValue(bad), 0, `expected 0 for ${String(bad)}`);
  }
});

// -----------------------------------------------------------------------------
// Drive: behaviour
// -----------------------------------------------------------------------------

test('a new drive starts with both tracks stopped', () => {
  const drive = createMockDrive(silent);
  assert.deepEqual(drive.current, { left: 0, right: 0 });
});

test('set() controls each track independently', () => {
  const drive = createMockDrive(silent);
  drive.set({ left: 1, right: -1 }); // spin right
  assert.deepEqual(drive.current, { left: 1, right: -1 });
});

test('a missing or broken track value stops that track', () => {
  const drive = createMockDrive(silent);
  drive.set({ left: 1, right: 1 });
  drive.set({ left: 1, right: 'fast' }); // broken right value
  assert.deepEqual(drive.current, { left: 1, right: 0 });
});

test('set() with no object at all stops both tracks', () => {
  const drive = createMockDrive(silent);
  drive.set({ left: 1, right: 1 });
  drive.set(null);
  assert.deepEqual(drive.current, { left: 0, right: 0 });
});

test('repeated identical commands are logged only once', () => {
  const log = mock.fn();
  const drive = createMockDrive(log);

  // The heartbeat repeats the same command many times.
  for (let i = 0; i < 10; i++) {
    drive.set({ left: 1, right: 1 });
  }

  assert.equal(log.mock.callCount(), 1);
});

test('stop() stops both tracks and logs the reason', () => {
  const log = mock.fn();
  const drive = createMockDrive(log);
  drive.set({ left: 1, right: -1 });

  drive.stop('test');

  assert.deepEqual(drive.current, { left: 0, right: 0 });
  // The last log call's first argument should mention the reason.
  const lastLine = log.mock.calls.at(-1).arguments[0];
  assert.match(lastLine, /STOP \(test\)/);
});

// -----------------------------------------------------------------------------
// Watchdog + drive together (the way server.js wires them)
// -----------------------------------------------------------------------------

test('a silent phone stops both tracks after the timeout', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const drive = createMockDrive(silent);
  const dog = new Watchdog(500, () => drive.stop('failsafe'));

  drive.set({ left: 1, right: 1 });
  dog.feed();
  t.mock.timers.tick(600); // the phone goes silent

  assert.deepEqual(drive.current, { left: 0, right: 0 });
});
