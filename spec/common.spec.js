import * as common from '../common.js';
import {installChromeFake} from './support/chrome-fake.js';

/* The specs below call common.js's functions as globals, as the extension's
 * classic scripts did before it became an ES module. */
Object.assign(globalThis, common);

/* Each spec starts from its own empty store, whatever ran before it in this
 * file or in another one: installChromeFake() replaces the whole chrome object,
 * so no storage, offscreen-document hook or runtime answer is carried over.
 * resetSiteSchemes() then clears the store cache and the in-memory settings,
 * and syncStore() reads the empty state back and marks the store ready. A spec
 * that needs a starting value seeds it itself, so nothing depends on the order
 * jasmine runs specs in. */
function resetStore(done) {
  installChromeFake();
  resetSiteSchemes().then(() => syncStore()).then(() => done(), done.fail);
}

/* Removed in 1.1: getStoredBool() read localStorage directly. Settings now
 * come from chrome.storage.local, and nothing reads an arbitrary stored value
 * any more, so the suite that covered it went with the function. */

describe("Global settings functions", function() {
  beforeEach(resetStore);

  it("shows the extension is enabled by default", function() {
    expect(getEnabled()).toBe(true);
  });

  it("can disable the extension", function() {
    // Storage keeps value types since 1.1, so a boolean is passed, not the
    // string the localStorage mock needed.
    setEnabled(false)
    expect(getEnabled()).toBe(false)
  });

  it("can re-enable the extension", function() {
    setEnabled(false)
    expect(getEnabled()).toBe(false)
    setEnabled(true)
    expect(getEnabled()).toBe(true)
  });

  it("disables low contrast by default", function() {
    // 1.1 drops the global low-contrast flag; it is a modifier of the default
    // site settings now.
    expect(getSiteSettings('').mods.has('low-contrast')).toBe(false);
  });

  it("can enable low contrast", function() {
    addSiteModifier('', 'low-contrast');
    expect(getSiteSettings('').mods.has('low-contrast')).toBe(true);
  });

  it("can disable low contrast", function() {
    addSiteModifier('', 'low-contrast');
    delSiteModifier('', 'low-contrast');
    expect(getSiteSettings('').mods.has('low-contrast')).toBe(false);
  });

  it("disables force text inversion by default", function() {
    expect(getSiteSettings('').mods.has('force_text')).toBe(false);
  });

  it("can enable force text inversion", function() {
    addSiteModifier('', 'force_text');
    expect(getSiteSettings('').mods.has('force_text')).toBe(true);
  });

  it("can disable force text inversion", function() {
    addSiteModifier('', 'force_text');
    delSiteModifier('', 'force_text');
    expect(getSiteSettings('').mods.has('force_text')).toBe(false);
  });

  it("disables killing backgrounds by default", function() {
    expect(getSiteSettings('').mods.has('kill_background')).toBe(false);
  });

  it("can enable killing backgrounds", function() {
    addSiteModifier('', 'kill_background');
    expect(getSiteSettings('').mods.has('kill_background')).toBe(true);
  });

  it("can disable killing backgrounds", function() {
    addSiteModifier('', 'kill_background');
    delSiteModifier('', 'kill_background');
    expect(getSiteSettings('').mods.has('kill_background')).toBe(false);
  });

  it("uses smart inversion by default", function() {
    // 1.1 names a filter by its key; the CSS scheme is delumine-smart.
    expect(getSiteSettings('').filter).toBe('smart');
  });

  it("can modify the default scheme", function() {
    setSiteScheme('', 'normal');
    expect(getSiteSettings('').filter).toBe('normal');
  });

  it("can reset the default scheme to its default", function() {
    setSiteScheme('', 'normal');
    setSiteScheme('', 'smart');
    expect(getSiteSettings('').filter).toBe('smart');
  });

  it("can assemble the default modifiers", function() {
    var mods = getSiteSettings('').mods;
    expect(mods.has('low-contrast')).toBe(false);
    expect(mods.has('force_text')).toBe(false);
    expect(mods.has('kill_background')).toBe(false);

    addSiteModifier('', 'low-contrast');
    addSiteModifier('', 'kill_background');
    addSiteModifier('', 'force_text');
    mods = getSiteSettings('').mods;
    expect(mods.has('low-contrast')).toBe(true);
    expect(mods.has('force_text')).toBe(true);
    expect(mods.has('kill_background')).toBe(true);
  });

  it("can disassemble and save a set of default modifiers", function() {
    // 1.1 takes a list of modifiers, not the old space-delimited string.
    var newModifiers = ['low-contrast', 'force_text', 'kill_background'];
    setDefaultModifiers(newModifiers);
    var mods = getSiteSettings('').mods;
    expect(mods.has('low-contrast')).toBe(true);
    expect(mods.has('force_text')).toBe(true);
    expect(mods.has('kill_background')).toBe(true);

    // 1.1 rejects an unknown modifier name, so a set is cleared with an empty
    // list instead of a junk string.
    setDefaultModifiers([]);
    mods = getSiteSettings('').mods;
    expect(mods.has('low-contrast')).toBe(false);
    expect(mods.has('force_text')).toBe(false);
    expect(mods.has('kill_background')).toBe(false);
  });

  it("has no global settings by default", function() {
    expect(getGlobalSettings()).toEqual({});
  });

  it("can set arbitrary global settings", function() {
    setGlobalSetting('someSetting', 42);
    expect(getGlobalSettings().someSetting).toEqual(42);
    setGlobalSetting('someSetting', true);
    expect(getGlobalSettings().someSetting).toBe(true);
  });

  /* Removed in 1.1: getSettingsViewed()/setSettingsViewed() are gone. The
   * settings page no longer records that it has been viewed. */
});

