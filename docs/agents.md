# Give a coding agent the same screenshots your users see

The [Framecrumb skill](../skills/framecrumb/SKILL.md) walks a coding agent through generating a guide, checking each image and updating an existing README. It has no hooks or background services. You can also follow the [CLI recipes](cli.md) yourself.

## Pick a setup

First [install the CLI and Chromium](install-cli.md) in the project where you will work, or keep a prepared Framecrumb checkout nearby. The skill supplies instructions. Your agent still needs a working renderer and the ability to inspect images.

- **Agents with a skills directory** · Copy the [framecrumb folder](../skills/framecrumb/) to the agent's project skills directory. Keep the folder name and its `SKILL.md` together.
- **Skills CLI** · Inspect what is available with `npx skills add mokeleke/framecrumb --list`. To add just this skill, run `npx skills add mokeleke/framecrumb --skill framecrumb` in your project and select your agent.
- **GitHub Copilot CLI** · Start a session with `copilot --plugin-dir /absolute/path/to/framecrumb`, where the path points to the repository root containing [plugin.json](../plugin.json). Confirm the plugin appears with `copilot --plugin-dir /absolute/path/to/framecrumb plugin list`.

If the CLI is installed in the current project, tell your agent to use `npm exec --offline -- framecrumb`. From a checkout it can call `node /absolute/path/to/framecrumb/bin/framecrumb.mjs`. Run the commands from the directory containing your inputs.

## A first task

Use the synthetic [checklist recording](../examples/recording/sample.webm) and [English subtitles](../examples/recording/sample.srt) for a dry run. From a Framecrumb checkout, try this request.

> Use Framecrumb to make an offline HTML guide from the WebM in examples/recording. Use the English subtitle text for the instructions. Show me the selected steps in a PNG first. Cover the project name in every screenshot. Save the output under .local/review and leave the source files unchanged. Check the exported images before reporting success.

For a repeatable workflow, record a [trace with screenshots](traces.md) and decide which parts of the README the agent may edit.

> Use Framecrumb to update only the marked section of README.md from my local trace.zip. Preserve the existing section heading. Keep the trace private. Use steps.json for the labels and positions. Check that each image shows the expected control. Run the same command with --check and report changed files. Do not commit or publish.

To turn a passing test into a [README GIF](reel.md#zoom-in-on-a-click), start with the public sample.

> Use Framecrumb on examples/playwright/checklist.zip with the steps.json beside it. Make an 800-pixel-wide zoom GIF with timestamps hidden. Save it under .local/review. Check the three targets and the final state. Give me a Markdown link I can use if I put the GIF beside my README. Leave the repository files alone.

If your test trace misses the last state, [capture selected screens](../examples/capture/) around the existing assertions.

> Use the installed framecrumb/playwright helper to capture the visible control before the click and the result after the assertion. Keep the test behavior and assertions intact. Run with sample data. Save the project in the test output directory, export a zoom GIF under 1 MB and show me its size and dimensions. Keep the files local.

For a bug that disappears quickly, [capture a short sequence](bug-reports.md). If you prefer to keep the video out of the agent's workspace, make the image locally, inspect it and attach just that PNG.

> Look at the three samples in frames.png. I clicked Weekly digest once and expected it to stay on. Describe what you can verify in each image. Keep observations separate from possible causes. Suggest a test for the reset before changing any code.

For UI review, try the [two checklist captures](../examples/compare/).

> Use Framecrumb to compare examples/compare/before.png with examples/compare/after.png. Save the complete comparison as HTML and a PNG I can paste into a pull request. Inspect both images and describe the visible changes. Keep everything local.

## Decide what the agent may see

Framecrumb processes media locally. A connected agent may send files, tool output or screenshots to its own provider. Review your agent's data settings before giving it any sensitive material. Prefer synthetic examples or a copy you have already checked. Raw traces can contain cookies, requests and source files. Never publish one as a shortcut to explaining a problem.

Check the delivered files yourself, including text, mask positions, unused screenshots and the diff around the README markers. A passing `--check` verifies repeatability, and cannot tell you whether a screenshot is safe to publish.
