# Two flashes in one chat recording

[Watch the 5.7-second recording](https://mokeleke.github.io/framecrumb/find-flash/) · [Try the scanner](https://mokeleke.github.io/framecrumb/?lang=en&demo=flash) · [Download the WebM](inbox.webm) · [中文说明](https://mokeleke.github.io/framecrumb/find-flash/zh.html)

One click on **Send** adds a message to **#launch**. A **New** badge flashes next to **#design**. Later the status under the message briefly says **Failed** before returning to **Sent**. The page uses fictional data and has no server. Both changes are intentional.

## Inspect the recording

With the [CLI installed](../../docs/install-cli.md), run these in an empty directory containing `inbox.webm`.

```sh
framecrumb inbox.webm --find-flash --strip first.png --write-config first.json
framecrumb inbox.webm --find-flash --flash-index 2 --strip second.png --write-config second.json
framecrumb inbox.webm --config second.json --strip second.png --check
```

The first image on our Chromium build shows the status near 3.11 seconds. The second shows the badge near 1.32 seconds. Results are ranked by visual evidence. They can vary with decoding. Use the saved times to repeat a selection.

## Record it again

From a source checkout with Node and the project’s dependencies installed, run these at the repository root.

```sh
npx playwright install --only-shell chromium
node examples/flash/capture.mjs
node bin/framecrumb.mjs examples/flash/.local/inbox.webm --find-flash --strip examples/flash/.local/first.png
```

The [recorder](capture.mjs) opens the [fixture](index.html) in an offline browser. It checks the states painted around a single click and uses Playwright’s FFmpeg to make a silent VP9 WebM in `examples/flash/.local/`. It leaves the checked-in sample untouched. The two timers request 190 and 240 ms. Browser scheduling and video encoding affect which frames are present. Use the reported times as sample positions.
