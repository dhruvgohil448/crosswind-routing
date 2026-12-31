import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.goto(process.env.BASE_URL || "https://spotterlabs-six.vercel.app");
  await page.locator(".card").first().waitFor({ timeout: 60000 });
  const load = page.getByLabel("Load (lb)");
  await load.fill("999999");
  assert(await load.evaluate((input) => input.validity.rangeOverflow));
  await load.fill("30000");
  for (const [label, name] of [
    ["Origin", "New York, NY"],
    ["Destination", "Los Angeles, CA"],
  ]) {
    await page.getByLabel(label).fill(name);
    await page.locator(".choices button").first().click();
  }
  await page.getByRole("button", { name: "10 mi", exact: true }).click();
  await page.getByRole("button", { name: "Compare routes" }).click();
  const retry = page.getByRole("button", { name: "Compare at 25 mi" });
  await retry.waitFor({ timeout: 60000 });
  const then = Date.now();
  await retry.click();
  await page.locator(".card,[role=alert]").first().waitFor({ timeout: 60000 });
  console.log(
    Date.now() - then,
    (await page.locator("article").innerText()).slice(0, 250),
    await page.locator("[role=alert]").allInnerTexts(),
  );
  assert((await page.locator(".card").count()) > 0);
  assert.equal(await page.locator("[role=alert]").count(), 0);
} finally {
  await browser.close();
}
