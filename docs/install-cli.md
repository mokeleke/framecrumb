# Install the Framecrumb CLI

Convert a Playwright trace, a screen recording or an ordered set of screenshots
into an interactive guide. Check a README in CI or generate Word, Markdown, GIF, SVG,
PNG and editable project files from the same source.

## Install from a GitHub Release

Use Node.js 22.19 or newer and npm. From your own project folder you can
[install a pinned release URL](https://docs.npmjs.com/cli/v11/commands/npm-install/)
and record it in your lockfile. If you are reading the main branch during a
release, check the [latest published version](https://github.com/mokeleke/framecrumb/releases/latest)
and use its tag in the URL below.

```sh
npm install --save-dev --ignore-scripts https://github.com/mokeleke/framecrumb/releases/download/v1.10.0/framecrumb-cli.tgz
npm exec --offline -- framecrumb --version
```

Keep the lockfile for repeat installations. If you already have a matching
browser, [try a guide](https://github.com/mokeleke/framecrumb/blob/main/docs/install-cli.md#make-a-guide).
Otherwise install Chromium as described below.

### Verify a downloaded archive first

Alternatively, download `framecrumb-cli.tgz` and
`SHA256SUMS` from the **same** [Framecrumb release](https://github.com/mokeleke/framecrumb/releases).
Compare the archive's SHA-256 with its entry in `SHA256SUMS`. Use
`sha256sum framecrumb-cli.tgz` on Linux, `shasum -a 256 framecrumb-cli.tgz`
on macOS or `Get-FileHash .\framecrumb-cli.tgz -Algorithm SHA256` in PowerShell.

In your project directory, [install the downloaded archive](https://docs.npmjs.com/cli/v11/commands/npm-install/).
Keep it at the recorded path if you plan to reinstall from a lockfile.

```sh
npm install --save-dev --ignore-scripts ./framecrumb-cli.tgz
npm exec --offline -- framecrumb --version
npm exec --offline -- framecrumb --help
```

Framecrumb distributes this [private package](https://docs.npmjs.com/cli/v11/configuring-npm/package-json/#private)
through GitHub Releases only. Always specify the archive when installing.
The [`npm exec`](https://docs.npmjs.com/cli/v11/commands/npm-exec/) examples
use offline mode to run the installed command. To try it in a disposable
folder, run `npm install --no-save --ignore-scripts ./framecrumb-cli.tgz` there.

## Install Chromium separately

Help and version work without a browser. Rendering needs the
[Playwright Chromium headless shell](https://playwright.dev/docs/browsers#chromium-headless-shell).
If it is missing, choose when to install it. This release uses Playwright 1.65.2.

```sh
npx playwright@1.65.2 install --only-shell chromium
```

On a minimal Linux runner, install the [system dependencies](https://playwright.dev/docs/browsers#install-system-dependencies)
in advance. For a custom browser cache use the same `PLAYWRIGHT_BROWSERS_PATH`
when installing and running. The CLI never downloads browsers automatically.
The first npm install and browser setup generally need network access.

## Make a guide

Run commands from the folder containing your inputs. These examples use two
screenshots in order, a video with subtitles and a trace with screenshots.
The `--check` command verifies the trace's Markdown and images without writing.

```sh
npm exec --offline -- framecrumb 01.png 02.png --title "Quick start" -o guide.html
npm exec --offline -- framecrumb demo.webm --captions demo.srt --title "Quick tour" -o demo.html
npm exec --offline -- framecrumb trace.zip --no-timestamps -o tour.md -o tour.gif
npm exec --offline -- framecrumb trace.zip --no-timestamps -o tour.md --check
npm exec --offline -- framecrumb trace.zip --zoom --width 800 --no-timestamps -o demo.gif -o demo.svg
```

If you already have a checklist, save two lines of instructions in `tasks.md`
and match them to the screenshots in order.

```sh
npm exec --offline -- framecrumb 01.png 02.png --instructions tasks.md -o steps.docx
```

Use `--force` to replace existing outputs. For a handwritten README, use
`--embed README.md` with [section markers and a JSON recipe](https://github.com/mokeleke/framecrumb/blob/main/docs/cli.md#update-a-section-of-a-readme).
Review the screenshots for private information before sharing. Rendering uses
a fresh offline browser context.

## Find a brief change without a timestamp

Save [inbox.webm](https://mokeleke.github.io/framecrumb/find-flash/inbox.webm) in an empty directory inside your project. The two commands below select the highest-ranked candidate, save three timestamps and check the image against those same samples.

```sh
npm exec --offline -- framecrumb inbox.webm --find-flash --strip status.png --write-config times.json
npm exec --offline -- framecrumb inbox.webm --config times.json --strip status.png --check
```

Add `--flash-index 2` to the first command and use fresh output names to see the second candidate. To review a known time, use `--moment 1.32` instead of `--find-flash`. The [sample and reports](https://mokeleke.github.io/framecrumb/find-flash/) show what to look for. The tool can miss subtle changes or flag normal animations.

## Capture selected screens in Playwright

The release archive also supplies `framecrumb/playwright`. In a Playwright
test, import `createGuide` from that path and call `await tour.capture(...)`
at the steps readers need. [Run a complete test](https://github.com/mokeleke/framecrumb/blob/main/tests/readme-tour.spec.ts)
or [see how to mask fields and capture the result](https://github.com/mokeleke/framecrumb/tree/main/examples/capture).
Keep your own test runner. The helper uses the page you pass to it.

When you have saved a project, substitute its path for `tour.crumb` below.
The GIF can shrink in width and use fewer zoom frames to fit 1,000,000 bytes.
The HTML keeps the full step sequence. The command stops before writing
either file if it cannot fit the GIF.

```sh
npm exec --offline -- framecrumb tour.crumb --zoom --max-gif-mb 1 -o small.gif -o guide.html
```

The package contains the command, a precompiled browser bundle and local HTML
shell, the Playwright capture helper and its type declarations, this guide, the MIT license and
third-party notices. Its direct dependencies are `playwright`, `fflate` and
`pngjs`. There are no installation scripts.
