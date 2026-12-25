// One active AI run at a time. Every run gets an epoch token + AbortSignal;
// late results from a cancelled/replaced run can check isCurrent() and bail out.
export function createRunGuard() {
  let epoch = 0;
  let controller = null;

  return {
    get epoch() {
      return epoch;
    },
    begin() {
      epoch += 1;
      controller?.abort("superseded");
      controller = new AbortController();
      const token = epoch;
      const mine = controller;
      return {
        token,
        signal: mine.signal,
        isCurrent: () => token === epoch,
      };
    },
    cancel(reason = "cancelled") {
      epoch += 1;
      controller?.abort(reason);
      controller = null;
    },
    isCurrent(token) {
      return token === epoch;
    },
  };
}
