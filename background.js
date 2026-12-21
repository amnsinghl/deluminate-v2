import {Filter, Modifier} from './utils.js';
import {
  DEFAULT_SCHEME,
  refreshStore,
  syncStore,
  getEnabled,
  setEnabled,
  getSiteSettings,
  setSiteScheme,
  getGlobalSettings,
  getStoreRevision,
  getWorkerGeneration,
  isStoreReady,
  whenStoreReady,
  isDisallowedUrl,
} from './common.js';

async function injectContentScripts() {
  const injectTasks = [];
  const windows = await chrome.windows.getAll({'populate': true});
  for (const window of windows) {
    for (const tab of window.tabs) {
      injectTasks.push(injectTabIfMissing(tab));
    }
  }
  return Promise.allSettled(injectTasks);
}

function tabHasLiveScript(tabId) {
  return new Promise((resolve) => {
    chrome.tabs.sendMessage(tabId, {pingTab: true}, {}, (response) => {
      resolve(!chrome.runtime.lastError && Boolean(response));
    });
  });
}

async function injectTabIfMissing(tab) {
  if (tab.url.indexOf('chrome') == 0 || tab.url.indexOf('about') == 0) {
    return true;
  }
  /* A live controller already owns this document. Injecting again would add a
   * second stylesheet and rely on the content script's own guard. */
  if (await tabHasLiveScript(tab.id)) {
    return true;
  }
  return injectTab(tab);
}

async function injectTab(tab) {
  const url = tab.url;
  if (url.indexOf('chrome') == 0 || url.indexOf('about') == 0) {
    return true;
  }
  const results = await Promise.allSettled([
    injectTabJS(tab),
    injectTabCSS(tab),
  ]);
  /* A rejected injector means a sheet is missing, so the document is not done. */
  return results.every(result =>
    result.status === 'fulfilled' && result.value !== false);
}

function tabSummary(tab) {
  const details = {url: tab.url, id: tab.id};
  return JSON.stringify(details);
}

async function injectTabJS(tab) {
  console.log(`Injecting JS into tab: ${tabSummary(tab)}`);
  try {
    await chrome.scripting.executeScript({
      target: {tabId: tab.id, allFrames: true},
      files: ["deluminate.js"],
      injectImmediately: true,
    });
    console.log(`Done injecting JS into tab: ${tabSummary(tab)}`);
    return true;
  } catch (err) {
    // Don't bother logging the expected error in this case.
    if (tab.url.indexOf('chrome') != 0 && tab.url.indexOf('about') != 0) {
      console.log('Error injecting JS into tab:', tab.url, err, tabSummary(tab));
    }
    return false;
  }
}

async function injectTabCSS(tab) {
  console.log(`Injecting CSS into tab: ${tabSummary(tab)}`);
  const url = tab.url;
  try {
    await chrome.scripting.insertCSS({
      target: {tabId: tab.id, allFrames: true},
      files: ["deluminate.css"],
    });
    console.log(`Done injecting CSS into tab: ${tabSummary(tab)}`);
    return true;
  } catch (err) {
    // Don't bother logging the expected error in this case.
    if (url.indexOf('chrome') != 0 && url.indexOf('about') != 0) {
      console.log('Error injecting CSS into tab:', url, err, tabSummary(tab));
    }
    /*
    // Race condition here where this won't work if the content script isn't
    // loaded yet.
    console.log("Telling tab to inject manually.");
    chrome.tabs.sendMessage(tab.id, {manual_css: true});
    */
    return false;
  }
}

// The state a page should paint, built only from a loaded settings snapshot.
// The worker generation and revision tie the answer to that snapshot so the
// page can ignore an answer that arrives after a newer one. Sequence orders
// states built from the same snapshot (for example two routes of a page) and
// the url identifies the document route the state was built for.
let pageStateSequence = 0;

function pageState(url) {
  const siteSettings = getSiteSettings(url);
  return {
    'enabled': getEnabled(),
    'scheme': Filter[siteSettings.filter],
    'modifiers': [...siteSettings.mods].map(mod => Modifier[mod]),
    'settings': getGlobalSettings(),
    'generation': getWorkerGeneration(),
    'revision': getStoreRevision(),
    'sequence': ++pageStateSequence,
    'url': url,
  };
}

function sendStateToTab(tabId, url, failureDetails) {
  chrome.tabs.sendMessage(tabId, pageState(url), {}, () => {
    if (chrome.runtime.lastError) {
      console.log(`Failed to communicate with tab ${failureDetails}: ${JSON.stringify(chrome.runtime.lastError)}`);
    }
  });
}

/* Re-apply the rule for a same-document route change. The tab's controller is
 * still alive, so this sends only a fresh state; it never reinjects. */
async function refreshTabForUrl(tabId, url) {
  if (isDisallowedUrl(url)) {
    return;
  }
  await whenStoreReady();
  sendStateToTab(tabId, url, JSON.stringify({tabId, url}));
}

