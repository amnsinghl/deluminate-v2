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

Licensed BSD-2-Clause, as upstream. Original author: Anjou Stiles.

Deluminate
==========

[![Chrome Web Store](
https://img.shields.io/chrome-web-store/v/iebboopaeangfpceklajfohhbpkkfiaa.svg)](https://chrome.google.com/webstore/detail/deluminate/iebboopaeangfpceklajfohhbpkkfiaa)
[![Chrome Web Store](
https://img.shields.io/chrome-web-store/d/iebboopaeangfpceklajfohhbpkkfiaa.svg)](https://chrome.google.com/webstore/detail/deluminate/iebboopaeangfpceklajfohhbpkkfiaa)
[![Chrome Web Store](
https://img.shields.io/chrome-web-store/rating/iebboopaeangfpceklajfohhbpkkfiaa.svg)](https://chrome.google.com/webstore/detail/deluminate/iebboopaeangfpceklajfohhbpkkfiaa)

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

The latest release is always available on the Chrome Web Store. Search for
"Deluminate". The master branch always points to the latest Chrome Web Store
release code. Check out the dev branch if you want to see the latest unreleased
features, but only if you are willing to put up with more bugs.
