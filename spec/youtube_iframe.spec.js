import { createRequire } from 'node:module';
import * as fs from 'node:fs';

import {
  REINVERT_FILTER,
  computedFilter,
  parseRules,
} from './support/deluminate_css.js';

const require = createRequire(import.meta.url);
const { jsdom } = require('jsdom');

/* Proof for the port of ademuri/deluminate bdfbbda, converted from the donor's
 * mocha spec.
 *
 * `[allowfullscreen]` is how a YouTube embed reaches the page: the iframe is
 * created with the attribute, and it was missing from every re-invert list, so
 * an embedded video stayed inverted (black where the page should be white).
 * The fix adds `iframe[allowfullscreen]` to the smart and noimg lists and adds
 * the `delumine-all` rules the mode was missing entirely.
 *
 * Each fixture is a page in one mode. html's `hc` value is what deluminate.js
 * writes: the scheme, a space, then the modifiers (`dynamic` is on by default).
 * `looks-dark` is not set, so the `:not([hc*="dynamic"][looks-dark])` guard is
 * satisfied. See spec/support/deluminate_css.js for why the selectors are
 * matched through a helper rather than jsdom's own cascade. */

const CSS = fs.readFileSync(new URL('../deluminate.css', import.meta.url), 'utf8');
const RULES = parseRules(CSS);

const FIXTURE = `<!DOCTYPE html>
  <html hc="__HC__">
    <body>
      <iframe id="yt-embed" src="https://www.youtube.com/embed/xyz" allowfullscreen></iframe>
      <iframe id="generic-frame" src="http://example.com"></iframe>
      <video id="html5-video"></video>
    </body>
  </html>`;

const MODES = ['smart', 'noimg', 'all'];

function pageIn(mode) {
  return jsdom(FIXTURE.replace('__HC__', 'delumine-' + mode + ' dynamic'));
}

function filterIn(mode, id) {
  return computedFilter(pageIn(mode).getElementById(id), RULES);
}

describe('YouTube Embed Inversion', () => {
  for (const mode of MODES) {
    it(`should reinvert video elements in ${mode} mode`, () => {
      expect(filterIn(mode, 'html5-video')).toBe(REINVERT_FILTER);
    });

    it(`should reinvert youtube iframes in ${mode} mode`, () => {
      expect(filterIn(mode, 'yt-embed')).toBe(REINVERT_FILTER);
    });
  }
});