async function updateTabs() {
  await whenStoreReady();
  const revision = getStoreRevision();
  let windows;
  try {
    windows = await chrome.windows.getAll({'populate': true});
  } catch (err) {
    console.log("Failed to list tabs for an update:", err);
    return;
  }
  if (revision !== getStoreRevision()) {
    // Settings changed while tabs were being listed. A newer update is on its
    // way; sending this batch would overwrite the newer page state.
    console.log(`Dropping stale tab update: revision ${revision} of ${getStoreRevision()}.`);
    return;
  }
  for (const window of windows) {
    for (const tab of window.tabs) {
      const url = tab.url;
      if (isDisallowedUrl(url)) {
        continue;
      }
      chrome.tabs.sendMessage(tab.id, pageState(url), {}, () => {
        if (chrome.runtime.lastError) {
          console.log(`Failed to communicate with tab ${JSON.stringify(tab)}: ${JSON.stringify(chrome.runtime.lastError)}`);
        }
      });
    }
  }
};

async function toggleEnabled() {
  await whenStoreReady();
  setEnabled(!getEnabled());
  updateTabs();
}

async function toggleSite(url) {
  await whenStoreReady();
  const defaultScheme = getSiteSettings().filter;
  let scheme = getSiteSettings(url).filter;
  if (scheme != "normal") {
    scheme = "normal";
  } else if (defaultScheme != "normal") {
    scheme = defaultScheme;
  } else {
    scheme = DEFAULT_SCHEME;
  }
  setSiteScheme(url, scheme);
  updateTabs();
}

/* The popup has no sender tab, so resolve its site toggle against the active
 * tab instead of a placeholder site. */
function activeTabUrl() {
  return new Promise((resolve) => {
    chrome.tabs.query({active: true, lastFocusedWindow: true}, (tabs) => {
      if (chrome.runtime.lastError || !tabs || tabs.length === 0) {
        resolve(null);
        return;
      }
      resolve(tabs[0].url ?? null);
    });
  });
}

async function toggleSiteFromMessage(request, sender) {
  let url;
  if (sender.tab && sender.frameId > 0) {
    // A frame toggles the site of the tab's top-level document.
    url = sender.tab.url;
  } else {
    // The content script reports its current route, which can differ from a
    // tab URL captured before a same-document navigation. The popup has no
    // sender tab and may omit the URL, so fall back to the active tab.
    url = request.url || sender.tab?.url || await activeTabUrl();
  }
  if (!url || isDisallowedUrl(url)) {
    return;
  }
  toggleSite(url);
}

function messageDispatcher(request, sender, sendResponse) {
  if (request.target === 'offscreen') return;
  if (request['update_tabs']) {
    console.log("Received update tabs message.");
    updateTabs();
  }
  if (request['toggle_global']) {
    toggleEnabled();
  }
  if (request['toggle_site']) {
    toggleSiteFromMessage(request, sender);
  }
  if (request['log']) {
    console.log("Log:", tabSummary(sender.tab), request.log);
  }
  if (request['detect_gif']) {
    isAnimatedGif(request.src).then(sendResponse)
    return true;
  }
  if (request['init']) {
    const url = sender.tab && sender.frameId > 0
      ? sender.tab.url
      : request['url'] || sender.tab?.url;
    if (!isStoreReady()) {
      // A page wakes or reaches the worker on navigation. Answer only after
      // one validated snapshot has loaded; answering now would send the
      // guessed default and could invert a page whose stored setting is Off.
      whenStoreReady().then(() => sendResponse(pageState(url)));
      return true;
    }
    sendResponse(pageState(url));
    return;
  }
  sendResponse();
}

/* Tab ids mapped to the outcome of the injection started for their current
 * document. A navigation fires onUpdated twice, "loading" then "complete", and
 * the ping can fail for both: at "loading" the new document has no content
 * script, and at "complete" the script injected a moment earlier has not
 * answered yet. deluminate.js guards itself, chrome.scripting.insertCSS does
 * not, so a second sheet attaches.
 *
 * The promise is stored before it is awaited, so a ping that arrives while the
 * first injection is running waits for its outcome: a failure is retried, a
 * success is not. The map is per worker; a restart empties it, which is what
 * lets an extension reload inject again. */
const injectedDocuments = new Map();

/* Start an injection and record it before any await. */
function injectDocument(tab) {
  const attempt = injectTab(tab);
  injectedDocuments.set(tab.id, attempt);
  return attempt;
}

