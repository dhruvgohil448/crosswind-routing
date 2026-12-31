import { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import {
  Truck,
  ArrowDownUp,
  Route as Road,
  Wind,
  Clock3,
  ShieldCheck,
  Layers,
  LocateFixed,
  ArrowRight,
  LoaderCircle,
  MapPin,
} from "lucide-react";
import "./style.css";
type Place = { name: string; lat: number; lng: number };
type Point = {
  lat: number;
  lng: number;
  mile: number;
  vertex: number;
  eta: string;
  wind: number;
  rain: number;
  snow: number;
  risk: number;
  heat: number[];
  winds: number[];
};
type Route = {
  line: L.LatLngTuple[];
  points: Point[];
  miles: number;
  hours: number;
  average: number;
  exposure: number[];
};
type Result = {
  routes: Route[];
  best: number | null;
  start: string;
  trip: string;
};
const names = ["Low", "Moderate", "High", "Severe", "No travel"],
  colors = ["#129969", "#e5b21b", "#ed7b27", "#df3945", "#752470"];
const chicago = { name: "Chicago, IL", lat: 41.88, lng: -87.63 },
  stl = { name: "St. Louis, MO", lat: 38.63, lng: -90.2 };
const local = (date: Date) =>
  new Date(+date - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
const dateLabel = (d: string | number) =>
  new Date(d).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
const duration = (hours: number) =>
  Math.floor(Math.round(hours * 60) / 60) +
  "h " +
  (Math.round(hours * 60) % 60) +
  "m";
function reason(routes: Route[], best: Route) {
  const other = routes.filter((r) => r !== best && !r.exposure[4]);
  if (!other.length)
    return routes.length === 1
      ? "Only one route was available."
      : "Every other route has a No Travel checkpoint.";
  const metrics: [(r: Route) => number, string][] = [
    [(r) => r.exposure[3], "severe miles"],
    [(r) => r.exposure[2], "high-risk miles"],
    [(r) => r.average, "average risk"],
    [(r) => r.hours, "travel time"],
  ];
  let tied = other;
  for (const [metric, label] of metrics) {
    const next = tied.filter((r) => metric(r) === metric(best));
    if (!next.length) {
      const runner = Math.min(...tied.map(metric));
      if (label === "travel time")
        return (
          "Risk scores tie. This route takes " +
          duration(best.hours) +
          " versus " +
          duration(runner) +
          " for the next fastest eligible route."
        );
      return (
        "Lowest " +
        label +
        " among remaining routes (" +
        metric(best).toFixed(2) +
        " vs " +
        runner.toFixed(2) +
        ")."
      );
    }
    tied = next;
  }
  return "The top options tie on exposure, average risk and time.";
}
function Search({
  label,
  value,
  set,
}: {
  label: string;
  value: Place;
  set: (p: Place) => void;
}) {
  const [open, show] = useState(false),
    [index, highlight] = useState(0);
  const [items, list] = useState<Place[]>([]),
    [msg, status] = useState("");
  useEffect(() => {
    list([]);
    highlight(0);
    status("");
    if (Number.isFinite(value.lat) || value.name.trim().length < 2) return;
    const abort = new AbortController();
    const id = setTimeout(async () => {
      try {
        status("Searching…");
        const res = await fetch(
          "/api/places?q=" + encodeURIComponent(value.name),
          { signal: abort.signal },
        );
        if (!res.ok) throw Error();
        const data = await res.json();
        list(data);
        status(data.length ? "" : "No city found");
      } catch {
        if (!abort.signal.aborted) status("Search unavailable. Try again.");
      }
    }, 350);
    return () => {
      clearTimeout(id);
      abort.abort();
    };
  }, [value]);
  return (
    <div
      className="search"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) show(false);
      }}
    >
      <label>
        {label}
        <input
          required
          value={value.name}
          autoComplete="off"
          onFocus={(e) => {
            e.target.select();
            show(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") show(false);
            if (!items.length || !open) return;
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              highlight(
                (index + (e.key === "ArrowDown" ? 1 : -1) + items.length) %
                  items.length,
              );
            }
            if (e.key === "Enter") {
              e.preventDefault();
              set(items[index]);
              show(false);
            }
          }}
          onChange={(e) => {
            show(true);
            set({ lat: NaN, lng: NaN, name: e.target.value });
          }}
        />
      </label>
      {open && (items.length > 0 || msg) && (
        <div className="choices">
          {msg}
          {items.map((p, i) => (
            <button
              key={i}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              className={index === i ? "highlight" : ""}
              onClick={() => {
                set(p);
                show(false);
              }}
            >
              {p.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
function MapView({
  data,
  selected,
  select,
}: {
  data?: Result;
  selected: number;
  select: (i: number) => void;
}) {
  const el = useRef<HTMLDivElement>(null),
    map = useRef<L.Map | null>(null);
  const [wind, setWind] = useState(false);
  const [heat, toggle] = useState(false),
    [hour, slide] = useState(0);
  const tiles = useRef<L.TileLayer | null>(null);
  const [tileError, tileStatus] = useState(false);
  function fit() {
    const m = map.current;
    if (!m || !el.current?.clientWidth || !el.current.clientHeight) return;
    m.invalidateSize({ animate: false, pan: false });
    if (data)
      map.current?.fitBounds(
        L.latLngBounds(data.routes.flatMap((r) => r.line)),
        {
          animate: false,
          paddingTopLeft: [36, 100],
          paddingBottomRight: [36, heat ? (wind ? 275 : 245) : 145],
        },
      );
  }
  useEffect(() => {
    const m = L.map(el.current!, {
      zoomControl: false,
      zoomSnap: 0.25,
      preferCanvas: true,
    }).setView([40.2, -89], 7);
    map.current = m;
    m.createPane("forecast").classList.add("corridor");
    const layer = L.tileLayer(
      "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
      {
        attribution:
          '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
        maxZoom: 19,
      },
    ).addTo(m);
    tiles.current = layer;
    layer.on("tileerror", () => tileStatus(true));
    layer.on("load", () =>
      tileStatus(
        !layer.getContainer()?.querySelector("img.leaflet-tile-loaded"),
      ),
    );
    L.control.zoom({ position: "topright" }).addTo(m);

    return () => {
      m.remove();
      map.current = null;
      tiles.current = null;
    };
  }, []);
  useEffect(() => {
    fit();
    slide(0);
  }, [data]);
  useEffect(() => {
    let frame = 0;
    function refresh() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(fit);
    }
    const observer = new ResizeObserver(refresh);
    observer.observe(el.current!);
    window.addEventListener("pageshow", refresh);
    document.addEventListener("visibilitychange", refresh);
    refresh();
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener("pageshow", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [heat, data, wind]);
  useEffect(() => {
    if (!data) return;
    const m = map.current!,
      g = L.layerGroup().addTo(m);
    const active = data.routes[selected];
    const ink = ["#2455dc", "#7954b3", "#166d78"];
    data.routes.forEach((r, i) => {
      if (i === selected) return;
      L.polyline(r.line, {
        color: ink[i],
        weight: 5,
        opacity: 0.82,
        dashArray: "9 5",
      })
        .on("click", () => select(i))
        .bindTooltip("Route " + (i + 1))
        .addTo(g);
    });
    L.polyline(active.line, { color: "white", weight: 9 }).addTo(g);
    L.polyline(active.line, { color: ink[selected], weight: 5 }).addTo(g);
    active.points.forEach((p, i) => {
      L.circleMarker([p.lat, p.lng], {
        radius: 6,
        bubblingMouseEvents: false,
        weight: 2,
        color: "white",
        fillColor: colors[p.risk],
        fillOpacity: 1,
      })
        .bindPopup(
          "<b>Route " +
            (selected + 1) +
            " · Mile " +
            p.mile.toFixed(1) +
            " · " +
            names[p.risk] +
            "</b><br>ETA " +
            dateLabel(p.eta) +
            "<br>Wind " +
            p.wind +
            " mph<br>Rain " +
            p.rain.toFixed(3) +
            " in/hr<br>Snow " +
            p.snow.toFixed(3) +
            " in/hr",
          {
            autoPanPaddingBottomRight: L.point(20, heat ? 220 : 130),
            autoPanPaddingTopLeft: L.point(20, 70),
          },
        )
        .addTo(g);
      if (!i || i === active.points.length - 1)
        L.marker([p.lat, p.lng], {
          interactive: false,
          icon: L.divIcon({
            className: "pin",
            html: i ? "B" : "A",
            iconSize: [28, 28],
            iconAnchor: [14, 36],
          }),
        }).addTo(g);
    });
    return () => {
      g.remove();
    };
  }, [selected, data, heat]);
  const bands = useRef<{ path: L.Polyline; a: Point; b: Point }[]>([]);
  useEffect(() => {
    if (!heat || !data) return;
    const m = map.current!,
      layer = L.layerGroup().addTo(m);
    for (const route of [
      ...data.routes.filter((_, i) => i !== selected),
      data.routes[selected],
    ]) {
      for (let i = 1; i < route.points.length; i++) {
        const a = route.points[i - 1],
          b = route.points[i];
        const path = L.polyline(
          [
            [a.lat, a.lng],
            ...route.line.slice(a.vertex, b.vertex),
            [b.lat, b.lng],
          ],
          {
            pane: "forecast",
            weight: 42,
            opacity: 1,
            interactive: false,
          },
        ).addTo(layer);
        bands.current.push({ path, a, b });
      }
    }
    return () => {
      layer.remove();
      bands.current = [];
    };
  }, [heat, data, selected]);
  useEffect(() => {
    for (const { path, a, b } of bands.current) {
      const peak = Math.max(a.winds[hour], b.winds[hour]);
      const color = wind
        ? "hsl(" + Math.max(0, 210 - peak * 6) + " 95% 45%)"
        : colors[Math.max(a.heat[hour], b.heat[hour])];
      if (path.options.color !== color) path.setStyle({ color });
    }
  }, [heat, data, hour, wind, selected]);
  return (
    <section className="map">
      <div ref={el} className="map-surface" />
      {tileError && (
        <button
          type="button"
          className="retry-map"
          onClick={() => {
            tileStatus(false);
            tiles.current?.redraw();
            fit();
          }}
        >
          Map tiles unavailable · Retry
        </button>
      )}
      <div className="tools">
        <button
          disabled={!data}
          onClick={() => toggle(!heat)}
          aria-pressed={heat}
        >
          <Layers size={17} />
          Weather heatmap
        </button>
        <button
          disabled={!data}
          onClick={() => {
            fit();
            if (tileError) tiles.current?.redraw();
          }}
          aria-label="Fit routes"
        >
          <LocateFixed size={18} />
        </button>
      </div>
      <div className="legend">
        {data && (
          <div className="route-tabs">
            {data.routes.map((r, i) => (
              <button
                key={i}
                aria-pressed={selected === i}
                onClick={() => select(i)}
              >
                <b>
                  <i
                    style={{ background: ["#2455dc", "#7954b3", "#166d78"][i] }}
                  />
                  Route {i + 1}
                  {data.best === i ? " ★" : ""}
                </b>
                <span>
                  {duration(r.hours)} · {Math.round(r.miles)} mi
                </span>
              </button>
            ))}
          </div>
        )}
        {data && heat && (
          <>
            <div className="flex justify-between">
              <b>Forecast · +{hour}h</b>
              {dateLabel(+new Date(data.start) + hour * 3600000)}
            </div>
            <input
              aria-label="Forecast hours from departure"
              type="range"
              min="0"
              max="48"
              value={hour}
              onChange={(e) => slide(+e.target.value)}
            />
            <div className="flex justify-between text-slate-500">
              <span>Departure</span>
              <span>+24h</span>
              <span>+48h</span>
            </div>
            <div className="layer-switch">
              <button aria-pressed={!wind} onClick={() => setWind(false)}>
                Risk
              </button>
              <button aria-pressed={wind} onClick={() => setWind(true)}>
                Wind
              </button>
              <span>
                {wind
                  ? "Peak wind " +
                    Math.max(
                      ...data.routes[selected].points.map((p) => p.winds[hour]),
                    ) +
                    " mph"
                  : "Segments at slider time · Dots at ETA"}
              </span>
            </div>
            {wind && (
              <div className="windscale">
                0 mph <span>35+ mph</span>
              </div>
            )}
          </>
        )}
        <div className="flex flex-wrap justify-between gap-2">
          {names.map((n, i) => (
            <span key={n}>
              <i style={{ background: colors[i] }} />
              {n}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}
function App() {
  const [a, A] = useState(chicago),
    [b, B] = useState(stl),
    [start, S] = useState(local(new Date(Date.now() + 3600000))),
    [load, W] = useState("32000"),
    [spacing, D] = useState(25);
  const [data, set] = useState<Result>(),
    [busy, working] = useState(false),
    [error, warn] = useState(""),
    [selected, select] = useState(0);
  const [suggestion, suggest] = useState<number | null>(null);
  const tripKey = (interval: number) =>
    JSON.stringify({
      origin: a,
      destination: b,
      departure: start,
      load,
      spacing: interval,
    });
  const trip = tripKey(spacing);
  useEffect(() => {
    warn("");
    suggest(null);
  }, [trip]);
  async function run(interval = spacing) {
    if (busy) return;
    if (a.lat === b.lat && a.lng === b.lng) {
      warn("Choose different cities for origin and destination.");
      return;
    }
    if (!Number.isFinite(a.lat + b.lat)) {
      warn("Select each city from the search results.");
      return;
    }
    working(true);
    suggest(null);
    warn("");
    try {
      const res = await fetch("/api/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          origin: a,
          destination: b,
          departure: new Date(start).toISOString(),
          load,
          spacing: interval,
        }),
        signal: AbortSignal.timeout(55000),
      });
      const x = await res.json();
      if (!res.ok) {
        suggest(x.suggested_spacing ?? null);
        throw Error(x.error || "Please retry.");
      }
      select(x.best ?? 0);
      set({
        ...x,
        start,
        trip: tripKey(interval),
      });
    } catch (e) {
      set(undefined);
      select(0);
      warn(
        e instanceof Error && !(e instanceof SyntaxError)
          ? e.message
          : "Service unavailable. Try again.",
      );
    } finally {
      working(false);
    }
  }
  useEffect(() => {
    run();
  }, []);
  const best = data && data.best !== null ? data.routes[data.best] : null;
  return (
    <>
      <header>
        <div className="logo">
          <Truck size={23} />
        </div>
        Crosswind <span>Trip planner</span>
        <small>
          <Wind size={16} /> Weather-aware routing
        </small>
      </header>
      <main>
        <aside>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              run();
            }}
          >
            <h1>
              <Road size={21} />
              Plan a trip
            </h1>
            <div className="locations">
              <Search label="Origin" value={a} set={A} />
              <Search label="Destination" value={b} set={B} />
              <button
                className="swap"
                aria-label="Swap locations"
                type="button"
                onClick={() => {
                  A(b);
                  B(a);
                }}
              >
                <ArrowDownUp size={16} />
              </button>
            </div>
            <div className="trip-fields">
              <label>
                Departure
                <input
                  type="datetime-local"
                  required
                  value={start}
                  onChange={(e) => S(e.target.value)}
                />
              </label>
              <label>
                Load (lb)
                <input
                  type="number"
                  required
                  min="0"
                  max="80000"
                  value={load}
                  onChange={(e) => W(e.target.value)}
                />
              </label>
            </div>
            <div className="field-note">
              All times use your device time zone (
              {Intl.DateTimeFormat()
                .resolvedOptions()
                .timeZone.replaceAll("_", " ")}
              ). Maximum load 80,000 lb.
            </div>
            <div className="spacing">
              Checkpoints
              {[10, 25, 50].map((n) => (
                <button
                  type="button"
                  aria-pressed={spacing === n}
                  key={n}
                  onClick={() => D(n)}
                >
                  {n} mi
                </button>
              ))}
            </div>
            <button disabled={busy} className="go">
              {busy ? (
                <>
                  <LoaderCircle className="animate-spin" size={18} />
                  Checking forecasts…
                </>
              ) : (
                <>
                  Compare routes
                  <ArrowRight size={17} />
                </>
              )}
            </button>
            {error && <p role="alert">{error}</p>}
            {suggestion && (
              <button
                type="button"
                className="go"
                onClick={() => {
                  D(suggestion);
                  run(suggestion);
                }}
              >
                Compare at {suggestion} mi
              </button>
            )}
            {data && data.trip !== trip && !busy && (
              <p role="alert">Previous trip shown. Compare again to update.</p>
            )}
          </form>
          <article>
            {data ? (
              <>
                <h2>
                  Route options <span>{data.routes.length}</span>
                </h2>
                {data.routes.length < 3 && (
                  <p>
                    Only {data.routes.length} distinct road option(s) available.
                  </p>
                )}
                {!best && (
                  <p role="alert">
                    No travel on every route. Try a later departure.
                  </p>
                )}
                {data.routes.map((r, i) => (
                  <button
                    className="card"
                    key={i}
                    aria-pressed={i === selected}
                    onClick={() => select(i)}
                  >
                    <div className="flex items-center gap-2">
                      <b>Route {i + 1}</b>
                      {r === best && (
                        <strong>
                          <ShieldCheck size={14} />
                          Recommended
                        </strong>
                      )}
                      {r.exposure[4] > 0 && (
                        <strong className="blocked">No travel</strong>
                      )}
                    </div>
                    <div className="stats">
                      <Clock3 size={15} />
                      {duration(r.hours)}
                      <MapPin size={15} />
                      {Math.round(r.miles)} mi{" "}
                      <span className="ml-auto">
                        ETA {dateLabel(r.points.at(-1)!.eta)}
                      </span>
                    </div>
                    <div className="bar">
                      {r.exposure.map((v, j) => (
                        <div
                          key={j}
                          style={{
                            background: colors[j],
                            width: (v / r.miles) * 100 + "%",
                          }}
                        />
                      ))}
                    </div>
                    <div className="flex flex-wrap gap-x-3">
                      {r.exposure.map(
                        (v, j) =>
                          v > 0 && (
                            <span key={j}>
                              <i style={{ background: colors[j] }} />
                              {names[j]} {v.toFixed(1)} mi
                            </span>
                          ),
                      )}
                    </div>
                    {selected === i && (
                      <p>
                        {r.points.length} checkpoints · Average risk{" "}
                        {r.average.toFixed(2)}/4
                      </p>
                    )}
                  </button>
                ))}
                {best && (
                  <p className="why">
                    <b>Why Route {data.best! + 1}?</b>{" "}
                    {reason(data.routes, best)}
                  </p>
                )}
                <details key={selected}>
                  <summary>
                    Route {selected + 1} · {data.routes[selected].points.length}{" "}
                    checkpoints
                  </summary>
                  {data.routes[selected].points.map((p) => (
                    <div className="checkpoint" key={p.mile}>
                      <b>
                        <i style={{ background: colors[p.risk] }} />
                        {names[p.risk]} · Mile {p.mile.toFixed(1)}
                      </b>
                      <span>{dateLabel(p.eta)}</span>
                      <div>
                        Wind {p.wind} mph · Rain {p.rain.toFixed(3)} · Snow{" "}
                        {p.snow.toFixed(3)} in/hr
                      </div>
                    </div>
                  ))}
                </details>
              </>
            ) : (
              <p>
                {busy
                  ? "Finding roads and checking arrival weather…"
                  : "Choose two cities to compare routes."}
              </p>
            )}
            <footer>
              OSRM driving routes · Open-Meteo forecasts
              <br />
              Truck restrictions and live traffic are not included.
            </footer>
          </article>
        </aside>
        <MapView data={data} selected={selected} select={select} />
      </main>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
