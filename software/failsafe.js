// =============================================================================
// failsafe.js - the watchdog
// =============================================================================
//
// THE PROBLEM
// -----------
// The phone sends a message every 100 ms. If the wifi drops, the phone's
// battery dies or the browser freezes, the messages simply stop arriving.
// Code that reacts to messages can't notice this, because there is no
// message to react to. The rover would keep driving with its last command.
//
// THE SOLUTION
// ------------
// A timer. Every message restarts a countdown ("feeding the watchdog").
// As long as messages keep coming, the countdown never finishes. If they
// stop, the countdown runs out and the watchdog calls a function that stops
// the rover. Only a timer can notice that something STOPPED happening.
//
// This file knows nothing about tracks or networks. It only knows WHEN to
// act; server.js tells it WHAT to do (stop the drive). That split keeps it
// small, easy to test, and reusable for anything else that needs a timeout.

export class Watchdog {
  // Fields starting with # are private: only code inside this class can read
  // or change them. Outside code can't accidentally cancel the countdown.
  // For safety code, making misuse impossible beats writing "please don't".

  /** How long the watchdog waits before it fires, in milliseconds. */
  #timeoutMs;

  /** The function to call when the time runs out. */
  #onTimeout;

  /** The running countdown's ID from setTimeout, or null if none is running. */
  #timer = null;

  /**
   * @param {number} timeoutMs     milliseconds of silence before firing
   * @param {() => void} onTimeout what to do when that happens
   */
  constructor(timeoutMs, onTimeout) {
    this.#timeoutMs = timeoutMs;
    this.#onTimeout = onTimeout;
  }

  /**
   * Restarts the countdown. Call this on every message from the controller.
   */
  feed() {
    // Cancel the previous countdown first. Without this line, every message
    // would start an ADDITIONAL timer, and an old one would still fire and
    // stop the rover in the middle of driving.
    this.stop();

    // setTimeout(fn, ms) schedules fn to run once, ms milliseconds from now.
    // It does not pause the program. It returns an ID that we keep so we can
    // cancel the countdown later with clearTimeout.
    this.#timer = setTimeout(() => {
      this.#timer = null; // the countdown is over, so "armed" is now false
      this.#onTimeout();
    }, this.#timeoutMs);
  }

  /**
   * Cancels the countdown without firing (for example on a clean disconnect
   * or shutdown). Safe to call any number of times, even when nothing runs.
   * Functions that are safe to repeat are called "idempotent"; safety code
   * should be.
   */
  stop() {
    if (this.#timer !== null) {
      clearTimeout(this.#timer);
      this.#timer = null;
    }
  }

  /**
   * True while a countdown is running. Used by the tests to check the state
   * without being able to change it.
   */
  get armed() {
    return this.#timer !== null;
  }
}