function init() {
  console.log("Initializing service worker.");
  chrome.runtime.onMessage.addListener(messageDispatcher);

  chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (changeInfo.status === "loading" || changeInfo.status === "unloaded") {
      /* A new document has committed on this tab, or the old one is gone. */
      injectedDocuments.delete(tabId);
    }
    if (changeInfo.url || changeInfo.status === "loading" || changeInfo.status === "complete") {
      chrome.tabs.sendMessage(tabId, {pingTab: true}, {}, (response) => {
        // If it bombs out, unable to receive a message, then the JS needs to
        // be reinjected. An earlier attempt that failed is retried; one that
        // succeeded is not.
        if (chrome.runtime.lastError || !response) {
          const previous = injectedDocuments.get(tabId);
          if (previous) {
            previous.then(ok => {
              /* Another ping may have retried while this one waited. */
              if (!ok && injectedDocuments.get(tabId) === previous) {
                console.log(`Tab updated, retrying injection ${tab.url}: ${JSON.stringify(changeInfo)}`);
                injectDocument(tab);
              }
            });
          } else {
            console.log(`Tab updated, reinjecting ${tab.url}: ${JSON.stringify(changeInfo)}`);
            injectDocument(tab);
          }
        }
      });
    }
  });
  chrome.tabs.onRemoved.addListener((tabId) => {
    injectedDocuments.delete(tabId);
  });
  /* A single-page app changes route without a new document or a tab update.
   * Re-send the rule for the new URL to the live controller. */
  chrome.webNavigation?.onHistoryStateUpdated?.addListener((details) => {
    if (details.frameId !== 0) {
      return;
    }
    console.log(`History state updated for tab ${details.tabId}: ${details.url}`);
    refreshTabForUrl(details.tabId, details.url);
  });
  /* Ensure tab CSS is re-inserted into replaced tabs. */
  chrome.tabs.onReplaced.addListener(function (addedTabId, removedTabId) {
    /* Both ids describe documents that are gone; the added tab gets a fresh
     * entry when it is injected below. */
    injectedDocuments.delete(addedTabId);
    injectedDocuments.delete(removedTabId);
    chrome.tabs.get(addedTabId, function(tab) {
      /* The tab may be gone, and an update may have injected the added tab
       * while this callback was queued. */
      if (chrome.runtime.lastError || !tab) {
        return;
      }
      if (injectedDocuments.has(addedTabId)) {
        return;
      }
      console.log("Tab replaced, reinjecting:", tab.url);
      injectDocument(tab);
    });
  });


  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'sync' || area === 'local') {
      refreshStore().then(() => {
        updateTabs();
      });
    }
  });

  if (navigator.appVersion.indexOf("Mac") != -1) {
    chrome.action.setTitle({'title': 'Deluminate (Shift+F11)'});
  }
  chrome.commands.onCommand.addListener(function(command) {
    switch(command) {
      case 'command_toggle_global':
        toggleEnabled();
        break;
      case 'command_toggle_site':
        activeTabUrl().then((url) => {
          if (!url) {
            return;
          }
          console.log('site toggled: ' + url);
          toggleSite(url);
        });
        break;
    }
  });

  let asyncInitializing = true;
  (async () => {
    try {
      console.log("Fetching settings.");
      await syncStore();
      console.log("Injecting content scripts.");
      await injectContentScripts();
      console.log("Deluminate is ready.");
    } catch (err) {
      // Leave the store unready: pages stay untouched rather than painting
      // from guessed settings.
      console.log("Failed to load settings:", err);
    } finally {
      asyncInitializing = false;
    }
  })();

  chrome.runtime.onInstalled.addListener(async ({reason}) => {
    console.log(`Install event - reason: ${reason}`);
    // It is unclear to me whether there are cases in which the browser runs the
    // top-level code (i.e., init) or fires the onInstalled event without doing
    // the other. This listener might be wholly redundant if we're doing all the
    // same things in init. Either way, don't run this code if init is running.
    if (asyncInitializing) {
      console.log("Already initializing, skipping onInstall steps.");
      return;
    }
    await syncStore();
    console.log("Updated settings cache.");
    await injectContentScripts();
    console.log("Reloaded all tabs.");
  });
}

async function isAnimatedGif(src) {
  if (src.indexOf('data:') == 0) {
    return;
  }
  const response = await fetch(src);
  const arrayBuffer = await response.arrayBuffer();
  const arr = new Uint8Array(arrayBuffer);

  // make sure it's a gif (GIF8)
  if (arr[0] !== 0x47 || arr[1] !== 0x49 ||
      arr[2] !== 0x46 || arr[3] !== 0x38) {
    return false;
  }

  //ported from php http://www.php.net/manual/en/function.imagecreatefromgif.php#104473
  //an animated gif contains multiple "frames", with each frame having a
  //header made up of:
  // * a static 4-byte sequence (\x00\x21\xF9\x04)
  // * 4 variable bytes
  // * a static 2-byte sequence (\x00\x2C) (some variants may use \x00\x21 ?)
  // We read through the file til we reach the end of the file, or we've found
  // at least 2 frame headers
  let frames = 0;
  const length = arr.length;
  for (let i=0; i < length - 9; ++i) {
    if (arr[i] === 0x00 && arr[i+1] === 0x21 &&
        arr[i+2] === 0xF9 && arr[i+3] === 0x04 &&
        arr[i+8] === 0x00 &&
        (arr[i+9] === 0x2C || arr[i+9] === 0x21))
    {
      frames++;
    }
    if (frames > 1) {
      break;
    }
  }

  // if frame count > 1, it's animated
  return frames > 1;
}

init();
