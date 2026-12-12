/* jasmine 2.99 does not await a promise returned by a spec or a hook, so every
 * caller bridges explicitly: waitFor(...) resolves, the chain's last step
 * asserts, and the final .then calls done. A rejection goes to done.fail, so
 * it fails the owning spec instead of looking like success.
 *
 * Poll until the predicate is true. The predicate may throw; its error is the
 * rejection. timeoutMs bounds the wait so a stuck page fails the spec instead
 * of hanging the run. */
export function waitFor(predicate, timeoutMs = 2000) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    (function poll() {
      let ready;
      try {
        ready = Boolean(predicate());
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
