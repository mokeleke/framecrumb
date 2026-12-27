# Compare two versions of a checklist

Can you find both changes? The **Open** tab shows a new **Add task** button and a **Due today** label. The checkbox kept its position.

| Before | After |
| --- | --- |
| ![Open tasks before the change](before.png) | ![Open tasks with Add task and Due today](after.png) |

[Open the report](https://mokeleke.github.io/framecrumb/examples/review.html) · [View the PNG](https://mokeleke.github.io/framecrumb/examples/review.png) · [Compare your own files](https://mokeleke.github.io/framecrumb/?lang=en&demo=compare)

[Zoom to the edits in both versions](https://mokeleke.github.io/framecrumb/pull-request/) · [Prepare an HTML report for a PR](../../docs/pr-artifacts.md)

## In a browser

Open **Compare screens**. Drop `before.png` on the left and `after.png` on the right. Choose **Preview report** and turn the outlines off to check the button labels. Save HTML for the full comparison, or PNG to paste into a pull request.

To animate this pair, choose **Preview GIF** on the report. Watch for **Add task**
and **Due today** at the same scale. [See the loop](https://mokeleke.github.io/framecrumb/zoom/).

## From a checkout

After [CLI setup](../../docs/cli.md#first-run), run these commands from the repository root.

```sh
node bin/framecrumb.mjs examples/compare/after.png --before examples/compare/before.png --title "Launch checklist" --report changes.html --report changes.png
```

To try a failing documentation check, use a fresh output folder.

```sh
node bin/framecrumb.mjs examples/compare/before.png -o .local/checklist/guide.md
node bin/framecrumb.mjs examples/compare/after.png -o .local/checklist/guide.md --check --report .local/checklist/drift.html
```

The second command exits with status 1. Open `.local/checklist/drift.html`. The baseline guide and its PNG still show the earlier UI. Pick new paths for another run. In check mode an existing report is protected too.

These screenshots come from two versions of the [local checklist](../playwright/index.html) after the same click. Run `node scripts/refresh-image.mjs --pair` to repeat the capture in headless Chromium and replace just this pair. Font rendering can vary by machine.

[How comparison works, including redactions and limits](../../docs/review.md)
