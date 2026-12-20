/* The worker injects when a tab update's ping goes unanswered. A navigation
 * fires two updates, "loading" and "complete", and the ping can fail for both:
 * at "loading" the new document has no content script, and at "complete" the
 * script injected a moment earlier has not answered yet. deluminate.js guards
 * itself, chrome.scripting.insertCSS does not, so a second sheet attaches.
 *
 * The marker therefore has to record the outcome, not the attempt: an
 * injection that rejected must be retried when the next ping fails, and one
 * that succeeded must not. These specs drive the real onUpdated/onReplaced
 * handlers against a fake chrome API that counts the injections. A fresh
 * module URL gives a fresh worker instance, because init() runs at import time
 * and another spec already imported background.js. */

const SITE_URL = 'https://example.com/index.html';
const TAB_ID = 7;

function flush() {
  return new Promise(resolve => setImmediate(resolve));
}

let updatedListeners = [];
let replacedListeners = [];
let removedListeners = [];
let historyListeners = [];
let sentMessages = [];
let counts = {executeScript: 0, insertCSS: 0};
let cssCalls = [];
let cssDeferred = null;
let tabsGetCallback = null;
let importCount = 0;

function installChrome(options = {}) {
  updatedListeners = [];
  replacedListeners = [];
  removedListeners = [];
  historyListeners = [];
  sentMessages = [];
  counts = {executeScript: 0, insertCSS: 0};
  cssCalls = [];
  cssDeferred = null;
  tabsGetCallback = null;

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
    windows: {
      getAll: () => Promise.resolve(
        options.openTabs ? [{id: 1, tabs: options.openTabs}] : []),
    },
    tabs: {
      onUpdated: {addListener(fn) { updatedListeners.push(fn); }},
      onReplaced: {addListener(fn) { replacedListeners.push(fn); }},
      onRemoved: {addListener(fn) { removedListeners.push(fn); }},
      query(query, callback) {
        const tabs = [{id: TAB_ID, active: true, url: options.activeTabUrl || SITE_URL}];
        if (typeof callback === 'function') callback(tabs);
        return Promise.resolve(tabs);
      },
      get(tabId, callback) {
        if (Boolean(options.deferTabsGet)) {
          /* Hold the callback so a tab update can land first. */
          tabsGetCallback = () => callback({id: tabId, url: SITE_URL});
          return;
        }
        if (Boolean(options.failTabsGet)) {
          chromeFake.runtime.lastError = {message: `No tab with id: ${tabId}`};
          callback(undefined);
          chromeFake.runtime.lastError = undefined;
          return;
        }
        callback({id: tabId, url: SITE_URL});
      },
      sendMessage(tabId, message, sendOptions, callback) {
        sentMessages.push({tabId, message});
        if (message && message.pingTab && options.liveScript) {
          if (typeof callback === 'function') {
            callback({
              live: true,
              documentId: 'test-document',
              url: options.activeTabUrl || SITE_URL,
            });
          }
          return;
        }
        /* No content script answers a ping in this document. */
        chromeFake.runtime.lastError = {
          message: 'Could not establish connection. Receiving end does not exist.',
        };
        if (typeof callback === 'function') callback();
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
        if (Boolean(options.deferFirstCSS) && counts.insertCSS === 1) {
          /* Let the spec hold the first sheet open, so two pings can meet the
           * same pending attempt. */
          cssCalls.push('pending');
          return new Promise((resolve, reject) => {
            cssDeferred = {resolve, reject};
          });
        }
        const fail = Boolean(options.failFirstCSS) && counts.insertCSS === 1;
        cssCalls.push(fail ? 'reject' : 'resolve');
        return fail
          ? Promise.reject(new Error('insertCSS failed'))
          : Promise.resolve();
      },
    },
    action: {setTitle() {}},
    commands: {onCommand: {addListener() {}}},
    webNavigation: {
      onHistoryStateUpdated: {addListener(fn) { historyListeners.push(fn); }},
    },
  };
  return chromeFake;
}

async function startWorker(options) {
  globalThis.chrome = installChrome(options);
  await import(`../background.js?inject-once=${++importCount}`);
  /* init()'s async IIFE syncs the store and injects into open windows. */
  await flush();
  expect(updatedListeners.length).toBe(1);
  expect(replacedListeners.length).toBe(1);
  expect(removedListeners.length).toBe(1);
  expect(historyListeners.length).toBe(1);
  return {
    counts: () => counts,
    sentMessages: () => sentMessages,
    historyUpdated(url, frameId = 0) {
      for (const listener of historyListeners) {
        listener({tabId: TAB_ID, frameId, url});
      }
    },
    cssCalls: () => cssCalls,
    rejectFirstCSS(error = new Error('insertCSS failed')) {
      cssDeferred.reject(error);
    },
    runTabsGet() {
      tabsGetCallback();
    },
    updated(status) {
      const changeInfo = {status};
      if (status !== 'unloaded') changeInfo.url = SITE_URL;
      const tab = {id: TAB_ID, url: SITE_URL};
      for (const listener of updatedListeners) {
        listener(TAB_ID, changeInfo, tab);
      }
    },
    replaced(addedTabId, removedTabId) {
      for (const listener of replacedListeners) {
        listener(addedTabId, removedTabId);
      }
    },
  };
}

