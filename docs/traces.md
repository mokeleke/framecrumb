# Turn a Playwright trace into a guide

Choose an original `trace.zip` in Framecrumb. The importer reads the recorded
screenshots in your browser and turns actions into steps. You can rename steps,
move pins and cover private details before exporting.

**Review every screenshot before sharing.** A trace can show names, credentials,
tabs or customer records. Use a disposable account with sample data when recording.
The original ZIP can also contain cookies, source code and request bodies. Keep
the ZIP private.

## Capture a trace

With [Playwright Test](https://playwright.dev/docs/trace-viewer), run one test
that follows the path you want to explain.

```sh
npx playwright test tests/onboarding.spec.ts --trace on --workers=1
```

Choose the `trace.zip` inside that test's folder under `test-results/`. If you
normally retain traces only on failure, `--trace on` keeps successful runs too.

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
