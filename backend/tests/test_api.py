import json

import pytest
from fastapi.testclient import TestClient

from app.main import create_app


@pytest.fixture
def database_url(tmp_path):
    database_path = (tmp_path / "safemove-test.db").as_posix()
    return f"sqlite:///{database_path}"


@pytest.fixture
def client(database_url):
    app = create_app(database_url)
    with TestClient(app) as test_client:
        yield test_client


def test_hazards_persist_and_remain_unverified(client, database_url):
    payload = {
        "hazard_type": "Pothole or damaged surface",
        "description": "Large pothole on the road near the market.",
        "severity": 4,
        "affected_road_users": "Pedestrians",
        "location_name": "Near the market",
        "latitude": 13.4549,
        "longitude": -16.579,
    }

    created = client.post("/api/hazards", json=payload)

    assert created.status_code == 201
    report = created.json()
    assert report["verification_status"] == "unverified"
    assert report["latitude"] == payload["latitude"]

    with TestClient(create_app(database_url)) as reopened_client:
        listed = reopened_client.get("/api/hazards").json()
        assert listed["total"] == 1
        assert listed["items"][0]["id"] == report["id"]

        analytics = reopened_client.get("/api/analytics/summary").json()
        assert analytics["hazards"]["unverified"] == 1
        assert analytics["transport_providers_connected"] is False


def test_backup_restore_merges_records_and_skips_repeated_imports(client):
    hazard = client.post(
        "/api/hazards",
        json={
            "hazard_type": "Flooding",
            "description": "Standing water covers part of the road.",
            "severity": 3,
            "affected_road_users": "Pedestrians",
            "latitude": 13.45,
            "longitude": -16.58,
        },
    ).json()
    client.post(
        "/api/rides/request",
        json={
            "origin": "Kotu",
            "destination": "Banjul",
            "passenger_count": 1,
        },
    )
    backup = client.get("/api/backup").json()
    backup["hazards"].append(
        {
            **hazard,
            "description": "A second saved report with a colliding source ID.",
            "created_at": "2026-11-27T12:00:00Z",
        }
    )

    first_restore = client.post("/api/backup/restore", json=backup)
    second_restore = client.post("/api/backup/restore", json=backup)

    assert first_restore.status_code == 200
    assert first_restore.json()["imported_hazards"] == 1
    assert first_restore.json()["skipped_duplicates"] == 2
    assert second_restore.json()["imported_hazards"] == 0
    assert second_restore.json()["skipped_duplicates"] == 3
    assert client.get("/api/hazards").json()["total"] == 2
    assert client.get("/api/rides/requests").json()["total"] == 1
    assert client.get("/api/analytics/summary").json()["hazards"]["unverified"] == 2


def test_backup_restore_rejects_unsupported_versions(client):
    response = client.post(
        "/api/backup/restore",
        json={"version": 2, "exported_at": "2026-11-28T00:00:00Z", "hazards": [], "ride_requests": []},
    )

    assert response.status_code == 422


def test_hazard_input_is_validated_and_user_can_delete_own_record(client):
    invalid = client.post(
        "/api/hazards",
        json={
            "hazard_type": "Pothole or damaged surface",
            "description": "Too short",
            "severity": 6,
            "affected_road_users": "Pedestrians",
            "latitude": 91,
            "longitude": -16.579,
        },
    )
    assert invalid.status_code == 422

    report = client.post(
        "/api/hazards",
        json={
            "hazard_type": "Flooding",
            "description": "Flood water covers the side of the road.",
            "severity": 3,
            "affected_road_users": "All road users",
            "latitude": 13.45,
            "longitude": -16.58,
        },
    ).json()
    deleted = client.delete(f"/api/hazards/{report['id']}")

    assert deleted.status_code == 204
    assert client.get("/api/hazards").json()["total"] == 0


