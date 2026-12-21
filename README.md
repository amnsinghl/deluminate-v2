<p align="center">
  <img src="docs/assets/logo-300.png" width="104" height="104" alt="Deluminate v2 logo">
</p>

<h1 align="center">Deluminate v2</h1>

<p align="center"><strong>Dark mode for bright websites that keeps photos natural.</strong></p>

<p align="center">
  <a href="https://github.com/amnsinghl/deluminate-v2/releases/latest"><img src="https://img.shields.io/github/v/release/amnsinghl/deluminate-v2?style=for-the-badge&label=release&color=B2A2FF" alt="Latest release"></a>
  <a href="https://amnsinghl.github.io/deluminate-v2/"><img src="https://img.shields.io/badge/website-deluminate%20v2-0D0E14?style=for-the-badge&logo=githubpages&logoColor=B2A2FF" alt="Website"></a>
  <img src="https://img.shields.io/badge/license-BSD--2--Clause-F4B87C?style=for-the-badge" alt="BSD-2-Clause license">
</p>

<p align="center">
  <a href="https://amnsinghl.github.io/deluminate-v2/">Website</a> ·
  <a href="https://github.com/amnsinghl/deluminate-v2/releases/latest">Download</a> ·
  <a href="PRIVACY.md">Privacy</a> ·
  <a href="https://github.com/amnsinghl/deluminate-v2/issues">Report an issue</a>
</p>

Deluminate v2 inverts the luminance of bright web pages so they are easier on the eyes, while photos and videos keep looking natural. Pick a filter for a whole site or a single path, tune how the page handles images, inputs and backgrounds, and switch it on the fly with the popup or a keyboard shortcut. Settings stay in your browser. It runs in Chrome, Edge, Dia and other Chromium browsers, and a Firefox and Zen package is included.

<p align="center">
  <img src="docs/assets/screenshot-1280x800.png" width="880" alt="Deluminate v2 popup showing the site scope card and six modes">
</p>

## Features

- **Six modes.** Smart invert (the default) keeps photos and videos looking natural; Invert all flips everything; Keep images leaves images untouched; Normal turns filtering off; Dim lowers brightness with a five-step slider; Low contrast reduces contrast on pages that are already dark.
- **Per-site and per-path rules.** The address in the popup is a clickable breadcrumb. Choose the whole site or just a path, and copy the current look to every site with **Set as default**.
- **Fine-tuning.** Avoid inverting sites that are already dark, add low contrast on top of any mode, force white text on black in inputs, kill page backgrounds, or leave CSS backgrounds inverted.
- **Shortcuts.** <kbd>Shift</kbd>+<kbd>F11</kbd> switches Deluminate on or off globally; <kbd>Shift</kbd>+<kbd>F12</kbd> toggles the current site. Both work on ordinary web pages.
- **Rebuilt popup.** A 380px dark panel with a power switch, site scope card, two-column mode grid, Dim amount slider and fine-tuning pills. Every control and shortcut from 1.1.0 is still there.
- **Private by default.** No accounts, analytics, telemetry or remote servers. See [PRIVACY.md](PRIVACY.md).

## Why Deluminate v2

Deluminate v2 starts from the last Deluminate release, 1.1.0. Upstream development stopped while the GitHub mirror accumulated 255 open issues and two open pull requests. This fork fixes startup, page lifecycle, injection, settings migration, popup and packaging failures, keeps the existing modes, per-site settings and shortcuts, and ships fresh packages for Chromium browsers and Firefox.

