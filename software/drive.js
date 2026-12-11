// =============================================================================
// drive.js - the drive layer
// =============================================================================
//
// This is the ONLY file that will ever control the tracks. Every other file
// talks to the tracks through the three members returned by createMockDrive():
//
//   drive.set({ left, right })   set the speed of both tracks
//   drive.stop(reason)           stop both tracks, and log why
//   drive.current                read the current speeds, e.g. { left: 1, right: 0 }
//
// HOW A TRACKED ROVER STEERS
// --------------------------
// The rover has two tracks, like a tank. There is no steering wheel: it turns
// by running the two tracks differently.
//
//   left   right    what the rover does
//   ----   -----    -----------------------------------------------
//    +1     +1      drives forward
//    -1     -1      drives backward
//    +1     -1      spins right on the spot
//    -1     +1      spins left on the spot
//    +1      0      curves right (only the left track pushes)
//     0      0      stands still
//
// WHY NUMBERS INSTEAD OF WORDS
// ----------------------------
// Each track's speed is a number from -1 (full backward) to +1 (full forward),
// with 0 meaning stopped. Today the buttons only ever send -1, 0 or +1.
// Using numbers now means that proportional speed later (for example 0.5 for
// half speed) needs no change to the message format, only to the buttons.
//
// THE MOCK
// --------
// There are no motors yet, so this "mock" version only prints what it would
// do. A real version, createMotorDrive(), will later have exactly the same
// three members and talk to the motor controller instead. server.js will then
// switch one line, and nothing else in the project has to change.

/** Slowest allowed track speed: full speed backward. */
export const TRACK_MIN = -1;

/** Fastest allowed track speed: full speed forward. */
export const TRACK_MAX = 1;

/**
 * Turns any input into a safe track speed.
 *
 * Messages come from the network, so they can contain anything: text, null,
 * missing fields, NaN, huge numbers. This function makes sure only a valid
 * speed ever reaches the tracks:
 *   - anything that is not a real number becomes 0 (stopped), because when
 *     we don't understand a command, the safe thing is to stop;
 *   - numbers outside -1..+1 are limited ("clamped") to that range.
 *
 * Examples:  toTrackValue(1) -> 1    toTrackValue(5) -> 1
 *            toTrackValue('fast') -> 0    toTrackValue(undefined) -> 0
 *
 * @param {unknown} value  whatever arrived in the message
 * @returns {number}       a number between TRACK_MIN and TRACK_MAX
 */
export function toTrackValue(value) {
  // typeof checks the kind of value. Number.isFinite rejects NaN and Infinity,
  // which are technically "numbers" in JavaScript but not usable speeds.
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return 0;
  }
  // Math.max lifts values below the minimum up to it, Math.min lowers values
  // above the maximum down to it. Together they "clamp" the value into range.
  return Math.min(TRACK_MAX, Math.max(TRACK_MIN, value));
}

/**
 * Creates a drive that only logs instead of moving motors.
 *
 * This is a "factory": a function that builds and returns a new object.
 * Each call creates an independent drive with its own state, which the
 * tests use to start every test from a clean slate.
 *
 * @param {(text: string) => void} [log=console.log]
 *   Where to print messages. Normally the terminal; the tests pass a function
 *   that does nothing, to keep the test output clean.
 */
export function createMockDrive(log = console.log) {
  // The current speed of each track. These variables live inside the factory,
  // so code outside can't change them directly. The only way to change them
  // is through set() and stop() below, which always validate their input.
  // (A function remembering variables from where it was created is called a
  // "closure".)
  let left = 0;
  let right = 0;

  return {
    /**
     * Sets both track speeds at once.
     *
     * @param {{ left?: unknown, right?: unknown }} tracks
     *   The wanted speeds. Missing or invalid values count as 0 (stopped).
     */
    set(tracks) {
      // tracks?.left reads "left" only if tracks exists. If someone calls
      // set() with nothing or with null, both values simply become 0.
      const nextLeft = toTrackValue(tracks?.left);
      const nextRight = toTrackValue(tracks?.right);

      // The phone repeats its command every 100 ms (the heartbeat). Without
      // this check, the terminal would fill with ten identical lines per
      // second. With real motors it also avoids resending the same signal.
      if (nextLeft === left && nextRight === right) {
        return;
      }

      left = nextLeft;
      right = nextRight;
      log(`[drive] ${describe(left, right)}`);
    },

    /**
     * Stops both tracks immediately.
     *
     * This is separate from set({ left: 0, right: 0 }) so the log can say WHY
     * the rover stopped ("failsafe", "controller disconnected", ...). When
     * something unexpected happens on the field, that reason tells you which
     * safety net caught it.
     *
     * @param {string} [reason='']  short explanation for the log
     */
    stop(reason = '') {
      // Already standing still: nothing to do, nothing to log.
      if (left === 0 && right === 0) {
        return;
      }

      left = 0;
      right = 0;
      // The ternary (condition ? a : b) adds " (reason)" only if a reason was given.
      log(`[drive] STOP${reason ? ` (${reason})` : ''}`);
    },

    /**
     * The current speeds, e.g. { left: 1, right: -1 }.
     *
     * "get" makes this a getter: you read it like a value (drive.current),
     * but it runs this function. Because it returns a new object each time,
     * code outside can look at the speeds but can't change them.
     */
    get current() {
      return { left, right };
    },
  };
}

// -----------------------------------------------------------------------------
// Helpers (not exported: only used inside this file)
// -----------------------------------------------------------------------------

/**
 * Builds a readable log line, e.g. "left FORWARD   right BACKWARD".
 *
 * @param {number} left
 * @param {number} right
 * @returns {string}
 */
function describe(left, right) {
  return `left ${describeTrack(left)}   right ${describeTrack(right)}`;
}

/**
 * Describes one track's speed in words, e.g. "FORWARD" or "FORWARD 50%".
 *
 * @param {number} value  a speed between -1 and +1
 * @returns {string}
 */
function describeTrack(value) {
  if (value === 0) return 'STOP    ';
  const direction = value > 0 ? 'FORWARD ' : 'BACKWARD';
  // Full speed needs no percentage; partial speeds (later) show one.
  const magnitude = Math.abs(value);
  return magnitude === 1 ? direction : `${direction} ${Math.round(magnitude * 100)}%`;
}
