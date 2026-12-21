import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

/* End-to-end unit test of the D2-03 page lifecycle: one controller per
 * document, route changes re-applying the current rule, and state ordering
 * across navigation and a worker generation restart. Runs in Node with a fake
 * chrome API and jsdom for the page.
 *
 * The steps are one timeline. The settings read is held open until the page
 * has registered its controller, so the worker's startup injection runs
 * against a live document (as it would after a worker restart). The route and
 * ordering steps then build on that page. It is named .scenario.js so the
 * default spec glob leaves it to its own config: a shuffled run cannot replay
 * a timeline.
 */

const SITE_A = 'https://example.com/a';
const SITE_B = 'https://example.com/b';
const TAB_ID = 1;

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

async function drain(count = 8) {
  for (let i = 0; i < count; i++) {
    await flush();
  }
}

const settingsRead = deferred();
let storageUnblocked = false;
const store = {
  enabled: true,
  sites: [
    ['', 'smart'],
    ['example.com/b', 'normal'],
  ],
};
const runtimeListeners = [];
const initRequests = [];
const initResponses = [];
const historyListeners = [];
const delivered = [];
const queries = [];
const injections = {executeScript: 0, insertCSS: 0};
let workerListener = null;
let pageListener = null;
let pageWindow = null;
let common = null;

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
      if (!workerListener) {
        throw new Error('background listener not registered yet');
      }
      if (message && message.init) {
        initRequests.push(message);
      }
      const sender = message && message.toggle_site
        ? {}
        : {tab: {id: TAB_ID, url: pageWindow.location.href}, frameId: 0};
      let answered = false;
      const sendResponse = (response) => {
        if (answered) return;
        answered = true;
        if (message && message.init) {
          initResponses.push(response);
        }
        if (typeof callback === 'function') {
          callback(response);
        }
      };
      return workerListener(message, sender, sendResponse);
    },
  },
  storage: {
    local: {
      get(keys) {
        if (!storageUnblocked) {
          return settingsRead.promise;
        }
        if (keys === undefined || keys === null) {
          return Promise.resolve({...store});
        }
        const selected = {};
        for (const key of [].concat(keys)) {
          if (key in store) selected[key] = store[key];
        }
        return Promise.resolve(selected);
      },
      set(items) {
        Object.assign(store, items);
        return Promise.resolve();
      },
      remove(keys) {
        for (const key of [].concat(keys)) {
          delete store[key];
        }
        return Promise.resolve();
      },
    },
    onChanged: {addListener() {}},
  },
  windows: {
    getAll: () => Promise.resolve([{
      id: 1,
      tabs: [{id: TAB_ID, url: pageWindow.location.href}],
    }]),
  },
  tabs: {
    onUpdated: {addListener() {}},
    onReplaced: {addListener() {}},
    onRemoved: {addListener() {}},
    query(queryInfo, callback) {
      queries.push(queryInfo);
      const tabs = [{id: TAB_ID, active: true, url: pageWindow.location.href}];
      if (typeof callback === 'function') callback(tabs);
      return Promise.resolve(tabs);
    },
    sendMessage(tabId, message, options, callback) {
      const record = {tabId, message, response: undefined};
      delivered.push(record);
      let answered = false;
      const sendResponse = (response) => {
        if (answered) return;
        answered = true;
        record.response = response;
        if (typeof callback === 'function') callback(response);
      };
      if (!pageListener) {
        chromeFake.runtime.lastError = {
          message: 'Could not establish connection. Receiving end does not exist.',
        };
        if (typeof callback === 'function') callback();
        chromeFake.runtime.lastError = undefined;
        return;
      }
      const sender = {tab: {id: tabId, url: pageWindow.location.href}, frameId: 0};
      pageListener(message, sender, sendResponse);
    },
  },
  scripting: {
    executeScript() {
      injections.executeScript += 1;
      return Promise.resolve();
    },
    insertCSS() {
      injections.insertCSS += 1;
      return Promise.resolve();
    },
  },
  action: {setTitle() {}},
  commands: {onCommand: {addListener() {}}},
  webNavigation: {
    onHistoryStateUpdated: {
      addListener(fn) {
        historyListeners.push(fn);
      },
    },
  },
};

function stateDeliveries() {
  return delivered.filter(entry => !entry.message.pingTab);
}

function dispatchHistory(url) {
  expect(historyListeners.length).toBe(1);
  for (const listener of historyListeners) {
    listener({tabId: TAB_ID, frameId: 0, url});
  }
}

