import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

/* Proof for the port of ademuri/deluminate 81410dd, converted from the donor's
 * mocha spec. The background injects the content script whenever its ping is
 * unanswered, so a tab can receive deluminate.js twice. Without a guard the
 * second copy adds a second onMessage listener, a second keydown handler and a
 * second pair of observers, so every message is applied twice.
 *
 * The page runs the real deluminate.js in jsdom through the module loader (as
 * spec/fork-dark-detection.spec.js does) with a fake chrome API and a counting
 * document. Each load uses a fresh URL so Node re-runs the script body in the
 * same page, which is what a second injection does in the browser. */

const TARGET = new URL('../deluminate.js', import.meta.url).href;

let importCount = 0;

function installPage() {
  const page = require('jsdom').jsdom(
    '<html><head></head><body><p>page text</p></body></html>');
  const {window} = page.defaultView;

  globalThis.window = window;
  globalThis.document = page;
  globalThis.NodeFilter = window.NodeFilter;
  globalThis.getComputedStyle = element => window.getComputedStyle(element);
  globalThis.requestAnimationFrame = callback => callback();
  /* jsdom 9 has no MutationObserver; init() builds two of them and a settings
   * answer builds the root watcher. Record them so a spec can fire one. */
  globalThis.MutationObserver = class {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe() {}
    disconnect() {}
  };

  const observers = [];
  const listeners = [];
  const counts = { keydown: 0, message: 0 };
  const addEventListener = page.addEventListener.bind(page);
  page.addEventListener = (type, listener, options) => {
    if (type === 'keydown') {
      counts.keydown += 1;
    }
    return addEventListener(type, listener, options);
  };

  globalThis.chrome = {
    runtime: {
      id: 'deluminate-test',
      lastError: undefined,
      getURL: path => `chrome-extension://test/${path}`,
      /* Never answer init: this spec only counts what loading registers. */
      sendMessage() {},
      onMessage: {
        addListener(listener) {
          counts.message += 1;
          listeners.push(listener);
        },
      },
    },
    storage: { local: { get: () => Promise.resolve({}) } },
  };

  return { counts, listeners, observers };
}

describe('Content-script re-entry guard (ademuri 81410dd)', () => {
  it('stays at one message listener and one keydown handler', async () => {
    const { counts } = installPage();

    await import(`${TARGET}?injection=${++importCount}`);
    expect(counts.message).toBe(1);
    expect(counts.keydown).toBe(1);

    await import(`${TARGET}?injection=${++importCount}`);
    expect(counts.message).toBe(1);
    expect(counts.keydown).toBe(1);
  });
});

/* The guard is a page-level flag, but a dead context (extension reload) leaves
 * it set, so every later injection returns at the top and the tab stays
 * un-inverted until a hard reload. unloadAll() runs exactly when the context is
 * gone; it clears the flag so the next injection builds a live context.
 *
 * What this proves: after checkDisconnected() runs unloadAll(), a fresh load of
 * the script registers a listener and answers a settings message. The fake
 * models the dead context by dropping its listener list, as the browser stops
 * delivering to an invalidated context; it does not model Chrome's invalidation
 * itself, which in the browser also makes chrome.* calls throw. */
describe('A dead context can be re-injected (window.deluminateInjected)', () => {
  it('clears the guard in unloadAll so the next injection answers again',
    async () => {
      const {listeners, observers} = installPage();

      await import(`${TARGET}?dead=${++importCount}`);
      expect(listeners.length).toBe(1);
      listeners[0](
        {
          enabled: true,
          scheme: 'delumine-smart',
          modifiers: ['force_text'],
          settings: {},
        },
        {},
        () => {},
      );
      expect(document.documentElement.getAttribute('hc'))
        .toBe('delumine-smart force_text');

      /* The worker is gone. Its invalidated context cannot receive anything,
       * so the browser drops the listener; checkDisconnected() is what the
       * page's own observer callback runs first. */
      chrome.runtime.id = undefined;
      observers[0].callback([]);
      listeners.length = 0;

      await import(`${TARGET}?dead=${++importCount}`);
      expect(listeners.length).toBe(1);

      /* The new context answers, so the page is live again. */
      listeners[0](
        {
          enabled: true,
          scheme: 'delumine-smart',
          modifiers: ['kill_background'],
          settings: {},
        },
        {},
        () => {},
      );
      expect(document.documentElement.getAttribute('hc'))
        .toBe('delumine-smart kill_background');
    });
});
