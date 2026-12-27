# GIF, SVG and PNG exports

Use a GIF to walk through a short task in a README. Use a PNG sheet when someone needs to compare several steps at once, such as in a bug report. Include a text description or link to the Markdown version for readers who cannot see the images.

## Preparing a guide

- Keep titles short. The image formats show one title line and up to two note lines per step. Use HTML or Markdown for longer instructions.
- Check every frame for private information. Apply a solid mask on each affected step and check titles and notes separately.
- A time next to a step points into the source recording. It has no effect on playback speed. Still images have no timestamp.
- Remove unnecessary steps before exporting. [GitHub limits images and GIFs attached to issues and comments to 10 MB](https://docs.github.com/en/get-started/writing-on-github/working-with-advanced-formatting/attaching-files). Dense photos or many steps can exceed that limit.

## Use a single SVG in a README

[Open the sample export](https://mokeleke.github.io/framecrumb/?lang=en&demo=svg).
For your own steps, choose **Export → Animated GIF / SVG → SVG**.
Choose whether to zoom, set the time and width, then select **Preview SVG**.

- Select **Animation** and **Copy Markdown**. The snippet includes a `<picture>` element that shows a still when the browser requests reduced motion.
- Select a step and copy again. The image path will point to a still such as `./demo.svg#step-4`.
- Download the SVG and save it next to your README. The download always contains all steps. Review masks and captions for every step before publishing, even when sharing a link to just one.

[See a working README](../examples/motion/) or [compare six exports of the same guide](https://mokeleke.github.io/framecrumb/readme-svg/).
An SVG stores one freshly rendered raster per step. The browser moves the camera with SVG animation. Labels are painted into the image, so include text instructions for accessibility.
Viewers that block SVG or drop URL fragments may need a GIF or PNGs.
The GIF file size limit does not apply to SVG.

## Zoom in on a change

[Play two examples](https://mokeleke.github.io/framecrumb/zoom/) made from
a chat recording and two screenshots. No cursor data is needed.

1. Start with two or more steps. Check the order and mask private information.
2. Choose **Export → Animated GIF**. Enable **Zoom in on changes**.
   If the guide has hotspots, select **changes** in the zoom menu.
3. Choose **Preview GIF**. Check that the right area stays in view on both sides
   of the cut, then download the file. **Adjust settings** lets you switch back.

Framecrumb compares adjacent pictures and uses the same close-up on both
sides of a local change. A three-frame sequence can isolate a change that
reverts while something else stays on screen. A small pointer movement,
a resize or a broad change can leave the view wide. This works best on a
stationary window. For precise control, [place a hotspot](#zoom-in-on-a-click).

In this mode, masks from every selected step cover the same locations
throughout the GIF or SVG. Hotspot dots are hidden. Text and notes from an ordinary
guide may still be visible. Check them separately. The [bug report shortcut](bug-reports.md#share-a-short-loop)
excludes private notes. Both routes animate stills. Timestamps mark the
source recording and the GIF carries no sound.

The [CLI](cli.md#animate-a-visible-change) accepts `--zoom-changes`. Pass a
delay of at least 1,000 ms per step. When there is no isolated change, the
preview and CLI tell you that the GIF stays wide.

## Zoom in on a click

[Edit a real checklist trace](https://mokeleke.github.io/framecrumb/?lang=en&demo=trace).
Choose **Export → Animated GIF** and enable hotspot zoom. If a menu appears, select **hotspots**. Each marked step begins
and ends with the whole screen visible. The camera moves in, holds on the click,
and pulls back. A step without a hotspot stays wide. For a recording or a
screenshot, use **Hotspot** to mark the control first.

Choose **Preview GIF** to see the actual file, dimensions and size. Use
**Show first frame** to inspect the opening still and **Play again** to
restart. **Adjust settings** lets you try a smaller width without losing your
choices. **Download GIF** saves the previewed file. **Copy Markdown** copies
a relative image link. Save the GIF in the same directory as your README and
edit the link if you move or rename it.

In the [CLI](cli.md#make-a-readme-demo-from-a-trace), add `--zoom` to a
GIF export. The [animated example](https://mokeleke.github.io/framecrumb/playwright/)
includes inputs for reproducing it. These are camera moves over still images.
Original pointer motion and pauses are not preserved.

## Fit a GIF to a file limit

Choose **Export → Animated GIF → File limit**, then select 1, 2, 5 or 10 MB.
Leave it off to keep the usual export. One MB here means 1,000,000 bytes.
[See a test export under 1 MB](https://mokeleke.github.io/framecrumb/playwright/#capture)
or [download the GIF](https://mokeleke.github.io/framecrumb/playwright/compact.gif).

Framecrumb measures the encoded file. If it fits, you get the original bytes.
Otherwise it tries smaller widths and, during zoom, fewer intermediate frames.
It keeps every step, its playback time and the final close-up. Review text
legibility at the new width. A limit on GIF size does not shrink a separate
HTML guide, PNG sheet or editable project.

The encoder makes up to four attempts. If none fits, the editor shows the
smallest measured size and keeps your settings. Try a higher limit, split the
guide or turn off zoom. The CLI stops before writing any of the requested
outputs. Use `--max-gif-mb 1` or the [Action input](action.md#inputs)
`max_gif_mb: '1'` for the same check in CI.

## Browser API

Import `makeGif`, `makeSvg` or `makeSheet` from `src/reel/index.ts`. All take an ordered array of 1–48 `ReelFrame` objects and a `ReelOptions` object. They resolve to a local `Blob`. The caller handles downloads and owns any input object URLs.

Pass flattened images with all masks and marks already rendered. For a regular
GIF, SVG or sheet, render any desired pins into the input pixels too. For a hotspot zoom animation,
omit the drawn pins and set `frame.pin` to normalized `{ x, y }` coordinates
between 0 and 1 on the masked image. At least one frame needs a pin.
The exporter never opens the original recording.

| Option | Behavior |
| --- | --- |
| `title`, `locale` | Header and fallback captions. The locale is `en` or `zh`. |
| `credit` | Set to `false` to omit the Framecrumb logo and wordmark. |
| `delayMs` | GIF and SVG. The default is 2,200 ms per step, rounded to 10 ms. |
| `zoom` | GIF and SVG. Defaults to `false`. Uses `frame.pin` as the target. Requires 1,000–60,000 ms per step. |
| `maxGifBytes` | GIF only. Optional positive integer limit in bytes. A failed fit rejects with `GifSizeError`. |
| `width` | Preferred output width in pixels. Large exports are scaled down to fit memory limits. |
| `signal`, `onProgress` | Optional abort signal and callback receiving a fraction from 0 to 1. |

The PNG layout groups adjacent screens into rows without cropping. It uses up to
14 million pixels. GIFs use one canvas, with up to 1.55 million pixels per frame
and 24 million pixels across the initial step images. Zoom adds intermediate
frames. The renderer reduces the sampling rate and then the dimensions to
keep the animation within 96 million sampled pixels. These bounds control
rendering work. File size varies with image content. A GIF has a limited
palette, so fine gradients can show bands. The PNG preserves more color detail.

The focused tests are `tests/reel.test.ts`, `tests/reel.spec.ts`, `tests/svg.test.ts`, `tests/svg.spec.ts`, `tests/zoom.test.ts`, `tests/zoom.spec.ts`, `tests/change-zoom.test.ts`, `tests/change-zoom.spec.ts`, `tests/fit.test.ts` and `tests/fit.spec.ts`. The browser tests decode exported files, including individual GIF frames, and check masked pixels, timing, looping, cancellation, local inputs and the maximum step count.
