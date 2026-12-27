# One SVG for a README demo and its screenshots

This [Playwright test](../playwright/run.mjs) checks off a task and finds it under **Done**.
Watch the clicks below or [read the four steps](../playwright/#complete-a-task-and-find-it-again).

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="./steps.svg#still">
  <img alt="Open the task list, check off Record the walkthrough, then find the completed task under Done" src="./steps.svg" width="800">
</picture>

## Before and after

The two stills use the same file as the loop. Look for **Record the walkthrough** in the two lists.

| Open · step 2 | Done · step 4 |
| --- | --- |
| ![Record the walkthrough is still open](./steps.svg#step-2) | ![Record the walkthrough is checked off under Done](./steps.svg#step-4) |

## Reproduce the comparison

After [CLI setup](../../docs/cli.md#first-run), run this from the repository root.

```sh
node bin/framecrumb.mjs examples/playwright/checklist.zip --config examples/playwright/steps.json --zoom --width 800 --delay 1600 -o demo.svg -o demo.gif
```

Both exports are 800 × 633 pixels and run for 6.4 seconds.
On Windows with Playwright Chromium, this [trace](../playwright/checklist.zip)
produced a 339,284-byte SVG and a 1,698,546-byte GIF. The SVG stores four
raster images and moves the camera between zoom levels. Its captions and
step numbers stay in place. It contains no JavaScript or external images.

The size advantage depends on movement. Try the command without `--zoom`
and with new filenames. A GIF can be smaller when only a few pixels change
between frames. Font rendering and image encoding also affect file sizes.

## Embed the result

Save `demo.svg` next to the README. In browsers that support the media query,
the `picture` element selects the first still for readers who prefer reduced motion.
Include a text description for readers who skip images.

```html
<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="./demo.svg#still">
  <img alt="Complete a task and find it under Done" src="./demo.svg">
</picture>
```

Use a numbered fragment to reference a single step.

```md
![The task is finished](./demo.svg#step-4)
```

Use a GIF or [numbered PNGs](../playwright/README.assets/) for surfaces that
strip SVG files, animations or URL fragments. Redact private areas on every
affected step before sharing. Anyone with the file can extract all its images.
