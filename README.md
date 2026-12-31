# Crosswind

[Open the live planner](https://spotterlabs-six.vercel.app) · [8:30 Loom script](docs/walkthrough.md) · [Mobile view](docs/mobile.png)

Compare weather exposure on three driving routes. Start with Chicago to St. Louis, select a route and click a checkpoint to inspect its arrival forecast. Turn on Weather heatmap to explore the next 48 hours from departure. Departure, checkpoint ETAs and forecast times all use the device time zone shown under the form. City search prioritizes exact matches, with US results first for unqualified names.

For a longer demo, try New York to Los Angeles at 25 miles. Conditions change. The controlled weather test in test_api.py demonstrates load-dependent risk even when all live options are Low.

![Desktop planner](docs/planner.png)

## Local development

Use Python 3.12, uv and Node 22.12+ with npm. From the project root run

```sh
uv venv --python 3.12
uv pip install -r requirements.txt
npm ci
.venv/bin/gunicorn server:application --timeout 60 --threads 4
```

In a second terminal run `npm run dev`. Open the Vite URL. Vite forwards /api to port 8000. Alternatively run `npm run build` before starting Gunicorn to serve both from port 8000. No API keys or database migrations are needed.

## How a trip works

1. React, Tailwind and Leaflet handle the form, route selection, checkpoint details and forecast overlay. GET /api/places?q=Denver uses Open-Meteo city search.
2. POST /api/plan validates coordinates, departure, load in pounds and spacing in miles with Django REST Framework. For example, send the following with a current departure timestamp.

```json
{
  "origin": {"lat": 41.88, "lng": -87.63},
  "destination": {"lat": 38.63, "lng": -90.2},
  "departure": "2026-12-31T12:00:00Z",
  "spacing": 25,
  "load": 32000
}
```

3. OSRM supplies road geometry and segment distances and durations. If alternatives are scarce, the server tries offset waypoints, rejecting excessive detours and near duplicates. The UI reports shortfalls. Checkpoints include both endpoints. Interpolate within road segments using elapsed driving time.
4. The server batches up to 35 locations per Open-Meteo request. Use the nearest UTC forecast hour, rounding half hours up. Rain includes showers. The maximum of wind, rain and snow risk sets the checkpoint level after load adjustments. Missing data fails the comparison.
5. The response includes routes, their exposure in miles by level and a zero-based best index or null. Each checkpoint carries 49 forecast levels. The slider recolors a cached canvas overlay along the road geometry locally. Risk shading uses the worse of the two endpoints for each segment at the selected forecast hour. Switch to Wind to inspect peak endpoint wind in mph. Where roads overlap, the selected route draws last. Arrival markers and the recommendation remain fixed.

## Scoring

| Level | Wind mph | Rain in/hr | Snow in/hr |
|---|---|---|---|
| 0 Low | <25 | <0.10 | <0.5 |
| 1 Moderate | 25 to <35 | 0.10 to <0.25 | 0.5 to <1 |
| 2 High | 35 to <45 | 0.25 to <0.50 | 1 to <2 |
| 3 Severe | 45 to <55 | 0.50 to 1 inclusive | 2 to 3 inclusive |
| 4 No Travel | ≥55 | >1 | >3 |

At 35 to under 45 mph, loads above 40,000 lb raise wind risk to Severe. At 45 to under 55 mph, loads above 30,000 lb raise it to No Travel. Shared precipitation boundaries use the higher category. Each interval takes the worse endpoint risk. Average risk weights scores by interval miles, including the shorter final interval.

**Eligibility is an additional design choice.** The assessment lists four ranking criteria. Before applying them, Crosswind excludes routes with any No Travel checkpoint. If none remain, the driver sees a warning and no recommendation.

**Ranking follows the assessment order.** Minimize Severe miles, then High miles, then average risk, then travel time. The first route wins exact ties.

## Input and display limits

- Load must be a whole number between 0 and 80,000 lb. The upper bound is an application guardrail for this demo. It does not establish a legal cargo allowance or validate vehicle weight.
- If a trip needs more than 360 distinct forecast coordinates, the API suggests the smallest supported wider interval that fits. The driver can accept it with one click. No spacing change happens silently.
- Corridor shading follows the roads between sampled checkpoints. Each segment uses the higher endpoint risk or wind at the chosen hour. The blur is visual. There is no independent weather grid away from the roads.
- The backend samples the full OSRM geometry and computes arrival times and exposure before simplifying the display line with Douglas–Peucker at roughly 30 metres tolerance. Checkpoint coordinates stay intact. If tiles fail, the route overlays can still render and the driver can retry the basemap.

## Verification

```sh
.venv/bin/python -m unittest -v
npm run build
npx playwright install chromium --only-shell
node smoke.mjs
```

The browser check uses the live site by default and saves desktop and mobile screenshots. It exercises three real trips and expects three options for each. It independently checks arrival times, checkpoint risk classification and route ranking against the returned weather and mileage.

| Trip | Checkpoint spacing | What to check |
|---|---|---|
| Chicago to St. Louis | 25 mi | Switch routes, inspect a checkpoint, then scrub the wind forecast to +48 hours without further API requests. |
| New York to Boston | 10 mi | Search by city, edit departure and load, then compare at finer spacing. |
| Denver to Salt Lake City | 50 mi | Check alternative generation through a mountainous corridor and verify the last partial interval. |

The suite also checks the same-city warning, then simulates an upstream failure and an all-blocked response. The Django tests supply known wind changes over time to exercise the full request and scoring flow without depending on today's weather.
Set BASE_URL to target a local server. Public service availability can affect this check.

For desktop Chrome for Testing, mobile WebKit viewport checks, tile outage recovery and long-trip validation, run the following from the project root. The browser tests use external providers and require a network connection.

```sh
npx playwright install chromium webkit
node mobile-check.mjs
node long-trip.mjs
```

## Deployment and limits

Vercel serves the Vite build and routes API requests to the Python WSGI handler in api/index.py. Deploy with `npx vercel deploy --prod` after authenticating. Routes cache for 30 minutes and forecasts for 15 minutes per warm process.

This assessment prototype uses OSRM driving routes, OpenStreetMap tiles and Open-Meteo. It does not validate commercial vehicle restrictions, road closures, rest breaks or live traffic. The blurred heatmap shows the corridor between sampled points. It does not measure off-route weather. Depart within four days and finish within the forecast window. Requests allow up to 360 distinct checkpoints. For production use licensed providers with truck profiles, rate limiting and shared caching.