describe('D2-03 page lifecycle', () => {
  beforeAll(async () => {
    globalThis.chrome = chromeFake;
    Object.defineProperty(globalThis, 'navigator', {
      value: {appVersion: 'test'},
      configurable: true,
    });
    const pageDocument = require('jsdom').jsdom(
      '<html><body><p>page text</p></body></html>', {url: SITE_A});
    pageWindow = pageDocument.defaultView;
    globalThis.window = pageWindow;
    globalThis.document = pageDocument;
    globalThis.getComputedStyle = element => pageWindow.getComputedStyle(element);
    pageWindow.matchMedia = () => ({matches: false});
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

  it('keeps one controller, follows route changes, and drops late states',
    async () => {
      // 1. Settings are still loading. The page controller is registered, so
      //    the worker's startup injection must find it and skip re-injection.
      expect(runtimeListeners.length).toBe(2);
      expect(document.documentElement.hasAttribute('hc')).toBe(false);

      storageUnblocked = true;
      settingsRead.resolve({...store});
      await drain();

      expect(initResponses.length).toBe(1);
      expect(initResponses[0].url).toBe(SITE_A);
      expect(initResponses[0].scheme).toBe('delumine-smart');
      expect(typeof initResponses[0].generation).toBe('number');
      expect(typeof initResponses[0].revision).toBe('number');
      expect(typeof initResponses[0].sequence).toBe('number');
      expect(document.documentElement.getAttribute('hc'))
        .toContain('delumine-smart');
      expect(injections).toEqual({executeScript: 0, insertCSS: 0});
      const ping = delivered.find(entry => entry.message.pingTab);
      expect(ping).toBeTruthy();
      expect(ping.response.live).toBe(true);
      expect(ping.response.url).toBe(SITE_A);

      // 2. A same-document route change to a Normal site rule is delivered by
      //    the worker's webNavigation listener, without reinjection.
      pageWindow.history.pushState({}, '', '/b');
      dispatchHistory(SITE_B);
      await drain();

      expect(document.documentElement.hasAttribute('hc')).toBe(false);
      const routeState = stateDeliveries()
        .find(entry => entry.message.url === SITE_B);
      expect(routeState).toBeTruthy();
      expect(routeState.response.applied).toBe(true);
      expect(routeState.response.url).toBe(SITE_B);
      expect(typeof routeState.response.documentId).toBe('string');
      expect(routeState.response.revision).toBe(routeState.message.revision);
      expect(injections).toEqual({executeScript: 0, insertCSS: 0});

      // 3. The page re-requests state on popstate and pageshow.
      pageWindow.history.pushState({}, '', '/a');
      pageWindow.dispatchEvent(new pageWindow.Event('popstate'));
      await drain();
      expect(initRequests[initRequests.length - 1].url).toBe(SITE_A);
      expect(document.documentElement.getAttribute('hc'))
        .toContain('delumine-smart');

      pageWindow.history.pushState({}, '', '/b');
      pageWindow.dispatchEvent(new pageWindow.Event('pageshow'));
      await drain();
      expect(initRequests[initRequests.length - 1].url).toBe(SITE_B);
      expect(document.documentElement.hasAttribute('hc')).toBe(false);

      // 4. Rapidly change the mode for the current route, then deliver two
      //    late replies: an older state for the same URL and a state for the
      //    route the page already left. Neither may overwrite the new mode.
      const oldSameRoute = routeState.message;
      await common.setSiteScheme(SITE_B, 'dim2');
      workerListener(
        {'update_tabs': true},
        {tab: {id: TAB_ID, url: SITE_B}},
        () => {},
      );
      await drain();
      expect(document.documentElement.getAttribute('hc'))
        .toContain('noinvert-dim2');
      const changed = stateDeliveries()
        .filter(entry => entry.message.scheme === 'noinvert-dim2')
        .pop();
      expect(changed).toBeTruthy();

      let staleAck = null;
      pageListener(oldSameRoute, {}, response => { staleAck = response; });
      expect(staleAck.applied).toBe(false);
      expect(document.documentElement.getAttribute('hc'))
        .toContain('noinvert-dim2');

      const otherRouteLate = {
        enabled: true,
        scheme: 'delumine-smart',
        modifiers: [],
        settings: {},
        generation: changed.message.generation,
        revision: changed.message.revision,
        sequence: changed.message.sequence + 100,
        url: SITE_A,
      };
      pageListener(otherRouteLate, {}, response => { staleAck = response; });
      expect(staleAck.applied).toBe(false);
      expect(document.documentElement.getAttribute('hc'))
        .toContain('noinvert-dim2');

      // 5. The popup's site toggle has no sender tab; it must target the
      //    active tab, not the placeholder site, and reach the page.
      queries.length = 0;
      workerListener({'toggle_site': true}, {}, () => {});
      await drain();
      expect(queries.length).toBeGreaterThan(0);
      expect(queries[0].active).toBe(true);
      let savedSites = store.sites || [];
      expect(savedSites.some(row => row[0] === 'example.com/b')).toBe(true);
      expect(savedSites.some(row => row[0] === 'www.example.com')).toBe(false);
      expect(document.documentElement.hasAttribute('hc')).toBe(false);

      // 5b. Toggling again from Normal must restore the default scheme, not
      //     hand a SiteSettings object to setSiteScheme (issue #762 / D2-05).
      workerListener({'toggle_site': true}, {}, () => {});
      await drain();
      savedSites = store.sites || [];
      const restored = savedSites.find(row => row[0] === 'example.com/b');
      expect(restored).toBeTruthy();
      expect(restored[1]).toBe('smart');
      expect(document.documentElement.getAttribute('hc'))
        .toContain('delumine-smart');

      // 6. A new worker generation's state is newer than the previous
      //    generation at any revision/sequence, so a restart lands without a
      //    page reload.
      const restarted = {
        enabled: true,
        scheme: 'noinvert-dim1',
        modifiers: [],
        settings: {},
        generation: changed.message.generation + 1,
        revision: 1,
        sequence: 1,
        url: pageWindow.location.href,
      };
      let restartedAck = null;
      pageListener(restarted, {}, response => { restartedAck = response; });
      expect(restartedAck.applied).toBe(true);
      expect(document.documentElement.getAttribute('hc'))
        .toContain('noinvert-dim1');
      expect(injections).toEqual({executeScript: 0, insertCSS: 0});
    });
});
