# Make guides from the command line

Use a Playwright recording to keep a README current, turn ordered screenshots
into a walkthrough, or render several formats from one editable project. The
CLI runs the editor's import and export code in a fresh, offline Chromium
context. It never needs a running Framecrumb server.

For a working example, run `node examples/playwright/run.mjs --verify` after
setup. The [checklist example](../examples/playwright/) records a real test,
builds a four-step guide and compares it with a second recording.

## First run

For a standalone command, [install the release archive](install-cli.md).
Replace `node bin/framecrumb.mjs` below with `npm exec --offline -- framecrumb`
when using that package.

Use Node.js 22.19 or newer. In this repository, install dependencies including
the development tools and the matching Playwright browser.

```sh
npm ci
npx playwright install chromium
node bin/framecrumb.mjs --help
```

Installation needs network access unless both caches are populated. On a new
Linux CI runner, use `npx playwright install --with-deps chromium` to install the
browser's system dependencies too.

Try one of these commands with local files. The [recording example](traces.md)
creates a `trace.zip` from a disposable page.

```sh
node bin/framecrumb.mjs trace.zip --title "Create a workspace" -o guide.html -o guide.gif
node bin/framecrumb.mjs 01.png 02.jpg 03.webp --title "Quick start" -o docs/start.md
node bin/framecrumb.mjs recording.webm --detail more -o review.crumb
node bin/framecrumb.mjs review.crumb -o guide.zip -o steps.png
```

Inputs can be one trace ZIP, one browser-decodable video such as MP4 or WebM,
one `.crumb` project, or up to 48 PNG, JPEG and WebP screenshots in command-line
order. Paths are relative to the working directory. You can run the CLI from
another folder by giving Node the path to `bin/framecrumb.mjs`.

