# Turn a Playwright trace into a guide

Choose an original `trace.zip` in Framecrumb. The importer reads the recorded
screenshots in your browser and turns actions into steps. You can rename steps,
move pins and cover private details before exporting.

**Review every screenshot before sharing.** A trace can show names, credentials,
tabs or customer records. Use a disposable account with sample data when recording.
The original ZIP can also contain cookies, source code and request bodies. Keep
the ZIP private.

## Try a trace before recording your own

[Open the checklist](https://mokeleke.github.io/framecrumb/?lang=en&demo=trace).
The example uses a reduced trace with four screenshots and three clicks.
Choose **Export → Animated GIF**, enable **Zoom in on hotspots**, then
**Preview GIF**. Check the focus, download the GIF and choose **Copy Markdown**
to use the image in your README. The example's [test, files and exact
command](https://mokeleke.github.io/framecrumb/playwright/) are available
for a local run.

## Capture a trace

With [Playwright Test](https://playwright.dev/docs/trace-viewer), run one test
that follows the path you want to explain.

```sh
npx playwright test tests/onboarding.spec.ts --trace on --workers=1
```

Choose the `trace.zip` inside that test's folder under `test-results/`. If you
normally retain traces only on failure, `--trace on` keeps successful runs too.

### When the test is faster than the recording

A test can pass before the recorder sees a menu, a click or even the final
page. To choose the exact screens, [call `capture` before the action and after
your assertion](../examples/capture/). This saves an editable `.crumb`
with captions and optional masks, and needs no trace. Existing traces and
test videos remain separate and may contain private information.

If you prefer to keep using the trace importer, try a slower **documentation run**.
Set [`slowMo`](https://playwright.dev/docs/api/class-browsertype#browser-type-launch-option-slow-mo)
inside your existing [`use.launchOptions`](https://playwright.dev/docs/api/class-testoptions#test-options-launch-options).
Keep your other launch options.

```ts
// playwright.config.ts
import { defineConfig } from '@playwright/test'

export default defineConfig({
  use: {
    launchOptions: {
      slowMo: process.env.FRAMECRUMB_DOCS === '1' ? 120 : 0,
    },
  },
})
```

```sh
FRAMECRUMB_DOCS=1 npx playwright test tests/onboarding.spec.ts --trace on --workers=1
```

In PowerShell, set `$env:FRAMECRUMB_DOCS = '1'` before the test command and
`Remove-Item Env:FRAMECRUMB_DOCS` afterwards. The 120 ms delay is a starting
point. Keep assertions for the states your readers need to see. If a control
is far down the page, explicitly [scroll it into view](https://playwright.dev/docs/api/class-locator#locator-scroll-into-view-if-needed)
and let the layout settle before clicking.

```ts
const submit = page.getByRole('button', { name: 'Create workspace' })
await submit.scrollIntoViewIfNeeded()
await expect(submit).toBeInViewport()
await submit.click()
await expect(page.getByRole('heading', { name: 'Workspace created' })).toBeVisible()
```

Review the baseline alongside the test before enabling `--check`. Two runs
can miss the same screen and still produce identical files. If the trace
lacks a view, a DOM snapshot alone cannot supply those pixels.

### Record without the test runner

For the [Playwright library](https://playwright.dev/docs/api/class-tracing),
enable screenshots. Snapshots help match input events to the right tab.
This example records a small local page without loading a website.

```js
import { chromium } from 'playwright'

const browser = await chromium.launch()
try {
  const context = await browser.newContext()
  await context.tracing.start({ screenshots: true, snapshots: true, sources: false })
  const page = await context.newPage()
  await page.setContent(`
    <button onclick="document.body.innerHTML='<h1>Workspace ready</h1>'">
      Create workspace
    </button>
  `)
  // The filmstrip samples screen updates. Allow both states to appear.
  await page.waitForTimeout(350)
  await page.getByRole('button', { name: 'Create workspace' }).click()
  await page.getByRole('heading', { name: 'Workspace ready' }).waitFor()
  await page.waitForTimeout(350)
  await context.tracing.stop({ path: 'trace.zip' })
} finally {
  await browser.close()
}
```

For a real app, wait for the destination content to be visible before stopping
the trace. Very fast transitions can finish between two recorded images.

## What to expect

- For a click, Framecrumb prefers an action screenshot or the latest preceding
  frame from the same page. Pins use the recorded pointer coordinates or the
  center of the recorded control bounds. The final screen is included when a
  distinct result is available.
- An initial blank navigation frame can race with the first click. When a
  separate result exists and a late paint arrives during the click, the
  importer checks for visible detail near the target before using that image.
  Review these inferred pins before publishing.
- Titles come from a small English or Chinese vocabulary. For example,
  `Click the button` can be renamed to `Create workspace`. The importer leaves
  out form values, selectors, page URLs, user-defined titles and log messages.
- A check or uncheck that produced no recorded interaction is skipped. When
  root scroll metadata shows that a screenshot predates a scroll, the importer
  labels it **Page before scrolling** and omits the click marker. Nested scrolling
  and traces without this metadata can still have misplaced markers.
- The editor and CLI can flag repeated or missing action images and a missing
  final view. A warning is a prompt for visual review. No warning guarantees
  that every screen was captured.
- The importer reads event metadata and the selected JPEG or PNG images. It
  re-encodes pixels to discard image metadata. It does not run scripts, replay
  actions, fetch URLs, open network archives or reconstruct the recorded DOM.
- Each context is matched separately. If page identity is ambiguous or the
  only preceding frame is over 15 seconds old, Framecrumb avoids placing a
  speculative pin. A filmstrip without usable actions yields up to five
  editable images per context. Failed and trial actions are skipped.
- The editor accepts up to 48 steps. Longer sequences are sampled across the
  recording. Import a shorter recording if a key interaction is missing.

## Troubleshooting

| Symptom | What to try |
| --- | --- |
| No usable screenshots | Enable `screenshots: true` and let the page paint before stopping. A DOM snapshot alone contains no screenshot pixels. |
| A click has no pin | Record with snapshots enabled. If the screen changed too quickly, add an image or position the pin by hand. |
| The last screen is missing | Wait for the page to settle. Framecrumb looks up to six seconds after the final interaction for its result. |
| ZIP rejected | Choose the original Playwright archive. Extract nested CI artifact ZIPs first. Encrypted, spanned and ZIP64 archives are unsupported. |
| Import limit reached | Split the test into shorter recordings. A ZIP can be at most 128 MiB, with up to 32 MiB of trace events and 8 MiB per selected image. Entry count, expanded data, image dimensions and total output are also bounded. |

The importer supports current `screencast/` files and older `resources/` frame
references. The trace format is version-dependent. To run the import checks
locally, use `npm test` and `npm run e2e -- tests/trace.spec.ts`.
