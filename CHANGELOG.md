# Changelog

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
