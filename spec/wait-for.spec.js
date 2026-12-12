/* jasmine-core 2.99 does not await a promise returned from a spec written with
 * a done callback, so the suite's specs bridge by hand: the chain ends in one
 * .then that calls done, and a rejection goes to done.fail. These specs pin
 * that contract down: a delayed final step keeps the spec open, and a failing
 * final step is reported as a failure rather than as a pass. */
import {waitFor} from './support/wait-for.js';

describe('waitFor', () => {
  it('keeps the spec open until a delayed final step has run', function(done) {
    const order = [];
    const started = Date.now();
    let ready = false;
    setTimeout(() => { ready = true; }, 20);

    waitFor(() => {
      if (order.length === 0) {
        order.push('polled');
      }
      return ready;
    })
      .then(() => {
        order.push('final step');
      })
      .then(() => {
        // The promise did not settle while the predicate was still false...
        expect(Date.now() - started).toBeGreaterThan(14);
        // ...and the final step ran before the spec was allowed to finish.
        expect(order).toEqual(['polled', 'final step']);
        done();
      }, done.fail);
  });

  it('rejects instead of resolving when the final step throws',
    function(done) {
      let resolved = false;
      waitFor(() => true)
        .then(() => {
          throw new Error('final step failed');
        })
        .then(
          () => {
            resolved = true;
            done.fail('the chain resolved even though its final step threw');
          },
          err => {
            expect(err.message).toBe('final step failed');
            expect(resolved).toBe(false);
            done();
          });
    });

  it('rejects when the predicate returns a promise', function(done) {
    // A promise is not a condition: treating it as truthy would resolve before
    // the predicate had run to completion. The helper rejects it instead.
    waitFor(() => Promise.resolve(false), 30).then(
      () => done.fail('waitFor resolved for an asynchronous predicate'),
      err => {
        expect(err.message).toBe('waitFor predicate must be synchronous');
        done();
      });
  });

  it('rejects when the predicate throws', function(done) {
    waitFor(() => {
      throw new Error('predicate failed');
    }).then(
      () => done.fail('the chain resolved even though the predicate threw'),
      err => {
        expect(err.message).toBe('predicate failed');
        done();
      });
  });

  it('rejects when the condition never becomes true', function(done) {
    waitFor(() => false, 30).then(
      () => done.fail('the chain resolved although the condition stayed false'),
      err => {
        expect(err.message).toBe('waitFor timed out after 30ms');
        done();
      });
  });

  it('rejects a callable thenable', function(done) {
    // A function can carry a .then method. It is not a condition either, and
    // checking typeof === 'object' missed it.
    const callable = function callableThenable() {};
    callable.then = () => {};
    waitFor(() => callable, 30).then(
      () => done.fail('waitFor resolved for a callable thenable'),
      err => {
        expect(err.message).toBe('waitFor predicate must be synchronous');
        done();
      });
  });

  it('rejects when reading then throws on a later poll', function(done) {
    const uncaught = [];
    const onUncaught = err => uncaught.push(err);
    process.on('uncaughtException', onUncaught);
    const cleanup = () => process.removeListener('uncaughtException', onUncaught);

    let polls = 0;
    waitFor(() => {
      polls += 1;
      if (polls === 1) {
        return false;
      }
      return {
        get then() {
          throw new Error('then getter failed');
        },
      };
    }, 200).then(
      () => {
        cleanup();
        done.fail('waitFor resolved although the then getter threw');
      },
      err => {
        cleanup();
        // The getter threw inside a timer callback: nothing may reach the
        // process as an uncaught exception.
        setTimeout(() => {
          expect(uncaught).toEqual([]);
          expect(err.message).toBe('then getter failed');
          done();
        }, 0);
      });
  });

  it('leaves no unhandled rejection when the predicate rejects',
    function(done) {
      const rejections = [];
      const onRejection = reason => rejections.push(reason);
      process.on('unhandledRejection', onRejection);
      const cleanup =
        () => process.removeListener('unhandledRejection', onRejection);

      waitFor(async () => {
        throw new Error('predicate rejected');
      }, 30).then(
        () => {
          cleanup();
          done.fail('waitFor resolved for an asynchronous predicate');
        },
        err => {
          expect(err.message).toBe('waitFor predicate must be synchronous');
          // The predicate's own promise must already be handled, so no
          // unhandledRejection is emitted by the end of this tick.
          setTimeout(() => {
            cleanup();
            expect(rejections).toEqual([]);
            done();
          }, 0);
        });
    });

  it('sends a terminal failure to the failure callback, never the success one',
    function(done) {
      /* The production shape is waitFor(...).then(assertions)
       * .then(() => done(), done.fail). Feed that shape a fake done so the
       * attribution can be read directly instead of inferred from the run's
       * overall verdict. */
      function fakeDone(label) {
        const success = jasmine.createSpy(`${label} done`);
        const failure = jasmine.createSpy(`${label} done.fail`);
        const bridge = Object.assign(
          () => success(), {fail: err => failure(err)});
        return {bridge, success, failure};
      }

      // A terminal step that throws, as a failed page read does.
      const assertionCase = fakeDone('assertion');
      waitFor(() => true)
        .then(() => {
          throw new Error('final assertion failed');
        })
        .then(() => assertionCase.bridge(), assertionCase.bridge.fail);

      // A wait that rejects.
      const waitCase = fakeDone('wait');
      waitFor(() => {
        throw new Error('predicate failed');
      })
        .then(() => {})
        .then(() => waitCase.bridge(), waitCase.bridge.fail);

      // A callable thenable, which must not be accepted as true.
      const asyncCase = fakeDone('async');
      const callable = function callableThenable() {};
      callable.then = () => {};
      waitFor(() => callable)
        .then(() => {})
        .then(() => asyncCase.bridge(), asyncCase.bridge.fail);

      setTimeout(() => {
        expect(assertionCase.success).not.toHaveBeenCalled();
        expect(assertionCase.failure.calls.count()).toBe(1);
        expect(assertionCase.failure.calls.argsFor(0)[0].message)
          .toBe('final assertion failed');

        expect(waitCase.success).not.toHaveBeenCalled();
        expect(waitCase.failure.calls.count()).toBe(1);
        expect(waitCase.failure.calls.argsFor(0)[0].message)
          .toBe('predicate failed');

        expect(asyncCase.success).not.toHaveBeenCalled();
        expect(asyncCase.failure.calls.count()).toBe(1);
        expect(asyncCase.failure.calls.argsFor(0)[0].message)
          .toBe('waitFor predicate must be synchronous');

        done();
      }, 20);
    });
});