def test_journey_comparison_excludes_unknown_factors_and_reports_coverage(client):
    response = client.post(
        "/api/routes/compare",
        json={
            "priorities": {
                "safety": 3,
                "accessibility": 2,
                "affordability": 1,
                "time": 1,
            },
            "candidates": [
                {
                    "name": "Route A",
                    "scores": {
                        "safety": 80,
                        "accessibility": None,
                        "affordability": 40,
                        "time": 60,
                    },
                },
                {
                    "name": "Route B",
                    "scores": {
                        "safety": 80,
                        "accessibility": 60,
                        "affordability": 95,
                        "time": 70,
                    },
                },
            ],
        },
    )

    assert response.status_code == 200
    first, second = response.json()["results"]
    assert first["name"] == "Route B"
    assert first["coverage_percent"] == 100
    assert second["name"] == "Route A"
    assert second["score"] == 68
    assert second["coverage_percent"] == 71.4
    assert second["unknown_factors"] == ["Accessibility"]
    assert "does not calculate routes" in response.json()["explanation"]


def test_journey_comparison_accepts_zero_scores_and_handles_no_priority_overlap(client):
    response = client.post(
        "/api/routes/compare",
        json={
            "priorities": {
                "safety": 0,
                "accessibility": 3,
                "affordability": 0,
                "time": 0,
            },
            "candidates": [
                {
                    "name": "No overlap",
                    "scores": {
                        "safety": 0,
                        "accessibility": None,
                        "affordability": None,
                        "time": None,
                    },
                },
                {
                    "name": "Known zero",
                    "scores": {
                        "safety": 0,
                        "accessibility": 0,
                        "affordability": None,
                        "time": None,
                    },
                },
            ],
        },
    )

    assert response.status_code == 200
    results = {result["name"]: result for result in response.json()["results"]}
    assert results["No overlap"]["score"] == 0
    assert results["No overlap"]["coverage_percent"] == 0
    assert results["Known zero"]["score"] == 0


def test_fare_estimates_use_user_inputs_and_are_labeled(client):
    response = client.post(
        "/api/fares/estimate",
        json={
            "distance_km": "4.5",
            "rate_per_km_gmd": "8",
            "base_fare_gmd": "5",
            "passenger_count": 3,
        },
    )

    assert response.status_code == 200
    assert response.json()["total_estimate_gmd"] == "41.00"
    assert response.json()["per_passenger_estimate_gmd"] == "13.67"
    assert "not a verified operator fare" in response.json()["caveat"]


def wave_checkout_payload(passenger_count=2):
    return {
        "ride_request": {
            "origin": "Kotu",
            "destination": "Banjul",
            "passenger_count": passenger_count,
            "accessibility_needs": "Step-free access",
        },
        "fare": {
            "distance_km": "4.5",
            "rate_per_km_gmd": "8",
            "base_fare_gmd": "5",
            "passenger_count": passenger_count,
        },
    }


def enable_wave_checkout(monkeypatch):
    monkeypatch.setenv("SAFEMOVE_WAVE_MODE", "live")
    monkeypatch.setenv("SAFEMOVE_WAVE_API_KEY", "test-wave-api-key")
    monkeypatch.setenv("SAFEMOVE_WAVE_SUCCESS_URL", "https://safemove.example/success")
    monkeypatch.setenv("SAFEMOVE_WAVE_ERROR_URL", "https://safemove.example/error")


def test_wave_checkout_is_disabled_by_default_and_requires_matching_passenger_count(
    client, monkeypatch
):
    for name in (
        "SAFEMOVE_WAVE_MODE",
        "SAFEMOVE_WAVE_API_KEY",
        "SAFEMOVE_WAVE_SUCCESS_URL",
        "SAFEMOVE_WAVE_ERROR_URL",
    ):
        monkeypatch.delenv(name, raising=False)

    def unexpected_wave_request(*_args, **_kwargs):
        pytest.fail("Disabled checkout must not make a Wave request.")

    monkeypatch.setattr("app.main.urlopen", unexpected_wave_request)
    config = client.get("/api/payments/config")
    disabled_checkout = client.post(
        "/api/payments/wave/checkout",
        json=wave_checkout_payload(),
    )
    mismatched_payload = wave_checkout_payload(passenger_count=2)
    mismatched_payload["fare"]["passenger_count"] = 1
    mismatched_checkout = client.post(
        "/api/payments/wave/checkout",
        json=mismatched_payload,
    )

    assert config.status_code == 200
    assert config.json()["enabled"] is False
    assert disabled_checkout.status_code == 503
    assert mismatched_checkout.status_code == 422
    assert client.get("/api/rides/requests").json()["total"] == 0


