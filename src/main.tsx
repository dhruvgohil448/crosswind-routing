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
  eta: string;
  wind: number;
  rain: number;
  snow: number;
  risk: number;
  heat: number[];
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
function Search({
  label,
  value,
  set,
}: {
  label: string;
  value: Place;
  set: (p: Place) => void;
}) {
  const [items, list] = useState<Place[]>([]),
    [msg, status] = useState("");
  useEffect(() => {
    list([]);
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
    <div className="search">
      <label>
        {label}
        <input
          required
          value={value.name}
          onFocus={(e) => e.target.select()}
          onChange={(e) => set({ lat: NaN, lng: NaN, name: e.target.value })}
        />
      </label>
      {(items.length > 0 || msg) && (
        <div className="choices">
          {msg}
          {items.map((p, i) => (
            <button key={i} type="button" onClick={() => set(p)}>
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
  const [heat, toggle] = useState(false),
    [hour, slide] = useState(0);
  function fit() {
    if (data)
      map.current?.fitBounds(
        L.latLngBounds(data.routes.flatMap((r) => r.line)),
        { paddingTopLeft: [42, 80], paddingBottomRight: [42, 160] },
      );
  }
  useEffect(() => {
    const m = L.map(el.current!, {
      zoomControl: false,
      preferCanvas: true,
    }).setView([40.2, -89], 7);
    map.current = m;
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution:
        '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
      maxZoom: 19,
    }).addTo(m);
    L.control.zoom({ position: "topright" }).addTo(m);
    const ro = new ResizeObserver(() => m.invalidateSize());
    ro.observe(el.current!);
    return () => {
      ro.disconnect();
      m.remove();
    };
  }, []);
  useEffect(() => {
    fit();
    slide(0);
  }, [data]);
  useEffect(() => {
    if (!data) return;
    const m = map.current!,
      g = L.layerGroup().addTo(m);
    const active = data.routes[selected];
    data.routes.forEach((r, i) => {
      if (i === selected) return;
      L.polyline(r.line, { color: "#63748b", weight: 5, opacity: 0.77 })
        .on("click", () => select(i))
        .bindTooltip("Route " + (i + 1))
        .addTo(g);
    });
    L.polyline(active.line, { color: "white", weight: 9 }).addTo(g);
    L.polyline(active.line, { color: "#2455dc", weight: 5 }).addTo(g);
    active.points.forEach((p, i) => {
      L.circleMarker([p.lat, p.lng], {
        radius: 6,
        weight: 2,
        color: "white",
        fillColor: colors[p.risk],
        fillOpacity: 1,
      })
        .bindPopup(
          "<b>Mile " +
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
  }, [selected, data]);
  const blobs = useRef<{ element: HTMLElement; values: number[] }[]>([]);
  useEffect(() => {
    if (!heat || !data) return;
    const m = map.current!,
      layer = L.layerGroup().addTo(m);
    for (const p of data.routes.flatMap((r) => r.points)) {
      const marker = L.marker([p.lat, p.lng], {
        interactive: false,
        keyboard: false,
        pane: "overlayPane",
        icon: L.divIcon({ className: "forecast-blob", iconSize: [115, 115] }),
      }).addTo(layer);
      blobs.current.push({ element: marker.getElement()!, values: p.heat });
    }
    return () => {
      layer.remove();
      blobs.current = [];
    };
  }, [data, heat]);
  useEffect(() => {
    for (const { element, values } of blobs.current)
      element.style.color = colors[values[hour]];
  }, [heat, hour, data]);
  return (
    <section className="map">
      <div ref={el} className="absolute inset-0" />
      <div className="tools">
        <button
          disabled={!data}
          onClick={() => toggle(!heat)}
          aria-pressed={heat}
        >
          <Layers size={17} />
          Weather heatmap
        </button>
        <button disabled={!data} onClick={fit} aria-label="Fit routes">
          <LocateFixed size={18} />
        </button>
      </div>
      <div className="legend">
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
            <p>Shading shows forecast risk. Dots show risk at arrival.</p>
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
  const trip = JSON.stringify({
    origin: a,
    destination: b,
    departure: start,
    load,
    spacing,
  });
  async function run() {
    if (!Number.isFinite(a.lat + b.lat)) {
      warn("Select each city from the search results.");
      return;
    }
    working(true);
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
          spacing,
        }),
        signal: AbortSignal.timeout(55000),
      });
      const x = await res.json();
      if (!res.ok) throw Error(x.error || "Please retry.");
      select(x.best ?? 0);
      set({ ...x, start, trip });
    } catch (e) {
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
            <div className="grid grid-cols-[1.65fr_1fr] gap-3">
              <label>
                Departure · local time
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
                  max="1000000"
                  value={load}
                  onChange={(e) => W(e.target.value)}
                />
              </label>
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
          </form>
          <article>
            {data ? (
              <>
                <h2>
                  Route options <span>{data.routes.length}</span>
                </h2>
                {data.trip !== trip && (
                  <p role="alert">
                    Showing previous trip. Compare again to update.
                  </p>
                )}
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
                  <p>
                    <b>Why Route {data.best! + 1}?</b>{" "}
                    {best.exposure[3].toFixed(1)} severe miles and{" "}
                    {best.exposure[2].toFixed(1)} high miles. We exclude No
                    Travel, then minimize severe miles, high miles, average risk
                    and travel time in that order.
                  </p>
                )}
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