| Area | Deluminate 1.1.0 | Deluminate v2 2.0.2 |
| --- | --- | --- |
| **Startup and Off** | A page could be answered from default settings before stored settings loaded, so the extension turned itself back on after you disabled it. | Startup waits for one validated settings snapshot, so Off stays off across navigation. (PR #1) |
| **Navigation and route changes** | Same-document navigation could keep the old page rule, and a late reply could overwrite newer state. | One controller per document re-applies the rule across history changes, `popstate` and `pageshow`, ignores state for another route, and orders replies by generation, revision and sequence. Site toggles resolve the active tab, and toggling a site off Normal restores the default scheme. (PR #2, PR #5, PR #16) |
| **Script injection** | A worker restart or a failed ping could inject the content script twice and duplicate listeners, stylesheets and observers. | The content script guards against double injection and the ping reply stops needless reinjection (PR #2); startup pings each tab and injects only when no live controller answers (PR #5). |
| **Settings migration** | A corrupt or non-string v1 settings blob could break migration; stored modifier names differed from the ones the popup writes. | v1 values are validated and safely migrated, JSON parsing survives corrupt data, and modifiers use one canonical set of names. (PR #2) |
| **Popup** | A 500px fieldset form. | Rebuilt Eclipse panel with a power switch, clickable site scope card, two-column mode grid, Dim slider and fine-tuning pills. (PR #6) |
| **Packaging and manifest** | The manifest declared both `background.scripts` and `background.service_worker`, which Edge rejects, and there was no Edge package or privacy policy. | The Chromium and Edge manifest declares only `background.service_worker`, the Firefox package uses `background.scripts`, the name and version are `Deluminate v2` 2.0.2, and there is a privacy policy and an Edge package target. (PR #7, PR #12) |
| **Tests** | The spec files were present but broken under the ES-module package, so `npm test` crashed before running a spec. | `npm test` runs 104 specs plus startup and lifecycle scenarios, and `npm run lint` runs clean. (PR #4, PR #5) |

This is the first v2 release. Settings persistence (D2-04) and the remaining Normal and shortcut cleanup (D2-05) are still open, along with the rest of the fix plan for later releases.

## Install

Grab the package from the [latest release](https://github.com/amnsinghl/deluminate-v2/releases/latest). Both builds are unsigned. The [website](https://amnsinghl.github.io/deluminate-v2/#install) walks through the same steps with screenshots.

### Chrome and other Chromium browsers

Manual install through `chrome://extensions` takes about a minute. The page has the [step-by-step Chrome guide](https://amnsinghl.github.io/deluminate-v2/#chrome-manual).

1. Download `deluminate-v2-edge-2.0.2.zip` and extract it to a folder. Keep the folder where it is: Chrome loads the extension from it on every start.
2. Open `chrome://extensions` (or `edge://extensions` in Edge).
3. Turn on **Developer mode** in the top-right corner.
4. Click **Load unpacked** in the top-left, choose the extracted folder containing `manifest.json`, and confirm.
5. Pin Deluminate from the extensions menu (the puzzle-piece icon).
6. Open any ordinary web page and click the Deluminate icon, or use <kbd>Shift</kbd>+<kbd>F11</kbd> / <kbd>Shift</kbd>+<kbd>F12</kbd>.

Chrome does not run extensions on `chrome://` pages or the Chrome Web Store, and it disables unpacked extensions when Developer mode is turned off. After replacing the folder contents for an update, click **Reload** on `chrome://extensions`.

There is no Chrome Web Store listing for this fork, and the Deluminate listing on the Chrome Web Store is the original author's 1.1.0 build. A Microsoft Edge Add-ons listing is prepared and not submitted or live yet; install the zip manually as above.

### Firefox and Zen

1. Download `deluminate-v2-firefox-2.0.2.zip` from the release.
2. Open `about:debugging#/runtime/this-firefox`.
3. Click **Load Temporary Add-on** and pick the zip or its `manifest.json`.

Firefox loads unsigned add-ons only for the session, so reload the add-on after a restart.

### From source

Clone the repository and load the repository root (the folder with `manifest.json`) with **Load unpacked** in Chrome or Edge. For Firefox or Zen, run `make package_firefox` and load the zip it writes with **Load Temporary Add-on**; the repository root manifest only declares `background.service_worker`, which Firefox does not run.

```bash
git clone https://github.com/amnsinghl/deluminate-v2.git
cd deluminate-v2
npm install
npm test        # 104 specs, startup and lifecycle scenarios
npm run lint
```

To build extension packages, use the Makefile targets (needs `make`, `jq` and `zip`; the Firefox target also uses `npx web-ext`):

```bash
make package_edge     # build/deluminate-v2-edge-2.0.2.zip, Chromium manifest
make package_firefox  # web-ext-artifacts/..., Firefox manifest with background.scripts
```

## Privacy

Deluminate v2 stores page color schemes, site rules and global switches in `chrome.storage.local` on your device. It does not send them anywhere. To apply your chosen look, it reads the page's document and styles for that page; nothing read from a page is stored beyond your local settings. In Smart invert, the optional **Detect animated GIFs** setting may fetch an image the page already displays to check whether it is animated. The full text is in [PRIVACY.md](PRIVACY.md).

## License and credits

Deluminate v2 is an independent fork by Aman Singhal. It is not affiliated with the original author or the Chrome Web Store listing. Original Deluminate by Anjou Stiles, licensed [BSD-2-Clause](LICENSE.txt).

- Upstream source: [codeberg.org/abstiles/deluminate](https://codeberg.org/abstiles/deluminate) (release 1.1.0)
- GitHub mirror: [github.com/abstiles/deluminate](https://github.com/abstiles/deluminate)
- v2 website: [amnsinghl.github.io/deluminate-v2](https://amnsinghl.github.io/deluminate-v2/)
