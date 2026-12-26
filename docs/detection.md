# How Framecrumb chooses video steps

Pause for about a second after opening a menu or finishing an action. Give a busy page time to settle before moving on. A short recording of one task usually produces the clearest guide.

Framecrumb looks for visible changes and pauses. It does not know what you clicked, transcribe audio or read the text you entered. A suggested spot marks the center of a changed region. A menu disappearing can produce a spot in the space it used to occupy. Check each suggestion and move the pin as needed. If you need actual browser action coordinates, [a Playwright trace](traces.md) can provide them.

If a brief flicker is the part you need to show, use [Video to bug report](bug-reports.md). It samples a short interval more densely and keeps changes that the tutorial detector would normally skip.

## Getting better results

| Symptom | What to try |
| --- | --- |
| A menu or selection is missing | Keep it visible a little longer. Use the frame picker on a neighboring step to insert the missing view. |
| A spinner or tooltip became a step | Delete the step or replace the frame after loading finishes. |
| A recording produced just one or two images | Continuous motion can leave no steady screens. Pick frames by hand or record shorter segments with pauses. |
| The video fails to open | Try a WebM or H.264 MP4 that plays and seeks in your browser. A container extension alone doesn't establish codec support. |
| A large video scans slowly | Keep the tab visible for accelerated decoding when available. Trim the recording or try a shorter clip on memory-constrained devices. |
| A long Firefox WebM times out in WebKit | Try opening the original file in Firefox or Chromium. A 65-second VP8 recording timed out in our Linux WebKit test. |

Check every exported screen for private information. The frame picker displays the original, unmasked recording. Recheck mask positions after changing an image.

## What happens in the browser

1. A local object URL lets the browser decode a video. Some Firefox VP8 recordings lack a keyframe index. When Framecrumb recognizes that layout, it builds an index in memory for scanning and for the frame picker. The original file stays unchanged. If the WebM duration is still missing, Framecrumb seeks to the end to recover the last timestamp. If the browser can seek only a small part of the buffered content, the importer reports the issue.
2. For clips under 15 seconds, Framecrumb seeks to each sample directly. On longer clips, a few seeks estimate the cost of scanning. If continuous decoding looks cheaper, Framecrumb plays the video muted at an accelerated rate and samples presented frames. Dropped samples, hidden tabs and playback restrictions fall back to explicit seeks.
3. Every preview is reduced to 192 × 108 pixels and packed as RGB565. The comparison filters out small codec differences and some cursor movement. It discounts small regions that change almost constantly, such as a webcam overlay. Compact changes can yield an optional location hint. Broad transitions generally yield none.
4. The selector looks for runs of steady samples. It discards isolated flashes, favors the completed state of a small edit, and merges adjacent look-alikes. Returning to an earlier screen after another step is allowed. When the guide would exceed its limit, Framecrumb distributes selections over the recording and avoids placing two identical screens together.
5. Only chosen frames are decoded again at their selected timestamps and encoded as JPEGs. When the playback position changes, Framecrumb waits for the browser’s `seeked` event. If the browser also supplies frame timing, the detector checks for an old frame and waits briefly for its replacement. The longer edge is limited to 1,920 pixels. Smaller frames retain their original dimensions. Timestamps are measured in seconds and seek precision depends on the browser and the source frame rate.

## Browser API

```ts
import { detectVideo, frameAt } from './src/media'

const controller = new AbortController()
const { frames, duration, sampled } = await detectVideo(file, {
  detail: 'balanced',
  maxSteps: 24,
  signal: controller.signal,
  onProgress: fraction => console.log(Math.round(fraction * 100)),
})
const halfway = await frameAt(file, duration / 2, controller.signal)
```

The input is a local `Blob` or `File`. Each frame has a data URL, dimensions, a timestamp and an optional normalized `hint` coordinate. The detector defaults to 24 results and caps a request at 48. `sampled` counts preview slots. The decoder may process additional frames during playback. Cancelling through the signal rejects with `AbortError`.

| Detail | Usual sample interval | Maximum samples | Use case |
| --- | ---: | ---: | --- |
| `few` | 0.36 s | 360 | Major transitions and longer pauses |
| `balanced` | 0.23 s | 540 | General walkthroughs |
| `more` | 0.15 s | 780 | Smaller changes and shorter pauses |

Short clips get extra samples. Long ones get wider intervals to bound the preview storage. At the highest limit, the packed thumbnails occupy about 31 MiB. The browser's video decoder, canvases and output images need additional memory. A tiny checkbox, a change with nearly equal amounts of added and removed text, or a short-lived menu between samples can be missed.

## Reproduce the checks

```sh
npm run build
npx tsx --test tests/media.test.ts
npx playwright test tests/media.spec.ts
```

The algorithm tests generate pixels in memory. The Chromium checks record real canvas streams, decode the resulting JPEGs and inspect their colors. They also exercise cancellation, invalid inputs and object URL cleanup. The WebM test opens the built HTML file offline, imports the recording, inserts a frame and undoes the edit. The MP4 case runs where the browser provides an H.264 encoder.

For a longer comparison, run the optional benchmark. It opens a local document list, clicks through a white menu, a dialog and a confirmation, then scrolls to the end. It repeats the sequence three times in one 1920 × 1080 recording. The test classifies the resulting JPEG pixels and checks the menu hints. It measures both the adaptive path and a run with continuous sampling disabled.

```sh
FRAMECRUMB_BENCHMARK=1 npx playwright test tests/media-benchmark.spec.ts
```

In PowerShell, set `$env:FRAMECRUMB_BENCHMARK = '1'` before running the same Playwright command. Set the value to `long` for eight rounds and 40 expected views.

We measured two WebM recordings in Chromium on Windows. For each recording, both paths recovered the expected views in order, including each return to the list.

| Recording | Preview slots | Expected views recovered by each path | Adaptive time | Seek-only time |
| --- | ---: | ---: | ---: | ---: |
| 24.28 s, three rounds | 106 | 15 of 15 | 4.00 s | 6.27 s |
| 64.84 s, eight rounds | 282 | 40 of 40 | 10.41 s | 19.01 s |

These are individual runs of one controlled interface on one machine. The longer recording repeats the same five states. Real workflows, codecs, browser builds, available hardware and CPU load can change both the selection and the timing.
