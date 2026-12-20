import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

/* End-to-end unit test of the D2-02 startup path: the background worker's
 * message dispatcher, common.js settings readiness, and deluminate.js applying
 * the answer. Runs in Node with a fake chrome API and jsdom for the page.
 *
 * The steps below are one timeline: the first waits for a settings read that
 * the second resolves, the third starts a tab update that the fourth finishes,
 * and the page-side steps build on the generation the second recorded. They
 * are assertions inside one spec on purpose, and the file is named .scenario.js
 * so the default spec glob leaves it to jasmine-startup.json: a shuffled run
 * cannot replay a timeline, and no step may be skipped.
 */

const SITE_URL = 'https://example.com/page';

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return {promise, resolve, reject};
}

function flush() {
  return new Promise(resolve => setImmediate(resolve));
}

const settingsRead = deferred();
const runtimeListeners = [];
const initResponses = [];
const tabMessages = [];
let workerListener = null;
let pageListener = null;
let common = null;
let baseGeneration = null;
let getAll = () => Promise.resolve([{id: 1, tabs: [{id: 1, url: SITE_URL}]}]);

const chromeFake = {
  runtime: {
    id: 'deluminate-test',
    lastError: undefined,
    onMessage: {
      addListener(fn) {
        runtimeListeners.push(fn);
      },
    },
    onInstalled: {addListener() {}},
    getURL: path => `chrome-extension://test/${path}`,
    sendMessage(message, options, callback) {
      // A content script's sendMessage is answered by the worker, never by the
      // content script's own onMessage listener.
      if (!workerListener) {
        throw new Error('background listener not registered yet');
      }
      const sender = {tab: {id: 1, url: SITE_URL}, frameId: 0};
      let answered = false;
      const sendResponse = (response) => {
        if (answered) return;
        answered = true;
        if (message.init) {
          initResponses.push(response);
        }
        if (typeof callback === 'function') {
          callback(response);
        }
      };
      return workerListener(message, sender, sendResponse) === true;
    },
  },
  storage: {
    local: {
      get: () => settingsRead.promise,
      set: () => Promise.resolve(),
      remove: () => Promise.resolve(),
    },
    onChanged: {addListener() {}},
  },
  windows: {
    getAll: options => getAll(options),
  },
  tabs: {
    onUpdated: {addListener() {}},
    onReplaced: {addListener() {}},
    onRemoved: {addListener() {}},
    sendMessage(tabId, message, options, callback) {
      tabMessages.push({tabId, message});
      if (typeof callback === 'function') callback();
    },
  },
  webNavigation: {
    onHistoryStateUpdated: {
      addListener() {},
    },
  },
  scripting: {
    executeScript: () => Promise.resolve(),
    insertCSS: () => Promise.resolve(),
  },
  action: {setTitle() {}},
  commands: {onCommand: {addListener() {}}},
};

