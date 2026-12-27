# Before and after screenshots for a GitHub pull request

[Try the comparison](https://mokeleke.github.io/framecrumb/pull-request/) · [Open the HTML report](https://mokeleke.github.io/framecrumb/examples/review.html) · [See the PNG](https://mokeleke.github.io/framecrumb/examples/review.png) · [中文示例](https://mokeleke.github.io/framecrumb/pull-request/zh.html)

A small change can disappear when two wide screenshots sit side by side. In the sample, select **Zoom to changes** to inspect a new **Add task** button and a **Due today** label. The report shows the same part of each screenshot, even with scripts off. **Full view** restores the whole page.

### What we attached to our own PR

[Open the exact HTML from PR #1 without signing in](https://mokeleke.github.io/framecrumb/pull-request/at-720px.html). It shows the old and new report controls at a 720 px viewport. In this example, the outline around **Due today** grew from 47 × 17 to 118 × 42 CSS pixels. Both sides use public checklist data.

For [PR #1](https://github.com/mokeleke/framecrumb/pull/1), we published `compare-at-720px` at commit `0047c10`, then read it back through GitHub’s authenticated API and checked that the HTML matched byte for byte. Our anonymous API request returned HTTP 401. The public copy above works independently of access to the artifact viewer. Only publish a separate copy when the full report is safe to share.

## Make a local report

1. Take a screenshot before the change and another after it. Use the same viewport, data, zoom and scroll position. Use test data you can share.
2. Open [Compare screens](https://mokeleke.github.io/framecrumb/?lang=en&demo=compare). Drop the original on the left and the revision on the right. Choose **Preview report**.
3. Inspect both images. Turn off **Highlight changes** to read the text underneath. Review the full screens as well as any close-ups. Check the title and any removed steps for private information.
4. Save the HTML and open it locally. For a quick inline comparison, save the PNG and attach it to your PR description.

### Reproduce the sample from a terminal

[Install the CLI and Chromium](install-cli.md). Download [before.png](https://mokeleke.github.io/framecrumb/pull-request/before.png) and [after.png](https://mokeleke.github.io/framecrumb/pull-request/after.png) into your project. In their directory run

```sh
npm exec --offline -- framecrumb after.png --before before.png --title "Launch checklist" --report changes.html --report changes.png
```

The first path is the new screenshot. The same command accepts two [Playwright traces or editable projects](review.md#compare-local-files). For traces, keep the original archives private. Use a new file name for each report.

## Optionally publish an HTML artifact

[Pull request artifacts](https://docs.github.com/en/pull-requests/reference/pull-request-artifacts) are a GitHub.com preview. Check availability and repository permissions first. The HTML report includes both previews in one file. There are no separate images to attach.

**Publishing shares the report with people who can read it on the PR.** Confirm the destination and the full commit ID that the images describe. Reusing your artifact's name can update its contents. Choose a fresh name for a separate review. Framecrumb never runs the following commands for you.

If you want to publish, authenticate the GitHub CLI and follow [GitHub's installation instructions](https://github.com/github/gh-pr-artifact#installation) for the official extension. Replace both quoted placeholders, review `changes.html` and run this from its directory.

```sh
gh pr-artifact publish "PULL-REQUEST-URL" changes.html --name "UI review" --commit "FULL-COMMIT-ID"
```

Open the result in the PR's **Artifacts** tab. Check that the report describes the intended commit, both images display and the controls work for your reviewers. Viewer behavior can change during the preview. Keep the local file or include the PNG if the viewer limits embedded content.

The [official publishing guide](https://docs.github.com/en/pull-requests/how-tos/review-pull-requests/adding-artifacts-to-a-pull-request) also covers Markdown with image attachments. The [Framecrumb Action](action.md) renders and checks files locally on a runner. It requires no publishing token and does not post to the PR.

## What to verify

- Close-ups use already flattened previews. They do not add new source images. Zooming is a viewing aid, never a way to crop out private content. Anyone with the HTML can see the entire pair.
- A change outline is a suggestion. Manual comparison matters for tiny edits and very different layouts. [How matching works](review.md)
- Review every changed step. A long PNG summary can omit steps and shows a count when it does. The HTML retains the full report.
