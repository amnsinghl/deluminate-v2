import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import jsdom from 'jsdom';
import * as common from '../common.js';

Object.assign(globalThis, common);
const __dirname = path.dirname(fileURLToPath(import.meta.url));

describe("Available options", () => {
  beforeAll(function(done) {
    var optionsHtml = fs.readFileSync(
      path.join(__dirname, "..", "options.html"));
    global.document = jsdom.jsdom(optionsHtml);
    global.window = document.defaultView;

    import('../options.js').then(() => done(), done.fail);
  });

  it("can forget all site-specific settings", function() {
    setSiteScheme("options.deluminate.github.io", 'test-scheme');
    addSiteModifier("options.deluminate.github.io", 'test-mod');
    // changedFromDefault expects this variable to be set by popup.js.
    global.site = "options.deluminate.github.io";
    expect(changedFromDefault()).toBe(true);
    onForget();
    expect(changedFromDefault()).toBe(false);
  });
});
