"""Off-safe telemetry tests.

Acceptance property: with no OTEL_* env set, setup is a no-op, the app is
not instrumented, and the service answers exactly as before. With an
endpoint pointing at a dead collector, setup still must not raise and
requests still succeed (export is asynchronous and drops on failure).
"""

from __future__ import annotations

from fastapi.testclient import TestClient

from app.main import app
from app.telemetry import setup_telemetry, telemetry_enabled

client = TestClient(app)


def test_telemetry_disabled_without_endpoint():
    assert telemetry_enabled({}) is False
    assert telemetry_enabled({"OTEL_EXPORTER_OTLP_ENDPOINT": "  "}) is False
    assert telemetry_enabled({"OTEL_EXPORTER_OTLP_ENDPOINT": "http://otel-collector:4318"}) is True


def test_setup_telemetry_is_noop_and_safe_without_endpoint():
    assert setup_telemetry(app, env={}) is False
    # Behaviour is unchanged: the health route answers as before.
    res = client.get("/health")
    assert res.status_code == 200
    assert res.json()["status"] == "ok"


def test_setup_telemetry_never_raises_on_bad_configuration():
    # A malformed endpoint value must be swallowed by setup, not raised
    # into service startup. (Whether it returns True or False depends on
    # how much of the exporter stack accepts the value; the contract is
    # only that it does not raise and the service keeps answering.)
    result = setup_telemetry(app, env={"OTEL_EXPORTER_OTLP_ENDPOINT": "http://127.0.0.1:1"})
    assert isinstance(result, bool)
    res = client.get("/health")
    assert res.status_code == 200


# --- Phase 6: attribute policy + metrics ---

from app.telemetry import sanitize_attributes, sanitize_event_attributes


def test_sanitize_attributes_drops_credentials_content_and_unknown_keys():
    cleaned = sanitize_attributes(
        {
            "aletheia.science_path": "/v1/resolution/optimize",
            "aletheia.authorized": True,
            "http.route": "/v1/measurement/evaluate",
            "http.response.status_code": 200,
            "authorization": "Bearer abc",
            "aletheia.matter_title": "Smith v. Jones",
            "user.email": "a@example.com",
            "db.statement": "SELECT * FROM matters WHERE id = 'm-123'",
            "some.future.attr": "x",
            "exception.message": "record content here",
        }
    )
    assert cleaned["aletheia.science_path"] == "/v1/resolution/optimize"
    assert cleaned["http.route"] == "/v1/measurement/evaluate"
    assert "authorization" not in cleaned
    assert "aletheia.matter_title" not in cleaned
    assert "user.email" not in cleaned
    assert "some.future.attr" not in cleaned
    assert "exception.message" not in cleaned
    # db.statement survives only as its operation keyword.
    assert cleaned["db.statement"] == "SELECT …"


def test_sanitize_event_attributes_keeps_only_exception_type():
    cleaned = sanitize_event_attributes(
        {"exception.type": "ValueError", "exception.message": "secret text", "exception.stacktrace": "..."}
    )
    assert cleaned == {"exception.type": "ValueError"}
