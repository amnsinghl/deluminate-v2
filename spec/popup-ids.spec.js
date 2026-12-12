/* popup.js draws each checkbox from `siteSettings.mods.has(input.id)` and
 * writes `input.id` back through addSiteModifier/delSiteModifier. SiteSettings
 * stores canonical names, so a checkbox id in a 1.1.0 spelling is never in the
 * set: the box draws unchecked while its rule applies, and a click cannot turn
 * it off. The ids have to be the names `hc` carries.
 *
 * The ids are read from the real popup.html, so a future option has to keep
 * the same vocabulary. */

import * as fs from 'node:fs';
import { createRequire } from 'node:module';

import { Modifier, SiteSettings } from '../utils.js';

const require = createRequire(import.meta.url);
const { jsdom } = require('jsdom');

const HTML = fs.readFileSync(new URL('../popup.html', import.meta.url), 'utf8');
const CSS = fs.readFileSync(
  new URL('../deluminate.css', import.meta.url), 'utf8');

/* Every name an `hc` attribute is matched against, in both the prefix and the
 * substring/word forms the stylesheet uses. `ignorebg` is added because the
 * popup exposes it and `hc` carries it, although no rule looks at it yet. */
const HC_NAMES = new Set(
  [...CSS.matchAll(/hc[*^~]="([^"]+)"/g)].map(match => match[1]));
HC_NAMES.add('ignorebg');

const DOCUMENT = jsdom(HTML);
const IDS = [...DOCUMENT.querySelectorAll('#inversion-options input')]
  .map(input => input.id);

/* The 1.1.0 spellings of every option the popup offers. */
const V1_ROW = ['killbg', 'forceinput', 'low_contrast', 'dynamic', 'ignorebg'];

describe('Popup checkbox ids', () => {
  it('names every checkbox with a value the stylesheet matches', () => {
    expect(IDS.length).toBeGreaterThan(0);
    const wrong = IDS.filter(id =>
      !Object.prototype.hasOwnProperty.call(Modifier, id) ||
      !HC_NAMES.has(Modifier[id]));
    expect(wrong).toEqual([]);
  });

  it('draws a 1.1.0 row checked for every checkbox', () => {
    const siteSettings = new SiteSettings('smart', V1_ROW);
    const drawn = IDS.map(id => [id, siteSettings.mods.has(id)]);
    expect(drawn.filter(([, checked]) => !checked).map(([id]) => id))
      .toEqual([]);
  });
});
