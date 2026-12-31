# Crosswind · Loom recording script

**Target length: 8 minutes 30 seconds.** Read only the quoted paragraphs. Follow the bold screen cues silently. Pause after clicks so the reviewer can see the result. The time marks include room to switch windows.

## Set up before you record

1. Open [the hosted planner](https://spotterlabs-six.vercel.app) in Chrome. Use a desktop window wide enough to see both the form and map. Hide bookmarks and notifications. Share the app, editor and terminal. Keep these notes on a phone or second screen.
2. Rehearse Chicago, IL to St. Louis, MO at 32,000 lb and 25 mi. Choose a future departure about an hour away in the displayed time zone. Confirm the map loads. Read the recommendation and choose a checkpoint away from overlapping roads. Write down its mile, ETA, wind and risk. Use live values if they change.
3. If that trip has fewer than three routes, try New York, NY to Boston, MA at 10 mi, or Denver, CO to Salt Lake City, UT at 50 mi. Use the actual cities and spacing in your opening. Keep one successful comparison open in a backup tab.
4. Prepare Chrome DevTools → Network → Fetch/XHR. Dock it at the bottom or use a separate window. Clear the text filter. Close DevTools until the forecast demo.
5. Open the project in your editor. Increase the font size to 17–19 px. Pin **server.py**, **engine.py**, **src/main.tsx** and **test_api.py**. In VS Code on Mac, Control+G jumps to a line. Line numbers below match the reviewed build. Function names are the fallback.
6. In a terminal at the project root, type the command below. Leave it ready to run. Keep secrets and account settings off screen.

```sh
.venv/bin/python -m unittest -v
```

## 0:00–0:30 | Start with the driver's question

**Show** the loaded planner. Keep the route cards and map visible. Trace the road from A to B with the cursor.

> Hi, I’m Dhruv Gohil. This is Crosswind, my weather-aware truck routing app for Spotter Labs.
>
> Imagine a driver leaving Chicago for St. Louis. The weather looks fine here, but what happens if strong winds reach the highway three hours into the trip? And would the answer change with a heavier load?
>
> I’ll show you how the app makes that decision, then I’ll show you how I tested it.

## 0:30–1:15 | Build a real trip

**Show** the origin field. Type Chicago and choose Chicago, Illinois, US. Keep St. Louis as the destination. Point to the time zone, departure and weight. Select 25 mi and click **Compare routes** once.

> The driver starts by choosing two places. I use Open-Meteo’s place search so the backend receives coordinates for the selected city. That matters when several places share the same name.
>
> I’m leaving about an hour from now with thirty-two thousand pounds. The time shown here is my browser’s local time. The app converts it to UTC before matching the trip to the forecast.
>
> I can sample every ten, twenty-five or fifty miles. Ten gives finer detail but requires more forecast locations. I’ll use twenty-five for this trip.

**Pause** while the comparison finishes. If no new request is needed, keep the original results and move on.

## 1:15–2:05 | Read the map and inspect a checkpoint

**Show** the route options. Click a different route using the map tabs. Click a dot in the middle of its solid line. Pause on the popup. Replace the bracketed words with the displayed values.

> Each option shows distance, driving time, arrival time and how many miles fall into each risk category. The solid line is the selected route. The dashed lines let me compare where the alternatives diverge.
>
> Here at mile [mile], the truck is expected at [time]. The forecast wind is [wind] miles per hour, and the risk is [risk]. Rain and snow are both shown in inches per hour.
>
> The important detail is that this forecast is for when the truck reaches this point. A checkpoint farther down the road can use a different forecast hour.

**Close** the popup. Expand the checkpoint list below the route cards.

> I can also scan the same information in order here. That’s especially useful when the dots are close together on a phone.

## 2:05–2:55 | Explain the actual recommendation

**Show** the recommended route, its exposure bar and the “Why Route” explanation. Read exactly one of the next two options.

**If the risk scores tie:**

> The recommendation here comes down to travel time. The leading routes tie on severe miles, high-risk miles and average risk. Only then does the faster trip win.

**If the risk scores differ:**

> Route [number] wins here. The deciding factor is [metric from the explanation]. This route has [value], compared with [other value] for the closest remaining alternative.

**Continue** with the same illustrative example in either case. Point at the exposure bars.

> To explain why that order matters, suppose one route takes five hours and has ten severe miles. Another takes five hours and twenty minutes with zero severe miles. If both are eligible, the second route wins.
>
> I added an eligibility check before the four ranking criteria. A single No Travel checkpoint rules out that route. If every route is blocked, the app warns the driver and leaves the recommendation empty.

## 2:55–3:55 | Prove the timeline works without extra requests

**Show** the map. Click **Weather heatmap**, choose **Risk** and start at +0. Open DevTools → Network → Fetch/XHR. Clear the request log after the trip finishes loading. Keep the slider visible.

> There are two different questions on this map. The dots show what the truck is expected to encounter as it moves. The shading follows the road between checkpoints at one selected hour. Each segment takes the worse endpoint. The blur doesn’t imply that I sampled a grid off the road.

**Drag** to +24, then +48. Switch to **Wind**. Move back toward +0 and point at the peak wind value. If the risk colors stay the same, use the next sentence.

> Wind speed can change without crossing a risk threshold, so I can switch to the wind layer to see those smaller changes.

**Point** to the filtered Network panel. If unrelated requests appear, filter to /api/plan.

> Watch the request log as I scrub. There’s no new trip request. The initial response contains forty-nine hourly values per checkpoint for each layer, including both endpoints from zero through forty-eight.
>
> The browser recolors the existing map segments locally. The recommendation stays tied to the departure I submitted. To evaluate a different departure, I’d change the form and compare again.

**Close** DevTools. Turn off the heatmap.

## 3:55–4:45 | Trace the request through the stack

**Switch** to server.py. Show Trip around line 38, then analyze around line 251. Jump to roads around line 90.

> I used React with TypeScript for the interactive UI, Tailwind for layout, and Leaflet for the map. Django REST Framework validates the trip and runs the calculations. That keeps the scoring rules in one place where I can test them independently.
>
> The main request is a POST to API slash plan. It takes the two coordinates, departure, load and spacing.
>
> OSRM supplies the road geometry, distances and travel times. If it returns too few alternatives, I try intermediate waypoints. I filter out near duplicates and excessive detours. If there are still fewer than three distinct routes, the UI tells the driver how many were available.

## 4:45–5:40 | Show how distance becomes arrival time

**Show** engine.py → sample, around line 20. Highlight the cumulative distance and duration arrays, then the fraction and ETA calculation. Switch to server.py → plan, around lines 223–245.

> Here’s how I place a checkpoint. I accumulate road distance and driving time separately. Then I find the road segment that contains the next mileage target.
>
> For example, suppose the truck reaches mile twenty at ten o’clock and mile thirty at ten twenty. A checkpoint at mile twenty-five is halfway through that segment, so its estimated arrival is ten ten.
>
> That calculation uses the timing of that part of the road. It lets a slow city section and a faster highway section contribute different amounts of time.
>
> I include both endpoints, even when the last stretch is shorter than the selected spacing. Then I match each arrival to the nearest hourly forecast in UTC. Half past the hour rounds up.

## 5:40–6:40 | Defend the risk and ranking decisions

**Show** engine.py → risk, line 9. Point to the load comparisons and max. Scroll to summarize and recommend, lines 59–78.

> I score wind, rain and snow separately on a scale from zero to four. The highest category wins, so calm wind can’t cancel out severe snow.
>
> At forty-five miles per hour, exactly thirty thousand pounds is Severe. At thirty thousand and one pounds, it becomes No Travel. At fifty-five miles per hour, every load is blocked.
>
> The assessment has overlapping rain and snow boundaries. I chose the higher category at shared thresholds. For example, exactly a quarter inch of rain per hour is High.
>
> Between two checkpoints, I assign the worse endpoint risk to the interval. That’s a conservative estimate. I weight the average by actual miles, so a two-mile final stretch doesn’t count as much as a full twenty-five-mile stretch.
>
> Here’s the ranking key. Python compares severe miles first, then high miles, then average risk, and finally time. That makes the decision easy to explain and test.

## 6:40–7:35 | Prove the load rule with a repeatable test

**Show** test_api.py around lines 47–76. Highlight the forecast values, then the two arrays and provider.assert_called_once(). Run the prepared terminal command. Leave the result visible.

> Today’s forecast may be calm, so I use a controlled example to prove the load rule. This test sends a request through Django with simulated road and weather data.
>
> Wind starts calm, rises to thirty-five miles per hour after one hour, and reaches forty-five after two hours.
>
> At thirty thousand pounds the checkpoints are Low, High and Severe. Now I change only the load to forty thousand and one pounds. The same checkpoints become Low, Severe and No Travel. There’s only one route in this test, so the recommendation becomes empty.
>
> The last assertion checks that the forecast provider was called just once. We reused the weather and recalculated the risk.

**Only if the terminal shows OK, read the count from the live result:**

> All [count] tests passed. They also cover precipitation boundaries, route ordering, time zones and missing forecasts.

## 7:35–8:05 | Explain performance and deployment

**Show** server.py → forecasts around line 142 and the cache lookup around line 224. Briefly show src/main.tsx → bands around line 353.

> I batch up to thirty-five forecast locations per request. Routes are cached for thirty minutes and forecasts for fifteen, within a warm server process. Those caches can disappear on a cold start.
>
> I simplify only the display line after scoring. Here the React component keeps the Leaflet segments and changes their colors when the slider moves. Vercel serves the frontend and the Django API on the same domain.

## 8:05–8:30 | Close with the engineering boundary

**Return** to the live planner. Select the recommended route, click **Fit routes**, and leave the full map visible. Stop speaking for two seconds before ending the recording.

> The main limitation is that OSRM uses a general driving profile. It doesn’t verify truck clearances, commercial restrictions or live road closures. For production, I’d start with truck-specific routing and a shared forecast cache.
>
> What the driver gets today is a comparison they can inspect, down to the mile, the expected arrival time and the weather behind the recommendation. Thanks for watching.

---

## Backup lines · use only if needed

For a second live example, preload New York to Los Angeles at 25 mi. It can take longer to fetch. Inspect the actual risk bands before choosing this example. Keep the controlled test regardless of conditions.

- **All routes show Low.** “Today the forecast stays inside the Low band. I’ll switch to Wind so you can see the underlying variation, then use a controlled test to show a blocked route.”
- **Every option is blocked.** “There’s no recommended route at this departure. Every option has at least one No Travel checkpoint. I’d compare a later departure before making a decision.” Skip the winning-route narration.
- **Only one or two routes appear.** “The routing provider returned fewer distinct options for this pair. I’m showing what’s available and flagging the shortfall.” Switch to the rehearsed backup trip.
- **A provider fails.** “The comparison couldn’t get complete data, so the app reports an error. I’ll use a trip I loaded earlier to show the results.” Use the backup tab and identify it as previously loaded. If it also fails, pause recording and retry later.
- **The Network panel shows map tiles.** “Those are basemap images. I’ll filter to the planning endpoint to isolate the forecast comparison.” Filter to /api/plan, clear and scrub again.
- **A test fails.** Stop and investigate. Only claim the results visible in the terminal.

## Interview notes · keep off camera

| If asked | Answer |
|---|---|
| Why use the highest risk? | A single severe hazard matters even when the other two measurements are low. Taking an average across hazards could hide it. |
| Why use bisect_right? | It counts how many ordered thresholds a value reaches. Exactly 35 mph goes into High. Separate strict checks preserve the rain and snow No Travel limits. |
| What are the exact load rules? | Wind from 35 to under 45 mph becomes Severe above 40,000 lb. From 45 to under 55 mph it becomes No Travel above 30,000 lb. At 55 mph or above, every load is blocked. |
| Why is exactly 1 inch of rain Severe? | The PDF says greater than 1 for No Travel. Snow similarly has to exceed 3 inches per hour. |
| Why use route miles instead of counting dots? | The final interval can be short. Miles also make the comparison less sensitive to how many checkpoints are requested. Finer spacing can still reveal hazards that wider sampling misses. |
| Why are some heatmap colors different from the dots? | A segment uses the worse endpoint at a single slider hour. Each dot uses its own arrival hour. Overlapping roads draw the selected route last. The blur is visual and conveys no measurement away from the road. |
| What does the server return? | A routes array with geometry, ETA checkpoints, hourly risk and wind, miles by category, average risk and duration. The best field is a zero-based index or null. |
| How do you handle provider limits? | The app limits trips to 360 distinct forecast coordinates, accepts departures up to four days ahead, and checks a seven-day forecast horizon. It rejects incomplete trip forecasts. |
| How do you decide whether roads are duplicates? | The heuristic rejects candidates sharing more than 94% of the smaller route’s unique geometry vertices. It also rejects candidates longer than 1.55 times the first accepted distance. This approximates overlap and can miss roads sampled differently. |
| Why cap the load at 80,000 lb? | It catches obvious input errors in this demo. It does not check axle weights or establish a legal payload. |
| How do you shrink the response? | Douglas–Peucker removes redundant display vertices after scoring. The app remaps the checkpoint indices to that simplified line for the heatmap. |
| Why no database? | A comparison can be calculated from the submitted trip and current provider data. Saved trips and audit history would introduce a persistence requirement. |
| What is covered end to end? | The separate Playwright script exercises three live city pairs at 10, 25 and 50 miles, checks the scoring and ETAs, resizes the viewport, and simulates provider failure and all-blocked results. The Python tests are a separate suite. |
| What would you improve first? | Validate truck restrictions, account for breaks and live traffic, add shared caching and provider monitoring, and validate the sampling assumptions against observed conditions. |
