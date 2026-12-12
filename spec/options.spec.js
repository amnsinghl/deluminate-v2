import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import jsdom from 'jsdom';
import {
  getSiteSettings,
  resetSiteSchemes,
  setSiteScheme,
  addSiteModifier,
  syncStore,
} from '../common.js';
import {installChromeFake} from './support/chrome-fake.js';
import {waitFor} from './support/wait-for.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/* Every spec starts from its own empty store, so it seeds the site it needs and
 * cannot inherit one from an earlier spec or another file. */
function resetStore(done) {
  installChromeFake();
  resetSiteSchemes().then(() => syncStore()).then(() => done(), done.fail);
}

describe("Available options", () => {
  beforeAll(function(done) {
    var optionsHtml = fs.readFileSync(
      path.join(__dirname, "..", "options.html"));
    global.document = jsdom.jsdom(optionsHtml);
    global.window = document.defaultView;
    installChromeFake();

    // options.js wires its buttons on window load and then loads settings
    // asynchronously; wait for the rendered list, which is the last step.
    resetSiteSchemes()
      .then(() => syncStore())
      .then(() => import('../options.js'))
      .then(() => waitFor(
        () => document.getElementById('settings-heading')))
      .then(() => done(), done.fail);
  });

  beforeEach(resetStore);

  /* options.js is an ES module now, so onForget() is private. Drive it through
   * the button the page wires it to. */
  it("can forget all site-specific settings", function(done) {
    const site = "options.example.com";
    // A saved site is keyed by host plus pathname, which is what the settings
    // page renders and hands back to delSiteSettings().
    const storedKey = "options.example.com/";
    setSiteScheme(site, 'normal');
    addSiteModifier(site, 'kill_background');

    chrome.storage.local.get('sites')
      .then(items => {
        expect(items.sites.map(row => row[0])).toContain(storedKey);
        // onForget() resets the store and reloads it; poll the reloaded
        // settings for the site falling back to the default.
        document.getElementById('forget').click();
        return waitFor(() => getSiteSettings(site).mods.size === 0);
      })
      .then(() => {
        expect(getSiteSettings(site).filter)
          .toEqual(getSiteSettings('').filter);
        expect([...getSiteSettings(site).mods]).toEqual([]);
      })
      .then(() => done(), done.fail);
  });
});
