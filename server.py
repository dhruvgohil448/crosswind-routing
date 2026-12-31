import os
import secrets
from datetime import datetime, timezone, timedelta
from pathlib import Path

import requests
from django.conf import settings

settings.configure(
    SECRET_KEY=os.getenv("SECRET_KEY") or secrets.token_urlsafe(),
    ROOT_URLCONF=__name__,
    ALLOWED_HOSTS=["*"],
    USE_TZ=True,
    INSTALLED_APPS=["rest_framework"],
    REST_FRAMEWORK={
        "UNAUTHENTICATED_USER": None,
        "DEFAULT_AUTHENTICATION_CLASSES": [],
        "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
    },
)
from django.core.wsgi import get_wsgi_application

django_app = get_wsgi_application()
from django.core.cache import cache
from django.urls import path
from rest_framework import serializers as s
from rest_framework.decorators import api_view
from rest_framework.response import Response
from whitenoise import WhiteNoise
from engine import sample, risk, summarize, recommend, simplify_display


class Place(s.Serializer):
    lat = s.FloatField(min_value=-90, max_value=90)
    lng = s.FloatField(min_value=-180, max_value=180)


class Trip(s.Serializer):
    origin = Place()
    destination = Place()
    departure = s.DateTimeField(default_timezone=timezone.utc)
    spacing = s.ChoiceField(choices=[10, 25, 50])
    load = s.IntegerField(min_value=0, max_value=80000)


def fetch(url, **params):
    res = requests.get(url, params=params, timeout=16)
    res.raise_for_status()
    return res.json()


@api_view(["GET"])
def places(request):
    q = request.GET.get("q", "").strip()[:90]
    if len(q) < 2:
        return Response([])
    try:
        data = fetch("https://geocoding-api.open-meteo.com/v1/search", name=q, count=8)
        results = data.get("results", [])

        def normalize(name):
            return name.casefold().replace(".", "").strip()

        city = normalize(q.split(",")[0])
        matches = [x for x in results if normalize(x["name"]).startswith(city)]
        ranked = sorted(
            matches or results,
            key=lambda x: (
                normalize(x["name"]) != city,
                x.get("country_code") != "US" if "," not in q else False,
                -x.get("population", 0),
            ),
        )
        return Response(
            [
                dict(
                    name=", ".join(
                        filter(None, [x["name"], x.get("admin1"), x["country_code"]])
                    ),
                    lat=x["latitude"],
                    lng=x["longitude"],
                )
                for x in ranked
            ]
        )
    except (requests.RequestException, KeyError):
        return Response({"error": "Place search unavailable. Try again."}, status=502)


def roads(a, b):
    key = "roads:" + str(hash((tuple(a.values()), tuple(b.values()))))
    if saved := cache.get(key):
        return saved

    def coord(p):
        return f"{p['lng']:.5f},{p['lat']:.5f}"

    routes = []
    seen = []
    for offset in [None, 0, 0.14, -0.14, 0.25, -0.25]:
        stops = [coord(a), coord(b)]
        if offset is not None:
            x, y = b["lng"] - a["lng"], b["lat"] - a["lat"]
            stops.insert(
                1,
                f"{a['lng'] + x / 2 - y * offset:.5f},{a['lat'] + y / 2 + x * offset:.5f}",
            )
        try:
            data = fetch(
                "https://router.project-osrm.org/route/v1/driving/" + ";".join(stops),
                geometries="geojson",
                overview="full",
                annotations="distance,duration",
                alternatives="false" if offset is not None else "3",
            )
        except requests.RequestException:
            if not routes:
                raise
            continue
        for r in data.get("routes", []):
            if (
                r["distance"] < 100
                or routes
                and r["distance"] > 1.55 * routes[0]["distance"]
            ):
                continue
            nodes = {tuple(pt) for pt in r["geometry"]["coordinates"]}
            if any(len(nodes & old) > 0.94 * min(len(nodes), len(old)) for old in seen):
                continue
            seen.append(nodes)
            routes.append(r)
            if len(routes) == 3:
                break
        if len(routes) == 3:
            break
    if not routes:
        raise ValueError("Choose two distinct cities connected by road.")
    cache.set(key, routes, 1800)
    return routes


