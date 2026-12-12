/* Poll a synchronous predicate until it is truthy.
 *
 * Contract:
 *   - the predicate must be synchronous and return a plain truthy/falsy value;
 *     a thenable return is rejected with "waitFor predicate must be synchronous"
 *     rather than treated as true, which would resolve before the predicate had
 *     run to completion;
 *   - an error thrown by the predicate rejects with that error;
 *   - the wait is bounded by timeoutMs (2s by default) and rejects with
 *     "waitFor timed out after <n>ms" so a stuck page fails the spec instead of
 *     hanging the run;
 *   - waitFor resolves with no value. Callers put their assertions in a
 *     following .then and finish the chain with .then(() => done(), done.fail),
 *     so a throw from an assertion rejects the chain and fails the owning spec.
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
      } catch (err) {
        return reject(err);
      }
      if (ready !== null && typeof ready === 'object'
          && typeof ready.then === 'function') {
        return reject(new Error('waitFor predicate must be synchronous'));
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
