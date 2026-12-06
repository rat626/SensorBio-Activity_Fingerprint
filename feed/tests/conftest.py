import json
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import httpx
import pandas as pd
import pytest

from feed.api_client import SensorBioClient

FIXTURES = Path(__file__).parent / "fixtures"
NOW = pd.Timestamp(1796493600000, unit="ms", tz="UTC")  # 2026-12-05 12:00 Central
TZ = "America/Chicago"
LIVE_ID = "user-live-001"


def fixture(name):
    return json.loads((FIXTURES / f"{name}.json").read_text())


class FakeApi:
    """Serves the sample responses the way the real API behaves."""

    def __init__(self):
        self.requests = []
        self.extra_biometrics = []  # rows appended by tests to simulate new readings

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        if request.headers.get("authorization") != "APIKey test-key":
            return httpx.Response(401, json={"status": 401, "title": "Unauthorized"})
        url = urlparse(str(request.url))
        query = {key: values[0] for key, values in parse_qs(url.query).items()}
        user = query.get("user_id")
        path = url.path
        if path == "/v1/organizations/users":
            return httpx.Response(200, json=fixture("users"))
        if user == "user-outside-999":
            return httpx.Response(403, json=fixture("error_403"))
        if path == "/v1/device-info":
            name = {LIVE_ID: "device_info_live", "user-other-003": "device_info_other"}.get(user, "device_info_idle")
            return httpx.Response(200, json=fixture(name))
        if user != LIVE_ID:
            return httpx.Response(204)
        if path == "/v1/biometrics":
            rows = fixture("biometrics_page1")["data"] + fixture("biometrics_page2")["data"] + self.extra_biometrics
            cursor, limit = int(query["last-timestamp"]), int(query["limit"])
            after = [row for row in rows if row["timestamp"] > cursor]
            page = after[:limit]
            links = {"next": f"/v1/biometrics?last-timestamp={page[-1]['timestamp']}&limit={limit}"} if len(after) > limit else {}
            if not page:
                return httpx.Response(204)
            return httpx.Response(200, json={"data": page, "links": links})
        if path == "/v1/step/details":
            name = {"2026-12-05": "step_details_today", "2026-12-04": "step_details_yesterday"}.get(query["date"])
            return httpx.Response(200, json=fixture(name)) if name else httpx.Response(204)
        if path == "/v1/sleep":
            return httpx.Response(200, json=fixture("sleep_today" if query["date"] == "2026-12-05" else "sleep_none"))
        if path == "/v1/activities":
            rows = [row for row in fixture("activities")["data"] if row["timestamp"] > int(query["last-timestamp"])]
            return httpx.Response(200, json={"data": rows, "links": {}}) if rows else httpx.Response(204)
        return httpx.Response(404, json={"status": 404, "title": "Not Found"})


@pytest.fixture
def api():
    return FakeApi()


@pytest.fixture
def client(api):
    with SensorBioClient("test-key", transport=httpx.MockTransport(api), sleep=lambda _: None) as client:
        yield client
