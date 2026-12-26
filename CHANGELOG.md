# Changelog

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
