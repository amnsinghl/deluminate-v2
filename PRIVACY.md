# Privacy policy

Deluminate v2 does not collect, transmit, sell, or share personal data. There
are no analytics, no accounts, no remote servers, and no remote code.

## What the extension stores

Page color-scheme settings, site rules, and global switches are stored by the
browser's extension storage (`chrome.storage.local`) on your device. They are
not sent anywhere. Removing the extension removes this data.

## What the extension reads

To apply a look to a page, the extension reads the page's document and styles
for that page. Site rules and the current tab's address are used only to decide
which saved look applies. Nothing read from a page is transmitted or stored
beyond the local settings you set.

In Smart invert, if the optional "Detect animated GIFs" setting is turned on,
the extension may fetch an image that the page already displays to check
whether it is animated. That request goes only to the image's own address and
carries no settings or page content.

## Permissions

- **Host permission for all sites**: inverts page luminance and applies the
  chosen site rule on pages you visit.
- **tabs**: identifies the active tab so the popup and site-specific settings
  apply to the right page.
- **storage**: saves your settings and site rules locally.
- **scripting**: injects the extension stylesheet and script into pages.
- **webNavigation**: reapplies page state when a single-page app changes its
  address in the same tab.
- **offscreen**: one-time migration of settings from older versions that kept
  them in page local storage. It runs on a local extension page and sends
  nothing off the device.

## Contact

Questions or requests: open an issue at
https://github.com/amnsinghl/deluminate-v2/issues

Last updated: 2026-12-20
