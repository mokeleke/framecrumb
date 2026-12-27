# Two flashes in one chat recording

[Watch the 5.7-second recording](https://mokeleke.github.io/framecrumb/find-flash/) · [Try the scanner](https://mokeleke.github.io/framecrumb/?lang=en&demo=flash) · [Download the WebM](inbox.webm) · [中文说明](https://mokeleke.github.io/framecrumb/find-flash/zh.html)

One click on **Send** adds a message to **#launch**. A **New** badge flashes next to **#design**. Later the status under the message briefly says **Failed** before returning to **Sent**. The page uses fictional data and has no server. Both changes are intentional.

## Inspect the recording

With the [CLI installed](../../docs/install-cli.md), run these in an empty directory containing `inbox.webm`.

```sh
framecrumb inbox.webm --find-flash --strip first.png --write-config first.json
framecrumb inbox.webm --find-flash --zoom-changes --max-gif-mb 1 -o status.gif
framecrumb inbox.webm --find-flash --flash-index 2 --strip second.png --write-config second.json
framecrumb inbox.webm --config second.json --strip second.png --check
```

The [short GIF](https://mokeleke.github.io/framecrumb/zoom/) holds each of three frames long enough to read the status. Its playback speed differs from the recording.

The first image on our Chromium build shows the status near 3.11 seconds. The second shows the badge near 1.32 seconds. Results are ranked by visual evidence. They can vary with decoding. Use the saved times to repeat a selection.

## Check a real image paste

[Watch the six steps](../../docs/assets/paste.gif) · [中文动图](../../docs/assets/paste.zh.gif)

The [paste test](paste.mjs) selects the status change near 3.1 seconds. It compares the pixels in the downloaded PNG with an actual paste into an [offline test draft](draft.html). It also checks that the paste contains one PNG and no plain text, HTML or URI. No issue is submitted.

Run this in a fresh Linux checkout with Node, project dependencies, Xvfb, xauth and Chromium for Playwright installed. The test starts a separate virtual display for the clipboard and uses a browser context with the network off. The two editable projects include screenshots of the public chat example and the local draft. Use an empty output directory for each run.

```sh
npm run build
node examples/flash/paste.mjs
node bin/framecrumb.mjs examples/flash/.local/paste.crumb --width 960 --delay 1450 --max-gif-mb 1 -o examples/flash/.local/paste.gif -o examples/flash/.local/paste.html
node bin/framecrumb.mjs examples/flash/.local/paste.zh.crumb --locale zh --width 960 --delay 1450 --max-gif-mb 1 -o examples/flash/.local/paste.zh.gif
```

The GIFs show the captured steps with 1.45 seconds per image. The playback time doesn't measure the speed of the scan. Fonts and browser builds can affect the rendering.

## Record it again

From a source checkout with Node and the project’s dependencies installed, run these at the repository root.

```sh
npx playwright install --only-shell chromium
node examples/flash/capture.mjs
node bin/framecrumb.mjs examples/flash/.local/inbox.webm --find-flash --strip examples/flash/.local/first.png
```

The [recorder](capture.mjs) opens the [fixture](index.html) in an offline browser. It checks the states painted around a single click and uses Playwright’s FFmpeg to make a silent VP9 WebM in `examples/flash/.local/`. It leaves the checked-in sample untouched. The two timers request 190 and 240 ms. Browser scheduling and video encoding affect which frames are present. Use the reported times as sample positions.
