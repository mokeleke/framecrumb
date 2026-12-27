# Keep visual guides current in GitHub Actions

The Framecrumb composite action compares guides with the files in your checkout.
A missing or changed file fails the job. To regenerate files on the runner,
set `mode: write`. Neither mode commits, pushes, comments or uploads artifacts.

## Check a downstream README

Start with two publishable screenshots in `docs/screens/` and the
[README markers](cli.md#update-a-section-of-a-readme) in your README.
Generate the baseline once with the [CLI](cli.md#first-run) from your project
directory, then review and commit the README and `README.assets/` together.

```sh
node ../framecrumb/bin/framecrumb.mjs docs/screens/01.png docs/screens/02.png \
  --title "Create a workspace" --embed README.md --no-timestamps --force
```

This example assumes a sibling Framecrumb checkout at the same revision as
the action. Replace `@main` below with a [reviewed full commit
SHA](https://docs.github.com/en/actions/reference/security/secure-use) to keep
upgrades deliberate.

```yaml
name: Check README screenshots
on: [pull_request]
permissions:
  contents: read
jobs:
  guide:
    runs-on: ubuntu-24.04
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - uses: mokeleke/framecrumb@main
        with:
          input: |
            docs/screens/01.png
            docs/screens/02.png
          title: Create a workspace
          embed: README.md
          report: |
            review/changes.html
            review/changes.png
```

To add instructions from a two-line checklist, use `instructions: docs/tasks.md`
in the same step and `--instructions docs/tasks.md` when building the baseline.
To generate a separate Word handout, use `mode: write` with `output: guide.docx`
in a second step. Review any hand edits before replacing an existing document.
See the [sample checklist](../examples/outline/).

To check a live flow, run your Playwright test first. Point `input` at the
resulting `trace.zip` with [screenshots enabled](traces.md), and set
`config: docs/steps.json` to reuse reviewed copy and annotations. Keep the
trace private. Use the same options when regenerating your baseline.

The optional `report` paths receive a [script-free comparison and a PNG](review.md).
Framecrumb writes both on the runner even if a completed check detects
drift. A missing input or invalid configuration can stop rendering earlier.
The reports include screenshots from **both** versions. This example leaves
them on the runner. If your project retains artifacts, choose the audience
and retention period explicitly. A later step that needs to run after
a failure should use an appropriate [status check](https://docs.github.com/en/actions/reference/workflows-and-actions/expressions#status-check-functions).

If your test runs faster than the screenshot recorder, try a
[slower documentation run](traces.md#when-the-test-is-faster-than-the-recording)
and set `FRAMECRUMB_DOCS: "1"` on the **test step** that creates the trace.
Visually review the first guide. A byte-for-byte match can miss an omission
that recurs in both runs.

## Turn a passing test into a README demo

This example uses the [sample trace and step file](../examples/playwright/)
in a checkout of Framecrumb. It renders the GIF, reports the size and leaves
the file on the runner. For your project, put the render step after the test
that records your trace. Replace both input paths and use a reviewed commit
in place of `@main`.

```yaml
name: Make a README demo
on: [workflow_dispatch]
permissions:
  contents: read
jobs:
  walkthrough:
    runs-on: ubuntu-24.04
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - name: Render the walkthrough
        uses: mokeleke/framecrumb@main
        with:
          input: examples/playwright/checklist.zip
          config: examples/playwright/steps.json
          output: |
            docs/demo.gif
            docs/demo.svg
          zoom: 'true'
          max_gif_mb: '1'
          mode: write
      - run: wc -c docs/demo.gif docs/demo.svg
```

At least one step needs a hotspot. Omit `config` to try the automatic labels.
The example sets a 1 MB [file limit](reel.md#fit-a-gif-to-a-file-limit).
The GIF can be narrower or have fewer zoom frames. If no attempt fits,
the step fails. To render a [project saved by a test](../examples/capture/),
use its `.crumb` path for `input` and omit `config`.

The [SVG demo](../examples/motion/) uses one embedded image per step.
The size limit only applies to the GIF. For SVG alone, omit `max_gif_mb`
and set `output: docs/demo.svg`.

Inspect both files before sharing. To check existing exports, use `mode: check`
on the same runner and browser version that produced it.

For a recording or project without hotspots, replace `zoom: 'true'` with
`zoom_changes: 'true'`. Framecrumb compares the selected steps and zooms
in on a local change. Spread-out changes can stay wide.
[Compare two examples](https://mokeleke.github.io/framecrumb/zoom/).

## Inputs

| Name | Default | Meaning |
| --- | --- | --- |
| `input` | Required | One Playwright ZIP, video or `.crumb` project, or up to 48 PNG, JPEG or WebP files, one path per line in step order. |
| `output` | Empty | One or more whole files, one per line. Supports `.md`, `.html`, `.docx`, `.zip`, `.gif`, `.svg`, `.png` and `.crumb`. |
| `embed` | Empty | Existing Markdown file with one pair of Framecrumb markers. Preserves the surrounding text. |
| `report` | Empty | New `.html` or `.png` review paths, one per line, outside the guide’s assets folder. Requires `check` and a single Markdown target. |
| `instructions` | Empty | Path to a UTF-8 `.md` or `.txt` [checklist](cli.md#pair-a-checklist-with-screenshots). Use one nonblank line per step. |
| `config` | Empty | Path to [JSON step titles, notes, masks, pins or video cuts](cli.md#edit-copy-pins-and-masks). |
| `mode` | `check` | Compare bytes without writing guides, or use `write` to create and replace requested files. |
| `title` | Empty | Override the project or JSON title. |
| `locale` | `en` | Generated labels in English (`en`) or Chinese (`zh`). |
| `timestamps` | `'false'` | Set to `'true'` to include recorded times in the guide. |
| `zoom` | `'false'` | Set to `'true'` to zoom in on hotspots. Requires a `.gif` or `.svg` output. |
| `zoom_changes` | `'false'` | Match close-ups across adjacent steps in a `.gif` or `.svg`. Choose either this option or `zoom`. |
| `max_gif_mb` | Empty | Limit GIF output to 1–100 whole MB (1 MB = 1,000,000 bytes). Requires a `.gif` output. |
| `credit` | `'true'` | Set to `'false'` to omit the optional Framecrumb credit. |

Supply `output`, `embed` or both. **Use `embed` for a handwritten README.**
In write mode, `output: README.md` replaces the entire file. Markdown writes
numbered PNGs in a sibling `<name>.assets/` directory. A shorter guide can leave
unused images there, so review any files you plan to publish.

Paths are relative to the [caller’s workspace](https://docs.github.com/en/actions/reference/workflows-and-actions/variables).
Use forward slashes, with no wildcards or shell quoting. Spaces are literal.
The action rejects parent traversal, absolute paths, paths resolving outside
the workspace and protected locations such as `.git`, `.github/workflows` and
`node_modules`.

## Share a report after review

For a side-by-side comparison, [inspect the generated report](pr-artifacts.md) before sharing it. The HTML holds both screenshots. A GitHub pull request artifact is a separate, optional publication step. The examples here do not post reports or grant write access.

## Runner and privacy

Use [Ubuntu 24.04](https://github.com/actions/runner-images/blob/main/images/ubuntu/Ubuntu2404-Readme.md)
with Bash, Node.js 22.19+ and npm. Self-hosted runners need the
[Chromium system dependencies](https://playwright.dev/docs/browsers#install-system-dependencies)
in advance. The action never runs sudo.

Each invocation installs the action's own lockfile using
[`npm ci --ignore-scripts`](https://docs.npmjs.com/cli/v11/commands/npm-ci/)
and the matching [Chromium headless shell](https://playwright.dev/docs/browsers#chromium-headless-shell).
The runtime, npm cache and browser downloads stay under
`${{ github.action_path }}/.local/framecrumb-action/`. A second invocation
can reuse downloads on that runner. Setup needs network access on a cold
runner. Rendering then uses an offline browser context. Check mode still
prepares this runtime, without replacing your project’s dependencies.

No secrets or write token are required. The examples grant
[`contents: read` for checkout](https://github.com/actions/checkout#recommended-permissions).
Use trusted workflow settings and disposable sample data. Review screenshots
for visible secrets before sharing. Avoid running untrusted code in
[privileged pull request workflows](https://docs.github.com/en/actions/reference/security/secure-use).

Checks compare exact bytes. Pin your recording browser, fonts, viewport,
locale and sample data. Remove animations and volatile IDs. Hiding recorded
times cannot hide changes on screen. If rendering differs between operating
systems, regenerate and check on the same runner image.

## Test a Framecrumb checkout

In this repository, a [local action](https://docs.github.com/en/actions/tutorials/create-actions/create-a-composite-action)
can generate an ignored file and immediately check it. This smoke test needs
only the checked-out source and the runner tools above.

```yaml
name: Test Framecrumb action
on: [push, pull_request]
permissions:
  contents: read
jobs:
  smoke:
    runs-on: ubuntu-24.04
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - uses: ./
        with:
          input: examples/playwright/README.assets/step-01.png
          output: .local/action-smoke.html
          mode: write
      - uses: ./
        with:
          input: examples/playwright/README.assets/step-01.png
          output: .local/action-smoke.html
```

For a real trace, install the [example prerequisites](../examples/playwright/)
and run `node examples/playwright/run.mjs --verify` first. The same local
action can check the resulting four-step guide with these inputs.

| Input | Value |
| --- | --- |
| `input` | `examples/playwright/.recordings/trace.zip` |
| `embed` | `examples/playwright/.recordings/README.md` |
| `config` | `examples/playwright/steps.json` |
| `credit` | `'false'` |

This verifies a fresh baseline on that runner. To gate changes to a published
guide, check the committed README and assets instead.

For a local integration test, run `npm ci` and then
`node scripts/test-action.mjs` in the Framecrumb checkout. It runs the
actual Bash step against a temporary consumer project, checks a generated
guide, changes the README and verifies that check mode fails without
overwriting the change. Use `--lint-only` to skip runtime installation and
rendering. Set `ACTIONLINT_BIN` to a local
[actionlint](https://github.com/rhysd/actionlint) executable to lint all three
workflow examples as well. A local run does not exercise GitHub’s runner or
its expression evaluation.
