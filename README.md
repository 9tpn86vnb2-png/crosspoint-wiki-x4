# InkSearch 0.1.0 for Supernote Nomad

**Experimental plugin. Back up important notes and test a disposable note first.**
Built for the official React Native plugin framework with sn-plugin-lib 0.2.5 / React Native 0.79.2. No physical Nomad testing has been performed. A successful build and host tests do not establish device compatibility, display quality, battery life, or insertion reliability on your firmware.

## Install

1. Copy `InkSearch-0.1.0-experimental.snplg` into the Supernote's `MyStyle` folder.
2. On the tablet, open **Settings → Apps → Plugins → Add Plugin** and select the file. Menu wording can vary by firmware.
3. Open a disposable `.note` file. Open **InkSearch** from the note toolbar/plugin buttons, and connect to Wi-Fi.
4. Search, select an image, choose **Insert…**, check the displayed note name and page number, choose size/position, and confirm **Insert into page**.
5. Tap **Back to note**. Inspect the picture and existing handwriting. Move or resize using the note app's normal image/lasso controls where available.

This is a `.snplg` plugin, **not an APK, not Xteink firmware, and not a flashable BIN**. No rooting or firmware flashing is part of these instructions. If your firmware has no Plugins menu or reports missing APIs/native modules, stop: that firmware has not been shown compatible. Do not install a random firmware image to force compatibility.

## What it does

- Online **image search** using Wikimedia Commons or Openverse, without an API key. This is not a full Google/Bing web browser or general text-web search.
- Public HTTPS image URL import, plus extraction of up to 32 images from a webpage's static HTML. Script-generated, authenticated, paywalled or private-network content is not supported.
- Fixed pages with Previous / Next buttons; 4 result tiles normally and 2 in shorter windows. No continuous scroll, WebView, moving spinner, fade or animated transition in the plugin UI.
- Black text, white backgrounds and strong borders. Image shading is retained. Animated source images are decoded as a static frame, not played.
- Small/medium/large insertion and top/middle/bottom placement, centered horizontally on the main layer of the current page. Existing page contents are not replaced.
- **Save PNG only** for a manual import workflow that does not change your note.
- Source, creator and license metadata where supplied. The original URL and source record are saved with the image.

System keyboard behavior and the panel's refresh waveform are controlled by Supernote, not this plugin. No claim of zero ghosting or measured battery improvement is made.

## Files and image quality

Saved images and `.source.json` attribution records go to **MyStyle/InkSearch**. Keep these files while your notes may reference them; this experimental build does not assume the host has made an independent embedded copy. No existing user images are overwritten.

Images are converted to static PNG, corrected for common EXIF orientation, flattened onto white, and reduced to a maximum 1600-pixel edge. They are not original-resolution archival downloads. Source downloads are limited to 12 MB and 40 million pixels. Raw SVG is not decoded; Commons' rendered preview can be used. If a full image is unavailable but a search preview exists, the UI explicitly labels the lower-resolution fallback.

Private thumbnail cache: at most 32 PNGs / approximately 48 MB after cleanup. Saved imports are permanent and are not automatically deleted.

## Permission and privacy

Internet permission is requested for online operations. Search terms are sent to the selected image provider. Image and webpage requests go to their hosting websites, which can see the device's IP address. There is no account, analytics endpoint, AI service, embedded browser or upload API.

Note contents, handwriting and file paths are not sent to search providers. File-read access is used to locate and verify the chosen open page. File-write access is requested for saving/insertion. There is no Android background service, periodic search, keep-alive job or continuous refresh. Close cancels network work; a native insertion already in progress is allowed to finish before closing.

## Rights and source records

A result in a search engine is not a guarantee of permission to reuse it. Check the original source and license, especially before publication or redistribution. Image-specific licenses are separate from this plugin's MIT license. Unknown-license images from URLs are explicitly marked. Source records are saved alongside PNGs; attribution is **not automatically rendered as text inside the note**.

## Error handling

- No results: change the search, select the other provider, or paste an image URL.
- HTTP 429: stop retrying and use the other provider or try later. Anonymous provider quotas and outages are outside the plugin's control.
- A webpage scan finds nothing: the page may use scripts or a login. Paste a direct HTTPS PNG/JPEG URL.
- Native module/API error: your host firmware may not support this package. Close it and remove it through Plugins.
- Insertion cannot be verified: **inspect your note before retrying**. The image may already exist. The plugin deliberately prevents an automatic repeat.
- Note/page changed: reopen the insertion step so the destination can be checked again.

## First-device acceptance test

Use a disposable note with a few pen strokes. Search Commons, open a preview, insert a small picture, and check that handwriting remains. Save/reopen the note and restart the device to check persistence. Test resize/move, portrait/landscape, page navigation, cancellation, Wi-Fi off, denied permissions, and repeated close/reopen. Check visual ghosting using your normal refresh gesture. Do not use important notes until those checks succeed.

## Build and validation

`BUILD-MANIFEST.json`, `SHA256SUMS.txt` and `logs/` in the distribution record the actual build, native classes, host assertions and endpoint probes. Do not confuse a passed API probe from a cloud build runner with testing on a Nomad. Failures of an optional provider probe are retained, not hidden.

The source ZIP contains the prepared Android/React Native project, dependency lock, original sources, explicit preparation script, host tests and third-party notices. To rebuild the prepared project with Node 22, JDK 21 and Android SDK 35 / NDK 27.1.12297006:

```sh
npm ci
bash buildPlugin.sh
```

The official template can log a failed native build but still produce a ZIP. Verify that `PluginConfig.json` lists `com.inksearch.InkSearchPackage`, references `/app.npk`, and that the native DEX contains `InkSearchModule` before distributing a rebuild. The supplied CI verifier fails closed on that condition.

This branch is an isolated Supernote workspace; it must not be merged into Xteink firmware branches. Existing firmware branches were not changed.

## Official references

- Supernote first plugin/install: https://docs.supernote.com/en/first-plugin
- Permissions: https://docs.supernote.com/en/plugin-base/permission
- Element operations: https://docs.supernote.com/en/plugin-base/file-op/element-op
- API definitions: the pinned `sn-plugin-lib@0.2.5` package
- Wikimedia image API: https://www.mediawiki.org/wiki/API:Imageinfo
- Openverse API: https://api.openverse.org/v1/
