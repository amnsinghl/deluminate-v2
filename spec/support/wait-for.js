/* Poll a synchronous predicate until it is truthy.
 *
 * Contract:
 *   - the predicate must be synchronous and return a plain truthy/falsy value.
 *     A return that is an object or a function with a readable `.then` method
 *     is a thenable, not a condition, and rejects with
 *     "waitFor predicate must be synchronous" rather than counting as true
 *     (which would resolve before the predicate had run to completion). Before
 *     that rejection the thenable gets a no-op rejection handler, so its own
 *     later rejection cannot surface as an unhandled rejection.
 *   - anything the predicate throws rejects with that error, including a throw
 *     from reading a `.then` getter.
 *   - the wait is bounded by timeoutMs (2s by default) and rejects with
 *     "waitFor timed out after <n>ms" so a stuck page fails the spec instead of
 *     hanging the run.
 *   - waitFor resolves with no value. Callers put their assertions in a
 *     following .then and finish the chain with .then(() => done(), done.fail),
 *     so a throw from an assertion rejects the chain and fails the owning spec.
 *
 * All of the inspection above runs inside the poll's try/catch, which is a
 * timer callback: nothing may escape it as an uncaught exception.
 *
 * jasmine 2.99 does not await a promise returned by a spec that also takes
 * done, so callers bridge to done explicitly. */
export function waitFor(predicate, timeoutMs = 2000) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    (function poll() {
      let ready;
      try {
        ready = predicate();
        const inspectable = (typeof ready === 'object' && ready !== null)
          || typeof ready === 'function';
        // Reading .then is part of the guard: a getter may throw.
        if (inspectable && typeof ready.then === 'function') {
          try {
            ready.catch(() => {});
          } catch (err) {
            // A thenable without a usable catch is still rejected as async;
            // there is nothing to attach, so nothing more to handle.
          }
          return reject(new Error('waitFor predicate must be synchronous'));
        }
      } catch (err) {
        return reject(err);
      }
      if (ready) {
        return resolve();
      }
      if (Date.now() - started > timeoutMs) {
        return reject(new Error(
          `waitFor timed out after ${timeoutMs}ms`));
      }
      setTimeout(poll, 5);
    })();
  });
}
