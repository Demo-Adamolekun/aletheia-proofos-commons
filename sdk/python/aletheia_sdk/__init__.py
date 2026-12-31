"""Aletheia Runtime SDK (Python) — verification module only.

Per API-SDK-SPEC §4, a general-purpose Python CRUD client is not
justified today and is not built. The Python surface is the
verification capability external parties most need without the
platform: fetch a verification package and hand it to a verifier
callable the caller supplies (in practice the standalone Python
verifier). This module transports; it does not re-implement
verification rules, so there is no second definition of "verified"
to drift.

Dependency (recorded): the HTTP routes are the API-1/API-2 surface,
built in a parallel lane. The transport is injectable so the module
is testable against synthetic transports with no server.
"""

from __future__ import annotations

import json
import urllib.request
from dataclasses import dataclass
from typing import Callable, Optional


@dataclass
class TransportResponse:
    status: int
    body: object


Transport = Callable[[str, str, dict, Optional[bytes]], TransportResponse]


def _urllib_transport(method: str, url: str, headers: dict, body: Optional[bytes]) -> TransportResponse:
    req = urllib.request.Request(url, data=body, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req) as res:  # noqa: S310 - caller-supplied base URL
            return TransportResponse(res.status, json.loads(res.read() or b"null"))
    except urllib.error.HTTPError as e:  # structured errors arrive as bodies
        raw = e.read()
        try:
            parsed = json.loads(raw or b"null")
        except json.JSONDecodeError:
            parsed = None
        return TransportResponse(e.code, parsed)


class AletheiaApiError(Exception):
    def __init__(self, status: int, code: str, envelope: Optional[dict] = None):
        super().__init__(f"Aletheia API error {code} (HTTP {status})")
        self.status = status
        self.code = code
        self.envelope = envelope or {}


class VerificationClient:
    """Holds a scoped credential issued in the console. It cannot
    mint, issue, or revoke credentials — no such method exists."""

    def __init__(self, base_url: str, credential: str, transport: Optional[Transport] = None):
        self._base = base_url.rstrip("/")
        self._credential = credential
        self._transport = transport or _urllib_transport

    def export_verification_package(self, matter_id: str) -> dict:
        res = self._transport(
            "GET",
            f"{self._base}/api/v1/matters/{matter_id}/verification-package",
            {"Authorization": f"Bearer {self._credential}"},
            None,
        )
        if 200 <= res.status < 300:
            return res.body  # type: ignore[return-value]
        if isinstance(res.body, dict) and isinstance(res.body.get("code"), str):
            raise AletheiaApiError(res.status, res.body["code"], res.body)
        raise AletheiaApiError(res.status, "UNSTRUCTURED_ERROR")

    def export_and_verify(self, matter_id: str, verify: Callable[[dict], dict]) -> dict:
        """Export the package and surface the caller's verifier verdict unchanged."""
        return verify(self.export_verification_package(matter_id))