def test_direct_ride_request_cannot_bypass_enabled_wave_checkout(client, monkeypatch):
    enable_wave_checkout(monkeypatch)

    response = client.post(
        "/api/rides/request",
        json={
            "origin": "Kotu",
            "destination": "Banjul",
            "passenger_count": 1,
        },
    )
    backup = client.get("/api/backup").json()
    backup["ride_requests"] = [
        {
            "id": 999,
            "origin": "Kotu",
            "destination": "Banjul",
            "departure_time": None,
            "passenger_count": 1,
            "accessibility_needs": None,
            "status": "recorded",
            "created_at": "2026-01-01T00:00:00Z",
        }
    ]
    restore = client.post("/api/backup/restore", json=backup)

    assert response.status_code == 409
    assert restore.status_code == 409
    assert client.get("/api/rides/requests").json()["total"] == 0


def test_wave_checkout_only_records_ride_after_wave_confirms_payment(
    client, monkeypatch
):
    enable_wave_checkout(monkeypatch)
    wave_state = {"payment_status": "processing", "checkout_status": "open"}
    create_payload = {}
    calls = []

    class FakeResponse:
        def __init__(self, value):
            self.value = value

        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return None

        def read(self):
            return json.dumps(self.value).encode("utf-8")

    def fake_urlopen(request, timeout):
        nonlocal create_payload
        assert timeout == 10
        calls.append(request.get_method())
        if request.get_method() == "POST":
            create_payload = json.loads(request.data)
            return FakeResponse(
                {
                    "id": "cos-test-123",
                    "amount": create_payload["amount"],
                    "currency": create_payload["currency"],
                    "client_reference": create_payload["client_reference"],
                    "wave_launch_url": "https://pay.wave.com/c/cos-test-123",
                }
            )
        return FakeResponse(
            {
                "id": "cos-test-123",
                "amount": create_payload["amount"],
                "currency": create_payload["currency"],
                "client_reference": create_payload["client_reference"],
                "checkout_status": wave_state["checkout_status"],
                "payment_status": wave_state["payment_status"],
                "transaction_id": "WAVE-TXN-123",
            }
        )

    monkeypatch.setattr("app.main.urlopen", fake_urlopen)
    checkout = client.post(
        "/api/payments/wave/checkout",
        json=wave_checkout_payload(),
    )

    assert checkout.status_code == 201
    assert checkout.json()["amount"] == "41.00"
    assert checkout.json()["wave_launch_url"] == "https://pay.wave.com/c/cos-test-123"
    assert create_payload["currency"] == "GMD"
    assert client.get("/api/rides/requests").json()["total"] == 0

    pending = client.get(f"/api/payments/{checkout.json()['payment_id']}")
    assert pending.status_code == 200
    assert pending.json()["status"] == "pending"
    assert client.get("/api/rides/requests").json()["total"] == 0

    wave_state.update(payment_status="succeeded", checkout_status="complete")
    paid = client.get(f"/api/payments/{checkout.json()['payment_id']}")
    repeated = client.get(f"/api/payments/{checkout.json()['payment_id']}")

    assert paid.json()["status"] == "paid"
    assert paid.json()["transaction_id"] == "WAVE-TXN-123"
    assert paid.json()["ride_request_id"] is not None
    assert repeated.json()["status"] == "paid"
    assert calls == ["POST", "GET", "GET"]
    assert client.get("/api/rides/requests").json()["total"] == 1


def test_wave_checkout_rejects_mismatched_provider_amount(client, monkeypatch):
    enable_wave_checkout(monkeypatch)

    class FakeResponse:
        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return None

        def read(self):
            return json.dumps(
                {
                    "id": "cos-wrong-amount",
                    "amount": "999.00",
                    "currency": "GMD",
                    "client_reference": "not-the-payment-reference",
                    "wave_launch_url": "https://pay.wave.com/c/cos-wrong-amount",
                }
            ).encode("utf-8")

    monkeypatch.setattr("app.main.urlopen", lambda *_args, **_kwargs: FakeResponse())
    response = client.post(
        "/api/payments/wave/checkout",
        json=wave_checkout_payload(),
    )

    assert response.status_code == 502
    assert client.get("/api/rides/requests").json()["total"] == 0


