/* The worker injects on every tabs.onUpdated event whose ping goes unanswered.
 * A navigation fires two of them, "loading" and "complete". At "loading" the
 * new document has no content script yet, so the ping fails and the tab is
 * injected; at "complete" the script injected a moment earlier has not answered
 * (or the ping is not live), so the ping fails again and a second sheet
 * attaches. deluminate.js guards itself, chrome.scripting.insertCSS does not.
 *
 * This drives the real onUpdated handler from background.js against a fake
 * chrome API that counts the injections. A fresh module URL gives a fresh
 * worker instance, because init() runs at import time and another spec already
 * imported background.js. */

const SITE_URL = 'https://example.com/index.html';
const TAB_ID = 7;

function flush() {
  return new Promise(resolve => setImmediate(resolve));
}

let updatedListeners = [];
let removedListeners = [];
let counts = {executeScript: 0, insertCSS: 0};
let importCount = 0;

function installChrome() {
  updatedListeners = [];
  removedListeners = [];
  counts = {executeScript: 0, insertCSS: 0};

  const chromeFake = {
    runtime: {
      id: 'deluminate-test',
      lastError: undefined,
      onMessage: {addListener() {}},
      onInstalled: {addListener() {}},
      getURL: path => `chrome-extension://test/${path}`,
      sendMessage() {},
    },
    storage: {
      local: {
        get: () => Promise.resolve({}),
        set: () => Promise.resolve(),
        remove: () => Promise.resolve(),
      },
      onChanged: {addListener() {}},
    },
    windows: {getAll: () => Promise.resolve([])},
    tabs: {
      onUpdated: {addListener(fn) { updatedListeners.push(fn); }},
      onReplaced: {addListener() {}},
      onRemoved: {addListener(fn) { removedListeners.push(fn); }},
      get(tabId, callback) { callback({id: tabId, url: SITE_URL}); },
      sendMessage(tabId, message, options, callback) {
        /* No content script answers a ping in this document. */
        chromeFake.runtime.lastError = {
          message: 'Could not establish connection. Receiving end does not exist.',
        };
        callback();
        chromeFake.runtime.lastError = undefined;
      },
    },
    scripting: {
      executeScript() {
        counts.executeScript += 1;
        return Promise.resolve();
      },
      insertCSS() {
        counts.insertCSS += 1;
        return Promise.resolve();
      },
    },
    action: {setTitle() {}},
    commands: {onCommand: {addListener() {}}},
  };
  return chromeFake;
}

function tabUpdated(status) {
  const tab = {id: TAB_ID, url: SITE_URL};
  for (const listener of updatedListeners) {
    listener(TAB_ID, {status, url: SITE_URL}, tab);
  }
}

describe('Background injects once per document', () => {
  beforeAll(async () => {
    globalThis.chrome = installChrome();
    Object.defineProperty(globalThis, 'navigator', {
      value: {appVersion: 'test'},
      configurable: true,
    });
    await import(`../background.js?inject-once=${++importCount}`);
    /* init()'s async IIFE syncs the store and injects into open windows. */
    await flush();
    expect(updatedListeners.length).toBe(1);
    expect(removedListeners.length).toBe(1);
  });

  it('injects once for one navigation, then again for the next document',
    async () => {
      tabUpdated('loading');
      await flush();
      tabUpdated('complete');
      await flush();

      expect(counts).toEqual({executeScript: 1, insertCSS: 1});

      /* A new document has committed on the same tab. */
      tabUpdated('loading');
      await flush();
      expect(counts).toEqual({executeScript: 2, insertCSS: 2});
    });
});
