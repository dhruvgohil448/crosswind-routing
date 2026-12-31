# Six-minute Loom walkthrough

Before recording, open the deployed planner and the test suite. Check that the demo corridor returns three options. Weather varies, so describe the observed conditions.

## 0:00–0:45 · Driver decision
Show the Chicago to St. Louis trip. Explain why conditions when the truck reaches a checkpoint matter. Point out the departure time zone, load in pounds and spacing choices.

## 0:45–1:45 · Compare routes
Select another card. Use the map tabs to switch routes. The selected route is solid and alternatives are dashed. Show total mileage, travel time and arrival. Expand the checkpoint list. Click a checkpoint and read the wind, snow and rain alongside the ETA. Explain how OSRM segment durations account for different speeds.

## 1:45–2:45 · Explain the recommendation
Compare the exposure bars. Walk through Severe miles, High miles, average risk and time in order. If all routes are Low, point out why time breaks the tie. Explain the conservative interval rule and the all-blocked warning.

## 2:45–3:40 · Show a boundary case
Open test_engine.py and run the tests. At 45 mph, compare 30,000 lb with 30,001 lb. Show why the first is Severe and the second blocks travel. Show the 55 mph override.

## 3:40–4:40 · Forecast timeline
Enable the heatmap, open the network panel filtered to Fetch/XHR and drag to +24 and +48 hours. Explain that the shaded forecast changes independently of the arrival markers. Switch from Risk to Wind and compare peak wind even if all checkpoints are Low. Point out the absence of new forecast requests.

## 4:40–5:35 · Implementation
Show server.py and engine.py. Explain batched forecasts, time conversion, cached results and the response shape. Show how the app handles fewer alternatives and missing forecasts.

## 5:35–6:00 · Limitations
Explain the general driving profile and public service limits. Describe truck-specific routing and commercial forecast coverage as next steps. End on the recommended route.