describe("Site manipulation functions", function() {
  beforeEach(resetStore);

  it("can extract a hostname from a full URL", function() {
    var testUrl = "https://subdomain.example.com:8080/path/to/page?ans=42";
    expect(siteFromUrl(testUrl)).toEqual("subdomain.example.com");
  });

  it("will get the default scheme for a site by default", function() {
    var expectedScheme = getSiteSettings('').filter;
    expect(getSiteSettings("default.example.com").filter)
      .toEqual(expectedScheme);
  });

  it("can override the default scheme for a site", function() {
    // 1.1 validates filters by key, so this uses a real filter.
    var expectedScheme = "normal";
    setSiteScheme("scheme.example.com", expectedScheme);
    expect(getSiteSettings("scheme.example.com").filter)
      .toEqual(expectedScheme);
  });

  it("can reset all site scheme overrides", function(done) {
    setSiteScheme("reset.example.com", "normal");
    // resetSiteSchemes() is the options page's "forget everything" path: it
    // clears storage and also the store cache and the in-memory settings.
    resetSiteSchemes().then(() => chrome.storage.local.get('sites'))
      .then(items => {
        expect(items.sites).toBeUndefined();
        done();
      }).catch(done.fail);
  });

  it("gets no site modifiers for a site by default", function() {
    expect([...getSiteSettings("default.example.com").mods]).toEqual([]);
  });

  it("can add site modifiers", function() {
    var expectedModifiers = ['kill_background', 'low-contrast']
    addSiteModifier("add.example.com", 'kill_background');
    addSiteModifier("add.example.com", 'low-contrast');
    expect([...getSiteSettings("add.example.com").mods])
      .toEqual(expectedModifiers);
  });

  it("can remove site modifiers", function() {
    var expectedModifiers = ['kill_background', 'force_text']
    addSiteModifier("remove.example.com", 'kill_background');
    addSiteModifier("remove.example.com", 'low-contrast');
    addSiteModifier("remove.example.com", 'force_text');
    delSiteModifier("remove.example.com", 'low-contrast');
    expect([...getSiteSettings("remove.example.com").mods])
      .toEqual(expectedModifiers);
  });

  /* delSiteSettings() deletes a row by the first field of the stored row, and
   * a row is keyed by the Site it was saved as: host plus pathname. A site
   * saved as "clear.example.com" is therefore stored as "clear.example.com/",
   * and that is the key options.js hands back from store.export(). The callers
   * pass the stored key, so this spec does too. */
  it("can clear a site's settings", function(done) {
    const site = "clear.example.com/";
    setSiteScheme(site, 'normal');
    addSiteModifier(site, 'kill_background');
    addSiteModifier(site, 'low-contrast');

    chrome.storage.local.get('sites')
      .then(items => {
        expect(items.sites.map(row => row[0])).toContain(site);
        return delSiteSettings(site);
      })
      .then(() => chrome.storage.local.get('sites'))
      .then(items => {
        expect(items.sites.map(row => row[0])).not.toContain(site);
        // The in-memory settings only change on reload, as they do in the
        // worker and in options.js onForget().
        return syncStore();
      })
      .then(() => {
        expect(getSiteSettings(site).filter)
          .toBe(getSiteSettings('').filter);
        expect([...getSiteSettings(site).mods]).toEqual([]);
        done();
      })
      .catch(done.fail);
  });

  /* common.js's changedFromDefault(site) was broken until the ademuri fix
   * fd4291c landed; it now calls settings.site_default() and compares against
   * the site's settings, falling back to the default for an unseen site. Each
   * spec starts from an empty store, so it proves its own change is what makes
   * the site differ. */
  it("reports site settings unchanged by default", function() {
    expect(changedFromDefault("unchanged.example.com")).toBe(false);
  });

  it("reports site settings changed when a scheme is changed", function() {
    const site = "scheme-changed.example.com";
    expect(changedFromDefault(site)).toBe(false);
    setSiteScheme(site, "normal");
    expect(getSiteSettings(site).filter).not.toBe(getSiteSettings('').filter);
    expect(changedFromDefault(site)).toBe(true);
  });

  it("reports site settings changed when a modifier is changed", function() {
    const site = "modifier-changed.example.com";
    expect(changedFromDefault(site)).toBe(false);
    addSiteModifier(site, 'kill_background');
    // Only the modifiers differ; the filter is still the default.
    expect(getSiteSettings(site).filter).toBe(getSiteSettings('').filter);
    expect([...getSiteSettings(site).mods]).toEqual(['kill_background']);
    expect(changedFromDefault(site)).toBe(true);
  });

  it("reports site settings unchanged after resetting them", function(done) {
    const site = "reset-changed.example.com";
    setSiteScheme(site, "normal");
    addSiteModifier(site, 'kill_background');
    expect(changedFromDefault(site)).toBe(true);

    resetSiteSchemes()
      .then(() => syncStore())
      .then(() => {
        expect(changedFromDefault(site)).toBe(false);
        done();
      })
      .catch(done.fail);
  });
});

describe("Url classifier", function() {
  it("reports ordinary URLs as allowed", function() {
    expect(isDisallowedUrl("https://www.example.com/path")).toBe(false);
  });

  it("reports the new tab page as allowed", function() {
    expect(isDisallowedUrl("chrome://newtab/")).toBe(false);
  });

  it("reports chrome URLs (other than new tab) as not allowed", function() {
    expect(isDisallowedUrl("chrome://extensions/")).toBe(true);
  });

  it("reports about URLs as not allowed", function() {
    expect(isDisallowedUrl("about:blank")).toBe(true);
  });
});
