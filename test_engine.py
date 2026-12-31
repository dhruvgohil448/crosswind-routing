import unittest
from datetime import datetime, timezone, timedelta
from engine import risk, sample, summarize, recommend, MILE


class EngineTests(unittest.TestCase):
    def test_wind(self):
        for value, expected in [
            (24.99, 0),
            (25, 1),
            (34.9, 1),
            (35, 2),
            (44.99, 2),
            (45, 3),
            (54.9, 3),
            (55, 4),
        ]:
            self.assertEqual(risk(value, 0, 0, 0), expected)

    def test_load(self):
        for wind, load, expected in [
            (35, 40000, 2),
            (35, 40001, 3),
            (45, 30000, 3),
            (45, 30001, 4),
            (55, 0, 4),
        ]:
            self.assertEqual(risk(wind, 0, 0, load), expected)

    def test_rain(self):
        self.assertEqual(
            [risk(0, r, 0, 0) for r in [0.09, 0.1, 0.25, 0.5, 1, 1.01]],
            [0, 1, 2, 3, 3, 4],
        )

    def test_snow(self):
        self.assertEqual(
            [risk(0, 0, s, 0) for s in [0.49, 0.5, 1, 2, 3, 3.01]], [0, 1, 2, 3, 3, 4]
        )

    def test_worst_condition(self):
        self.assertEqual(risk(35, 0.2, 3.2, 41000), 4)

    def test_sampling(self):
        start = datetime.now(timezone.utc)
        r = sample(
            dict(
                geometry=dict(coordinates=[[1, 0], [2, 0], [3, 0]]),
                legs=[
                    dict(
                        annotation=dict(
                            distance=[5 * MILE, 17 * MILE], duration=[600, 1020]
                        )
                    )
                ],
            ),
            10,
            start,
        )
        self.assertEqual([round(p["mile"]) for p in r["points"]], [0, 10, 20, 22])
        self.assertEqual(
            r["points"][1]["eta"], (start + timedelta(seconds=900)).isoformat()
        )
        self.assertEqual(r["points"][-1]["lng"], 3)

    def test_exposure(self):
        r = dict(
            miles=12,
            points=[dict(mile=m, risk=v) for m, v in [(0, 0), (10, 1), (12, 3)]],
        )
        summarize(r)
        self.assertEqual(r["exposure"], [0, 10, 0, 2, 0])
        self.assertAlmostEqual(r["average"], 16 / 12)

    def test_order(self):
        def route(s, h, a, t, n=0):
            return dict(exposure=[0, 0, h, s, n], average=a, hours=t)

        ordered = [
            route(0, 0, 0.1, 2),
            route(0, 0, 0.1, 3),
            route(0, 0, 0.5, 1),
            route(0, 1, 0.1, 1),
            route(1, 0, 0.1, 1),
            route(0, 0, 0.1, 1, 1),
        ]
        for i in range(1, len(ordered)):
            self.assertEqual(recommend([ordered[i], ordered[i - 1]]), 1)
        self.assertIsNone(recommend(ordered[-1:]))

    def test_display_geometry_preserves_corner_and_checkpoint_data(self):
        from engine import simplify_display

        route = dict(
            line=[[40, 1], [40, 1.1], [40, 1.2], [41, 1.2]],
            points=[
                dict(vertex=1, mile=0),
                dict(vertex=2, mile=10),
                dict(vertex=3, mile=20),
            ],
        )
        simplify_display(route)
        self.assertEqual(route["line"], [[40, 1], [40, 1.2], [41, 1.2]])
        self.assertEqual([p["vertex"] for p in route["points"]], [1, 1, 2])
        self.assertEqual([p["mile"] for p in route["points"]], [0, 10, 20])
