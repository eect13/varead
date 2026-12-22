// Minimal browser shim for Node's `stream` module referenced only as a dead
// prototype branch inside `sax` (bundled via @lingo-reader XML helpers).
export class Stream {
  pipe<T>(dest: T): T {
    return dest;
  }
}

export default { Stream };
