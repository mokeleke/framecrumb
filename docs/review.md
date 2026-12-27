# Show what changed between two captures

[Compare files in the browser](https://mokeleke.github.io/framecrumb/?lang=en&demo=compare) · [Open an HTML report](https://mokeleke.github.io/framecrumb/examples/review.html) · [View the PNG](https://mokeleke.github.io/framecrumb/examples/review.png) · [Get the two sample images](../examples/compare/)

A reviewer needs to see that the new button fits and the existing task still makes sense. Send a short PNG with your pull request. Keep the self-contained HTML for anyone who wants to inspect every flagged step, turn the outlines off, or print the report. Both formats work offline. The HTML uses native browser controls and no JavaScript.

## Compare without an account

1. Open **Compare screens** from the home page or the [offline app](https://github.com/mokeleke/framecrumb/releases/latest/download/Framecrumb.html). **Try an example** shows what switching on a postcard stamp changes.
2. Pick **Before** and **After**. Each side takes one recording, Playwright trace ZIP with screenshots, saved `.crumb` project, or an ordered set of screenshots. You can drag files onto a side or paste an image into the highlighted side. Check the thumbnail and step count. Swap sides if needed.
3. Optionally name the report, then choose **Preview report**. Inspect both versions. Download HTML for the full review or save PNG for an inline summary.
4. To annotate or mask an input, open it in the editor, save it as a project, then compare the projects. Closing the comparison discards its inputs.

**Already editing a guide?** Choose [Refresh screenshots](refresh.md), pick replacements and explicitly select any extra steps. Choose **Preview report** to review only that proposed edit. Close the preview to change your selection, apply it or cancel. A download leaves the project untouched.

## Show one change in motion

For a single pair with a visible difference, choose **Preview GIF** on the
report. The animation alternates between the two reviewed images, zooming to
the same area when the changes are close together. The report title and
before/after labels appear in the animation. The HTML and PNG downloads
remain available. [Try both checklist screenshots](https://mokeleke.github.io/framecrumb/zoom/).

## Zoom in on both versions

[Try it on a checklist](https://mokeleke.github.io/framecrumb/pull-request/). Select **Zoom to changes** in an HTML report, or choose a numbered detail when the edits are far apart. Use arrow keys within the group to switch views. The two sides always show the same relative area. **Highlight changes** works independently. When there are more than eight outlines, the comparison opens with them hidden so you can see the underlying text. Printing uses the full view.

The report groups nearby regions, prioritizes larger visual differences and offers up to six close-ups per pair. Large changes can already fill the available space. A step without a suitable local change has no zoom controls. Older browsers without CSS `:has()` support show the full screenshots. The PNG summary stays static.

[Using a report in a GitHub pull request](pr-artifacts.md)

## Compare local files

After [CLI setup](cli.md#first-run), try the [checklist pair](../examples/compare/) from the checkout root.

```sh
node bin/framecrumb.mjs examples/compare/after.png --before examples/compare/before.png --title "Launch checklist" --report changes.html --report changes.png
```

The positional files are the **new** version. Repeat `--before` for each old screenshot. Repeat `--report` for more than one format. Keep both sets of screenshots in step order.

```sh
node bin/framecrumb.mjs new/home.png new/orders.png --before old/home.png --before old/orders.png --report orders.html
node bin/framecrumb.mjs current.crumb --before published.crumb --report instructions.html
node bin/framecrumb.mjs new-trace.zip --before baseline-trace.zip --report test.png
node bin/framecrumb.mjs updated.webm --before original.webm --report review.html --locale zh
```

A successful comparison can show differences and still exit 0. `--config` and `--captions` apply to the new version. To use different manual cuts or annotations on both sides, prepare two `.crumb` files first. `--title` sets a common title for a direct CLI comparison. `--no-pins` and `--no-credit` apply to both sides. Use fresh output paths, or `--force` for files you intend to replace.

## Keep a report when CI fails

When a guide is already in Git, check exactly one Markdown target with `-o` or `--embed`. Add one or two fresh report paths **outside** the guide's assets directory.

```sh
node bin/framecrumb.mjs trace.zip --config guide.json --no-timestamps --embed README.md --check --report review.html --report review.png
```

The guide and its numbered PNGs are the baseline. The normal byte comparison still determines the exit code. If rendering succeeds, a clean check writes a short summary and exits 0. A missing or outdated output writes the requested reports and exits 1. An invalid input, unreadable baseline image or existing report can also fail the command. Check the log before assuming drift. `--check` refuses `--force` and `--before`.

Only the numbered PNGs expected by the new run participate. The CLI warns about leftover numbered images separately. It never guesses which of them represent deleted steps or includes them in the report. To identify removals, use two explicit inputs with `--before`. A Markdown-only edit is flagged without copying the document into the report.

The [GitHub Action](action.md) accepts `report` in check mode. It writes to the runner's workspace. You choose what, if anything, to publish.

## Reading the result

- The refresh dialog knows which old steps you selected. A direct comparison pairs equal-length inputs by position. With different lengths it uses strong screen matches to line up the sequences and pairs gaps in order. Reordering or repeated screens can fool the alignment.
- Red outlines are approximate. Framecrumb compares reduced images, filters small compression differences and groups nearby changes. Subtle styling, short-lived screens and tiny edits may go undetected. A different aspect ratio gets a size warning instead of unreliable outlines.
- A saved project lets the report also flag changed instructions, pins and annotations. Raw screenshots have no editable instruction history. Capture times are ignored. A Markdown check flags changed file bytes even when the image looks the same.
- The HTML shows all flagged steps with re-rendered previews, up to 1,600 pixels per edge and a shared 32 MiB image data budget. A PNG shows up to six changes, prioritizing visual edits. The footer tells you when items were omitted. Text-only changes can appear as compact labels.
- Use [Playwright screenshot assertions](https://playwright.dev/docs/test-snapshots) when a test must enforce pixel-level tolerances. These reports help a person review a change.

## Before sharing

Every report can expose **old and new screenshots**, including removed steps in a direct comparison. Check both sides for personal information. A mask covers a fixed area. Move or extend it if the underlying field moves.

Known masks on either side of a pair cover both exported images. If two independently imported sequences have different lengths and any known masks, the comparison pairs by position and covers every known mask location across all steps. This conservative fallback can hide unrelated areas. The refresh dialog keeps your explicit pairing. A flattened baseline PNG has no editable masks, so only the new guide's known positions can be reapplied.

The report includes the current guide title and flagged step titles. It leaves out step notes, prior text fields, source filenames, raw trace data and original video. Text visible inside an image is still visible. Nothing is posted automatically. [Privacy details](privacy.md)
