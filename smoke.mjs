import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 960 },
    timezoneId: "America/Chicago",
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  let calls = 0;
  page.on("request", (r) => {
    if (r.url().includes("/api/")) calls++;
  });
  const waitPlan = () =>
    page.waitForResponse((r) => r.url().endsWith("/api/plan"), {
      timeout: 60000,
    });
  const initial = waitPlan();
  await page.goto(process.env.BASE_URL || "https://spotterlabs-six.vercel.app");
  async function check(request, spacing) {
    const res = await request;
    assert.equal(res.status(), 200, (await res.text()).slice(0, 100));
    const data = await res.json();
    assert.equal(data.routes.length, 3);
    const submitted = res.request().postDataJSON();
    assert.equal(submitted.spacing, spacing);
    const ordered = data.routes
      .filter((r) => r.exposure[4] === 0)
      .sort(
        (a, b) =>
          a.exposure[3] - b.exposure[3] ||
          a.exposure[2] - b.exposure[2] ||
          a.average - b.average ||
          a.hours - b.hours,
      );
    assert.equal(
      data.best,
      ordered.length ? data.routes.indexOf(ordered[0]) : null,
    );
    assert.equal(new Set(data.routes.map((r) => r.miles)).size, 3);
    for (const r of data.routes) {
      assert.equal(
        Date.parse(r.points[0].eta),
        Date.parse(submitted.departure),
      );
      assert(
        Math.abs(
          Date.parse(r.points.at(-1).eta) -
            Date.parse(submitted.departure) -
            r.hours * 3600000,
        ) < 2,
      );
      assert(Math.abs(r.exposure.reduce((x, y) => x + y) - r.miles) < 0.001);
      assert(Math.abs(r.points.at(-1).mile - r.miles) < 0.001);
      for (const [i, p] of r.points.entries()) {
        if (i < r.points.length - 1)
          assert(Math.abs(p.mile - i * spacing) < 0.001);
        if (i) assert(Date.parse(p.eta) > Date.parse(r.points[i - 1].eta));
        const load = Number(submitted.load);
        const wind =
          p.wind >= 55 || (p.wind >= 45 && load > 30000)
            ? 4
            : p.wind >= 45 || (p.wind >= 35 && load > 40000)
              ? 3
              : p.wind >= 35
                ? 2
                : p.wind >= 25
                  ? 1
                  : 0;
        const rain =
          p.rain > 1
            ? 4
            : p.rain >= 0.5
              ? 3
              : p.rain >= 0.25
                ? 2
                : p.rain >= 0.1
                  ? 1
                  : 0;
        const snow =
          p.snow > 3
            ? 4
            : p.snow >= 2
              ? 3
              : p.snow >= 1
                ? 2
                : p.snow >= 0.5
                  ? 1
                  : 0;
        assert.equal(p.risk, Math.max(wind, rain, snow));
        assert.equal(p.heat.length, 49);
        assert.equal(p.winds.length, 49);
      }
    }
    await page.locator(".card").nth(2).waitFor();
    console.log(
      spacing,
      "mi:",
      data.routes.map((r) => Math.round(r.miles)),
      "best",
      data.best,
    );
    return data;
  }
  const sample = await check(initial, 25);
  await page.waitForTimeout(900);
  await page.screenshot({ path: "docs/planner.png" });
  await page.locator(".card").nth(1).click();
  await page
    .locator(".route-tabs button[aria-pressed=true]")
    .getByText("Route 2", { exact: false })
    .waitFor();
  await page.locator("summary").click();
  assert.equal(
    await page.locator(".checkpoint").count(),
    sample.routes[1].points.length,
  );
  await page.locator("summary").click();
  // The first dot is anchored below the origin flag.
  const pin = await page.locator(".pin").first().boundingBox();
  await page.mouse.click(pin.x + 14, pin.y + 36);
  await page
    .locator(".leaflet-popup-content")
    .getByText(/Wind/)
    .waitFor({ timeout: 3000 });
  await page.locator(".leaflet-popup-close-button").click();
  const btn = (name) => page.getByRole("button", { name, exact: true });
  await btn("Weather heatmap").click();
  await btn("Wind").click();
  const before = calls;
  const slider = page.getByRole("slider");
  for (let i = 1; i <= 48; i++) await slider.press("ArrowRight");
  await page.getByText("Forecast · +48h").waitFor();
  assert.equal(calls, before);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(1100);
  await page.screenshot({ path: "docs/mobile.png", fullPage: true });
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  const box = await page.locator(".map").boundingBox();
  const legend = await page.locator(".legend").boundingBox();
  for (const flag of await page.locator(".pin").all()) {
    const f = await flag.boundingBox();
    assert(
      f.x > box.x &&
        f.x + 28 < box.x + box.width &&
        f.y > box.y &&
        f.y + 36 < legend.y,
      JSON.stringify({ f, box, legend }),
    );
  }
  await btn("Risk").click();
  await btn("Weather heatmap").click();
  await btn("Swap locations").click();
  assert.equal(await page.getByLabel("Origin").inputValue(), "St. Louis, MO");
  async function city(label, q) {
    const input = page.getByLabel(label);
    await input.fill(q);
    await page.locator(".choices button").first().waitFor();
    await input.press("Enter");
  }
  async function compare(spacing) {
    await btn(spacing + " mi").click();
    const response = waitPlan();
    await btn("Compare routes").click();
    await check(response, spacing);
  }
  await city("Origin", "New York, NY");
  await city("Destination", "Boston, MA");
  await page.getByLabel("Load (lb)").fill("40001");
  const departure = page.locator('input[type="datetime-local"]');
  const start = await departure.inputValue();
  await departure.fill(
    start.slice(0, 14) + (start.slice(-2) === "30" ? "45" : "30"),
  );
  await compare(10);
  await city("Origin", "Denver, CO");
  await city("Destination", "Salt Lake City, UT");
  await compare(50);
  await city("Origin", "Salt Lake City, UT");
  await btn("Compare routes").click();
  await page.getByText(/Choose different cities/).waitFor();
  await city("Origin", "Denver, CO");
  // Exercise provider failure and an all-blocked response without depending on today's weather.
  await page.route(
    "**/api/plan",
    (route) =>
      route.fulfill({ status: 502, json: { error: "Forecast unavailable" } }),
    { times: 1 },
  );
  await btn("Compare routes").click();
  await page.getByText("Forecast unavailable").waitFor();
  assert.equal(await page.locator(".card").count(), 0);
  sample.best = null;
  for (const r of sample.routes) {
    r.exposure = [0, 0, 0, 0, r.miles];
    r.average = 4;
    for (const p of r.points) p.risk = 4;
  }
  await page.route("**/api/plan", (route) => route.fulfill({ json: sample }), {
    times: 1,
  });
  await btn("Compare routes").click();
  await page.getByText(/No travel on every route/).waitFor();
  assert.equal(await page.getByText("Recommended").count(), 0);
  assert.deepEqual(errors, []);
  console.log(
    "Desktop, mobile, map, hourly timeline, form, errors and blocked routes passed",
  );
} finally {
  await browser.close();
}
