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
| Playback switches to individual frames | Drag the slider to inspect the recording. **Insert after** and **Replace frame** use the picture you see. If you need continuous playback, try opening the original in Firefox or Chromium. |

Check every exported screen for private information. The frame picker displays the original, unmasked recording. Recheck mask positions after changing an image.

## What happens in the browser

1. Framecrumb keeps the original file unchanged. Some Firefox recordings lack a seek index. For a recognized single-track VP8 WebM, it builds one in memory. If the browser supports [VideoDecoder](https://developer.mozilla.org/en-US/docs/Web/API/VideoDecoder), Framecrumb can decode the pictures needed for each sample, starting at the preceding keyframe. A video can still be usable when its player cannot seek. In this case the frame picker and bug report show a slider with still images.
2. Other recordings and unsupported decoders use the browser’s video player. If a WebM has no duration, Framecrumb seeks to the end to read the last timestamp. For clips under 15 seconds it seeks to each sample. On longer clips, a few seeks estimate the cost of scanning. If continuous decoding looks cheaper, Framecrumb plays the video muted at an accelerated rate and samples presented frames. Dropped samples, hidden tabs and playback restrictions fall back to explicit seeks.
3. Every preview is reduced to 192 × 108 pixels and packed as RGB565. The comparison filters out small codec differences and some cursor movement. It discounts small regions that change almost constantly, such as a webcam overlay. Compact changes can yield an optional location hint. Broad transitions generally yield none.
4. The selector looks for runs of steady samples. It discards isolated flashes, favors the completed state of a small edit, and merges adjacent look-alikes. Returning to an earlier screen after another step is allowed. When the guide would exceed its limit, Framecrumb distributes selections over the recording and avoids placing two identical screens together.
5. Framecrumb encodes the selected pictures as JPEGs. The direct VP8 reader checks decoder timestamps against the index. The player path waits for `seeked` and, when frame timing is available, checks whether an old frame is still on screen. The longer edge is limited to 1,920 pixels. Smaller frames retain their original dimensions. Timestamps are measured in seconds and seek precision depends on the browser and the source frame rate.

For a small reproducible example, download the [silent Firefox test recording](../tests/fixtures/firefox-vp8.webm) and open it in Framecrumb. Its four scenes show a white page, a red rectangle, the white page again and a blue screen. The file contains a synthetic canvas and no audio. [The browser tests](../tests/vp8.spec.ts) also cover playback failure, rapid scrubbing, cancellation and switching files.

## Brief changes

A guide normally skips transient states. In **Video to bug report**, choose **Scan for flashes** to look specifically for a short change followed by a return at the same location. [Try a recording with two examples](https://mokeleke.github.io/framecrumb/find-flash/).

- The scan plans evenly spaced samples about 40 ms apart, including for longer videos. It processes up to 750 thumbnails at a time and keeps the last 50 across each boundary. At 192 × 108 pixels and two bytes per pixel, that is under 32 MiB of retained thumbnail data. This figure excludes the decoder, the source and the full-size export.
- Each pixel remembers its previous change. Two changes within roughly one second can vote for a return if the outer states resemble one another and the intermediate state is distinct. A second, coarser pass helps with fades. Local checks reject moving edges and make room for unrelated changes elsewhere.
- The [selector](../src/media/flashes.ts) favors larger groups of pixels that account for most of the change in at least one direction. This helps a brief badge stand out when a message arrives at the same time. Overlapping intervals compete for one place in the results. It returns at most six candidates. The small marker is the average position of the returning pixels. It cannot establish a click target.
- Some single-track VP9 WebMs support decoding in sequence through WebCodecs. The scanner reads timestamped video blocks and falls back to the existing browser reader for other layouts or unsupported decoders. The editor and the CLI use the usual full-frame reader for the selected pictures. Native playback and seeking can sample different pictures near a transition.
- Check the three original frames. A tooltip or animation can return to the same state as a bug. Page motion can hide a change, and a change between two samples can be missed. For a known time use [the shorter manual scan](bug-reports.md#known-time). The CLI has a five-minute rendering timeout.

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
