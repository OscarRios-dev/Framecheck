import { writeFile } from "node:fs/promises";
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";
import { captions, detector } from "./analysis.js";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
test("WebVTT timings, tags and thresholds", () => {
  const cues = "WEBVTT\n\n00:01.000 --> 00:02.000 align:start\n<b>abcd</b>";
  assert.equal(captions(cues, 4).length, 0);
  assert.equal(captions(cues, 3)[0].start, 1);
  assert.throws(() => captions("00:03.000 --> 00:01.000\ntext", 20));
});
test("groups consecutive full-scale windows and ignores lower peaks", () => {
  const d = detector(2);
  for (const [time, db] of [
    [0, -1],
    [0.1, -0.05],
    [0.2, 0],
    [1, -0.11],
    [1.2, 0],
  ]) {
    d.line("frame:0 pts_time:" + time);
    d.line("lavfi.astats.Overall.Peak_level=" + db);
  }
  const events = d.finish();
  assert.deepEqual(
    events.map((e) => e.start),
    [0.1, 1.2],
  );
  assert.ok(Math.abs(events[0].end - 0.3) < 0.001);
});
test("decode and review a synthetic clip", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "framecheck-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const run = (cmd, args) =>
    execFileSync(cmd, args, { cwd, encoding: "utf8" })
      .trim()
      .split("\n")
      .at(-1);
  const demo = run(process.execPath, [resolve("demo.js")]);
  const browser = await chromium.launch({
    channel: "chrome",
    chromiumSandbox: true,
  });
  t.after(() => browser.close());
  const page = await browser.newPage({
    viewport: { width: 1320, height: 950 },
  });
  await page.goto(pathToFileURL(join(cwd, demo)).href);
  assert.equal(await page.locator("#items button").count(), 4);
  assert.ok(await page.isDisabled("#loop"));
  await page.setInputFiles("#file", join(cwd, "reports/pattern.srt"));
  assert.match(await page.innerText("#prompt"), /original file/);
  await page.setInputFiles("#file", join(cwd, "reports/pattern.mp4"));
  await page.waitForFunction(
    () => document.querySelector("video").readyState >= 2,
    null,
    { timeout: 6000 },
  );
  await page
    .getByText("Black frames", { exact: false })
    .filter({ visible: true })
    .last()
    .click({ timeout: 2000 });
  await page.waitForFunction(
    () => document.querySelector("video").currentTime === 2,
    null,
    { timeout: 3000 },
  );
  await page.locator("#items button").nth(2).click();
  await page.waitForFunction(() => !document.querySelector("video").seeking);
  await page.waitForTimeout(600);
  if (process.env.PREVIEW) await page.screenshot({ path: "docs/report.png" });
  await page.click("#prev");
  assert.match(await page.innerText("#status"), /Black frames/);
  await page.click("#loop");
  await page.waitForFunction(
    () => document.querySelector("video").currentTime > 2.1,
  );
  await page.waitForFunction(
    () => document.querySelector("video").currentTime < 2,
  );
  await page.click("#next");
  assert.equal(await page.getAttribute("#loop", "aria-pressed"), "false");
  assert.match(await page.innerText("#status"), /Fast caption/);
  await page.selectOption("#filter", "Freeze");
  assert.ok(await page.isDisabled("#next"));
  assert.equal(await page.locator("#items button").count(), 1);
  assert.match(await page.innerText("#status"), /0:07.960/);
  await page.setViewportSize({ width: 375, height: 800 });
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  const download = page.waitForEvent("download");
  await page.click("#save");
  const data = JSON.parse(
    await readFile(await (await download).path(), "utf8"),
  );
  assert.deepEqual(
    data.events.map((e) => e.kind),
    ["Resolution", "Black frames", "Fast caption", "Freeze"],
  );
  assert.equal(data.name, "pattern.mp4");
  assert.equal(data.events[1].end, 2.4);
  await t.test("mid-stream resolution change", async () => {
    const parts = [];
    for (const [i, size] of ["320x240", "640x360"].entries()) {
      const name = i + ".ts";
      run("ffmpeg", [
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        "testsrc2=s=" + size + ":d=1",
        "-output_ts_offset",
        String(i),
        "-c:v",
        "mpeg2video",
        "-f",
        "mpegts",
        name,
      ]);
      parts.push(await readFile(join(cwd, name)));
    }
    await writeFile(join(cwd, "both.ts"), Buffer.concat(parts));
    run("ffmpeg", ["-v", "error", "-i", "both.ts", "-c", "copy", "change.mkv"]);
    const report = run(process.execPath, [resolve("cli.js"), "change.mkv"]);
    await page.goto(pathToFileURL(join(cwd, report)).href);
    assert.match(await page.innerText("#items"), /320x240 → 640x360/);
  });
  await t.test("80 ms of black in the middle and at EOF", async () => {
    run("ffmpeg", [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=size=320x180:rate=25:duration=5",
      "-vf",
      "drawbox=color=black:t=fill:enable='between(n,25,26)+gte(n,123)'",
      "-c:v",
      "libx264",
      "two.mp4",
    ]);
    const file = run(process.execPath, [resolve("cli.js"), "two.mp4"]);
    await page.goto(pathToFileURL(join(cwd, file)).href);
    await page.selectOption("#filter", "Black frames", { timeout: 4000 });
    assert.equal(await page.locator("#items button").count(), 2);
    await page.click("#next");
    assert.match(await page.innerText("#status"), /0:04.920 – 0:05.000/);
    await page.focus("#scrub");
    await page.keyboard.press("ArrowRight");
    assert.equal(await page.innerText("#now"), "0:04.960");
  });
  await t.test("silent stream and spaces in local path", async () => {
    run("ffmpeg", [
      "-v",
      "error",
      "-i",
      "reports/pattern.mp4",
      "-f",
      "lavfi",
      "-i",
      "anullsrc=d=10",
      "-c:v",
      "copy",
      "-c:a",
      "aac",
      "silent clip.mp4",
    ]);
    const file = run(process.execPath, [resolve("cli.js"), "silent clip.mp4"]);
    await page.goto(pathToFileURL(join(cwd, file)).href);
    await page.selectOption("#filter", "Silence", { timeout: 4000 });
    assert.match(
      await page.innerText("#status"),
      /Silence · 0:00.000 – 0:10.000/,
    );
  });
});

test("silence metadata keeps separate intervals and closes the final one", () => {
  const d = detector(10);
  for (const line of [
    "lavfi.silence_start=0",
    "lavfi.silence_end=1.25",
    "lavfi.silence_start=7.5",
  ])
    d.line(line);
  assert.deepEqual(
    d.finish().map((e) => [e.kind, e.start, e.end]),
    [
      ["Silence", 0, 1.25],
      ["Silence", 7.5, 10],
    ],
  );
});
test("empty report at phone width", async (t) => {
  const browser = await chromium.launch({
    channel: "chrome",
    chromiumSandbox: true,
  });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 320, height: 700 } });
  const template = await readFile("report.html", "utf8");
  await page.setContent(
    template.replace(
      "/*DATA*/ null",
      JSON.stringify({
        name: "x".repeat(180),
        duration: 10,
        size: "640x360",
        events: [],
        samples: [{ width: 320, issues: [] }],
      }),
    ),
  );
  assert.ok(await page.isDisabled("#next"));
  assert.match(await page.innerText("main"), /No (issues|findings)/);
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page.focus("input[type=range]");
  assert.ok(
    await page
      .locator("input[type=range]")
      .evaluate((el) => el === document.activeElement),
  );
});
