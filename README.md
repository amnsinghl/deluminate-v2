Deluminate v2
=============

This is a maintained fork of Deluminate, the extension that inverts page
luminance so bright sites are easier on the eyes. It exists because the
original extension stopped receiving development while its backlog kept
growing.

- **Upstream:** the canonical source before this fork was
  [codeberg.org/abstiles/deluminate](https://codeberg.org/abstiles/deluminate),
  last commit May 2026, release 1.1.0. The
  [GitHub mirror](https://github.com/abstiles/deluminate) last changed in
  August 2024 and carries 255 open issues and two open pull requests.
- **Why v2:** reading the 1.1.0 source, the startup path can answer a page
  before the stored settings have loaded, which turns the extension back on
  after it was disabled; settings writes compete, and Normal can get stuck.
  These are the most-reported failures in the backlog and they are still
  present in the released code. This fork works through the open reports in
  priority order, starting with the controls, and keeps the existing modes,
  popup and per-site settings.
- **Relationship to upstream:** an independent fork by Aman Singhal, not
  affiliated with the original author or the Chrome Web Store listing. Issues
  and pull requests are welcome here. Nothing is published to the original
  listing without the original maintainer's involvement.

- **Website:** <https://amnsinghl.github.io/deluminate-v2/>
- **Download:** the [latest release](https://github.com/amnsinghl/deluminate-v2/releases/latest)
  carries `deluminate-v2-edge-2.0.0.zip` for Edge, Chrome and other Chromium
  browsers, and `deluminate-v2-firefox-2.0.0.zip` for Firefox and Zen.

Licensed BSD-2-Clause, as upstream. Original author: Anjou Stiles.

Deluminate
==========

An extension for Google Chrome (and Chromium) that inverts the luminance of
websites to make them easier on the eyes.

**Warning:** because of the way this extension inverts the luminance of
rendered pages, it may cause noticeable slowdowns for some users. If this
happens, try pasting chrome://flags/ into your URL bar and click 'enable' on
the "Override software rendering list" option. Otherwise, you may prefer
another extension that uses custom CSS to set the default background and text
color of web pages.

Details
-------

Invert the brightness of the web without changing the colors! Useful as a night
mode to darken most bright web sites (like Google), or just for making the web
soothing black instead of glaring white. Tries not to ruin images by blowing
out the contrast or changing the colors. It also offers a low-contrast mode and
three strategies for dealing with images, configurable on a per-site basis!

### Invert Everything ###
In this mode, the luminance is inverted on everything, including all images.

### Keep Images Normal ###
In this mode, the plugin tries to avoid inverting the luminance on all images.
Useful for websites that make strange decisions about image types (e.g., using
PNGs for photos).

### Smart Invert Images ###
The default--this mode tries to intelligently choose whether images should be
inverted or not based on criteria like the following:

 * Avoid inverting videos.
 * Since PNGs and GIFs are often used as stylistic elements and logos, they are
   typically safe to invert without looking strange. These images are detected
   by their file extensions.
 * Other images (in particular JPEGs) are typically photos that are often
   unrecognizable when inverted, so avoid inverting these.

### Low Contrast ###
This mode does not invert the luminance of the site. It only lowers the
contrast. Useful for sites that are mostly dark but have large, bright sections
that are distracting.

### Dim ###
This mode does not invert the luminance of the site. It lowers the brightness
only.

Additional Options
------------------

### Low Contrast ###

Reduce the contrast on any page in addition to any of the above page filters.

### Aggressively Invert Text Input ###

Force certain text inputs to white text on black in an inversion mode.

### Kill Backgrounds ###

Force the main page background to black and remove any background images on the
page.

### Avoid Inverting Dark Sites ###

Detects whether a web page seems like it's already using a dark mode and
doesn't apply the inversion to those pages.

Installation
------------

There is no Chrome Web Store listing for this fork. The Deluminate extension
on the Chrome Web Store is the original author's 1.1.0 build; it does not
contain the changes in this repository. A Microsoft Edge Add-ons listing is
prepared and not live yet; the release packages install in developer mode
until then.

From the release: extract the Chromium zip, open `edge://extensions` or
`chrome://extensions`, turn on Developer mode, click Load unpacked and pick
the extracted folder. For Firefox or Zen, open
`about:debugging#/runtime/this-firefox`, click Load Temporary Add-on and pick
the Firefox zip.

To run this version from source:

  * **Chrome or Chromium:** open `chrome://extensions`, turn on Developer mode,
    click **Load unpacked**, and select the repository root (the folder that
    holds `manifest.json`).
  * **Firefox:** open `about:debugging`, go to **This Firefox**, click **Load
    Temporary Add-on**, and select `manifest.json` in the repository root.

To build an archive: on `master`, `make package` writes `deluminate.zip` in the
repository root, with no branch name in it; on any other branch it writes
`build/deluminate-<branch>.zip`, renames the manifest to `Deluminate-<branch>`
and adds a build number to the version. Neither zip installs as-is. Extract it
and use **Load unpacked** on the extracted folder, or load the repository root
as above; `make package` is only needed for handing the extension to someone
else.

`make package_firefox` writes an unsigned build under `web-ext-artifacts/`,
named `deluminate-<version>.zip` on `master` and
`deluminate-<branch>-<version>.zip` on any other branch. Standard Firefox loads
it only as a temporary add-on: **about:debugging → This Firefox → Load
Temporary Add-on**, then pick the zip. It cannot be installed persistently.
