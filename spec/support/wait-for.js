/* jasmine 2 has no promise support in hooks or specs, and the page scripts
 * load settings asynchronously. Poll for the condition, then run the
 * assertions, then call done. */
export function waitFor(predicate, done, check = () => {}) {
  const started = Date.now();
  (function poll() {
    let ready = false;
    try {
      ready = Boolean(predicate());
    } catch (err) {
      return done.fail(err);
    }
    if (ready) {
      try {
        check();
      } catch (err) {
        return done.fail(err);
      }
      return done();
    }
    if (Date.now() - started > 2000) {
      return done.fail(new Error('waitFor timed out'));
    }
    setTimeout(poll, 5);
  })();
}
