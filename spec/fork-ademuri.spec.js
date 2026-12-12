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

/* Drive the worker's v1 migration: an offscreen document answers with the
 * copied localStorage, the way migrate.js' sendResponse({localStorage}) does.
 * migrateV1toV2 is not exported, so this is the only way in from a spec. */
async function migrate(v1) {
  installStorage({});
  globalThis.chrome.offscreen = {
    createDocument() {
      return Promise.resolve();
    },
  };
  globalThis.chrome.runtime.sendMessage = () =>
    Promise.resolve({localStorage: v1});
  await common.syncStore();
}

/* A stored row is [site, filter, ...mods]. v2 serializes a site with a
 * trailing slash, so example.com is stored as example.com/. */
function storedRow(domain) {
  const row = store.sites.find(entry =>
    entry[0] === domain || entry[0] === `${domain}/`);
  if (!row) {
    throw new Error(`no settings row for ${JSON.stringify(domain)}`);
  }
  return row;
}

/* Those mods become the `hc` attribute the stylesheet matches. */
function storedMods(domain) {
  return storedRow(domain).slice(2);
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

  /* This suite needs the module as well: with the specs shuffled, it can run
   * before the describe that used to import it. */
  beforeAll(async () => {
    common = await import('../common.js');
  });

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

    /* The 1.1.0 spelling is accepted and stored as the canonical name. */
    await common.addSiteModifier(SITE, 'low_contrast');
    await common.addSiteModifier(SITE, 'low_contrast');
    expect([...common.getSiteSettings(SITE).mods]).toEqual(['low-contrast']);

    await common.delSiteModifier(SITE, 'low_contrast');
    await common.delSiteModifier(SITE, 'low_contrast');
    expect([...common.getSiteSettings(SITE).mods]).toEqual([]);
  });
});

describe('bdfbbda: v1 migration uses the modifier ids the stylesheet matches',
  () => {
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

    it('stores kill_background and force_text for the default settings',
      async () => {
        await migrate(V1);
        expect(storedMods('')).toContain('kill_background');
        expect(storedMods('')).toContain('force_text');
      });

    it('stores kill_background and force_text for a site with modifiers',
      async () => {
        await migrate(V1);
        expect(storedMods(SITE)).toEqual(['kill_background', 'force_text']);
        expect([...common.getSiteSettings(SITE).mods])
          .toEqual(['kill_background', 'force_text']);
      });
  });

/* c881576 maps the 1.1.0 "no invert" scheme to the v2 filter `normal`. The
 * filter v1 stored is the scheme name with its prefix stripped, and
 * `no-invert` is not a Filter key, so SiteSettings throws before the fix and
 * the rejection leaves the store unready. */
describe('c881576: a v1 no-invert scheme migrates to the normal filter', () => {
  const V1 = {
    enabled: 'true',
    scheme: 'filter-no-invert',
    sitemodifiers: '{}',
    siteschemes: JSON.stringify({[SITE]: 'filter-no-invert'}),
  };

  beforeAll(async () => {
    common = await import('../common.js');
  });

  it('migrates the default and the site scheme, and the store becomes ready',
    async () => {
      await migrate(V1);
      expect(storedRow('')[1]).toBe('normal');
      expect(storedRow(SITE)[1]).toBe('normal');
      expect(common.getSiteSettings(SITE).filter).toBe('normal');
      expect(common.isStoreReady()).toBe(true);
    });

  it('maps any other unrecognised legacy value to normal', async () => {
    /* "filter-bogus" is not a v1 shape; "filter-toString" also proves the
     * guard tests own properties, since `in` would accept it off the
     * prototype chain. Neither may reach SiteSettings. */
    await migrate({
      enabled: 'true',
      scheme: 'filter-bogus',
      sitemodifiers: '{}',
      siteschemes: JSON.stringify({[SITE]: 'filter-toString'}),
    });
    expect(storedRow('')[1]).toBe('normal');
    expect(storedRow(SITE)[1]).toBe('normal');
    expect(common.isStoreReady()).toBe(true);
  });

  it('treats a non-string site scheme as the default', async () => {
    /* JSON permits any value. A number is not a scheme string, and (5).split
     * throws before the value can reach the Filter guard. */
    await migrate({
      enabled: 'true',
      scheme: 'filter-smart',
      sitemodifiers: '{}',
      siteschemes: JSON.stringify({'a.example.com': 5, 'b.example.com': null}),
    });
    expect(storedRow('a.example.com')[1]).toBe('smart');
    expect(storedRow('b.example.com')[1]).toBe('smart');
    expect(common.isStoreReady()).toBe(true);
  });

  it('treats a non-string default scheme as the default', async () => {
    /* defaultFilter is built before schemeToFilter, so a non-string scheme
     * threw there, before any guard, and the rejected migration task stayed
     * cached for the worker's life. */
    await migrate({
      enabled: 'true',
      scheme: 5,
      sitemodifiers: '{}',
      siteschemes: JSON.stringify({[SITE]: 'filter-dim2'}),
    });
    expect(storedRow('')[1]).toBe('smart');
    expect(storedRow(SITE)[1]).toBe('dim2');
    expect(common.isStoreReady()).toBe(true);
    /* A second syncStore in this worker must not rethrow the first failure. */
    await common.syncStore();
    expect(common.isStoreReady()).toBe(true);
  });
});

