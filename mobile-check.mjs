import { chromium, webkit } from "@playwright/test";
import assert from "node:assert/strict";
const base = process.env.BASE_URL || "https://spotterlabs-six.vercel.app";
for (const engine of process.argv.length > 2
  ? process.argv.slice(2)
  : ["chrome", "webkit", "blocked"]) {
  const browser =
    engine === "webkit"
      ? await webkit.launch()
      : await chromium.launch(
          engine === "chrome" ? { channel: "chromium" } : {},
        );
  try {
    const narrow = engine !== "chrome";
    const page = await browser.newPage({
      viewport: { width: narrow ? 375 : 1440, height: narrow ? 812 : 935 },
      isMobile: narrow,
      hasTouch: narrow,
      timezoneId: "Asia/Kolkata",
    });
    page.on("pageerror", (e) => console.log("error", e.message));
    if (engine === "chrome") {
      const res = await page.goto(
        "https://github.com/dhruvgohil448/crosswind-routing",
        { waitUntil: "domcontentloaded" },
      );
      console.log("Anonymous GitHub", res.status(), await page.title());
      assert.equal(res.status(), 200);
    }
    if (engine === "blocked")
      await page.route("https://tile.openstreetmap.org/**", (r) => r.abort());
    await page.goto(base, { waitUntil: "domcontentloaded" });
    await page
      .locator(".card,[role=alert]")
      .first()
      .waitFor({ timeout: 60000 });
    await page.locator(".map").scrollIntoViewIfNeeded();
    const check = async () => {
      await page.waitForTimeout(1300);
      const details = await page.evaluate(() => {
        const rect = (sel) =>
          document.querySelector(sel).getBoundingClientRect();
        const a = rect("input[type=datetime-local]"),
          b = rect("input[type=number]"),
          m = rect(".leaflet-container");
        const canvas = document.querySelector(".leaflet-overlay-pane canvas");
        return {
          width: innerWidth,
          height: m.height,
          tiles: document.querySelectorAll(".leaflet-tile-loaded").length,
          pins: document.querySelectorAll(".pin").length,
          lines:
            !!canvas &&
            canvas
              .getContext("2d")
              .getImageData(0, 0, canvas.width, canvas.height)
              .data.some((x) => x > 0),
          overlap: a.right > b.left && a.bottom > b.top,
          overflow: document.documentElement.scrollWidth > innerWidth,
        };
      });
      console.log(engine, details);
      await page.screenshot({
        path: "/tmp/cw-" + engine + details.width + ".png",
        fullPage: true,
      });
      if (!process.env.AUDIT) {
        assert(
          details.height > 300 &&
            details.pins === 2 &&
            details.lines &&
            !details.overlap &&
            !details.overflow,
        );
        if (engine !== "blocked") assert(details.tiles > 0);
      }
    };
    await check();
    await page.getByRole("button", { name: "Fit routes" }).click();
    await page.getByRole("button", { name: "Weather heatmap" }).click();
    await page.setViewportSize({ width: narrow ? 320 : 1024, height: 800 });
    await check();
    if (!process.env.AUDIT) {
      await page.locator(".corridor canvas").waitFor();
      assert(
        await page.locator(".corridor canvas").evaluate((c) =>
          c
            .getContext("2d")
            .getImageData(0, 0, c.width, c.height)
            .data.some((v) => v > 0),
        ),
      );
      if (engine === "blocked") {
        await page.unroute("https://tile.openstreetmap.org/**");
        await page.locator(".retry-map").click();
        await page.locator(".leaflet-tile-loaded").first().waitFor();
        await page.locator(".retry-map").waitFor({ state: "hidden" });
        console.log("Tiles recovered after retry");
      }
    }
  } finally {
    await browser.close();
  }
}
