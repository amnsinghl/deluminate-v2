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
        () => document.getElementById('settings-heading'), done), done.fail);
  });

  /* options.js is an ES module now, so onForget() is private. Drive it through
   * the button the page wires it to. */
  it("can forget all site-specific settings", function(done) {
    var site = "options.deluminate.github.io";
    setSiteScheme(site, 'normal');
    addSiteModifier(site, 'killbg');
    document.getElementById('forget').click();

    // onForget() resets storage and reloads the store; poll the reloaded
    // settings, then check the site is back to the default.
    waitFor(
      () => getSiteSettings(site).mods.size === 0,
      done,
      () => {
        expect(getSiteSettings(site).filter)
          .toEqual(getSiteSettings('').filter);
        expect([...getSiteSettings(site).mods]).toEqual([]);
      });
  });
});
