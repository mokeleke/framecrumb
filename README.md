
# Framecrumb

**Turn a screen recording into a guide people can click through.** Drop in a video, screenshots or a Playwright trace. Pick the steps, cover private details and export one HTML file that works offline.

[**Open Framecrumb**](https://mokeleke.github.io/framecrumb/?lang=en) · [Try a 10-second recording](https://mokeleke.github.io/framecrumb/?lang=en&demo=recording) · [Download the offline app](https://github.com/mokeleke/framecrumb/releases/latest/download/Framecrumb.html) · [简体中文](README.zh-CN.md)

[![Framecrumb extracts five steps from a checklist recording, adds click targets, masks a project name and previews the guide](docs/assets/walkthrough.gif)](https://mokeleke.github.io/framecrumb/?lang=en&demo=recording)

**[Recording → five-step guide](https://mokeleke.github.io/framecrumb/learn/)** · **[One SVG → loop and stills](https://mokeleke.github.io/framecrumb/readme-svg/)** · **[Two screenshots → auto-zoom GIF](https://mokeleke.github.io/framecrumb/zoom/)**

*The GIF shows the real editor with a highlighted pointer and shorter pauses. [Recording, subtitles and text instructions](examples/recording/).*

**[See the test that wrote its own tutorial](https://mokeleke.github.io/framecrumb/playwright/#capture).** Our [Playwright test](examples/capture/walkthrough.mjs) checks that a GIF fits in 1 MB. The same run makes a [six-step guide](https://mokeleke.github.io/framecrumb/playwright/export.html) to the export controls.

## Try it without your own footage

1. Open the [recording example](https://mokeleke.github.io/framecrumb/?lang=en&demo=recording) and choose **Extract steps**. The browser scans a real WebM. The instructions come from the included SRT.
2. Choose **Hotspot** and click where the reader should go next. Use **Redact** to cover the project name. You can apply the same mask to every step.
3. Click **Preview**, then **Download HTML**. Open that file with the network off. The recipient only needs a browser.

Already have the video from a bug report or onboarding call? Choose a local file. You can also paste screenshots, record a screen without audio in supported browsers, or open a [Playwright trace](docs/traces.md) with screenshots.

Have the steps written down? [Match a checklist to four screens](https://mokeleke.github.io/framecrumb/?lang=en&demo=outline). Choose **Paste a list** in the editor, put one instruction on each line and check the preview. Steps with instructions stay untouched unless you select them.

Prefer the keyboard? Outside a text field, press **R** then **Enter** to place a mask. Move it with the arrow keys and resize it with **Ctrl + arrows**. Press **?** for all shortcuts.

## Choose what to share

| If you need… | Use | Example |
| --- | --- | --- |
| A tutorial someone can follow at their own pace | Standalone HTML with hotspots, arrow keys, swipe, zoom and print to PDF | [Click through the editor tutorial](https://mokeleke.github.io/framecrumb/examples/first-guide.html) |
| A handout colleagues can edit | Word document with editable headings, instructions and embedded screenshots | [Preview four steps](https://mokeleke.github.io/framecrumb/word/) · [Download the .docx](https://mokeleke.github.io/framecrumb/word/checklist.docx) |
| A version-controlled how-to | Markdown with numbered PNGs | [Read a generated README](examples/playwright/README.md) · [Download a ZIP](https://mokeleke.github.io/framecrumb/examples/postcard.zip) |
| A README demo and its screenshots in one file | Animated SVG. Reuse `demo.svg#step-2` for a still of the second step | [Try SVG export](https://mokeleke.github.io/framecrumb/?lang=en&demo=svg) · [See it on GitHub](examples/motion/) |
| A short demo for a README | GIF with zoom to a click or visible change, a file size limit and a Markdown link | [Edit a sample trace](https://mokeleke.github.io/framecrumb/?lang=en&demo=trace) · [View the GIF](examples/playwright/demo.gif) |
| A bug report for a developer or coding agent | Up to six frames with timestamps, a zoomed detail when possible and an editable Markdown report | [Find two flashes](https://mokeleke.github.io/framecrumb/find-flash/) · [Inspect a known time](https://mokeleke.github.io/framecrumb/bug-report/) |
| A handout with the full sequence | One long PNG with steps in order | [View the step sheet](https://mokeleke.github.io/framecrumb/examples/steps.png) |
| A UI change to review in a pull request | A before-and-after PNG or a script-free HTML report | [Zoom to a change](https://mokeleke.github.io/framecrumb/pull-request/) · [Report from PR #1](https://mokeleke.github.io/framecrumb/pull-request/at-720px.html) · [Attach yours](docs/pr-artifacts.md) |

Save an editable **`.crumb`** before closing the tab. It contains the selected images, text and marks. Covered pixels are permanently replaced in that file. Keep the original recording separately if you might need other frames.

## Catch a bug that disappears before you can screenshot it

[Play this 5.7-second chat recording](https://mokeleke.github.io/framecrumb/find-flash/) once. Did you catch the message changing from **Sent** to **Failed** and back?

1. [Open the recording](https://mokeleke.github.io/framecrumb/?lang=en&demo=flash) and select **Scan for flashes**. You don’t need a timestamp.
2. Choose the match near **3.1 s**. Check the same area in all three frames and redact private details.
3. Select **Copy image** and paste the PNG into an issue or a coding chat. If pasting is unavailable, download the PNG.

<a href="https://mokeleke.github.io/framecrumb/?lang=en&amp;demo=flash"><img src="docs/assets/paste.gif" width="720" alt="Scan the recording, enlarge the Sent, Failed and Sent frames, then paste the image into a local draft."></a>

[The Playwright test](examples/flash/#check-a-real-image-paste) captures these six steps and checks the pasted pixels against the download. The last screen is an unsent local draft.

**Want to show the change in motion?** Choose **Preview GIF** on the report. [Watch the status change](https://mokeleke.github.io/framecrumb/zoom/) in a loop. Framecrumb enlarges the same spot across the three pictures. No cursor recording needed.

**Know when it happened?** [Try the switch reset](https://mokeleke.github.io/framecrumb/?lang=en&demo=moment) and choose **Find changes**. [See the still image](docs/assets/moment.png) · [What if the recording missed the starting state?](https://mokeleke.github.io/framecrumb/playwright-video/)

```sh
framecrumb inbox.webm --find-flash --strip evidence.png --write-config times.json
framecrumb inbox.webm --find-flash --zoom-changes --max-gif-mb 1 -o status.gif
framecrumb bug.webm --moment 1.25 --strip frames.png
```

[Install the CLI](docs/install-cli.md) · [Download the chat recording](examples/flash/inbox.webm) · [Reproduce the switch reset](examples/moment/) · [How to read the timestamps](docs/bug-reports.md#what-the-image-establishes)

## Capture the exact step in a Playwright test

If a fast trace misses a screen, import `createGuide` from `framecrumb/playwright`. In your test, capture the control before the click and the result after the assertion.

```ts
const tour = createGuide(page, { title: 'Complete a task' })
await tour.capture('Check off the task', { target: task })
await task.click()
await expect(task).toBeChecked()
await tour.capture('Review the list')
await tour.save(testInfo.outputPath('tour.crumb'))
```

[Install from GitHub](docs/install-cli.md#install-from-a-github-release) · [Read the full test](tests/readme-tour.spec.ts) · [Install the helper, mask fields and render a GIF](examples/capture/) · [Already have a trace?](docs/traces.md)

## When the UI changes

**[Compare two screenshots](https://mokeleke.github.io/framecrumb/?lang=en&demo=compare)** without creating a project. Drop the old and new captures side by side. Save the highlighted changes as a PNG for your pull request, or send a single HTML file that works with JavaScript disabled. [Try the checklist pair](examples/compare/)

Open your project and choose **Refresh screenshots**. Give it a new recording, trace or set of images. Compare each proposed replacement side by side. Skip an uncertain match or choose a different frame. [How matching works](docs/refresh.md)

[![The updated checklist adds a button and a due date. Framecrumb highlights both changes and keeps the step instructions.](docs/assets/refresh.png)](docs/refresh.md)

*The new checklist has an Add task button and a due date. Choose **Preview report** to show a teammate the proposed edits before applying them. Replacing the second screenshot keeps its instructions and hotspot. If a control moves, adjust its hotspot and check all masks again.*

For a repeatable test, **Export → CLI config** saves the instructions and annotation positions as JSON without the images. Use it with a new trace in CI. A course author can edit the words in the browser and a developer can regenerate the screenshots from the test.

```sh
git clone https://github.com/mokeleke/framecrumb.git
cd framecrumb
npm ci
npx playwright install chromium
node examples/playwright/run.mjs --verify
```

This records a local checklist twice and compares the resulting documentation. To turn the [included trace](examples/playwright/) into an 8.8-second README demo, run this from the same checkout.

```sh
node bin/framecrumb.mjs examples/playwright/checklist.zip --config examples/playwright/steps.json --zoom --width 800 --no-timestamps -o demo.gif -o demo.svg
```

A zoom SVG stores one image per step. The browser moves the camera. [Compare the actual files](https://mokeleke.github.io/framecrumb/readme-svg/) and [copy the README markup](examples/motion/#embed-the-result) for readers who prefer reduced motion. A GIF can be smaller when there is no zoom.

To use your own files, try one of these commands.

```sh
node bin/framecrumb.mjs trace.zip --no-timestamps --write-config guide.json -o tour.html -o guide.md
node bin/framecrumb.mjs trace.zip --config guide.json --no-timestamps --check -o guide.md --report changes.html
node bin/framecrumb.mjs recording.webm --detail more -o steps.png
```

The first command writes a baseline and a JSON template. The second checks the Markdown and images and writes a [separate report](docs/review.md), even when it finds drift. Choose a fresh report path each time.

[Install the CLI](docs/install-cli.md) · [CLI recipes](docs/cli.md) · [GitHub Action](docs/action.md) · [Agent skill](docs/agents.md) · [Runnable example](examples/playwright/)

## What stays on your machine

The web app is a single HTML file with its fonts and code included. No account, extension, model download, analytics or API key. The editor processes your inputs in the browser. For an offline session, download [Framecrumb.html](https://github.com/mokeleke/framecrumb/releases/latest/download/Framecrumb.html) and open it locally.

**Review every export.** A mask covers a fixed area. A field can move between steps or after a redesign. Check the screenshots and text, including subtitles. Never attach a raw trace or private recording to a public issue. [Privacy and file handling](docs/privacy.md)

## Practical limits

- [Video detection](docs/detection.md) looks for steady screens. Fast menus may be missed. **Choose frame** lets you insert one manually. Video hints are estimates. A trace can supply recorded click coordinates.
- Video support depends on browser codecs. Try a seekable WebM or H.264 MP4. A guide holds up to 48 steps. The first video scan selects up to 24.
- [SRT and VTT files](docs/captions.md) can fill instructions by timestamp. Framecrumb does not transcribe audio.
- [GIF and PNG](docs/reel.md) use short captions. HTML and Markdown preserve long instructions.

## Build and contribute

Use Node.js 22.19 or newer. After `npm ci`, run `npm run dev` to serve the editor at [localhost:4265](http://127.0.0.1:4265). `npm run build` writes `dist/index.html`. Install Chromium as above and run `npm run check` for type checks, unit tests and browser tests.

[Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md) · [Report a bug](https://github.com/mokeleke/framecrumb/issues/new/choose) · [MIT license](LICENSE)
