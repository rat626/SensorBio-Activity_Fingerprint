"""Small client for the Sensor Bio REST API (https://developers.sensorbio.com).

Auth is the organization API key: ``Authorization: APIKey <key>``. The key is
read from settings by the caller and is never logged or printed here.

Behaviour confirmed against the live API on Dec 5 2026:
  * /v1/biometrics and /v1/activities are cursor-paginated with
    ``last-timestamp`` (ms) and return rows oldest-first after the cursor.
  * /v1/step/details?granularity=day returns hourly step buckets.
  * /v1/sleep?date= returns every session that ended on that local date.
  * "No data" is either HTTP 204 or an empty body; both mean zero rows.
  * /v1/timeseries/biometrics/cm is deprecated and returns nothing, so it is
    not used. There is no skin temperature endpoint.
"""

from __future__ import annotations

import time

import httpx

DEFAULT_TIMEOUT = 30.0
RETRY_STATUS = {429, 500, 502, 503, 504}
MAX_PAGES = 400


class ApiError(RuntimeError):
    def __init__(self, status: int, path: str, detail: str = ""):
        self.status = status
        self.path = path
        hint = {
            401: "the API key was rejected",
            403: "the key cannot see this user or endpoint",
            464: "the server wants HTTP/2; install httpx[http2]",
        }.get(status, "")
        message = f"Sensor Bio API {status} on {path}"
        if hint:
            message += f" ({hint})"
        if detail:
            message += f": {detail[:200]}"
        super().__init__(message)


def _make_http(api_key: str, base_url: str, transport=None) -> httpx.Client:
    kwargs = dict(
        base_url=base_url,
        headers={"Authorization": f"APIKey {api_key}", "Accept": "application/json"},
        timeout=DEFAULT_TIMEOUT,
    )
    if transport is not None:
        return httpx.Client(transport=transport, **kwargs)
    try:
        return httpx.Client(http2=True, **kwargs)
    except ImportError:  # h2 not installed; plain HTTP also works today
        return httpx.Client(**kwargs)


class SensorBioClient:
    def __init__(self, api_key: str, base_url: str = "https://api.sensorbio.com", transport=None, sleep=time.sleep):
        if not api_key:
            raise ValueError("an API key is required")
        self._http = _make_http(api_key, base_url, transport)
        self._sleep = sleep

    def close(self) -> None:
        self._http.close()

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()

    # -- low level ---------------------------------------------------------
    def get(self, path: str, params: dict | None = None):
        """GET a path and return parsed JSON, or None when there is no data."""
        params = {k: v for k, v in (params or {}).items() if v is not None}
        last_error = None
        for attempt in range(4):
            try:
                response = self._http.get(path, params=params)
            except httpx.TransportError as error:
                last_error = ApiError(0, path, type(error).__name__)
                self._sleep(2**attempt)
                continue
            if response.status_code in RETRY_STATUS:
                last_error = ApiError(response.status_code, path)
                self._sleep(2**attempt)
                continue
            if response.status_code == 204 or not response.content.strip():
                return None
            if response.status_code >= 400:
                raise ApiError(response.status_code, path, _error_detail(response))
            return response.json()
        raise last_error

    def _paged_by_timestamp(self, path: str, user_id: str, since_ms: int, until_ms: int | None, limit: int) -> list[dict]:
        rows: list[dict] = []
        cursor = int(since_ms)
        for _ in range(MAX_PAGES):
            body = self.get(path, {"user_id": user_id, "last-timestamp": cursor, "limit": limit})
            page = (body or {}).get("data") or []
            if not page:
                break
            rows.extend(page)
            newest = max(int(row.get("timestamp") or 0) for row in page)
            if newest <= cursor or (until_ms is not None and newest >= until_ms):
                break
            cursor = newest
            if len(page) < limit and not ((body.get("links") or {}).get("next")):
                break
        if until_ms is not None:
            rows = [row for row in rows if int(row.get("timestamp") or 0) <= until_ms]
        return rows

    # -- endpoints ---------------------------------------------------------
    def users(self, items_per_page: int = 100) -> list[dict]:
        """Every member of the organization the key belongs to."""
        members: list[dict] = []
        page = 1
        while page <= MAX_PAGES:
            body = self.get("/v1/organizations/users", {"page": page, "items_per_page": items_per_page}) or {}
            batch = body.get("users") or []
            members.extend(batch)
            pagination = body.get("pagination") or {}
            pages = pagination.get("available_pages") or pagination.get("availabe_pages") or 1
            if not batch or page >= int(pages):
                break
            page += 1
        return members

    def biometrics(self, user_id: str, since_ms: int, until_ms: int | None = None, limit: int = 500) -> list[dict]:
        return self._paged_by_timestamp("/v1/biometrics", user_id, since_ms, until_ms, limit)

    def activities(self, user_id: str, since_ms: int, until_ms: int | None = None, limit: int = 100) -> list[dict]:
        return self._paged_by_timestamp("/v1/activities", user_id, since_ms, until_ms, limit)

    def step_details(self, user_id: str, date: str) -> dict | None:
        """Hourly step buckets for one local date (YYYY-MM-DD)."""
        return self.get("/v1/step/details", {"user_id": user_id, "date": date, "granularity": "day"})

    def sleep(self, user_id: str, date: str) -> list[dict]:
        """Sleep sessions that ended on one local date (YYYY-MM-DD)."""
        body = self.get("/v1/sleep", {"user_id": user_id, "date": date}) or {}
        return body.get("data") or []

    def device_info(self, user_id: str) -> list[dict]:
        body = self.get("/v1/device-info", {"user_id": user_id}) or {}
        return body.get("devices") or []


def _error_detail(response: httpx.Response) -> str:
    try:
        body = response.json()
    except ValueError:
        return ""
    if isinstance(body, dict):
        return str(body.get("detail") or body.get("title") or "")
    return ""
