# This test writes its own walkthrough

[Follow six steps](https://mokeleke.github.io/framecrumb/playwright/export.html) · [Watch the walkthrough](https://mokeleke.github.io/framecrumb/playwright/export.gif) · [Read the test](walkthrough.mjs) · [中文演示](https://mokeleke.github.io/framecrumb/playwright/zh.html#capture)

The test opens Framecrumb, exports a checklist GIF and checks that the download fits within 1 MB. It captures the controls it uses along the way. Those six screenshots become a second GIF and a guide you can click through.

[![The export dialog with a 1 MB limit and zoom enabled. Open the interactive walkthrough.](https://mokeleke.github.io/framecrumb/playwright/export.png)](https://mokeleke.github.io/framecrumb/playwright/export.html)

## Run it locally

From the root of this repository with Node.js 22.19 or newer, run

```sh
npm ci
npx playwright install chromium
npm run build
node examples/capture/run.mjs
```

For Chinese captions and controls, use `node examples/capture/run.mjs zh`. The test uses the local HTML editor with its browser context offline. Each run prints the path to a fresh folder under `.local/`.

| File | What to open it for |
| --- | --- |
| [checklist.gif](https://mokeleke.github.io/framecrumb/playwright/compact.gif) | The four-step download checked by the test, at most 1,000,000 bytes |
| [tour.html](https://mokeleke.github.io/framecrumb/playwright/export.html) | A reader can follow the six clicks offline |
| [tour.crumb](https://mokeleke.github.io/framecrumb/playwright/export.crumb) | Open in [Framecrumb](https://mokeleke.github.io/framecrumb/) to change the wording and marks |
| [tour.gif](https://mokeleke.github.io/framecrumb/playwright/export.gif) | The six-step walkthrough as an animation, at most 3,000,000 bytes |

The links above are examples from the site build. [The runner](run.mjs) checks the two rendered outputs a second time with `--check`. Pixel dimensions and file sizes can change with the browser and fonts.

## Capture in a Playwright test

In a separate project, [install the release archive and Chromium](../../docs/install-cli.md). Keep using your project's own `@playwright/test`. In this checkout you can run [this complete test](../../tests/readme-tour.spec.ts) directly.

```sh
npx playwright test tests/readme-tour.spec.ts --workers=1
```

With your own app open, put each `capture` immediately before the action it explains. Wait for the expected result before recording the next screen. This example assumes the task stays visible after completion, as it does on the **All** tab of the [sample checklist](../playwright/index.html).

```ts
import { test, expect } from '@playwright/test'
import { createGuide } from 'framecrumb/playwright'

test('finish a task', async ({ page }, testInfo) => {
  await page.goto('/tasks') // Configure baseURL for your test app.
  const task = page.getByRole('checkbox', { name: 'Record the walkthrough' })
  const tour = createGuide(page, { title: 'Finish a task' })
  await tour.capture('Check off the task', { target: task, note: 'Keep the All tab open.' })
  await task.click()
  await expect(task).toBeChecked()
  await tour.capture('Review the result')
  const path = testInfo.outputPath('tour.crumb')
  await tour.save(path)
  console.log(path)
})
```

Use the path printed by your test. Run the following in the project that has the CLI installed. Copy files you want to keep out of the test result directory before the next run.

```sh
npm exec --offline -- framecrumb "path/to/tour.crumb" --zoom --max-gif-mb 1 -o demo.gif -o tour.html
npm exec --offline -- framecrumb "path/to/tour.crumb" --zoom --max-gif-mb 1 -o demo.gif -o tour.html --check
```

The GIF may use a smaller width and fewer frames during zoom. Every step and its allotted time stay in the animation. If it cannot fit, the CLI stops before writing either output. See [file limits](../../docs/reel.md#fit-a-gif-to-a-file-limit).

## Cover a field

Use a global mask for an account name that stays on screen. Add a second mask just for a confirmation screen.

```ts
const tour = createGuide(page, {
  title: 'Review a draft',
  mask: [page.getByTestId('account-name')],
})
await tour.capture('Confirm the draft', {
  target: page.getByRole('button', { name: 'Confirm' }),
  mask: [page.getByTestId('draft-id')],
})
```

- `capture` takes the current viewport at one pixel per CSS pixel. It does not scroll, click, start a trace or read test titles. A target adds a hotspot at the center of its bounding box. A result screen can omit it.
- Use a stable, fixed viewport. Each locator must match one visible element on the same page. A target's center must be in view and outside the masks. Each mask must intersect the viewport. Await captures one at a time.
- Playwright masks the screenshot, then the helper fills the rectangles in the saved PNG. **Use sample data and inspect every screen.** Overflowing text, moving content and private details elsewhere can remain visible. Check titles and notes too. Separate traces, videos, logs and other test artifacts have their own contents.
- `save(path)` needs a new `.crumb` path in an existing folder. `toBuffer()` returns the same project bytes in memory. Keep projects private until you have reviewed all the images.
- A project holds 1–48 steps and up to 128 MiB, including base64 images. Each PNG can occupy up to 32 MiB. Titles accept up to 140 characters and notes up to 2,000. Each step allows up to 128 masks.

Already have a trace? [Import it directly](../../docs/traces.md) to try the workflow without changing the test.
