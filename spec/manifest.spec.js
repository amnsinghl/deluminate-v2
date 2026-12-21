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

describe('Manifest icons', () => {
  it('maps every declared toolbar and extension icon to a packaged file', () => {
    const expected = ['16', '32', '48', '128'];
    for (const map of [manifest.action.default_icon, manifest.icons]) {
      expect(Object.keys(map).sort((a, b) => a - b)).toEqual(expected);
      for (const size of expected) {
        const path = new URL(`../${map[size]}`, import.meta.url);
        expect(fs.existsSync(path)).toBe(true);
        const png = fs.readFileSync(path);
        expect(png.subarray(1, 4).toString()).toBe('PNG');
        expect(png.readUInt32BE(16)).toBe(Number(size));
        expect(png.readUInt32BE(20)).toBe(Number(size));
      }
    }
  });
});