describe('Background injects once per document', () => {
  beforeAll(() => {
    Object.defineProperty(globalThis, 'navigator', {
      value: {appVersion: 'test'},
      configurable: true,
    });
  });

  it('does not inject into a document whose controller answers the startup ping',
    async () => {
      const worker = await startWorker({
        liveScript: true,
        openTabs: [{id: TAB_ID, url: SITE_URL}],
      });
      await flush();
      expect(worker.counts()).toEqual({executeScript: 0, insertCSS: 0});
      expect(worker.sentMessages().some(m => m.message.pingTab)).toBe(true);
    });

  it('injects once into an open tab whose controller does not answer', async () => {
    const worker = await startWorker({
      openTabs: [{id: TAB_ID, url: SITE_URL}],
    });
    await flush();
    await flush();
    expect(worker.counts()).toEqual({executeScript: 1, insertCSS: 1});
  });

  it('sends the rule for the new URL on a same-document route change',
    async () => {
      const worker = await startWorker();
      worker.historyUpdated('https://example.com/other');
      await flush();

      const states = worker.sentMessages()
        .filter(entry => !entry.message.pingTab);
      expect(states.length).toBe(1);
      expect(states[0].tabId).toBe(TAB_ID);
      expect(states[0].message.url).toBe('https://example.com/other');
      expect(typeof states[0].message.sequence).toBe('number');

      worker.historyUpdated('https://example.com/iframe-route', 3);
      await flush();
      expect(worker.sentMessages().filter(e => !e.message.pingTab).length)
        .toBe(1);
    });

  it('injects once for one navigation, then again for the next document',
    async () => {
      const worker = await startWorker();
      worker.updated('loading');
      await flush();
      worker.updated('complete');
      await flush();

      expect(worker.counts()).toEqual({executeScript: 1, insertCSS: 1});

      /* A new document has committed on the same tab. */
      worker.updated('loading');
      await flush();
      expect(worker.counts()).toEqual({executeScript: 2, insertCSS: 2});
    });

  it('retries when the injection failed and the next ping fails', async () => {
    const worker = await startWorker({failFirstCSS: true});
    worker.updated('loading');
    await flush();
    worker.updated('complete');
    await flush();
    await flush();

    expect(worker.counts()).toEqual({executeScript: 2, insertCSS: 2});
    /* The first sheet never attached; the retry is the one that did. */
    expect(worker.cssCalls()).toEqual(['reject', 'resolve']);
  });

  it('retries once when two failed pings meet one pending attempt',
    async () => {
      const worker = await startWorker({deferFirstCSS: true});
      worker.updated('loading');
      await flush();
      expect(worker.counts()).toEqual({executeScript: 1, insertCSS: 1});

      /* Both pings see the same pending entry and wait for its outcome. */
      worker.updated('complete');
      worker.updated('complete');
      await flush();

      worker.rejectFirstCSS();
      await flush();
      await flush();
      await flush();

      expect(worker.counts()).toEqual({executeScript: 2, insertCSS: 2});
    });

  it('does not retry an injection that succeeded', async () => {
    /* Cannot fail on 980f76b: it already skipped the second event. It guards
     * the promise path, where a wrong success reading would retry. */
    const worker = await startWorker();
    worker.updated('loading');
    await flush();
    worker.updated('complete');
    await flush();
    await flush();

    expect(worker.counts()).toEqual({executeScript: 1, insertCSS: 1});
  });

  it('injects again into a replaced tab that is already in the map',
    async () => {
      /* Cannot fail on 980f76b: it injected unconditionally there. It guards
       * the new map, so a replaced tab is deleted and re-injected. */
      const worker = await startWorker();
      worker.updated('loading');
      await flush();
      worker.updated('complete');
      await flush();
      expect(worker.counts()).toEqual({executeScript: 1, insertCSS: 1});

      worker.replaced(TAB_ID, 99);
      await flush();
      expect(worker.counts()).toEqual({executeScript: 2, insertCSS: 2});
    });

  it('injects again after the tab is unloaded', async () => {
    const worker = await startWorker();
    worker.updated('loading');
    await flush();
    worker.updated('complete');
    await flush();
    expect(worker.counts()).toEqual({executeScript: 1, insertCSS: 1});

    /* An unloaded tab has no document, so the next document must inject. */
    worker.updated('unloaded');
    await flush();
    worker.updated('complete');
    await flush();
    await flush();

    expect(worker.counts()).toEqual({executeScript: 2, insertCSS: 2});
  });

  it('injects once when an update lands before the replaced tab is read',
    async () => {
      const worker = await startWorker({deferTabsGet: true});
      worker.replaced(TAB_ID, 99);
      /* The added tab reports a new document before tabs.get answers. */
      worker.updated('loading');
      await flush();
      expect(worker.counts()).toEqual({executeScript: 1, insertCSS: 1});

      worker.runTabsGet();
      await flush();
      expect(worker.counts()).toEqual({executeScript: 1, insertCSS: 1});
    });

  it('survives tabs.get reporting a gone tab', async () => {
    const worker = await startWorker({failTabsGet: true});
    expect(() => worker.replaced(TAB_ID, 99)).not.toThrow();
    await flush();
    expect(worker.counts()).toEqual({executeScript: 0, insertCSS: 0});
  });
});
