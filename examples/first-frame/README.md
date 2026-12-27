# Did the recording capture the starting state?

[Compare the two recordings](https://mokeleke.github.io/framecrumb/playwright-video/) · [中文对照](https://mokeleke.github.io/framecrumb/playwright-video/zh.html) · [Chat fixture](../flash/index.html)

In both runs, the test observed **Draft → New → Sent → Failed → Sent** on the page. Both videos show the yellow **New** badge for six frames. Only one shows the channel before the badge appeared.

| WebKit run | First chat frame | New appears in the file | First frame without New after that | Failed is visible | Total |
| --- | ---: | ---: | ---: | ---: | ---: |
| [A · early.webm](early.webm) | 2.760 s | 2.760 s | 3.000 s | 4.560 to 4.800 s | 170 frames |
| [B · ready.webm](ready.webm) | 3.080 s | 4.200 s | 4.440 s | 6.000 to 6.240 s | 206 frames |

Times are relative to each file. Intervals exclude the end time. In A, the frame at 2.720 s is white, and the first visible chat frame already has the badge. In B, 28 frames show the channel before the badge appears. A viewer can verify the badge disappearing in either file. A cannot establish when it first appeared on the page.

## Check all 376 frames

With Node.js and this repository’s dependencies installed, run from the project root.

```sh
npx playwright install --only-shell chromium
node examples/first-frame/check.mjs
```

The [check](check.mjs) verifies both WebM files by SHA-256, decodes every frame with Playwright’s FFmpeg and counts pixels in three fixed rectangles. It checks for a dark sidebar, a yellow badge and a red error label. These color tests apply only to this fixture. The script makes no network requests and removes its temporary PNGs.

## What we recorded

These two files came from separate runs on Windows using Playwright 1.65.2, WebKit, a 1280 × 720 viewport and `recordVideo: { dir }` with its default recording size. The page and fonts were local and the browser context was offline. The files contain 800 × 450 VP9 video at 25 fps. We stripped container metadata by stream copy. We checked every compressed frame and timestamp against the original recordings.

In A, the script waited for the fonts and paused for 880 ms before clicking **Send**. In B, it also hovered over **Send** and paused for 1050 ms before clicking. We sampled the visible elements with `requestAnimationFrame` during each run. A browser callback and an encoded video frame use different clocks. These examples show why checking the saved file matters. They don’t establish the cause of the delay or a safe wait time for other pages.

For a test that needs a record of the initial state, check the visible UI and save a screenshot before clicking. Here is the relevant part of a Playwright Test using the [local example](../flash/index.html).

```js
const send = page.getByRole('button', { name: 'Send' })
await expect(send).toBeVisible()
await expect(page.getByRole('listitem').filter({ hasText: 'design' })).toBeVisible()
await expect(page.locator('#badge')).toBeHidden()
await page.screenshot({ path: testInfo.outputPath('before.png') })
await send.click()
```

Keep screenshots and videos local until you have checked them for private data. For a recording that includes all three states, [scan for short changes](../../docs/bug-reports.md) or pass `--find-flash` to the [CLI](../../docs/install-cli.md). A candidate time is a sample within a change. It can differ from the first visible frame in the table.
