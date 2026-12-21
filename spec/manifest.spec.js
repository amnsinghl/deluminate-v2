import * as fs from 'node:fs';

/* Edge rejected the 2.0.0 package because manifest v3 declared both
 * background.scripts and background.service_worker. Chromium tolerates it;
 * the Edge Add-ons validator does not. Keep the base manifest on
 * service_worker only, and let the Firefox package target add scripts. */

const manifest = JSON.parse(
  fs.readFileSync(new URL('../manifest.json', import.meta.url), 'utf8')
);

describe('Manifest background declaration', () => {
  it('declares only background.service_worker in manifest v3', () => {
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.background.service_worker).toBe('background.js');
    expect(manifest.background.type).toBe('module');
    expect(manifest.background.scripts).toBeUndefined();
  });
});
