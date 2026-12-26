# GIF and PNG exports

Use a GIF to walk through a short task in a README. Use a PNG sheet when someone needs to compare several steps at once, such as in a bug report. Include a text description or link to the Markdown version for readers who cannot see the images.

## Preparing a guide

- Keep titles short. The image formats show one title line and up to two note lines per step. Use HTML or Markdown for longer instructions.
- Check every frame for private information. Apply a solid mask on each affected step and check titles and notes separately.
- A time next to a step points into the source recording. It has no effect on playback speed. Still images have no timestamp.
- Remove unnecessary steps before exporting. [GitHub limits images and GIFs attached to issues and comments to 10 MB](https://docs.github.com/en/get-started/writing-on-github/working-with-advanced-formatting/attaching-files). Dense photos or many steps can exceed that limit.

## Zoom in on a click

[Edit a real checklist trace](https://mokeleke.github.io/framecrumb/?lang=en&demo=trace).
Choose **Export → Animated GIF → Zoom in on hotspots**. Each marked step begins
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

## Browser API

Import `makeGif` or `makeSheet` from `src/reel/index.ts`. Both take an ordered array of 1–48 `ReelFrame` objects and a `ReelOptions` object. They resolve to a local `Blob`. The caller handles downloads and owns any input object URLs.

Pass flattened images with all masks and marks already rendered. For a regular
GIF or sheet, render any desired pins into the input pixels too. For a zoom GIF,
omit the drawn pins and set `frame.pin` to normalized `{ x, y }` coordinates
between 0 and 1 on the masked image. At least one frame needs a pin.
The exporter never opens the original recording.

| Option | Behavior |
| --- | --- |
| `title`, `locale` | Header and fallback captions. The locale is `en` or `zh`. |
| `credit` | Set to `false` to omit the Framecrumb logo and wordmark. |
| `delayMs` | GIF only. The default is 2,200 ms per step. The GIF format rounds to 10 ms. |
| `zoom` | GIF only. Defaults to `false`. Uses `frame.pin` as the target. Requires 1,000–60,000 ms per step. |
| `width` | Preferred output width in pixels. Large exports are scaled down to fit memory limits. |
| `signal`, `onProgress` | Optional abort signal and callback receiving a fraction from 0 to 1. |

The PNG layout groups adjacent screens into rows without cropping. It uses up to
14 million pixels. GIFs use one canvas, with up to 1.55 million pixels per frame
and 24 million pixels across the initial step images. Zoom adds intermediate
frames. The renderer reduces the sampling rate and then the dimensions to
keep the animation within 96 million sampled pixels. These bounds control
rendering work. File size varies with image content. A GIF has a limited
palette, so fine gradients can show bands. The PNG preserves more color detail.

The focused tests are `tests/reel.test.ts`, `tests/reel.spec.ts`, `tests/zoom.test.ts` and `tests/zoom.spec.ts`. The browser tests decode exported files, including individual GIF frames, and check masked pixels, timing, looping, cancellation, local inputs and the maximum step count.
