# Show a brief UI bug in one image

[Try the recording](https://mokeleke.github.io/framecrumb/?lang=en&demo=moment) · [Source video and finished report](https://mokeleke.github.io/framecrumb/bug-report/) · [中文示例](https://mokeleke.github.io/framecrumb/bug-report/zh.html)

The Weekly digest switch turns on and then resets. A screenshot after the reset looks like a screenshot before the click. A useful report shows all three states together.

[![Three samples show Weekly digest turning on, then off again](assets/moment.png)](https://mokeleke.github.io/framecrumb/bug-report/frames.png)

## From a recording

1. Open **Video to bug report**. Choose a local recording or drop one onto the player. The built-in example has prewritten notes. A new recording starts with empty fields.
2. Pause at the problem. If a Firefox WebM opens as still pictures, drag the slider to the problem instead. The two arrow buttons move 40 milliseconds in either direction. Choose a time window and select **Find changes**. The displayed range is clipped to the recording.
3. Select the frames that matter. Enlarge the preview and check the timestamps and text. Choose **Adjust time** to scan a different moment.
4. Describe the action, what happened and what you expected. If a field needs covering, choose **Edit & redact**. Apply a mask and return through **Export → Bug report**. Inspect the final PNG again.
5. Use **Copy text** and **PNG** to prepare an issue or a message to a coding assistant. Attach the PNG manually. If the browser blocks copying, select the Markdown in the preview. **Save ZIP** downloads `report.md` and `frames.png` together, with a relative image link.

You can also start with screenshots, a saved project or a Playwright trace. Choose **Export → Bug report** in the editor. Select up to six frames. The first six are selected initially. Guide order determines image order.

**Before sharing** · The image contains the title, selected screens, marks, step headings and available times. Every mask from the selected frames is applied at the same relative position throughout this image, including enlarged regions. A moving field may need several masks. Deselecting a frame also removes its masks from the shared set. Review the final image and the report text.

The three report fields are kept in the current session and included in the copied text and ZIP. Save the report separately before closing. These fields are omitted from the PNG, `.crumb` project and CLI configuration. Private step notes stay out of the bug report. Ordinary guide and Markdown exports can include those notes and use each step's own masks.

## From the CLI

After [installing the CLI](install-cli.md), download [reset.webm](https://mokeleke.github.io/framecrumb/bug-report/reset.webm) and run this in a new directory.

```sh
framecrumb reset.webm --moment 1.25 --strip frames.png --title "Weekly digest turns off again" --write-config cuts.json
framecrumb reset.webm --config cuts.json --strip frames.png --check
```

The first command finds the change and saves the sample positions. The second renders those same times and compares the output without writing. Reuse the JSON to add masks and titles. Omit `--moment` when the config specifies explicit `at` values.

| Option | Behavior |
| --- | --- |
| `--moment 12.4` | Center the scan on a time in seconds in one local video. Use separately from `--detail` and `--before`. |
| `--span 0.5` | Set the total interval in seconds, between 0.25 and 6. Default 2. |
| `--strip frames.png` | Save a 1664-pixel-wide PNG for 1–6 frames. Also works on ordered screenshots, traces and projects. A longer sequence needs a smaller selection. |
| `--max-steps 4` | Limit a moment to at most four frames. The moment selector accepts a budget of at least three and caps it at six. It may return fewer. |

Repeat `-o` to also render guides from the selected frames. For example, `-o evidence.md` creates a conventional illustrated guide with individual image files. The browser's bug report ZIP is a separate format. Use `--no-credit` to hide the optional credit. Use `--no-timestamps` to omit times in published images and Markdown. Saved video cuts still contain times.

## What the image establishes

The tutorial detector favors stable views. A moment scan samples up to 51 times around the selected instant and compares small versions of the decoded frames. Even a single different sample can survive between two identical states. The selector keeps the chosen time and tries to include both sides of a change. During continuous motion, it reduces the selection to a few distinct views. If no clear change is found, it returns reference samples with a warning.

The timestamps and deltas are sample positions in the video. They do not establish the exact instant of a click, the actual frame presentation time or how long a bug lasted. A short event between samples, a tiny change, compression, a low frame rate or decoder behavior can all affect the result. Narrow the window or use [explicit cuts](cli.md#pick-exact-video-frames) when needed. A close-up appears only when the visible differences fit a compact shared region.

Framecrumb does not infer a cause or expected behavior. The author supplies the explanation. Inspect the PNG and text before sharing them. A connected assistant may send attachments to its own provider.
