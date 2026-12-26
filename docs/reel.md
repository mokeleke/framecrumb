# GIF and PNG exports

Use a GIF to walk through a short task in a README. Use a PNG sheet when someone needs to compare several steps at once, such as in a bug report. Include a text description or link to the Markdown version for readers who cannot see the images.

## Preparing a guide

- Keep titles short. The image formats show one title line and up to two note lines per step. Use HTML or Markdown for longer instructions.
- Check every frame for private information. Apply a solid mask on each affected step and check titles and notes separately.
- A time next to a step points into the source recording. It has no effect on playback speed. Still images have no timestamp.
- Remove unnecessary steps before exporting. [GitHub limits images and GIFs attached to issues and comments to 10 MB](https://docs.github.com/en/get-started/writing-on-github/working-with-advanced-formatting/attaching-files). Dense photos or many steps can exceed that limit.

## Browser API

Import `makeGif` or `makeSheet` from `src/reel/index.ts`. Both take an ordered array of 1–48 `ReelFrame` objects and a `ReelOptions` object. They resolve to a local `Blob`. The caller handles downloads and owns any input object URLs.

Pass flattened frames with masks and pins already rendered. The exporter reads the supplied image pixels directly. It never opens the recording or reads the editor’s annotation list.

| Option | Behavior |
| --- | --- |
| `title`, `locale` | Header and fallback captions. The locale is `en` or `zh`. |
| `credit` | Set to `false` to omit the Framecrumb logo and wordmark. |
| `delayMs` | GIF only. The default is 2,200 ms per step. The GIF format rounds to 10 ms. |
| `width` | Preferred output width in pixels. Large exports are scaled down to fit memory limits. |
| `signal`, `onProgress` | Optional abort signal and callback receiving a fraction from 0 to 1. |

The PNG layout groups adjacent screens into rows without cropping. It uses up to 14 million pixels. GIFs use a single canvas, limit each frame to 1.55 million pixels and the whole sequence to 24 million pixels. Unchanged pixels in later GIF frames retain their previous colors. A GIF has a limited palette, so fine gradients can show bands. The PNG preserves more color detail.

The focused tests are `tests/reel.test.ts` and `tests/reel.spec.ts`. The browser tests decode exported files, including individual GIF frames, and check masked pixels, timing, looping, cancellation, local inputs and the maximum step count.
