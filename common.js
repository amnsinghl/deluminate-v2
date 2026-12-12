import {Filter, Modifier, Settings, SiteSettings} from "./utils.js";

export const DEFAULT_SCHEME = "delumine-smart";
const DEFAULT_FILTER = DEFAULT_SCHEME.split("-").slice(1).join("-");
const storeCache = {};
let settings = new Settings(DEFAULT_FILTER);

// Identifies this worker instance. The settings revision resets when the
// worker restarts, so pages order snapshots by (generation, revision). Set
// once per worker so it stays stable for its lifetime and later for a later
// worker.
const workerGeneration = Date.now();

// Settings readiness. Handlers are registered at startup, but nothing may
// answer a page from the guessed defaults below until one validated snapshot
// has been read from storage.
const storeState = {
  ready: false,
  revision: 0,
};
let readyWaiters = [];
// Bumped whenever a newer settings state is requested or written. A storage
// read that started earlier must not apply its result over a newer state.
let latestStateRequest = 0;

let migrationTask;
async function migrateFromLocalStorage() {
  if (typeof chrome.offscreen == "undefined") {
    // Firefox doesn't support the offscreen API, but this migration is only
    // needed for Chrome anyway.
    return;
  }
  const {migrationComplete} = await chrome.storage.local.get(['migrationComplete']);
  if (migrationComplete >= 2) {
    return;
  }
  if (migrationTask) {
    await migrationTask;
    return;
  }
  migrationTask = (async () => {
    try {
      await chrome.offscreen.createDocument({
        url: 'migrate.html',
        reasons: ['LOCAL_STORAGE'],
        justification: 'migrating old local storage to modern chrome local storage',
      });
    } catch {
      // Already created. That's fine, just send the message.
    }
    const [{value: remoteSettings}, {value: {localStorage}}] = await Promise
      .allSettled([
        chrome.storage.local.get(),
        chrome.runtime.sendMessage({target: 'offscreen', action: 'migrate'}),
    ]);
    if (remoteSettings) {
      try {
        Object.assign(storeCache, remoteSettings);
        settings = Settings.import(storeCache?.sites, DEFAULT_FILTER);
      } catch (err) {
        console.log(`Error loading remote settings: ${JSON.stringify(err)}`);
      }
    }
    if (localStorage) {
      const {sites, ...otherSettings} = migrateV1toV2(localStorage);
      // Allow local settings to override remote settings.
      Object.assign(storeCache, otherSettings);
      // Merge local site settings with any existing ones.
      settings.import(sites);
      storeCache.sites = settings.export();
      // Publish the merged site settings.
      await storeSet("sites", storeCache.sites);
      chrome.storage.local.set({migrationComplete: 2});
    }
  })();
  await migrationTask;
  migrationTask = null;
}

function parseSiteMods(sitemods) {
  // Perplexingly, I seem to have implemented settingsV1 sitemodifiers in two
  // different ways: either a whitespace-delimited string or an object with
  // key: true pairs.
  try {
    return sitemods.split(" ");
  } catch { /* Not a string. */ }
  try {
    return Object.keys(sitemods);
  } catch { /* Not an object. */ }
  return [];
}

const toBool = (str) => str !== "false" && Boolean(str);

function safeJsonParse(str, fallback) {
  let parsed;
  try {
    parsed = JSON.parse(str);
  } catch {
    return fallback;
  }
  /* JSON.parse("null") is null and Object.keys(null) throws; a number or an
   * array is not a settings map either. */
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return fallback;
  }
  return parsed;
}

function migrateV1toV2(v1) {
  const v2 = {version: 2, enabled: toBool(v1?.enabled ?? true)};
  const defaultFilter = (typeof v1?.scheme === "string" ? v1.scheme : DEFAULT_SCHEME)
    .split("-").slice(1).join("-") || "normal"
    ;
  const schemeToFilter = (scheme) => {
    const computed = (typeof scheme === "string" ? scheme : `filter-${defaultFilter}`)
      .split("-").slice(1).join("-") || "normal";
    /* A value the Filter map does not have would throw in SiteSettings and
     * leave the store unready forever. `in` would also accept names on the
     * prototype chain, such as "toString". */
    return Object.prototype.hasOwnProperty.call(Filter, computed)
      ? computed
      : "normal";
  };
  const defaultMods = [];
  if (toBool(v1?.low_contrast)) {
    defaultMods.push("low_contrast");
  }
  if (toBool(v1?.kill_background)) {
    defaultMods.push("kill_background");
  }
  if (toBool(v1?.force_text)) {
    defaultMods.push("force_text");
  }
  defaultMods.push("dynamic");
  const settings = new Settings(schemeToFilter(v1?.scheme), defaultMods);

  const siteModifiers = safeJsonParse(v1?.sitemodifiers ?? "{}", {});
  const siteSchemes = safeJsonParse(v1?.siteschemes ?? "{}", {});
  const domains = new Set([
    ...Object.keys(siteModifiers),
    ...Object.keys(siteSchemes),
  ]);
  for (const domain of domains) {
    const siteSettings = new SiteSettings(
      schemeToFilter(siteSchemes[domain]),
      parseSiteMods(siteModifiers[domain]).map(mod => ({
        "low-contrast": "low_contrast",
        "kill_background": "kill_background",
        "force_text": "force_text",
      })[mod]).filter(Boolean),
    );
    settings.save(domain, siteSettings);
  }
  v2.sites = settings.export();
  console.log(`Settings V2: ${JSON.stringify(v2)}`);
  return v2;
}

