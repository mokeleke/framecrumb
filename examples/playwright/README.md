# Turn a passing Playwright test into a README

The [test](run.mjs) opens a [local checklist](index.html), completes one task
and verifies that it appears in the Done tab. Framecrumb turns the resulting
trace into the four illustrated steps below. The [copy file](steps.json) keeps
the instructions readable while the pins follow the recorded clicks.

[![Select Open, check off Record the walkthrough and find it under Done](demo.gif)](https://mokeleke.github.io/framecrumb/playwright/)

[Edit these four steps offline after loading](https://mokeleke.github.io/framecrumb/?lang=en&demo=trace) · [See the still image and instructions](https://mokeleke.github.io/framecrumb/playwright/) · [中文示例](https://mokeleke.github.io/framecrumb/playwright/zh.html)

<!-- framecrumb:start -->

## Complete a task and find it again

### 1. Show open tasks

Select Open to hide tasks that are already complete.

![Show open tasks](README.assets/step-01.png)

### 2. Check off the walkthrough

Select the box next to Record the walkthrough. The task leaves the open list.

![Check off the walkthrough](README.assets/step-02.png)

### 3. Open the completed list

Select Done to see the two finished tasks.

![Open the completed list](README.assets/step-03.png)

### 4. Confirm the task moved

Record the walkthrough now has a green check. The counter shows 2 of 4 complete.

![Confirm the task moved](README.assets/step-04.png)

<!-- framecrumb:end -->

## Run from the repository root

Install Node.js 22.19 or newer, then run the following commands.

```sh
npm ci
npx playwright install chromium
node examples/playwright/run.mjs
node examples/playwright/run.mjs --check
```

The first run refreshes this section and the files in `README.assets/`. The
second run records the test again and compares the generated Markdown and
images with the files on disk. It exits with a nonzero code if they differ.
The recording stays in the ignored `.recordings/` folder. The example works
offline after the dependencies and browser have been installed.

## Render the GIF above

The bundled [checklist.zip](checklist.zip) is a reduced recording of this
test. Once the dependencies and Chromium are installed, run this from the root
to render it in a new file. The result pauses at each of three recorded clicks
and shows the full final screen. Place it beside your README and add this line.

```md
![Complete a task and find it under Done](./demo.gif)
```

```sh
node bin/framecrumb.mjs examples/playwright/checklist.zip --config examples/playwright/steps.json --no-timestamps --width 640 --zoom -o demo.gif
```

Use `examples/playwright/.recordings/trace.zip` to render a new test run.
The edited captions live in `steps.json`. For Chinese captions, switch to
`steps.zh.json` and add `--locale zh`. A different operating system, font
or browser can change the encoded bytes.

Only `node examples/playwright/run.mjs --fixture` replaces the bundled ZIP.
It records **this specific checklist**, selects four JPEGs and writes a small
manifest of three clicks. Inspect every image before committing a replacement.
The [fixture script](fixture.mjs) assumes this test and sample data. Keep your
own traces private, even if screenshots look harmless.

## Keep the guide current

- When a label or interaction changes, update the locators and assertions in
  `run.mjs`. The script checks the app state before asking Framecrumb to write.
- Edit `steps.json` to update instructions. The `expect` field checks the kind
  of action recorded at that point. If the sequence changes, review a fresh
  template with the command below and adapt the copy.

```sh
node bin/framecrumb.mjs examples/playwright/.recordings/trace.zip --write-config examples/playwright/.recordings/new-steps.json --force
```

- Rerun the test and inspect the updated Markdown and PNGs before committing.
  Keep credentials, personal information and the trace ZIP out of source control.
  See the [CLI guide](../../docs/cli.md) for masks and other output formats.

## Reproducibility in CI

The example fixes the viewport, pixel ratio, color profile and local font,
and omits test timings. Browser builds and operating systems can still render
text differently. Use the same renderer for checks against committed PNGs.

For a fresh runner, `node examples/playwright/run.mjs --verify` records twice
and checks the second run against a temporary first run under `.recordings/`.
That verifies repeatability on that machine. Use `--check` to detect changes
against the committed guide.
