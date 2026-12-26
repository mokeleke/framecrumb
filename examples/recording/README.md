# Turn a ten-second recording into a guide

[Compare the input and output in your browser](https://mokeleke.github.io/framecrumb/learn/) · [中文版](https://mokeleke.github.io/framecrumb/learn/zh.html) · [Open the exported guide](https://mokeleke.github.io/framecrumb/learn/guide.html)

Use [sample.webm](sample.webm) to try Framecrumb without recording your own screen. The clip shows a real Chromium session with the [local launch checklist](../playwright/index.html). Four clicks produce five views. A small pointer follows the recorded mouse events.

1. Download the WebM and either [English subtitles](sample.srt) or [中文字幕](sample.zh.srt).
2. Open the WebM in Framecrumb. Keep the default detail setting.
3. Choose **Subtitles**, pick one SRT file and review the five suggested instructions. Apply them to the empty steps.
4. Preview the guide. The first instruction should lead to **Open**. At the end, the checklist should show two of four tasks complete.

中文体验请先导入 [录屏](sample.webm)，再点「字幕」选择 [中文 SRT](sample.zh.srt)。核对五条说明并应用后，点「预览」逐步查看。最后一张图右上角显示四项任务中已完成两项。

| Approximate time | Visible state | What to do |
| --- | --- | --- |
| 0–2 s | All four tasks | Select Open. |
| 2–4 s | Three open tasks | Check “Record the walkthrough”. |
| 4–6 s | Two open tasks | Select Done. |
| 6–8 s | Two completed tasks | Select All. |
| 8–10 s | The full checklist | Verify the completion count. |

The 800 × 500 VP9 WebM contains only the page viewport. There is no sound, desktop chrome, account or remote content. Both subtitle tracks are hand-written instructions timed to the clicks. The exported frames depend on the video decoder. Playwright's Chromium and Firefox builds extracted five views on Windows and Linux. WebKit extracted five views on Linux. On Windows our WebKit build could not decode the clip, so the editor offered the image example instead.

## Rebuild the guide from the command line

With the [CLI set up](../../docs/cli.md#first-run), run this from the repository root.

```sh
node bin/framecrumb.mjs examples/recording/sample.webm --captions examples/recording/sample.srt --config examples/recording/steps.json --title "Review a launch checklist" --no-timestamps -o review.html
```

The [JSON recipe](steps.json) supplies four manually placed click targets and a rectangle over the sample project name. The video provides five frames and the subtitles supply the instructions. Replace `sample.srt` with `sample.zh.srt` and add `--locale zh` for Chinese text.

## Reproduce and check

From the repository root, install the project dependencies and Playwright's Chromium browser, then build the offline app.

```sh
npm ci
npx playwright install chromium
npm run build
node examples/recording/capture.mjs --check
node examples/recording/capture.mjs
```

`--check` opens the built `dist/index.html` offline, imports the published video through the file picker and applies each subtitle track in a separate run. It checks the saved project for five steps, matching instructions and a frame timestamp inside every cue.

Running without a flag records the checklist again and verifies the new files under `examples/recording/.local/`. It uses the Inter font already installed by npm and the FFmpeg binary bundled with Playwright. Only the new local capture is re-encoded. Neither command overwrites the published files. Small timing and byte-size differences between recordings are expected.