export async function syncStore() {
  await migrateFromLocalStorage();
  return await refreshStore();
}

export async function refreshStore() {
  // Only the newest read may apply. An earlier read that resolves later would
  // otherwise overwrite a newer snapshot or a newer local write.
  const request = ++latestStateRequest;
  const items = await chrome.storage.local.get();
  if (request !== latestStateRequest) {
    return settings;
  }
  Object.assign(storeCache, items);
  settings = Settings.import(items?.sites, DEFAULT_FILTER);
  storeState.revision += 1;
  markStoreReady();
  return settings;
}

function markStoreReady() {
  if (storeState.ready) {
    return;
  }
  storeState.ready = true;
  const waiters = readyWaiters;
  readyWaiters = [];
  for (const waiter of waiters) {
    waiter();
  }
}

export function isStoreReady() {
  return storeState.ready;
}

export function getStoreRevision() {
  return storeState.revision;
}

export function getWorkerGeneration() {
  return workerGeneration;
}

// Resolves once one validated settings snapshot has loaded. Callers that
// answer a page must wait for this instead of using the default guess.
export function whenStoreReady() {
  if (storeState.ready) {
    return Promise.resolve();
  }
  return new Promise(resolve => readyWaiters.push(resolve));
}

export function storeSet(key, value) {
  // A local write supersedes any read that started before it.
  latestStateRequest += 1;
  storeState.revision += 1;
  storeCache[key] = value;
  return chrome.storage.local.set({[key]: value});
}

export function $(id) {
  return document.getElementById(id);
}

export function getEnabled() {
  // This default is a guess until the store is ready. Page answers must go
  // through isStoreReady()/whenStoreReady() rather than trusting it.
  return storeCache?.enabled ?? true;
}

export function setEnabled(enabled) {
  return storeSet('enabled', toBool(enabled));
}

export function getSiteSettings(site) {
  const siteSettings = settings.load(site);
  if (!siteSettings) {
    throw new Error(`Could not load settings for ${site}`);
  }
  return siteSettings;
}

export function setSiteSettings(site, siteSettings) {
  settings.save(site, siteSettings);
  storeCache.sites = settings.export();
  chrome.storage.local.set({sites: settings.exportLocal()});
  return storeSet("sites", storeCache.sites);
}

export async function delSiteSettings(site) {
  const {sites} = await chrome.storage.local.get("sites");

  return await storeSet("sites", sites.filter(siteRow => siteRow[0] !== site));
}

export async function resetSiteSchemes() {
  await chrome.storage.local.remove(
    Object.keys(await chrome.storage.local.get())
  );
  for (const key of Object.keys(storeCache)) {
    delete storeCache[key];
  }
  settings = new Settings(DEFAULT_FILTER);
}

export function siteFromUrl(url) {
  return new URL(url).hostname;
}

export function getGlobalSettings() {
  return storeCache['settings'] ?? {};
}

export function setGlobalSetting(key, value) {
  const globalSettings = getGlobalSettings();
  globalSettings[key] = value;
  return storeSet('settings', globalSettings);
}

export function getMatchingSite(site) {
  return settings.match(site);
}

export function setSiteScheme(site, scheme) {
  const siteSettings = settings.load(site);
  return setSiteSettings(site, new SiteSettings(scheme, siteSettings.mods));
}

export function setDefaultModifiers(modifiers) {
  const defaultSettings = settings.site_default();
  return setSiteSettings("", new SiteSettings(defaultSettings.filter, modifiers));
}

export function addSiteModifier(site, modifier) {
  const siteSettings = settings.load(site);
  const mods = new Set(siteSettings.mods);
  mods.add(modifier);
  const newSettings = new SiteSettings(siteSettings.filter, mods);
  return setSiteSettings(site, newSettings);
}

export function delSiteModifier(site, modifier) {
  const siteSettings = settings.load(site);
  const mods = new Set(siteSettings.mods);
  mods.delete(Modifier[modifier]);
  const newSettings = new SiteSettings(siteSettings.filter, mods);
  return setSiteSettings(site, newSettings);
}

export function changedFromDefault(site) {
  return !settings.site_default().equals(settings.load(site));
}

export function isFileUrl(url) {
	try {
		return (new URL(url)).origin === "file://";
	} catch {
		return false;
	}
}

export function isDisallowedUrl(url) {
  if (url.indexOf('about') == 0) {
    return true;
  } else if (url.indexOf('chrome') == 0) {
    // Special case the "newtab" page, which this extension affects.
    if (siteFromUrl(url) == 'newtab')
      return false;
    else
      return true;
  }
  return false;
}
