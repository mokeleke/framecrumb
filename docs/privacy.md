
# Privacy and file handling

## The editor

You can download the [single-file app](https://github.com/mokeleke/framecrumb/releases/latest/download/Framecrumb.html), disconnect from the network and open it in a browser. The build includes the application code, fonts and example media. The editor does not use analytics, cloud storage or a model API.

Opening the hosted version still makes a normal request to the hosting provider. Opening GitHub, submitting an issue or downloading a linked resource also contacts its host. If you prefer to work offline, start from the downloaded file. Browser extensions and operating system features are outside Framecrumb's control.

The page uses local storage for the language preference when available. Your guide, undo history, original media and unredacted pixels stay available to the editor during the session. There is no automatic project save. Use **Save project** before closing the tab. Original files, browser downloads, backups and any screen captures you make are outside the editor's control.

**Record screen** asks your browser to choose a capture surface without audio. The recorder stops at ten minutes or about 256 MiB. Anything visible in the shared area, including a notification, can appear in the recording. Choose a single test window or tab when possible. **Choose frame** displays the original recording. **Save original** downloads it unmasked.

## Before you share

1. Review every selected image and its surroundings. Look at other tabs, popovers, browser chrome, avatars and status bars.
2. Draw a **Redact** rectangle a little beyond each sensitive detail. The exporter paints an opaque rectangle into the pixels before encoding. Boxes and arrows are decorative.
3. Read the title, instructions, imported subtitles and any JSON config. Masks do not change text. A trace import uses generic action labels, but the screenshots can still contain private data.
4. Recheck masks after replacing or adding a step, changing dimensions or re-recording. They follow relative positions and cannot track a moving field.
5. Open the actual downloaded file. Check the images at full size, including the last frame and any new steps.

## Place a mask with the keyboard

With focus outside a text field, press **R** then **Enter**. The new mask starts in the center of the screenshot. Move it with the arrow keys. Hold **Ctrl** or **⌘** with an arrow to move its bottom or right edge. Add **Shift** for ten-pixel increments. On the image, **Enter** cycles through existing marks and **Shift + Enter** goes backward.

When the same field stays in the same place, press **Tab** from a selected mask to reach **Mask this area on all steps**. Press **Enter** to apply it. Open the preview with **P**, then use **←** and **→** to check each screen.

## What the files contain

| File | Contents |
| --- | --- |
| Interactive HTML | Selected, flattened images, step text, timestamps when present, click targets, styles and a small viewer. A credit link is optional. |
| [Word document](https://mokeleke.github.io/framecrumb/word/) | Editable headings and instructions, optional timestamps, embedded PNGs with marks and masks flattened, and a page number. Disable the credit to omit the repository link in the footer. |
| Markdown or ZIP | Guide text, timestamps when present and numbered PNGs with flattened marks. |
| SVG | One flattened raster image per step. Each image can be extracted, including steps hidden by a fragment link. |
| GIF and PNG | Rendered pixels with short captions and optional credit. |
| Editable `.crumb` | Selected images with redactions baked in, mask positions, other marks, text, timestamps and anonymous video group numbers when available. No source video or raw trace. |
| CLI JSON | Chosen wording, marks, optional frame times and generic trace action checks. No image data. |
| [Comparison HTML or PNG](review.md) | Current titles and re-rendered pictures of flagged steps, including old or removed screenshots. Text changes are flagged without copying the step notes or old Markdown into the report. |

Check **both versions** of a comparison before sharing. A detail that has been removed from the new screen can still be visible in the old one. Framecrumb reapplies known mask positions, but cannot infer a redaction from a flat PNG or follow a moving field. Treat comparison files and CI logs as private until reviewed.

A `.crumb` file is plain JSON. Anyone who receives it can inspect the data and remove editable marks. The covered pixels in a saved file have already been replaced. The original editing session may still allow undo.

### Bug reports

The [report](bug-reports.md) includes only the selected screens, the visible title and step headings, available times, and the report fields you fill in. Private guide notes are omitted. Inspect every heading and the Markdown preview. The image and Markdown can include a small project credit, which you can turn off.

The report PNG and its separate GIF preview combine mask positions from all selected steps and flatten them on each screen before enlarging the details. Changing the selection can change this combined mask. Review the result again after removing a frame. The report GIF shows the title and screen headings. It omits the other report fields and step notes. The ZIP includes the PNG and Markdown.

A GIF or SVG guide with **Zoom in on changes** also combines the mask positions across steps, hides hotspots and can include step notes. Other guide exports use each step's own masks. For a comparison GIF, check both screenshots in the preview. A solid patch in an imported PNG has no editable mask coordinates.

**Copy image** writes only the PNG you previewed, including its visible labels and masks, to the clipboard. **Copy text** writes the report Markdown separately. Each action replaces the previous clipboard contents. The editor does not read the clipboard to verify a copy. If you prefer to avoid clipboard history or device sync, download the PNG or ZIP instead. Check what you paste or attach before sending it to another person, issue tracker or coding assistant.

## CLI, traces and CI

When a guide gets shorter, old numbered screenshots can remain in its `.assets` folder. The CLI warns about those files and never deletes them. Review the entire folder before committing it, including any images you removed from the guide.

Keep raw traces and recordings private. A trace archive may include network requests, cookies, page snapshots and source code. Framecrumb reads local trace events and decodes screenshots. It does not replay requests or run recorded page scripts. Consult the [trace notes](traces.md) for limits.

Installing dependencies and browsers requires network access on a fresh machine. CLI rendering runs inside an offline browser context. A GitHub-hosted runner is a separate machine. Inputs must be appropriate for the runner and its repository permissions. The included [Action](action.md) checks or writes files on that runner. Uploads, commits and artifact retention depend on the rest of your workflow.
