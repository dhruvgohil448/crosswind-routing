import math
from bisect import bisect_right
from datetime import timedelta
from itertools import accumulate

MILE = 1609.344


def risk(wind, rain, snow, load):
    w = bisect_right([25, 35, 45, 55], wind)
    if w == 3 and load > 30000 or w == 2 and load > 40000:
        w += 1
    return max(
        w,
        4 if rain > 1 else bisect_right([0.1, 0.25, 0.5], rain),
        4 if snow > 3 else bisect_right([0.5, 1, 2], snow),
    )


def sample(route, spacing, start):
    line = route["geometry"]["coordinates"]

    def totals(key):
        return list(
            accumulate(
                (v for leg in route["legs"] for v in leg["annotation"][key]), initial=0
            )
        )

    ds, ts = totals("distance"), totals("duration")
    if len(ds) != len(line) or not ds[-1]:
        raise ValueError("No usable road geometry.")
    i = 1
    points = []
    for d in [
        *[k * spacing * MILE for k in range(math.ceil(ds[-1] / (spacing * MILE)))],
        ds[-1],
    ]:
        while i < len(ds) - 1 and ds[i] <= d:
            i += 1
        f = (d - ds[i - 1]) / (ds[i] - ds[i - 1]) if ds[i] > ds[i - 1] else 1

        def interp(a, b):
            return a + (b - a) * f

        lng, lat = [interp(a, b) for a, b in zip(line[i - 1], line[i])]
        eta = start + timedelta(seconds=interp(ts[i - 1], ts[i]))
        points.append(
            dict(lat=lat, lng=lng, mile=d / MILE, eta=eta.isoformat(), vertex=i)
        )
    return dict(
        line=[[y, x] for x, y in line],
        points=points,
        hours=ts[-1] / 3600,
        miles=ds[-1] / MILE,
    )


def summarize(route):
    miles = [0.0] * 5
    p = route["points"]
    for a, b in zip(p, p[1:]):
        miles[max(a["risk"], b["risk"])] += b["mile"] - a["mile"]
    route.update(
        exposure=miles, average=sum(i * d for i, d in enumerate(miles)) / route["miles"]
    )


def recommend(routes):
    eligible = [i for i, r in enumerate(routes) if not r["exposure"][4]]

    def key(i):
        r = routes[i]
        return r["exposure"][3], r["exposure"][2], r["average"], r["hours"]

    return min(eligible, key=key, default=None)