def forecasts(coords, start, end):
    values = {}
    keys = list(coords)
    for i in range(0, len(keys), 35):
        group = keys[i : i + 35]

        def column(j):
            return ",".join(str(c[j]) for c in group)

        data = fetch(
            "https://api.open-meteo.com/v1/forecast",
            latitude=column(0),
            longitude=column(1),
            start_date=start,
            end_date=end,
            hourly="wind_speed_10m,rain,showers,snowfall",
            wind_speed_unit="mph",
            precipitation_unit="inch",
        )
        for c, item in zip(
            group, data if isinstance(data, list) else [data], strict=True
        ):
            h = item["hourly"]
            values[c] = {
                t: (w, round(r + s, 6), n)
                for t, w, r, s, n in zip(
                    h["time"],
                    h["wind_speed_10m"],
                    h["rain"],
                    h["showers"],
                    h["snowfall"],
                )
                if None not in (w, r, s, n)
            }
    return values


class SpacingError(ValueError):
    def __init__(self, spacing):
        self.spacing = spacing
        super().__init__(
            f"This trip exceeds 360 forecast locations. Try {spacing}-mile checkpoints."
        )


def plan(origin, destination, departure, spacing, load):
    now = datetime.now(timezone.utc)
    if not now - timedelta(minutes=30) <= departure <= now + timedelta(days=4):
        raise ValueError("Choose a departure within the next four days.")
    if origin == destination:
        raise ValueError("Choose different cities for origin and destination.")
    options = roads(origin, destination)
    routes = [sample(r, spacing, departure) for r in options]
    duration = max(48, max(r["hours"] for r in routes))
    end = departure + timedelta(hours=duration + 1)
    if end.date() > (now + timedelta(days=6)).date():
        raise ValueError(
            "This trip exceeds the seven-day forecast. Try an earlier departure."
        )

    def coord(p):
        return round(p["lat"], 3), round(p["lng"], 3)

    coords = dict.fromkeys(coord(p) for r in routes for p in r["points"])
    if len(coords) > 360:
        for wider in (25, 50):
            if (
                wider > spacing
                and len(
                    {
                        coord(p)
                        for road in options
                        for p in sample(road, wider, departure)["points"]
                    }
                )
                <= 360
            ):
                raise SpacingError(wider)
        raise ValueError(
            "This trip exceeds the forecast limit even at 50 miles. Try a shorter trip."
        )
    key = "weather:" + str(hash((tuple(coords), departure.date(), end.date())))
    weather = cache.get(key)
    if not weather:
        weather = forecasts(coords, departure.date(), end.date())
        cache.set(key, weather, 900)

    def hour(dt):
        return (dt + timedelta(minutes=30)).strftime("%Y-%m-%dT%H:00")

    timeline = [hour(departure + timedelta(hours=i)) for i in range(49)]
    for r in routes:
        for p in r["points"]:
            series = weather[coord(p)]
            current = series[hour(datetime.fromisoformat(p["eta"]))]
            p.update(
                wind=current[0],
                rain=current[1],
                snow=current[2],
                risk=risk(*current, load),
                heat=[risk(*series[t], load) for t in timeline],
                winds=[series[t][0] for t in timeline],
            )
        summarize(r)
        simplify_display(r)
    return dict(routes=routes, best=recommend(routes))


@api_view(["POST"])
def analyze(request):
    trip = Trip(data=request.data)
    if not trip.is_valid():
        if "load" in trip.errors:
            return Response(
                {"error": "Enter a whole load between 0 and 80,000 lb."}, status=400
            )
        return Response(
            {"error": "Check the cities, departure, spacing and load."}, status=400
        )
    try:
        return Response(plan(**trip.validated_data))
    except requests.RequestException:
        return Response(
            {"error": "A route or forecast provider did not respond. Please retry."},
            status=502,
        )
    except SpacingError as e:
        return Response({"error": str(e), "suggested_spacing": e.spacing}, status=400)
    except ValueError as e:
        return Response({"error": str(e)}, status=400)
    except (KeyError, TypeError):
        return Response(
            {"error": "Routing or forecast data is unavailable. Please retry."},
            status=502,
        )


urlpatterns = [path("api/places", places), path("api/plan", analyze)]
application = WhiteNoise(
    django_app, root=Path(__file__).parent / "dist", index_file=True
)
