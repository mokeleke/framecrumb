# Turn a checklist into a four-step guide

[See the finished Word guide](https://mokeleke.github.io/framecrumb/word/) · [Try the four screens](https://mokeleke.github.io/framecrumb/?lang=en&demo=outline) · [试用中文清单](https://mokeleke.github.io/framecrumb/?lang=zh&demo=outline)

The example opens a [small Playwright trace](../playwright/checklist.zip) and
loads [four tasks](tasks.md) into **Paste a list**. Check the preview and
choose **Apply (4)**. Preview the guide or select **Undo** to clear the four
instructions together. The first three click targets come from the test.

## With your screenshots

1. Open [Framecrumb](https://mokeleke.github.io/framecrumb/?lang=en), choose
   your screenshots and arrange them in reading order.
2. Choose **Paste a list** beside the instructions. Paste one instruction per
   line. Blank lines are ignored. You can keep the original list markers.
3. Check the text next to each thumbnail. Uncheck a step to skip it and move
   its line to the next selected step. A step with an existing note starts
   unchecked. Select it to see which words would be replaced.
4. Apply the list, check for private details and choose **Preview**. Save a
   `.crumb` project to keep editing. Choose **Export → Word document → Download**
   for a handout with editable text. Check **Include timestamps in headings**
   if you want recording times. Click targets become numbered marks in the PNGs.

For video, choose your frames first. To time instructions by speech instead,
use [SRT or VTT subtitles](../../docs/cli.md#turn-subtitles-into-instructions).

## From a checkout

After [CLI setup](../../docs/cli.md#first-run), run these commands at the
repository root. The check compares the Word document, Markdown and four PNGs.

```sh
node bin/framecrumb.mjs examples/playwright/checklist.zip --instructions examples/outline/tasks.md --no-timestamps -o steps.md -o steps.docx
node bin/framecrumb.mjs examples/playwright/checklist.zip --instructions examples/outline/tasks.md --no-timestamps -o steps.md -o steps.docx --check
```

For Chinese, use [tasks.zh.md](tasks.zh.md) and `--locale zh`. Give the output
a fresh name. The CLI checks the item count and stops if an existing note
would change. See [the matching rules](../../docs/cli.md#pair-a-checklist-with-screenshots).