/* 1f0f84a parses both v1 JSON blobs defensively. A corrupt string used to
 * throw a SyntaxError out of migrateV1toV2, which rejects syncStore() and,
 * through the readiness gate, leaves every page waiting. The other blob still
 * has to apply. */
describe('1f0f84a: a corrupt v1 settings blob does not kill the migration',
  () => {
    beforeAll(async () => {
      common = await import('../common.js');
    });

    it('migrates when sitemodifiers is corrupt and keeps the site scheme',
      async () => {
        await migrate({
          enabled: 'true',
          scheme: 'filter-smart',
          sitemodifiers: '{not json',
          siteschemes: JSON.stringify({[SITE]: 'filter-dim2'}),
        });
        expect(storedRow(SITE)[1]).toBe('dim2');
        expect(storedRow(SITE).slice(2)).toEqual([]);
        expect(common.getSiteSettings(SITE).filter).toBe('dim2');
        expect(common.isStoreReady()).toBe(true);
      });

    it('treats a parsed non-object blob as empty', async () => {
      /* JSON.parse succeeds for all three; only an object is a settings map. */
      for (const blob of ['null', '5', '[]']) {
        await migrate({
          enabled: 'true',
          scheme: 'filter-smart',
          sitemodifiers: blob,
          siteschemes: JSON.stringify({[SITE]: 'filter-dim2'}),
        });
        expect(storedRow(SITE)[1]).toBe('dim2');
        expect(common.isStoreReady()).toBe(true);
      }
    });

    it('migrates when siteschemes is corrupt and keeps the site modifiers',
      async () => {
        await migrate({
          enabled: 'true',
          scheme: 'filter-smart',
          sitemodifiers: JSON.stringify({[SITE]: 'low-contrast'}),
          siteschemes: '{not json',
        });
        expect(storedRow(SITE)[1]).toBe('smart');
        expect(storedRow(SITE).slice(2)).toEqual(['low-contrast']);
        expect(common.isStoreReady()).toBe(true);
      });
  });

/* SiteSettings is the boundary between stored rows and every reader:
 * background.js maps mods through Modifier[mod] for `hc`, but popup.js asks
 * mods.has(input.id) with the stylesheet's ids. A 1.1.0 row has to be
 * canonical in memory, not only at the point `hc` is built, or the popup shows
 * a modifier unchecked while its rule applies and cannot turn it off. */
describe('SiteSettings stores canonical modifier names', () => {
  beforeAll(async () => {
    common = await import('../common.js');
  });

  it('reads a 1.1.0 row as kill_background and force_text', async () => {
    await loadStore({
      enabled: true,
      sites: [['', 'smart'], ['example.com/', 'smart', 'killbg', 'forceinput']],
    });
    const mods = common.getSiteSettings(SITE).mods;
    expect([...mods]).toEqual(['kill_background', 'force_text']);
    /* The check popup.js makes when it draws the checkbox. */
    expect(mods.has('kill_background')).toBe(true);
  });

  it('can turn kill-background off with the canonical name', async () => {
    await loadStore({
      enabled: true,
      sites: [['', 'smart'], ['example.com/', 'smart', 'killbg', 'forceinput']],
    });
    await common.delSiteModifier(SITE, 'kill_background');
    expect([...common.getSiteSettings(SITE).mods]).toEqual(['force_text']);
  });

  it('exports the canonical names', async () => {
    await loadStore({
      enabled: true,
      sites: [['', 'smart'], ['example.com/', 'smart', 'killbg']],
    });
    await common.addSiteModifier(SITE, 'dynamic');
    expect(storedRow(SITE).slice(2)).toEqual(['kill_background', 'dynamic']);
  });

  it('removes a modifier when the caller uses a 1.1.0 spelling', async () => {
    await loadStore({
      enabled: true,
      sites: [['', 'smart'], ['example.com/', 'smart', 'kill_background']],
    });
    await common.delSiteModifier(SITE, 'killbg');
    expect(storedRow(SITE).slice(2)).toEqual([]);
  });

  it('reads a legacy low_contrast row as low-contrast', async () => {
    await loadStore({
      enabled: true,
      sites: [['', 'smart'], ['example.com/', 'smart', 'low_contrast']],
    });
    expect([...common.getSiteSettings(SITE).mods]).toEqual(['low-contrast']);
  });
});
