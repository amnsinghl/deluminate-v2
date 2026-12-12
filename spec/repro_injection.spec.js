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
  /* jsdom 9 has no MutationObserver; init() builds two of them. */
  globalThis.MutationObserver = class {
    constructor(callback) {
      this.callback = callback;
    }
    observe() {}
    disconnect() {}
  };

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
        addListener() {
          counts.message += 1;
        },
      },
    },
    storage: { local: { get: () => Promise.resolve({}) } },
  };

  return { counts };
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