def test_wave_checkout_rejects_untrusted_provider_launch_url(client, monkeypatch):
    enable_wave_checkout(monkeypatch)

    class FakeResponse:
        def __init__(self, value):
            self.value = value

        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return None

        def read(self):
            return json.dumps(self.value).encode("utf-8")

    def fake_urlopen(request, timeout):
        body = json.loads(request.data)
        return FakeResponse(
            {
                "id": "cos-untrusted-link",
                "amount": body["amount"],
                "currency": body["currency"],
                "client_reference": body["client_reference"],
                "wave_launch_url": "https://evil.example/checkout",
            }
        )

    monkeypatch.setattr("app.main.urlopen", fake_urlopen)
    response = client.post(
        "/api/payments/wave/checkout",
        json=wave_checkout_payload(),
    )

    assert response.status_code == 502
    assert client.get("/api/rides/requests").json()["total"] == 0


@pytest.mark.parametrize(
    ("checkout_status", "payment_status", "expected_status"),
    [
        ("complete", "failed", "failed"),
        ("expired", "processing", "expired"),
    ],
)
def test_wave_terminal_statuses_do_not_create_ride_requests(
    client,
    monkeypatch,
    checkout_status,
    payment_status,
    expected_status,
):
    enable_wave_checkout(monkeypatch)
    checkout_data = {}

    class FakeResponse:
        def __init__(self, value):
            self.value = value

        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return None

        def read(self):
            return json.dumps(self.value).encode("utf-8")

    def fake_urlopen(request, timeout):
        if request.get_method() == "POST":
            checkout_data.update(json.loads(request.data))
            return FakeResponse(
                {
                    "id": "cos-terminal-test",
                    "amount": checkout_data["amount"],
                    "currency": checkout_data["currency"],
                    "client_reference": checkout_data["client_reference"],
                    "wave_launch_url": "https://pay.wave.com/c/cos-terminal-test",
                }
            )
        return FakeResponse(
            {
                "id": "cos-terminal-test",
                "amount": checkout_data["amount"],
                "currency": checkout_data["currency"],
                "client_reference": checkout_data["client_reference"],
                "checkout_status": checkout_status,
                "payment_status": payment_status,
            }
        )

    monkeypatch.setattr("app.main.urlopen", fake_urlopen)
    checkout = client.post(
        "/api/payments/wave/checkout",
        json=wave_checkout_payload(),
    )
    assert checkout.status_code == 201

    status_response = client.get(
        f"/api/payments/{checkout.json()['payment_id']}"
    )

    assert status_response.json()["status"] == expected_status
    assert client.get("/api/rides/requests").json()["total"] == 0


def test_ride_requests_persist_without_claiming_dispatch(client):
    payload = {
        "origin": "Kotu",
        "destination": "Banjul",
        "passenger_count": 2,
        "accessibility_needs": "Step-free access required",
    }

    availability = client.get("/api/rides").json()
    created = client.post("/api/rides/request", json=payload)
    listed = client.get("/api/rides/requests").json()

    assert availability["provider_connected"] is False
    assert availability["rides"] == []
    assert created.status_code == 201
    assert created.json()["status"] == "recorded"
    assert listed["total"] == 1
    assert listed["items"][0]["accessibility_needs"] == payload["accessibility_needs"]

    deleted = client.delete(f"/api/rides/requests/{created.json()['id']}")
    assert deleted.status_code == 204
    assert client.get("/api/rides/requests").json()["total"] == 0


def test_safety_guidance_does_not_invent_emergency_numbers(client):
    guidance = client.get("/api/safety/guidance").json()

    assert "does not provide emergency dispatch" in guidance["service_status"]
    assert guidance["emergency_numbers"] is None


def test_dashboard_includes_twelve_months_of_activity(client):
    client.post(
        "/api/hazards",
        json={
            "hazard_type": "Flooding",
            "description": "Standing water covers part of the road.",
            "severity": 3,
            "affected_road_users": "Pedestrians",
            "latitude": 13.45,
            "longitude": -16.58,
        },
    )
    response = client.get("/api/analytics/summary")

    assert response.status_code == 200
    monthly_activity = response.json()["monthly_activity"]
    assert len(monthly_activity) == 12
    assert all(len(point["month"]) == 7 for point in monthly_activity)
    assert monthly_activity[-1]["hazards"] == 1
    assert monthly_activity[-1]["ride_requests"] == 0
