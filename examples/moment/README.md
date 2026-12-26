# A switch that turns itself off

[Run the example](https://mokeleke.github.io/framecrumb/?lang=en&demo=moment) · [Play the original recording](https://mokeleke.github.io/framecrumb/bug-report/) · [Read the guide](../../docs/bug-reports.md)

This local page intentionally resets **Weekly digest** after a 180 ms timer. Playwright clicks it once. The second switch stays on. The recording has no audio. The example describes a controlled UI failure, with no external services or customer data.

![Off, on and off again, with enlarged details of the switch](../../docs/assets/moment.png)

## Inspect the checked-in recording

From the repository root with Node.js 22.19 or newer, use a new output directory.

```sh
npm ci
npx playwright install --only-shell chromium
node bin/framecrumb.mjs examples/moment/reset.webm --moment 1.25 --strip .local/reset/frames.png --write-config .local/reset/times.json --title "Weekly digest turns off again"
node bin/framecrumb.mjs examples/moment/reset.webm --config .local/reset/times.json --strip .local/reset/frames.png --check
```

Open `.local/reset/frames.png`. The middle sample at 1.25 seconds shows **On**. Its neighbors show **Off**. The interval between samples is different from the timer duration.

## Make another recording

Open [index.html](index.html) locally to click the switch yourself. To capture the example at multiple reset delays, run this from the repository root.

```sh
node examples/moment/capture.mjs 80 120 180 250 420 800
```

The script uses Chromium and Playwright's own FFmpeg. It writes new recordings under `examples/moment/.local/` and leaves `reset.webm` untouched. Timing depends on the machine and encoder. Inspect each file first. An event missing from the original video cannot be recovered by changing sample positions.
