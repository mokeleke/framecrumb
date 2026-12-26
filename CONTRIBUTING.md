
# Contributing to Framecrumb

English and Chinese issues are welcome. 欢迎用中文或英文反馈。

## A useful bug report

Tell us which input you tried, which step surprised you, and how to reproduce it with public or synthetic content. Include browser and OS versions and whether you opened a local file or a hosted page. If video decoding fails, mention the codec when known and whether the browser can play and seek the same video.

Please do not upload private media or traces. A trace can contain cookies, form data, screenshots and source code. [Report a security issue privately](SECURITY.md).

## Run the editor

Use Node.js 22.19 or newer and npm. The development server listens on the loopback interface only. Reload the page after a source edit.

```sh
npm ci
npx playwright install chromium
npm run dev
```

Open [the editor](http://127.0.0.1:4265/?lang=en) or [the Chinese UI](http://127.0.0.1:4265/?lang=zh). On a new Linux setup, use `npx playwright install --with-deps chromium` to install system libraries too.

## Check your change

```sh
npm run check
node examples/playwright/run.mjs --verify
node examples/recording/capture.mjs --check
```

The first command type-checks TypeScript, runs unit tests, builds the standalone app and runs Chromium tests. The examples test repeatable trace capture and the supplied video. To exercise the editor in all three browser engines, install them with `npx playwright install` and run `npm run e2e -- tests/editor.spec.ts --browser=all` after a build.

Run `npm run format:check` to check source formatting. Use `npm run format` to apply Prettier.

Keep test data synthetic. A small failing fixture and the expected output make an importer change much easier to review. When touching image export, inspect the resulting pixels. For an editor change, check the small-screen layout and both languages. Keep the file openable from `file://` without a network connection.

| To change… | Start in… |
| --- | --- |
| Scene detection and seeking | [src/media](src/media/) |
| Playwright trace handling | [src/trace](src/trace/) |
| Subtitle parsing and alignment | [src/captions](src/captions/) |
| Comparing old and new images | [src/refresh](src/refresh/) |
| Annotation tools | [src/Stage.tsx](src/Stage.tsx) and [src/images.ts](src/images.ts) |
| Guide formats | [src/exports.ts](src/exports.ts), [src/tour.ts](src/tour.ts) and [src/reel](src/reel/) |
| Command line and config validation | [bin/framecrumb.mjs](bin/framecrumb.mjs) and [src/cli](src/cli/) |

`npm run assets` refreshes the repository GIF and link preview from an actual browser session. After a build, `node scripts/refresh-image.mjs` captures the comparison example. `npm run package` creates the offline app, CLI archive, checksums, worked examples and site in `dist/`. Run `npm run preview` and open [the packaged site](http://127.0.0.1:4265/site/) to try the recording lesson. Do not commit recordings from local tests, browser reports, caches or `dist/`.

Please explain your change and how you verified it in the pull request. Mention new dependencies, any new network access and anything you could not test.