describe('D2-02 startup barrier', () => {
  beforeAll(async () => {
    globalThis.chrome = chromeFake;
    Object.defineProperty(globalThis, 'navigator', {
      value: {appVersion: 'test'},
      configurable: true,
    });
    const pageDocument = require('jsdom').jsdom(
      '<html><body><p>page text</p></body></html>', {url: SITE_URL});
    globalThis.window = pageDocument.defaultView;
    globalThis.document = pageDocument;
    globalThis.MutationObserver = class {
      constructor(callback) {
        this.callback = callback;
      }
      observe() {}
      disconnect() {}
    };

    common = await import('../../common.js');
    await import('../../background.js');
    workerListener = runtimeListeners[0];
    await import('../../deluminate.js');
    pageListener = runtimeListeners[1];
    await flush();
  });

  it('answers a page only after one validated settings snapshot', async () => {
    // 1. Settings have not loaded: the worker must not answer the page, and
    //    the page must not be painted.
    expect(common.isStoreReady()).toBe(false);
    expect(initResponses.length).toBe(0);
    expect(document.documentElement.hasAttribute('hc')).toBe(false);
    expect(document.getElementById('deluminate_backdrop')).toBe(null);

    // 2. The stored state is global Off and this site Normal. Once the read
    //    resolves, the worker answers with it, and the page stays unpainted.
    settingsRead.resolve({
      enabled: false,
      sites: [
        ['', 'smart'],
        ['example.com', 'normal'],
      ],
    });
    await flush();
    await flush();

    expect(common.isStoreReady()).toBe(true);
    expect(initResponses.length).toBe(1);
    expect(initResponses[0].enabled).toBe(false);
    expect(initResponses[0].scheme).toBe('normal');
    expect(typeof initResponses[0].revision).toBe('number');
    expect(typeof initResponses[0].generation).toBe('number');
    baseGeneration = initResponses[0].generation;
    expect(document.documentElement.hasAttribute('hc')).toBe(false);
    expect(document.getElementById('deluminate_backdrop')).toBe(null);

    // 3. A tab update whose settings snapshot is superseded while the tab
    //    list is still being read must send nothing.
    const windowsRead = deferred();
    getAll = () => windowsRead.promise;
    tabMessages.length = 0;

    workerListener({'update_tabs': true}, {tab: {id: 1, url: SITE_URL}}, () => {});
    await flush();

    // A newer settings state lands while the tab list is still being read.
    common.setEnabled(true);
    await flush();

    windowsRead.resolve([{id: 1, tabs: [{id: 1, url: SITE_URL}]}]);
    await flush();

    expect(tabMessages.length).toBe(0);

    // 4. The next update is built from the current revision and does send.
    getAll = () => Promise.resolve([{id: 1, tabs: [{id: 1, url: SITE_URL}]}]);
    tabMessages.length = 0;

    workerListener({'update_tabs': true}, {tab: {id: 1, url: SITE_URL}}, () => {});
    await flush();

    expect(tabMessages.length).toBe(1);
    expect(tabMessages[0].message.enabled).toBe(true);
    expect(typeof tabMessages[0].message.revision).toBe('number');

    // 5. On the page, an answer from an older revision within one worker
    //    generation must not overwrite a newer one.
    const newer = {
      enabled: true,
      scheme: 'noinvert-dim2',
      modifiers: [],
      settings: {},
      generation: baseGeneration,
      revision: 5,
    };
    pageListener(newer, {}, () => {});
    expect(document.documentElement.getAttribute('hc')).toContain('noinvert-dim2');

    const older = {
      enabled: false,
      scheme: 'normal',
      modifiers: [],
      settings: {},
      generation: baseGeneration,
      revision: 4,
    };
    pageListener(older, {}, () => {});
    expect(document.documentElement.getAttribute('hc')).toContain('noinvert-dim2');

    // 6. The worker restarted: its revision counter starts over, so a lower
    //    revision from a later generation is still the newest snapshot.
    const restarted = {
      enabled: true,
      scheme: 'noinvert-dim3',
      modifiers: [],
      settings: {},
      generation: baseGeneration + 1,
      revision: 1,
    };
    pageListener(restarted, {}, () => {});
    expect(document.documentElement.getAttribute('hc')).toContain('noinvert-dim3');

    // 7. An answer from an earlier generation loses at any revision.
    const earlierWorker = {
      enabled: false,
      scheme: 'normal',
      modifiers: [],
      settings: {},
      generation: baseGeneration - 1,
      revision: 9999,
    };
    pageListener(earlierWorker, {}, () => {});
    expect(document.documentElement.getAttribute('hc')).toContain('noinvert-dim3');

    // 8. A newer snapshot that turns the extension off clears the page.
    const off = {
      enabled: false,
      scheme: 'normal',
      modifiers: [],
      settings: {},
      generation: baseGeneration + 1,
      revision: 2,
    };
    pageListener(off, {}, () => {});
    expect(document.documentElement.hasAttribute('hc')).toBe(false);
    expect(document.getElementById('deluminate_backdrop')).toBe(null);
  });
});
