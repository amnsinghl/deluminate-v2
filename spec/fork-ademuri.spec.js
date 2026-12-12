/* Proof for the ademuri/deluminate ports that touch common.js/utils.js.
 *
 * fd4291c (upstream GitHub commit Codeberg's 1.1.0 never got) fixes five
 * defects. Three of them are observable here:
 *   - changedFromDefault() called .equals on the site_default *function*, so
 *     every site looked customised (it threw before it could return);
 *   - resetSiteSchemes() emptied chrome.storage but left the in-memory
 *     Settings stale, so the site list on screen disagreed with storage;
 *   - setEnabled() stored whatever it was given, so the string 'false' from a
 *     checkbox handler was saved and read back as truthy.
 * The utils.js hunk (SiteSettings copying the caller's mods) is a defensive
 * copy only: v2 already does `new Set(mods)`, so nothing observable changes
 * and it has no test here.
 *
 * 59070c3 replaces Set.prototype.union/difference, which need Chrome 122+ /
 * Firefox 127+, with portable Set operations. Node 25 provides both, so the
 * spec deletes them first to prove the fallback actually runs. */

const SITE = 'example.com';

/* Backing store standing in for chrome.storage.local. */
let store;

function installStorage(items) {
  store = {...items};
  const local = {
    get(key) {
      if (typeof key === 'undefined') {
        return Promise.resolve({...store});
      }
      if (typeof key === 'string') {
        return Promise.resolve(key in store ? {[key]: store[key]} : {});
      }
      const picked = {};
      for (const name of key) {
        if (name in store) picked[name] = store[name];
      }
      return Promise.resolve(picked);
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
  };
  globalThis.chrome = {
    runtime: {id: 'deluminate-test'},
    storage: {local},
  };
}

let common;

async function loadStore(items) {
  installStorage(items);
  await common.refreshStore();
}

describe('fd4291c: settings defects 1.1.0 never fixed', () => {
  beforeAll(async () => {
    common = await import('../common.js');
  });

  it('A: reports an untouched site as unchanged from the default', async () => {
    await loadStore({enabled: true, sites: [['', 'smart']]});
    expect(common.changedFromDefault(SITE)).toBe(false);
  });

  it('B: still reports a site with its own scheme as changed', async () => {
    await loadStore({
      enabled: true,
      sites: [['', 'smart'], [SITE, 'dim2']],
    });
    expect(common.changedFromDefault(SITE)).toBe(true);
  });

  it('C: setEnabled normalizes the string "false" to the boolean false',
    async () => {
      await loadStore({enabled: true, sites: [['', 'smart']]});
      /* A value read back from storage, or a handler reading a string, must
       * not reach storage unchanged: 'false' is truthy on the next read. */
      await common.setEnabled('false');
      expect(store.enabled).toBe(false);
      expect(common.getEnabled()).toBe(false);
      await common.setEnabled(false);
      expect(store.enabled).toBe(false);
    });

  it('D: resetSiteSchemes leaves settings consistent with emptied storage',
    async () => {
      await loadStore({
        enabled: true,
        sites: [['', 'smart'], [SITE, 'dim2']],
      });
      expect(common.getSiteSettings(SITE).filter).toBe('dim2');

      await common.resetSiteSchemes();

      expect(Object.keys(store)).toEqual([]);
      expect(common.getSiteSettings(SITE).filter).toBe('smart');
      expect(common.changedFromDefault(SITE)).toBe(false);
    });
});

describe('59070c3: site modifiers without Set.prototype.union/difference', () => {
  /* Those two methods need Chrome 122+ / Firefox 127+; an older Chromium
   * engine throws on the first modifier change. Node 25 has them, so remove
   * them to run the fallback the extension actually ships with. */
  const union = Set.prototype.union;
  const difference = Set.prototype.difference;

  beforeEach(() => {
    delete Set.prototype.union;
    delete Set.prototype.difference;
  });

  afterEach(() => {
    if (union) Set.prototype.union = union;
    if (difference) Set.prototype.difference = difference;
  });

  it('adds and removes one modifier twice', async () => {
    await loadStore({enabled: true, sites: [['', 'smart']]});
    expect(typeof Set.prototype.union).toBe('undefined');

    await common.addSiteModifier(SITE, 'low_contrast');
    await common.addSiteModifier(SITE, 'low_contrast');
    expect([...common.getSiteSettings(SITE).mods]).toEqual(['low_contrast']);

    await common.delSiteModifier(SITE, 'low_contrast');
    await common.delSiteModifier(SITE, 'low_contrast');
    expect([...common.getSiteSettings(SITE).mods]).toEqual([]);
  });
});
