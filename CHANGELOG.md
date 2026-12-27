# Changelog

## 1.10.0

- [Export a README animation and its stills as one SVG](https://mokeleke.github.io/framecrumb/readme-svg/). Select a step in the preview to copy its image reference. The loop snippet uses a still when the reader prefers reduced motion.
- Use `-o demo.svg` with `--zoom` or `--zoom-changes` in the CLI. The Action accepts SVG alongside GIF, with size limits applied only to GIF files.
- Keep preview actions in view on short screens. If clipboard access fails, the editor selects the snippet for manual copying.

## 1.9.0

- [Turn screenshots into a Word handout](https://mokeleke.github.io/framecrumb/word/). Titles and instructions stay editable. The screenshots include permanent redactions and numbered click targets.
- [Paste a checklist](https://mokeleke.github.io/framecrumb/?lang=en&demo=outline), review which lines will fill which steps and undo the whole change at once. Direct links to trace examples skip drawing the home page.
- Supply `--instructions tasks.md` to the CLI or `instructions: tasks.md` to the Action. Generate and check `.docx` together with Markdown and HTML.

## 1.8.1

- Ship the change zoom features below in the offline app and CLI.
- Wait for the report preview background to paint in WebKit tests. Compare the preview with every pixel of the downloaded PNG before and after redaction. Check the off → on → off sequence in the ZIP as well.

## 1.8.0 (web only)

The [release run](https://github.com/mokeleke/framecrumb/actions/runs/52071188904) stopped at a WebKit image check. There are no v1.8.0 release files.

- [Zoom in on visible changes](https://mokeleke.github.io/framecrumb/zoom/) when exporting a guide to GIF. A matching close-up stays on the same area before and after the change. The preview reports when the view stays wide.
- Preview and save a short loop from a bug report or a single visual comparison. Report GIFs omit private notes. Masks from the selected steps apply across the entire change GIF.
- Add `--zoom-changes` to the CLI and `zoom_changes` to the Action. Both work with the existing file size limit. Hotspot zoom remains available separately.

## 1.7.0

- [Copy a bug report image](https://mokeleke.github.io/framecrumb/find-flash/#paste) from the preview. Paste the PNG into an issue or a chat. The [Playwright example](examples/flash/#check-a-real-image-paste) compares a real paste on a private virtual display with the downloaded image.
- Use sequential decoding for manual searches in supported single-track VP9 WebM clips up to one minute and 32 MiB. Keep native playback for this scan on WebKitGTK. Pause the homepage animation while a dialog is open.
- Fix tinted patches left by a previous slide in GIFs without zoom. A CLI check against an older GIF may report a change. Inspect the new render before replacing your reference.

## 1.6.1

- Fix a race in native video playback that could put the opening picture under a later timestamp in WebKit. The reader now waits for the initial picture before its first jump. If you made a report that starts with an unexpected scene, reopen the recording and export it again.
- Check all three delivery states in the [chat example](https://mokeleke.github.io/framecrumb/find-flash/) and test fresh seeks in Chromium, Firefox and WebKit.

## 1.6.0

- [Find a brief UI change](https://mokeleke.github.io/framecrumb/find-flash/) without a timestamp. The offline editor and CLI scan for pixels that change and return to their earlier state. Select one of up to six candidates to inspect three frames.
- Keep the same detail in view when another part of the screen also changes. Check the enlarged area alongside the full frames. In the editor, different candidates keep separate notes.
- [Save exact sample positions](docs/bug-reports.md#from-the-cli) with `--find-flash --write-config times.json`. Supported single-track VP9 WebM recordings can use sequential decoding for the scan. Other clips use the browser’s existing readers.
- [Inspect the report from PR #1](https://mokeleke.github.io/framecrumb/pull-request/at-720px.html) without signing in.

## 1.5.0

- [Zoom in on both screenshots](docs/review.md#zoom-in-on-both-versions) at once in a comparison report. Inspect up to six groups of small changes, toggle outlines independently and return to the full view. The HTML works with scripts disabled and prints both full previews.
- [Reproduce a pull request comparison](https://mokeleke.github.io/framecrumb/pull-request/) from two public PNGs. The English and Chinese examples include the actual report, the command and a [guide to optional publishing](docs/pr-artifacts.md). The editor and CLI do not publish your files.
- [Install a pinned CLI release](docs/install-cli.md) from its GitHub URL and record the selected version in your npm lockfile.

## 1.4.0

- [Capture a guide in your Playwright test](examples/capture/). Choose the exact screen before a click, point to the control with a locator, and capture the result after an assertion. Open the saved `.crumb` locally or render it in CI.
- Mask fields on every step or just one. The helper fills the recorded rectangles in the stored PNG. Always review the rest of the screenshot, captions and any separate test artifacts.
- [Set a GIF file limit](docs/reel.md#fit-a-gif-to-a-file-limit) in the editor, with `--max-gif-mb` in the CLI or `max_gif_mb` in the Action. The encoder measures actual bytes and keeps every step and its time. It reports an error if the GIF still exceeds the limit.
- [Follow a six-step walkthrough](https://mokeleke.github.io/framecrumb/playwright/#capture) generated by the same test that checks a 1 MB download. The English and Chinese examples include the test, editable project, HTML guide and GIFs.

## 1.3.0

- [Turn a Playwright test into a README GIF](https://mokeleke.github.io/framecrumb/playwright/). Try a four-step checklist in English or Chinese, download its reduced trace and captions, and repeat the export locally.
- In **Export → Animated GIF**, enable **Zoom in on hotspots** to follow a click. Unmarked steps stay wide. Only the masked step images are used to render the animation.
- Preview the actual GIF before saving, check the size, replay it, and copy a Markdown image link. The link can also be selected manually when the clipboard is unavailable.
- Use `--zoom` in the [CLI](docs/cli.md#make-a-readme-demo-from-a-trace) or `zoom: 'true'` in the [GitHub Action](docs/action.md#turn-a-passing-test-into-a-readme-demo). Existing GIFs keep their usual playback unless you enable zoom.

## 1.2.2

- Check a decoded picture against its own duration before using it after a seek. A stale picture could move the first sample of a short switch reset by 40 ms, leaving two identical states in the report.
- This is the first download with the Firefox fixes below. The 1.2.1 tag did not pass the full release checks and has no release assets.

### Changes from the 1.2.1 tag

- Read qualifying Firefox VP8 recordings directly through WebCodecs. A 65-second recording that failed in Linux WebKit now yields the four expected steps in Chromium, Firefox and WebKit.
- When playback fails on a supported recording, drag the slider to choose a still image. The editor uses the visible picture when you insert or replace a step.
- Reduce work during video scans by limiting progress updates and removing the blur behind video and progress dialogs.

## 1.2.0

- [Capture a brief UI bug](https://mokeleke.github.io/framecrumb/bug-report/) in a short interval of a video. Select up to six frames, verify the enlarged details, and export a timestamped PNG and a Markdown report. The example uses a switch deliberately programmed to reset after a 180 ms timer.
- Use **Export → Bug report** on screenshots, existing guides and Playwright traces. The report fields stay separate from private guide notes. Review every selected frame and the final text before sharing.
- Use [`--moment`, `--span` and `--strip`](docs/bug-reports.md) in the CLI. Saved video timestamps from `--write-config` can reproduce a strip without running detection again.
- Closing a nested preview with Escape keeps its parent dialog open.

## 1.1.0

- [Compare two versions](https://mokeleke.github.io/framecrumb/?lang=en&demo=compare) of a screen, recording, Playwright trace or project. Paste or drop screenshots into the browser and save a [single HTML report](https://mokeleke.github.io/framecrumb/examples/review.html) or a [PNG summary](https://mokeleke.github.io/framecrumb/examples/review.png). The report works without JavaScript.
- In **Refresh screenshots**, preview and export the selected changes without applying them. Check the old and new pixels for sensitive details before sharing.
- Use [`--before` and `--report`](docs/review.md) to compare local inputs. A Markdown `--check` can now produce separate reports when it finds drift. The baseline stays intact and the exit code still reflects the byte comparison.
- The [GitHub Action](docs/action.md) accepts optional report paths. The [checklist example](examples/compare/) includes both screenshots and a command to reproduce the result.

## 1.0.0

Framecrumb's first release turns local screen recordings, screenshots and Playwright traces into instructions readers can follow one step at a time.

### Make a guide

- Drop in a video, paste screenshots or record a browser tab or window without audio. Review detected steps and add a missing frame by hand.
- Match SRT or WebVTT text to the selected frames, add hotspots and cover sensitive details with opaque masks. English and Simplified Chinese are included.
- Share a standalone HTML guide, Markdown and numbered PNGs, a GIF or a single step sheet. Readers can navigate a guide with the keyboard, touch or the highlighted targets, zoom in and print to PDF.

### Keep it current

- Save an editable `.crumb` project. Compare proposed replacements against the old screenshots, highlight visible changes and choose which steps to refresh.
- [Install the CLI](docs/install-cli.md) to regenerate guides, update a marked README section and check for drift. Reuse the same settings with the [GitHub Action](docs/action.md) or [agent skill](docs/agents.md).
- Run the [Playwright example](examples/playwright/) or compare the [ten-second recording with its finished guide](https://mokeleke.github.io/framecrumb/learn/).

### Before you share

The editor works offline after download. A guide can have up to 48 steps. Video support depends on the browser's codecs. Very quick actions can be missing from a recording or trace. Check all screenshots, annotations and text, especially after a layout change. See [privacy and file handling](docs/privacy.md).
