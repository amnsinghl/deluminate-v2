import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

/* Proof for the port of allenanswerzq/deluminate 55e6730: in dynamic mode the
 * page's painted background (body, else root) decides "already dark" before
 * text sampling, and a theme switch after load is picked up by the watcher.
 * Runs the real deluminate.js in jsdom with a fake canvas, because jsdom 9 has
 * neither canvas nor MutationObserver. It does not render CSS: the "body
 * colour is the extension's own fallback" branch is argued from
 * deluminate.css, not executed here. */

const TARGET = new URL('../deluminate.js', import.meta.url).href;

const DYNAMIC = {
  enabled: true,
  scheme: 'delumine-smart',
  modifiers: ['dynamic'],
  settings: {},
};

function parseColor(value) {
  const text = String(value).trim();
  const named = {
    transparent: [0, 0, 0, 0],
    white: [255, 255, 255, 255],
    black: [0, 0, 0, 255],
  };
  if (named[text]) return named[text];
  let match = text.match(/^rgba?\(([^)]+)\)$/);
  if (match) {
    const parts = match[1].split(',').map(Number);
    const alpha = parts.length > 3 ? Math.round(parts[3] * 255) : 255;
    return [parts[0] || 0, parts[1] || 0, parts[2] || 0, alpha];
  }
  match = text.match(/^#([0-9a-f]{3,6})$/i);
  if (match) {
    const hex = match[1].length === 3
      ? match[1].split('').map(c => c + c).join('')
      : match[1];
    return [
      parseInt(hex.slice(0, 2), 16),
      parseInt(hex.slice(2, 4), 16),
      parseInt(hex.slice(4, 6), 16),
      255,
    ];
  }
  return [0, 0, 0, 0];
}

/* Records what each observer watches so a spec can assert the wiring and drive
 * a mutation callback itself. */
function fakeObservers() {
  const made = [];
  class FakeMutationObserver {
    constructor(callback) {
      this.callback = callback;
      this.targets = [];
      made.push(this);
    }
    observe(target, options) {
      this.targets.push({target, options});
    }
    disconnect() {
      this.targets = [];
    }
    fire(mutations) {
      this.callback(mutations);
    }
    watches(target) {
      return this.targets.some(watched => watched.target === target);
    }
  }
  return {FakeMutationObserver, made};
}

let observers = [];
let importCount = 0;

/* Builds a page and the content-script globals deluminate.js expects. */
function installPage(backgroundColor, textColor) {
  const page = require('jsdom').jsdom(
    '<html><head></head><body><p>Some page text here</p></body></html>');
  const {window} = page.defaultView;
  const {FakeMutationObserver, made} = fakeObservers();
  observers = made;

  globalThis.window = window;
  globalThis.document = page;
  globalThis.NodeFilter = window.NodeFilter;
  globalThis.getComputedStyle = element => window.getComputedStyle(element);
  /* jsdom 9 has no requestAnimationFrame; the theme re-check queues on it. */
  globalThis.requestAnimationFrame = callback => callback();
  globalThis.MutationObserver = FakeMutationObserver;

  /* jsdom 9 has no canvas, and colorToRGBA paints into one. */
  const realCreateElement = page.createElement.bind(page);
  page.createElement = (tag, ...rest) => {
    if (String(tag).toLowerCase() !== 'canvas') {
      return realCreateElement(tag, ...rest);
    }
    let pixel = [0, 0, 0, 0];
    return {
      width: 0,
      height: 0,
      getContext: () => ({
        clearRect() { pixel = [0, 0, 0, 0]; },
        fillRect() {},
        set fillStyle(value) { pixel = parseColor(value); },
        get fillStyle() { return ''; },
        getImageData() { return {data: pixel}; },
      }),
    };
  };
  /* jsdom 9's selector engine cannot parse p:not(footer *). */
  const realQuerySelectorAll = page.querySelectorAll.bind(page);
  page.querySelectorAll = (selector) => {
    try {
      return realQuerySelectorAll(selector);
    } catch {
      return [];
    }
  };
  /* No dark-scheme media query by default: checksPreferredScheme() then says
   * no, so the text-sampling fallback cannot mask a wrong background answer. */
  window.matchMedia = () => ({matches: false});

  page.body.style.backgroundColor = backgroundColor;
  page.body.style.color = textColor;

  const listeners = [];
  globalThis.chrome = {
    runtime: {
      id: 'deluminate-test',
      lastError: undefined,
      getURL: path => `chrome-extension://test/${path}`,
      sendMessage() {},
      onMessage: {addListener(fn) { listeners.push(fn); }},
    },
    storage: {local: {get: () => Promise.resolve({})}},
  };
  return {page, window, listeners};
}

function looksDark() {
  return document.documentElement.hasAttribute('looks-dark');
}

/* Loads a fresh copy of the real content script and applies dynamic mode. */
async function loadDynamicPage(backgroundColor, textColor) {
  const {page, window, listeners} = installPage(backgroundColor, textColor);
  /* A fresh URL per load: the module body is its own IIFE with init(). */
  await import(`${TARGET}?spec=${++importCount}`);
  page.dispatchEvent(new window.Event('DOMContentLoaded'));
  expect(listeners.length).toBe(1);
  listeners[0]({...DYNAMIC}, {}, () => {});
  return {page, window};
}

describe('Dark-site detection from the painted page background', () => {
  it('A: reads a dark page background as already dark, despite dark text', async () => {
    await loadDynamicPage('rgb(18, 18, 18)', 'rgb(0, 0, 0)');
    expect(document.documentElement.getAttribute('hc'))
      .toBe('delumine-smart dynamic');
    /* Text sampling alone answers "not dark" here; the background decides. */
    expect(looksDark()).toBe(true);
  });

  it('B: leaves a light page alone', async () => {
    await loadDynamicPage('rgb(254, 254, 254)', 'rgb(0, 0, 0)');
    expect(looksDark()).toBe(false);
  });

  it('C: picks up a theme switch to dark after load', async () => {
    const {page} = await loadDynamicPage('rgb(254, 254, 254)', 'rgb(0, 0, 0)');
    expect(looksDark()).toBe(false);

    page.body.style.backgroundColor = 'rgb(18, 18, 18)';
    const bodyWatcher = observers.find(o => o.watches(page.body));
    if (!bodyWatcher) {
      throw new Error('C: no watcher observes body attributes');
    }
    bodyWatcher.fire([{type: 'attributes', attributeName: 'style'}]);

    expect(looksDark()).toBe(true);
  });

  it('D: agrees with light text on a dark background', async () => {
    await loadDynamicPage('rgb(18, 18, 18)', 'rgb(250, 250, 250)');
    expect(looksDark()).toBe(true);
  });
});