| Output name | What is written |
| --- | --- |
| `guide.html` | Interactive walkthrough in one offline HTML file |
| `guide.docx` | [Word handout](https://mokeleke.github.io/framecrumb/word/) with editable text and numbered, embedded PNGs |
| `guide.md` | Markdown and sibling `guide.assets/step-01.png`, `step-02.png`, … |
| `guide.zip` | Markdown package containing `README.md` and numbered PNGs in `images/` |
| `guide.gif` | Looping animation with step titles |
| `guide.svg` | [Animated README demo and reusable stills](../examples/motion/) in one self-contained image |
| `guide.png` | A sheet with all the steps |
| `guide.crumb` | Editable project with screenshots and annotations |

Repeat `-o` to render several formats from the same set of steps. Existing
outputs are protected by default. Use `--force` to replace them. Inputs and the
active configuration file remain protected, even with `--force`.

## Use one SVG for the demo and its screenshots

```sh
node bin/framecrumb.mjs examples/playwright/checklist.zip --config examples/playwright/steps.json --zoom --width 800 --delay 1600 -o tasks.svg
```

Embed `tasks.svg` for the loop and `tasks.svg#step-4` for a still of step 4.
The [working README](../examples/motion/) shows how to use `<picture>`
with `tasks.svg#still` for reduced motion. Each step is a raster image.
The browser moves the camera without downloading a frame for every zoom position.

A zoom SVG can be smaller than a GIF. With no zoom, try both.
Use `-o tasks.svg -o tasks.gif --max-gif-mb 1` to limit only the GIF.
An SVG is useful for a repository README. For a destination that blocks
SVG files or drops URL fragments, share a GIF or PNGs instead.

## Make a README demo from a trace

Try the [four-step example](https://mokeleke.github.io/framecrumb/playwright/) from your checkout.

```sh
node bin/framecrumb.mjs examples/playwright/checklist.zip --config examples/playwright/steps.json --no-timestamps --zoom --width 800 -o demo.gif
```

Place the file beside the README and add this line.

```md
![Complete a task and find it under Done](./demo.gif)
```

Each marked step starts wide, moves toward the hotspot and returns. Steps
without a hotspot stay wide. The animation uses still images and the time set
with `--delay`. Review each caption and click location, especially after a UI change.

For a new [trace with screenshots](traces.md), replace the input path and
omit `--config` the first time. Use `--write-config my-steps.json` to get a
template to edit. You can also add hotspots in the editor and save a `.crumb`
project. Keep original traces and private images out of the repository.

To keep the file within 1,000,000 bytes, add `--max-gif-mb 1`. It can
reduce the requested width and zoom smoothness. All steps keep their timing.
See [how the limit works](reel.md#fit-a-gif-to-a-file-limit).

If the trace misses a quick transition, [capture selected screens in your
test](../examples/capture/) and render its editable project directly.

```sh
node bin/framecrumb.mjs tour.crumb --zoom --max-gif-mb 1 -o tour.gif -o tour.html
node bin/framecrumb.mjs tour.crumb --zoom --max-gif-mb 1 -o tour.gif -o tour.html --check
```

## Animate a visible change

The [two examples](https://mokeleke.github.io/framecrumb/zoom/) work without click coordinates.

```sh
node bin/framecrumb.mjs examples/flash/inbox.webm --find-flash --zoom-changes --max-gif-mb 1 -o status.gif
node bin/framecrumb.mjs examples/compare/before.png examples/compare/after.png --zoom-changes -o checklist.gif
```

The first command keeps three frames around the highest-ranked flash.
The second takes the screenshots in order. Read the count of zoomed changes
in the terminal. If none qualifies, the GIF keeps the full view.
[Check the framing and mask rules](reel.md#zoom-in-on-a-change) before sharing.

## Compare two versions

Add `--before` for the old input and `--report` for a script-free HTML
comparison or a PNG summary. These examples use the [included screenshots](../examples/compare/).

```sh
node bin/framecrumb.mjs examples/compare/after.png --before examples/compare/before.png --report review.html --report review.png
```

Repeat `--before` for each old screenshot. Recordings, traces and `.crumb`
projects work too. Both sets stay local. Check the old and new pixels and
the current titles before sharing. [Comparison rules and limits](review.md)

## Update a section of a README

1. Put these comments on separate lines in your existing README. Use a single
   pair and leave the comments unindented. If a Markdown heading of level 2–5
   immediately precedes the opening marker, Framecrumb uses that heading and
   nests the numbered steps one level below it. Otherwise the generated guide
   gets its own level 2 heading.

```md
<!-- framecrumb:start -->
<!-- framecrumb:end -->
```

2. Generate an editable JSON template from a recording. Keep this file in
   version control if it contains only publishable instructions.

```sh
node bin/framecrumb.mjs trace.zip --title "Quick start" --write-config steps.json
```

3. Edit the titles and notes in `steps.json`. Keep the `expect` fields to
   detect a changed action. Framecrumb keeps following the control's recorded
   position each time you import the trace.

```sh
node bin/framecrumb.mjs trace.zip --config steps.json --no-timestamps --embed README.md --force
```

Only the marked section is replaced. Framecrumb also writes numbered images to
`README.assets/`. Review and commit the Markdown and the images together. A
shorter guide can leave unused images from the previous run. Framecrumb warns
about extra numbered PNGs in both write and check modes and leaves them untouched.
Review these files before publishing the directory. A passing check only covers
the requested outputs.

**Use `--embed` for a hand-written README.** The command
`-o README.md --force` replaces the entire document.

4. Check for stale output in CI after generating your trace. A difference, a
   missing output or a changed action returns a nonzero exit code. Check
   mode leaves the baseline untouched.

```sh
node bin/framecrumb.mjs trace.zip --config steps.json --no-timestamps --embed README.md --check
```

To save a report on that run, append `--report changes.html` or
`--report changes.png`. Reports are opt-in and require **one** Markdown
target and a new path outside its assets directory. A successful render still
writes the requested report when the check finds drift. [Exit codes and file handling](review.md#keep-a-report-when-ci-fails)

For stable checks, pin the browser version, fonts, viewport, locale and sample
data. Freeze fluctuating clocks, animations and IDs in the test page.
`--no-timestamps` hides recording times in exports. Pixel changes are still
compared byte for byte. For dynamic apps, consider producing a review artifact
instead of gating merges on an exact image comparison.

## Reuse your editor changes

Open a trace, a recording or screenshots in Framecrumb. Edit the guide, then
choose **Export → CLI config → Download**. Save the JSON alongside your test
and give it to the CLI with `--config`. You can use the same file in the
[GitHub Action](action.md).

```sh
node bin/framecrumb.mjs trace.zip --config guide.json --no-timestamps -o guide.md
```

The JSON contains your text and annotations. It omits images, file names,
test code and selectors. Read it before committing it. Review the rendered
images whenever the UI changes, especially if a sensitive field could move.

| Editor source | What the next run needs |
| --- | --- |
| One freshly imported trace | Another trace of that workflow. The config stores the original number of steps, label language and 1-based `from` positions. Steps may be removed, reordered or repeated. |
| A single video with strictly increasing times | The original video. Each `at` value selects a frame in seconds. |
| Mixed inputs, reordered video, or ordinary screenshots | Supply one screenshot per step in the order shown. |

An unchanged automatic trace pin follows the next recorded click. Drag it
to save a fixed position, or delete it to remove that pin from the output.
The CLI checks the count and generic action labels, such as “Click the
button”. Two different buttons can have the same label. These checks cannot
replace inspecting the result. Save the JSON before closing a trace. A
`.crumb` project deliberately omits trace provenance.

## Edit copy, pins and masks

The following example maps two ordered screenshots to two steps.

```json
{
  "version": 1,
  "title": "Invite a teammate",
  "marks": [{ "kind": "mask", "x": 0.72, "y": 0.02, "w": 0.26, "h": 0.08 }],
  "steps": [
    {
      "title": "Open Members",
      "note": "Choose Members in the sidebar.",
      "pin": { "x": 0.12, "y": 0.4 },
      "marks": [{ "kind": "box", "x": 0.02, "y": 0.34, "w": 0.18, "h": 0.12 }]
    },
    {
      "title": "Send the invitation",
      "note": "Check the address before sending.",
      "pin": null,
      "marks": [{ "kind": "arrow", "x": 0.5, "y": 0.6, "end": { "x": 0.75, "y": 0.82 } }]
    }
  ]
}
```

Save it as `invite.json` and run the command below.

```sh
node bin/framecrumb.mjs members.png invite.png --config invite.json -o invite.html -o invite.crumb
```

- Coordinates run from 0 to 1. The top left is `(0, 0)`. Rectangles use a top-left
  position and a width and height. Arrow coordinates indicate the start and end.
- Top-level `marks` apply to every step. A step's `marks` replace that step's
  editable marks. Omitting them preserves existing project annotations.
  Masks are permanently baked into every exported image, including projects.
  Inspect the result and keep the original input private.
- An omitted `pin` follows the recorded click or existing project pin. A value
  of `null` removes it. Titles are limited to 140 characters, notes to 2,000,
  and marks to 128 per step including shared marks.
- If present, `steps` must match the number of imported steps. An optional
  `expect` string must match that step's original title in the chosen locale.
  This catches some changes to a test flow. Two similar clicks can have
  identical generated titles, so also check the images.

## Capture a moment

Use [a short interval](bug-reports.md) for a brief reset or flicker. A plain
`-o steps.png` creates a tall step sheet. A `--strip` image puts up to six
frames side by side with sample times and a close-up when the changes fit.

```sh
node bin/framecrumb.mjs examples/moment/reset.webm --moment 1.25 --strip issue.png --write-config times.json
node bin/framecrumb.mjs examples/moment/reset.webm --config times.json --strip issue.png --check
```

## Pick exact video frames

Use `--write-config cuts.json` on a video to save detected timestamps. Edit the
`at` value in seconds for every step to make the cuts repeatable. Values must be
non-negative, increasing and within the clip. A complete config can be as small as
the following example.

```json
{
  "steps": [
    { "at": 0.3, "title": "Open the menu" },
    { "at": 1.65, "title": "Choose Settings" }
  ]
}
```

```sh
node bin/framecrumb.mjs capture.webm --config cuts.json -o quick.gif --delay 1600 --width 800
```

## Pair a checklist with screenshots

If you have a list of steps without timestamps, put one instruction on each
nonblank line. For example, try this [four-line checklist](../examples/outline/tasks.md)
with the trace included in the repository.

```sh
node bin/framecrumb.mjs examples/playwright/checklist.zip --instructions examples/outline/tasks.md --no-timestamps -o steps.md -o steps.docx
node bin/framecrumb.mjs examples/playwright/checklist.zip --instructions examples/outline/tasks.md --no-timestamps -o steps.md -o steps.docx --check
```

The Word file contains editable text and inline PNGs. Use `--no-timestamps`
for a handout without recording times, or `--no-credit` to remove the project
link in the footer. A reader can edit the text in Word. Keep a `.crumb` copy
for changes to Framecrumb annotations. Word and LibreOffice Writer may
paginate a guide differently, especially with long notes or different fonts.
Run `--check` before manual edits. Saving a file in Word can change the bytes
even if it looks identical.

Use a UTF-8 `.txt` or `.md` file up to 1 MiB. Framecrumb trims whitespace,
removes common list markers and task boxes, and treats the rest as plain
text. Both checked and unchecked tasks count. Leave headings and comments out.

The line count must match the final step count after cuts and reordering.
Each instruction can contain up to 2,000 characters. If a step already has a
different note, the command stops before writing. Use the [editor preview](https://mokeleke.github.io/framecrumb/?lang=en&demo=outline)
to skip steps, change individual notes or keep leading numbers. You can use
`--instructions` or `--captions` in one run. With `--before`, the list applies
only to the new guide.

## Turn subtitles into instructions

Try the complete workflow on [the sample recording](../examples/recording/).
This command uses the English subtitles, writes the selected times and notes
to JSON and creates a standalone guide.

```sh
node bin/framecrumb.mjs examples/recording/sample.webm --captions examples/recording/sample.srt --title "Review a checklist" --write-config review.json -o review.html
```

Use a UTF-8 SRT or WebVTT file up to 4 MiB from the same video. Review the
reported number of unmatched cues and clipped notes. When no cue matches,
the command stops. If a step in `--config` already has a `note`, even an
empty one, that field wins. Omit the field to keep following the subtitles.
Read through your instructions before sharing. Masks only cover pixels.
[See the timing rules](captions.md).

## Options and limits

| Option | Behavior |
| --- | --- |
| `--locale en` or `--locale zh` | Language of generated labels. The default is English. |
| `--title TEXT` | Overrides the project or JSON title. |
| `--detail few`, `balanced` or `more` | Scene sensitivity for automatic video selection. Defaults to balanced. |
| `--moment SECONDS` | Pick up to six frames in one video around this time. Omit `--detail`, `--before` and explicit config timestamps. |
| `--span SECONDS` | Total time window with `--moment`, from 0.25 to 6 seconds. Defaults to 2. |
| `--strip FILE.png` | Save a compact PNG for one to six frames, at a fixed width of 1664 pixels. |
| `--instructions FILE` | [Match a text list](#pair-a-checklist-with-screenshots) to steps in order, one line each. |
| `--captions FILE` | Fill video step instructions from a local `.srt` or `.vtt` track. |
| `--max-steps N` | Limits detected steps to 1–48. Defaults to 48. |
| `--delay MS` | GIF or SVG time per step, 100–60,000 ms. Defaults to 2,200 ms. Use at least 1,000 ms with `--zoom` or `--zoom-changes`. |
| `--zoom` | Animate moves to hotspots. Requires at least one hotspot and a `.gif` or `.svg` target. Incompatible with `--no-pins`. |
| `--zoom-changes` | Follow visible changes across steps. Requires a `.gif` or `.svg` target. Works with `--no-pins` and cannot be combined with `--zoom`. |
| `--max-gif-mb N` | Require a GIF of at most N × 1,000,000 bytes. Accepts integers from 1 to 100. Needs a `.gif` target. Omit for no file limit. |
| `--width PX` | Target GIF, SVG or sheet width. The renderer applies [canvas limits](reel.md). |
| `--no-credit` | Removes the optional project credit. |
| `--before FILE` | Baseline for a direct comparison. Repeat for ordered screenshots. |
| `--report FILE` | A separate HTML or PNG comparison. Pair with `--before` or a Markdown `--check`. |
| `--no-pins` | Hides all pins, including JSON overrides. Other annotations remain. |
| `--no-timestamps` | Removes timings from rendered files while preserving video cuts in the JSON template. |

Rendering has a five-minute limit per invocation and a 256 MiB limit per export.
The editor's [trace limits](traces.md) and 128 MiB project limit also apply.
Split large inputs into shorter guides if needed. Rendered files are staged
before publication. Each replacement is a separate filesystem operation, so
check all outputs if a disk error interrupts a batch.
