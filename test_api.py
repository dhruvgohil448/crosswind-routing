"""Exercise the real Django/DRF boundary with deterministic provider data."""

import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

import server
from django.test import Client
from engine import MILE


class ApiTests(unittest.TestCase):
    def setUp(self):
        server.cache.clear()
        self.client = Client()
        self.start = (datetime.now(timezone.utc) + timedelta(hours=2)).replace(
            minute=0, second=0, microsecond=0
        )
        self.payload = dict(
            origin=dict(lat=40, lng=-80),
            destination=dict(lat=40, lng=-79),
            departure=self.start.astimezone(
                timezone(timedelta(hours=5, minutes=30))
            ).isoformat(),
            load=30000,
            spacing=10,
        )

    def submit(self, **changes):
        return self.client.post(
            "/api/plan", self.payload | changes, content_type="application/json"
        )

    @staticmethod
    def road():
        return dict(
            geometry=dict(coordinates=[[-80, 40], [-79.5, 40], [-79, 40]]),
            legs=[
                dict(
                    annotation=dict(
                        distance=[10 * MILE, 10 * MILE], duration=[3600, 3600]
                    )
                )
            ],
        )

    def forecast(self, coords, start, end):
        # Calm at departure, rising wind at the next two arrival hours.
        series = {
            (self.start + timedelta(hours=i)).strftime("%Y-%m-%dT%H:00"): (
                {1: 35, 2: 45, 48: 55}.get(i, 0),
                0,
                0,
            )
            for i in range(49)
        }
        return {c: series for c in coords}

    def test_time_zone_eta_load_and_cache(self):
        with (
            patch.object(server, "roads", return_value=[self.road()]),
            patch.object(server, "forecasts", side_effect=self.forecast) as provider,
        ):
            result = self.submit().json()
            self.assertEqual(result["best"], 0)
            route = result["routes"][0]
            self.assertEqual([p["risk"] for p in route["points"]], [0, 2, 3])
            self.assertEqual(route["exposure"], [0, 0, 10, 10, 0])
            self.assertEqual(route["points"][0]["heat"][48], 4)
            self.assertEqual(route["points"][1]["heat"][0], 0)
            heavy = self.submit(load=40001).json()
            self.assertIsNone(heavy["best"])
            self.assertEqual(
                [p["risk"] for p in heavy["routes"][0]["points"]], [0, 3, 4]
            )
            provider.assert_called_once()

    def test_reject_bad_trips_before_provider_call(self):
        with patch.object(server, "roads") as provider:
            for change in [
                dict(load=-1),
                dict(spacing=15),
                dict(destination=self.payload["origin"]),
                dict(departure="2001-01-01T00:00Z"),
                dict(origin=dict(lat=100, lng=0)),
            ]:
                self.assertEqual(self.submit(**change).status_code, 400)
            provider.assert_not_called()

    def test_incomplete_forecast_fails_closed(self):
        with (
            patch.object(server, "roads", return_value=[self.road()]),
            patch.object(server, "forecasts", return_value={}),
        ):
            res = self.submit()
            self.assertEqual(res.status_code, 502)
            self.assertNotIn("best", res.json())

    def test_geocoder(self):
        with patch.object(
            server,
            "fetch",
            return_value={
                "results": [
                    dict(
                        name="Berlin", country_code="DE", latitude=52.5, longitude=13.4
                    )
                ]
            },
        ):
            self.assertEqual(
                self.client.get("/api/places?q=Berlin").json()[0]["name"], "Berlin, DE"
            )

    def test_batch_alignment(self):
        data = {
            "hourly": dict(
                time=["test"],
                wind_speed_10m=[10],
                rain=[0.06],
                showers=[0.04],
                snowfall=[0],
            )
        }
        coords = [(i, 0) for i in range(36)]
        with patch.object(server, "fetch", side_effect=[[data] * 35, data]) as fetch:
            result = server.forecasts(coords, self.start.date(), self.start.date())
            self.assertEqual(fetch.call_count, 2)
            self.assertEqual(result[coords[-1]]["test"], (10, 0.1, 0))

    def test_load_limit(self):
        self.assertEqual(self.submit(load=999999).status_code, 400)
        with (
            patch.object(server, "roads", return_value=[self.road()]),
            patch.object(server, "forecasts", side_effect=self.forecast),
        ):
            self.assertEqual(self.submit(load=80000).status_code, 200)

    def test_city_relevance(self):
        data = [
            dict(name=name, country_code=country, latitude=1, longitude=2)
            for name, country in [
                ("Willard", "US"),
                ("Chicago", "MX"),
                ("Chicago Ridge", "US"),
                ("Chicago", "US"),
            ]
        ]
        with patch.object(server, "fetch", return_value={"results": data}):
            self.assertEqual(
                [p["name"] for p in self.client.get("/api/places?q=Chicago").json()],
                ["Chicago, US", "Chicago, MX", "Chicago Ridge, US"],
            )

    def test_long_trip_suggests_spacing_without_fetching_weather(self):
        road = self.road()
        road["legs"][0]["annotation"]["distance"] = [2000 * MILE] * 2
        road["geometry"]["coordinates"] = [[-120, 40], [-90, 40], [-70, 40]]
        with (
            patch.object(server, "roads", return_value=[road]),
            patch.object(server, "forecasts") as weather,
        ):
            result = self.submit(spacing=10)
            self.assertEqual(result.status_code, 400)
            self.assertEqual(result.json()["suggested_spacing"], 25)
            weather.assert_not_called()
