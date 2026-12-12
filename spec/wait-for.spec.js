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
});
