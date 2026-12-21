import { createRequire } from 'node:module';
import * as fs from 'node:fs';

import {
  REINVERT_FILTER,
  computedFilter,
  parseRules,
  ruleMatches,
} from './support/deluminate_css.js';

const require = createRequire(import.meta.url);
const { jsdom } = require('jsdom');

/* Proof for the port of ademuri/deluminate a5beb8c, converted from the donor's
 * mocha spec.
 *
 * This is a correctness fix for Firefox, not a modernisation. The extension
 * ships a Firefox manifest, and deluminate.css reaches Firefox through
 * web_accessible_resources. `:-webkit-any()` is a Chromium-only alias that
 * Firefox drops at parse time, so every rule written with it is discarded
 * there: images, video and canvas were never re-inverted in Firefox 1.1.0.
 * `:is()` is the standard spelling and both engines accept it.
 *
 * The fixture is a smart-mode page. html's `hc` value is what deluminate.js
 * writes: the scheme, a space, then the modifiers (`dynamic` is on by default).
 * `looks-dark` is not set, so the `:not([hc*="dynamic"][looks-dark])` guard on
 * these rules is satisfied. See spec/support/deluminate_css.js for why the
 * selectors are matched through a helper rather than jsdom's own cascade. */

const CSS = fs.readFileSync(new URL('../deluminate.css', import.meta.url), 'utf8');
const RULES = parseRules(CSS);

const FIXTURE = `<!DOCTYPE html>
  <html hc="delumine-smart dynamic">
    <body>
      <img id="jpg-img" src="image.jpg">
      <img id="webp-img" src="image.webp">
      <img id="png-img" src="image.png">
      <img id="gif-img" src="image.gif">
      <img id="aria-hidden-img" src="image.jpg" alt="Product photo" aria-hidden="true">
      <img id="aria-hidden-png" src="image.png" alt="Decorative icon" aria-hidden="true">
      <div id="jpg-bg" deluminate_imageType="jpg"></div>
      <div id="png-bg" deluminate_imageType="png"></div>
      <p id="overlay-text" deluminate_overlay="1">Hero headline</p>
    </body>
  </html>`;

const page = jsdom(FIXTURE);
const byId = id => page.getElementById(id);

describe('CSS Selector Logic', () => {
  it('spells the re-invert rules with :is(), which Firefox keeps', () => {
    // `:-webkit-any()` is dropped by Firefox, so a rule using it never matches
    // there and the content it re-inverts stays inverted.
    expect(CSS).not.toContain(':-webkit-any');

    const reInvertRules = RULES.filter(rule =>
      rule.declarations.some(
        declaration =>
          declaration.property === 'filter' && declaration.value === REINVERT_FILTER,
      ),
    );
    expect(reInvertRules.length).toBeGreaterThan(0);
    // a5beb8c rewrote ten `:-webkit-any()` occurrences (two rules hold a pair).
    expect(CSS.match(/:is\(/g).length).toBeGreaterThanOrEqual(10);
  });

  it('marks media filters !important so inline styles cannot cancel them', () => {
    // Flipkart sets style="filter:none" on every product image. Without
    // !important its inline style beats the re-invert filter and photos stay
    // inverted. Every filter that applies to a media element or its nested
    // copy must carry !important so the cascade behaves the same way.
    for (const id of ['jpg-img', 'webp-img', 'jpg-bg']) {
      const matched = RULES.filter(
        rule => rule.declarations.some(d => d.property === 'filter')
          && ruleMatches(byId(id), rule.selector),
      );
      expect(matched.length).toBeGreaterThan(0);
      for (const rule of matched) {
        for (const declaration of rule.declarations) {
          if (declaration.property === 'filter') {
            expect(declaration.important).toBe(true);
          }
        }
      }
    }
  });

  it('should match JPG images for reinversion', () => {
    expect(computedFilter(byId('jpg-img'), RULES)).toBe(REINVERT_FILTER);
    expect(computedFilter(byId('webp-img'), RULES)).toBe(REINVERT_FILTER);
    expect(computedFilter(byId('jpg-bg'), RULES)).toBe(REINVERT_FILTER);
  });

  it('should NOT match PNG images for reinversion (they stay inverted)', () => {
    expect(computedFilter(byId('png-img'), RULES)).toBe('');
    expect(computedFilter(byId('gif-img'), RULES)).toBe('');
    expect(computedFilter(byId('png-bg'), RULES)).toBe('');
  });

  it('re-inverts photos marked aria-hidden, as Amazon and Temu product cards do', () => {
    // An aria-hidden="true" + alt pair is common on visible product images
    // (Amazon search cards, Temu tiles). Excluding it left those photos
    // negative while the rest of the page was dark. The image is still a
    // photo; only PNG/GIF icons stay inverted.
    expect(computedFilter(byId('aria-hidden-img'), RULES)).toBe(REINVERT_FILTER);
    expect(computedFilter(byId('aria-hidden-png'), RULES)).toBe('');
  });

  it('restores original colors for text marked over kept-natural media', () => {
    // The page script marks text and icons sitting on a re-inverted photo or
    // video so their colors match the natural media behind them.
    expect(computedFilter(byId('overlay-text'), RULES)).toBe(REINVERT_FILTER);
  });

  it('does not re-invert overlay text when the page is already dark', () => {
    const dark = jsdom(`<!DOCTYPE html>
      <html hc="delumine-smart dynamic" looks-dark>
        <body>
          <p id="overlay-text" deluminate_overlay="1">Hero headline</p>
        </body>
      </html>`);
    expect(computedFilter(dark.getElementById('overlay-text'), RULES)).toBe('');
  });
});

/* The helper matches rules one at a time; it cannot rank them the way a browser
 * does. This shape is where that matters: the dynamic+looks-dark rule is
 * (0,3,1) and beats the low-contrast rule (0,2,1) whatever the source order, so
 * a last-one-wins answer would name the wrong filter. It has to refuse. */
describe('Rules whose winner depends on specificity', () => {
  it('throws instead of returning one of the conflicting filters', () => {
    const conflicted = jsdom(`<!DOCTYPE html>
      <html hc="delumine-smart low-contrast dynamic" looks-dark>
        <body></body>
      </html>`);
    expect(() => computedFilter(conflicted.documentElement, RULES))
      .toThrowError(/cannot order/);
  });
});
