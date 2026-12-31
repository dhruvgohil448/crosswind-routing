import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 960 },
  });
  let calls = 0;
  page.on("pageerror", console.error);
  page.on("request", (r) => {
    if (r.url().includes("/api/")) calls++;
  });
  page.on("response", async (r) => {
    if (r.url().includes("/api/"))
      console.log(r.status(), (await r.text()).slice(0, 160));
  });
  await page.goto(process.env.BASE_URL || "https://spotterlabs-six.vercel.app");
  await page.locator(".card,[role=alert]").first().waitFor({ timeout: 60000 });
  console.log((await page.locator("article").innerText()).slice(0, 320));
  await page.screenshot({ path: "docs/planner.png" });
  assert.equal(await page.locator(".card").count(), 3);
  await page.locator(".card").nth(1).click();
  await page.getByText("Weather heatmap").click();
  const before = calls;
  await page.getByRole("slider").press("End");
  await page.getByText("Forecast · +48h").waitFor();
  assert.equal(calls, before);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(600);
  await page.screenshot({ path: "docs/mobile.png", fullPage: true });
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page.getByLabel("Origin").fill("Denver");
  await page.locator(".choices button").first().click();
  console.log("search and slider passed");
} finally {
  await browser.close();
}
