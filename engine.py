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


def simplify_display(route, tolerance_m=30):
    """Douglas-Peucker on projected coordinates, preserving checkpoint indexing."""
    from bisect import bisect_left

    line = route["line"]
    x_scale = 111320 * math.cos(math.radians(line[len(line) // 2][0]))
    xy = [(lon * x_scale, lat * 111320) for lat, lon in line]
    kept = {0, len(line) - 1}
    pending = [(0, len(line) - 1)]
    while pending:
        lo, hi = pending.pop()
        x, y = xy[lo]
        dx, dy = xy[hi][0] - x, xy[hi][1] - y
        length = dx * dx + dy * dy
        max_error = tolerance_m**2
        split = None
        for i in range(lo + 1, hi):
            u, v = xy[i][0] - x, xy[i][1] - y
            t = (u * dx + v * dy) / length if length else 0
            if t < 0:
                t = 0
            if t > 1:
                t = 1
            error = (u - t * dx) ** 2 + (v - t * dy) ** 2
            if error > max_error:
                max_error, split = error, i
        if split is not None:
            kept.add(split)
            pending.extend([(lo, split), (split, hi)])
    indices = sorted(kept)
    for p in route["points"]:
        p["vertex"] = bisect_left(indices, p["vertex"])
    route["line"] = [line[i] for i in indices]
