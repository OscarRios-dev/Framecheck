import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { mkdtempSync } from "node:fs";
import assert from "node:assert/strict";
const port = 19547,
  start = Date.now(),
  proc = spawn(
    resolve(process.argv[2] || "src-tauri/target/release/framecheck.exe"),
    process.argv.slice(3).map((f) => resolve(f)),
    {
      windowsHide: true,
      env: {
        ...process.env,
        WEBVIEW2_USER_DATA_FOLDER: resolve(mkdtempSync("reports/qa-")),
        WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:
          "--remote-debugging-port=" + port,
      },
    },
  );
let browser, page;
try {
  for (let i = 0; i < 100 && !browser; i++) {
    try {
      browser = await chromium.connectOverCDP("http://127.0.0.1:" + port);
    } catch {
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  const ctx = browser.contexts()[0];
  page = ctx.pages()[0] || (await ctx.waitForEvent("page"));
  page.on("pageerror", console.log);
  page.on("console", (m) => console.log(m.text().slice(0, 250)));
  page.setDefaultTimeout(10000);
  await page.waitForSelector("#browse", { state: "attached" });
  console.log("startup ms", Date.now() - start);
  if (process.argv.length > 3) {
    await page.waitForFunction(
      () => document.querySelector("#queue").options.length >= 3,
    );
    await page.waitForTimeout(800);
    console.log(
      await page.innerText("body"),
      await page.evaluate(() => [
        document.querySelector("video").readyState,
        document.querySelector("video").currentSrc,
      ]),
    );
    await page.click("#next");
    await page.waitForTimeout(450);
    await page.screenshot({ path: "reports/native.png" });
    await page.click("#prev");
    assert.match(await page.innerText("#items"), /Fast caption/);
    assert.match(await page.innerText("#items"), /Black frames/);
    await page.click("#review");
    await page.click("#next");
    await page.click("#forward");
    console.log(await page.innerText("#time"));
    await page.click("#loop");
    await page.waitForTimeout(600);
    assert.ok(
      await page.evaluate(() => !document.querySelector("video").paused),
    );
    await page.click("#loop");
    await page.selectOption("#queue", "1");
    console.log(await page.innerText("#items"));
    assert.match(await page.innerText("#items"), /Silence/);
    await page.selectOption("#queue", "2");
    assert.equal(await page.locator("#items button").count(), 2);
    await page.click("#history");
    await page.click("#records button:last-child");
    console.log(await page.innerText("#diff"));
  } else {
    await page.screenshot({ path: "reports/home.png" });
    await page.click("#profiles");
    await page.selectOption("#preset", "YouTube HD");
    await page.click("#rules .primary");
    console.log(await page.innerText("#notice"));
  }
} finally {
  if (page) console.log(await page.innerText("#notice").catch(() => ""));
  await browser?.close();
  proc.kill();
}
