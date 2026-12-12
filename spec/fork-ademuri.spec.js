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
 * spec deletes them first to prove the fallback actually runs.
 *
 * bdfbbda's common.js hunk is the fourth defect: migrateV1toV2 emitted the
 * 1.1.0 modifier ids `killbg`/`forceinput` while the popup, the stylesheet and
 * utils.js all use `kill_background`/`force_text`. A migrated v1 profile
 * therefore stored ids no CSS rule matches. The migration is driven here the
 * way the worker drives it (offscreen document answering with the v1
 * localStorage payload), because migrateV1toV2 is not exported. */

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

describe('bdfbbda: v1 migration uses the modifier ids the stylesheet matches',
  () => {
    const SITE = 'example.com';

    /* The v1 payload a 1.1.0 profile leaves in localStorage: both global
     * modifier flags set, and the same two modifiers chosen for one site. */
    const V1 = {
      enabled: 'true',
      scheme: 'filter-smart',
      kill_background: 'true',
      force_text: 'true',
      sitemodifiers: JSON.stringify({
        [SITE]: 'kill_background force_text',
      }),
      siteschemes: '{}',
    };

    beforeAll(async () => {
      common = await import('../common.js');
    });

    async function migrate() {
      installStorage({});
      globalThis.chrome.offscreen = {
        createDocument() {
          return Promise.resolve();
        },
      };
      /* The offscreen document answers with the copied localStorage, the way
       * migrate.js' sendResponse({localStorage}) does. */
      globalThis.chrome.runtime.sendMessage = () =>
        Promise.resolve({localStorage: V1});
      await common.syncStore();
    }

    /* The stored row is [site, filter, ...mods]; those mods become the `hc`
     * attribute the stylesheet matches. v2 serializes a site with a trailing
     * slash, so example.com is stored as example.com/. */
    function storedMods(domain) {
      const row = store.sites.find(entry =>
        entry[0] === domain || entry[0] === `${domain}/`);
      if (!row) {
        throw new Error(`no settings row for ${JSON.stringify(domain)}`);
      }
      return row.slice(2);
    }

    it('stores kill_background and force_text for the default settings',
      async () => {
        await migrate();
        expect(storedMods('')).toContain('kill_background');
        expect(storedMods('')).toContain('force_text');
      });

    it('stores kill_background and force_text for a site with modifiers',
      async () => {
        await migrate();
        expect(storedMods(SITE)).toEqual(['kill_background', 'force_text']);
        expect([...common.getSiteSettings(SITE).mods])
          .toEqual(['kill_background', 'force_text']);
      });
  });
