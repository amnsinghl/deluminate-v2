import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import jsdom from 'jsdom';
import {
  getSiteSettings,
  resetSiteSchemes,
  syncStore,
} from '../common.js';
import {installChromeFake} from './support/chrome-fake.js';
import {waitFor} from './support/wait-for.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const TAB_SITE = 'popup.deluminate.github.io';

/* popup.js is an ES module now, so onMakeDefault() and changedFromDefault() are
 * private. Drive the page through its controls and read the result from
 * #make_default, which popup.js keeps disabled while the site matches the
 * default. */
function changeEvent() {
  return new window.Event('change');
}

function makeDefaultButton() {
  return document.getElementById('make_default');
}

/* Redraw the popup without changing the stored settings: popup.js redraws
 * after every control event, so dispatch change on the filter the site already
 * has. Dispatching on whichever radio is checked would store that radio's
 * value again and could undo a reset. */
function refreshPopup() {
  const current = getSiteSettings(TAB_SITE).filter;
  document.querySelector(`input[name="scheme"][value="${current}"]`)
    .dispatchEvent(changeEvent());
}

function otherFilter() {
  const current = getSiteSettings(TAB_SITE).filter;
  const candidate = ['normal', 'smart', 'all', 'noimg']
    .find(filter => filter !== current);
  return document.querySelector(`input[name="scheme"][value="${candidate}"]`);
}

function unsetModifier() {
  const mods = getSiteSettings(TAB_SITE).mods;
  return [...document.querySelectorAll('#inversion-options input')]
    .find(input => !mods.has(input.id));
}

/* Each spec starts from its own empty store and a popup drawn from it: the site
 * falls back to the default, so the button is disabled. Nothing is inherited
 * from an earlier spec or another file. */
function resetPopup(done) {
  installChromeFake({tabUrl: `https://${TAB_SITE}/`});
  resetSiteSchemes()
    .then(() => syncStore())
    .then(() => {
      refreshPopup();
      return waitFor(() => makeDefaultButton().disabled);
    })
    .then(() => done(), done.fail);
}

describe("Popup options", () => {
  beforeAll(function(done) {
    var popupHtml = fs.readFileSync(
      path.join(__dirname, "..", "popup.html"));
    global.document = jsdom.jsdom(popupHtml);
    global.window = document.defaultView;
    installChromeFake({tabUrl: `https://${TAB_SITE}/`});

    // popup.js loads settings and then draws the page on window load; wait for
    // the redrawn toggle, which is the last thing init() does.
    resetSiteSchemes()
      .then(() => syncStore())
      .then(() => import('../popup.js'))
      .then(() => waitFor(
        () => document.getElementById('toggle').innerHTML
          .indexOf('Deluminate is') === 0))
      .then(() => done(), done.fail);
  });

  beforeEach(resetPopup);

  it("can set the current site settings as the default", function(done) {
    // The site starts out matching the default...
    expect(makeDefaultButton().disabled).toBe(true);

    // ...then takes a filter and a modifier the default does not have.
    document.querySelector('input[name="scheme"][value="normal"]')
      .dispatchEvent(changeEvent());
    const modifier = document.getElementById('low-contrast');
    modifier.checked = true;
    modifier.dispatchEvent(changeEvent());

    waitFor(() => !makeDefaultButton().disabled)
      .then(() => {
        makeDefaultButton().click();
        return waitFor(() => makeDefaultButton().disabled);
      })
      .then(() => {
        expect(getSiteSettings('').filter).toEqual('normal');
        expect([...getSiteSettings('').mods]).toEqual(['low-contrast']);
      })
      .then(() => done(), done.fail);
  });

  it("reports site settings unchanged by default", function() {
    // beforeEach waited for the popup to draw the unchanged state.
    expect(makeDefaultButton().disabled).toBe(true);
    expect(getSiteSettings(TAB_SITE).equals(getSiteSettings(''))).toBe(true);
  });

  it("reports site settings changed when a scheme is changed", function(done) {
    expect(makeDefaultButton().disabled).toBe(true);
    otherFilter().dispatchEvent(changeEvent());

    waitFor(() => !makeDefaultButton().disabled)
      .then(() => {
        expect(getSiteSettings(TAB_SITE).equals(getSiteSettings('')))
          .toBe(false);
      })
      .then(() => done(), done.fail);
  });

  it("reports site settings changed when a modifier is changed",
    function(done) {
      expect(makeDefaultButton().disabled).toBe(true);
      const modifier = unsetModifier();
      modifier.checked = true;
      modifier.dispatchEvent(changeEvent());

      waitFor(() => !makeDefaultButton().disabled)
        .then(() => {
          // Only the modifier differs; the filter is still the default.
          expect(getSiteSettings(TAB_SITE).filter)
            .toBe(getSiteSettings('').filter);
          expect(getSiteSettings(TAB_SITE).equals(getSiteSettings('')))
            .toBe(false);
        })
        .then(() => done(), done.fail);
    });

  it("reports site settings unchanged after resetting them", function(done) {
    otherFilter().dispatchEvent(changeEvent());

    waitFor(() => !makeDefaultButton().disabled)
      .then(() => resetSiteSchemes())
      .then(() => syncStore())
      .then(() => {
        refreshPopup();
        return waitFor(() => makeDefaultButton().disabled);
      })
      .then(() => {
        expect(getSiteSettings(TAB_SITE).equals(getSiteSettings('')))
          .toBe(true);
      })
      .then(() => done(), done.fail);
  });
});
