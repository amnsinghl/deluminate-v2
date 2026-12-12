/* In-memory fake of the chrome extension APIs that common.js, options.js and
 * popup.js use. jsdom 9 has no extension APIs at all, so the specs install this
 * before importing the module under test. The d2-02 startup spec keeps its own
 * richer fake, since it also needs to observe what the worker answers. */
export function installChromeFake({tabUrl = 'https://example.com/'} = {}) {
  const store = {};
  const local = {
    get(keys) {
      if (keys === undefined || keys === null) {
        return Promise.resolve({...store});
      }
      if (typeof keys === 'string') {
        return Promise.resolve(keys in store ? {[keys]: store[keys]} : {});
      }
      const selected = {};
      for (const key of [].concat(keys)) {
        if (key in store) {
          selected[key] = store[key];
        } else if (typeof keys === 'object' && !Array.isArray(keys)) {
          // chrome.storage treats {key: default} as a default, not a filter.
          selected[key] = keys[key];
        }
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
    clear() {
      for (const key of Object.keys(store)) {
        delete store[key];
      }
      return Promise.resolve();
    },
  };

  globalThis.chrome = {
    storage: {
      local,
      onChanged: {addListener() {}},
    },
    runtime: {
      id: 'deluminate-test',
      getURL: path => `chrome-extension://test/${path}`,
      sendMessage: () => Promise.resolve(),
      onMessage: {addListener() {}},
    },
    windows: {
      getLastFocused: () => Promise.resolve({
        tabs: [{id: 1, active: true, url: tabUrl}],
      }),
    },
    tabs: {
      create() {},
      query: () => Promise.resolve([]),
      sendMessage() {},
    },
    extension: {
      isAllowedFileSchemeAccess: () => Promise.resolve(false),
    },
    action: {
      setTitle() {},
    },
  };
  return store;
}
