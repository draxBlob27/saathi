import json
from datetime import UTC, datetime, time, timedelta
from threading import Event

import pytest
from fastapi.testclient import TestClient

from server import main, store
from server.care import INDIA_TIME, Caretaker, Patient, send_daily
from server.journey import Journey
from server.main import COOKIE_NAME, create_app


DOCTOR = {"name": "Dr. Aditi Shah", "specialty": "Family medicine", "clinic": "Example Clinic"}
PATIENT = {"name": "Rekha Test", "age": 67, "city": "Pune", "history": "Fictional ankle injury"}
CARETAKER = {"name": "Maya Test", "relationship": "Daughter", "daily": True, "emergency": True}
PRESCRIPTION = {
    "medicine": "Demo label",
    "dosage": "Example dose",
    "frequency": "Example interval",
    "duration": "Example duration",
}


@pytest.fixture
def client(tmp_path):
    with TestClient(create_app(tmp_path / "care.sqlite3")) as browser:
        yield browser


def current(client):
    response = client.get("/api/journey")
    response.raise_for_status()
    return response.json()


def action(client, journey, name, **fields):
    return client.post("/api/action", json={
        "id": journey["id"], "version": journey["version"], "action": name, **fields,
    })


def advance(client, journey, name, **fields):
    response = action(client, journey, name, **fields)
    response.raise_for_status()
    return response.json()


def clinician(client, journey, role):
    return client.get("/api/clinician", params={"id": journey["id"], "role": role})


def test_patient_replacement_isolated_and_episode_reset_keeps_care(client):
    initial = current(client)
    assert initial["patient"]["name"] == "Savita Sharma"
    assert initial["readings"]
    assert action(client, initial, "doctor", doctor={**DOCTOR, "name": "Dr  arjun Sen"}).status_code == 422
    journey = advance(client, initial, "doctor", doctor=DOCTOR)
    journey = advance(client, journey, "caretaker", caretaker=CARETAKER)
    journey = advance(client, journey, "report", doctorAvailable=True)
    assert action(client, journey, "patient", patient=PATIENT).status_code == 409
    assert action(client, journey, "doctor", doctor=DOCTOR).status_code == 409
    journey = advance(client, journey, "prescribe", role="primary", prescription=PRESCRIPTION)
    reset = advance(client, journey, "reset")
    assert reset["id"] != journey["id"] and reset["stage"] == "ready"
    for field in ("patient", "doctor", "caretaker", "notifications", "readings", "prescriptions"):
        assert reset[field] == journey[field]
    assert clinician(client, journey, "primary").status_code == 403

    replaced = advance(client, reset, "patient", patient=PATIENT)
    assert replaced["id"] != reset["id"]
    assert replaced["patient"] == {**PATIENT, "demo": False}
    assert replaced["doctor"] == {**DOCTOR, "demo": False}
    assert replaced["caretaker"] is None
    assert replaced["prescriptions"] == replaced["readings"] == replaced["notifications"] == []
    assert action(client, reset, "sync").status_code == 409
    assert current(client) == replaced

    replaced = advance(client, replaced, "report", doctorAvailable=True)
    packet = clinician(client, replaced, "primary")
    packet.raise_for_status()
    assert packet.json()["records"] == []
    assert "Savita" not in str(packet.json())
    record = client.get("/api/records/rx-01", params={"id": replaced["id"], "role": "primary"})
    assert record.status_code == 404
    assert record.json() == {"detail": "Source record not found."}
    assert any(DOCTOR["name"] in event["detail"] for event in replaced["events"])
    restored = advance(client, replaced, "restore")
    assert restored["patient"] == initial["patient"] and restored["doctor"] == initial["doctor"]
    assert len(restored["readings"]) == len(initial["readings"])
    assert restored["prescriptions"] == restored["notifications"] == []


def test_prescription_access_is_independent_of_reply_and_callback(client):
    journey = advance(client, current(client), "report")
    assert action(client, journey, "prescribe", role="covering", prescription=PRESCRIPTION).status_code == 403
    journey = advance(client, journey, "decline")
    assert action(client, journey, "prescribe", role="covering", prescription=PRESCRIPTION).status_code == 403
    journey = advance(client, journey, "grant")
    assert action(client, journey, "prescribe", role="primary", prescription=PRESCRIPTION).status_code == 403
    bad = {**PRESCRIPTION, "medicine": "m" * 101}
    assert action(client, journey, "prescribe", role="covering", prescription=bad).status_code == 422
    journey = advance(client, journey, "prescribe", role="covering", prescription=PRESCRIPTION)
    first = journey["prescriptions"][0]
    assert journey["reply"] is None and journey["stage"] == "review"
    assert first["instructions"] == "" and first["doctor"] == "Dr. Arjun Sen"
    assert first["journeyId"] == journey["id"]
    journey = advance(client, journey, "reply", role="covering", reply="visit")
    journey = advance(client, journey, "prescribe", role="covering", prescription=PRESCRIPTION)
    assert journey["reply"] == "visit" and journey["stage"] == "replied"
    journey = advance(client, journey, "finish")
    journey = advance(client, journey, "prescribe", role="covering", prescription=PRESCRIPTION)
    assert journey["stage"] == "complete" and journey["followUpAt"]
    assert len({item["id"] for item in journey["prescriptions"]}) == 3


def test_caretaker_delivery_obeys_preferences_and_redacts_other_data(client):
    journey = current(client)
    assert action(client, journey, "emergency").status_code == 409
    private = "Fictional private report"
    journey = advance(client, journey, "report", doctorAvailable=True, transcript=private)
    journey = advance(client, journey, "prescribe", role="primary", prescription=PRESCRIPTION)
    journey = advance(client, journey, "caretaker", caretaker=CARETAKER)
    assert [item["kind"] for item in journey["notifications"]] == ["daily"]
    assert "620 steps" in journey["notifications"][0]["detail"]
    assert "A clinician response is pending." in journey["notifications"][0]["detail"]
    assert advance(client, journey, "daily") == journey
    journey = advance(client, journey, "emergency")
    assert [item["kind"] for item in journey["notifications"]] == ["emergency", "daily"]
    assert private not in str(journey["notifications"])
    assert PRESCRIPTION["medicine"] not in str(journey["notifications"])
    assert journey["doctor"]["name"] not in str(journey["notifications"])
    journey = advance(client, journey, "read")
    assert all(item["read"] for item in journey["notifications"])
    journey = advance(client, journey, "caretaker", caretaker={**CARETAKER, "daily": False})
    assert [item["kind"] for item in journey["notifications"]] == ["emergency"]
    assert action(client, journey, "daily").status_code == 409
    journey = advance(client, journey, "caretaker", caretaker=CARETAKER)
    assert [item["kind"] for item in journey["notifications"]] == ["emergency"]
    journey = advance(client, journey, "caretaker", caretaker={**CARETAKER, "name": "Neha Test"})
    assert [item["kind"] for item in journey["notifications"]] == ["daily"]
    removed = advance(client, journey, "caretaker", caretaker=None)
    assert removed["notifications"] == []


@pytest.mark.parametrize(("stage", "follow_up_hours", "status"), [
    ("ready", None, "No care check-in has started."),
    ("consent", None, "A care decision is pending."),
    ("waiting", None, "A clinician response is pending."),
    ("review", None, "A clinician response is pending."),
    ("replied", None, "A callback is ready."),
    ("complete", 8, "Follow-up scheduled for 10 Dec 2026, 17:00 IST."),
    ("complete", -1, "The latest care check-in is complete."),
])
def test_daily_summary_keeps_care_status_when_no_wearable_is_connected(stage, follow_up_hours, status):
    now = datetime(2026, 12, 10, 3, 30, tzinfo=UTC)
    follow_up = now + timedelta(hours=follow_up_hours) if follow_up_hours is not None else None
    journey = Journey(
        stage=stage,
        patient=Patient(**PATIENT),
        caretaker=Caretaker(**CARETAKER),
        followUpAt=follow_up,
        readings=[],
    )
    assert send_daily(journey, now=now)
    expected = f"{PATIENT['name']} · {status} No wearable readings have been shared."
    assert journey.notifications[0].detail == expected


def test_daily_scheduler_catches_up_after_restart_and_does_not_invalidate_actions(tmp_path, monkeypatch):
    db_path = tmp_path / "care.sqlite3"
    with TestClient(create_app(db_path)) as browser:
        journey = advance(browser, current(browser), "caretaker", caretaker=CARETAKER)
        cookie = browser.cookies[COOKIE_NAME]

    enrollment = datetime.fromisoformat(journey["notifications"][0]["at"]).astimezone(INDIA_TIME).date()
    same_day = datetime.combine(enrollment, time(23, 55), INDIA_TIME)
    next_day = enrollment + timedelta(days=1)
    early = datetime.combine(next_day, time(8, 59), INDIA_TIME)
    due = datetime.combine(next_day, time(9), INDIA_TIME)
    assert store.deliver_due_daily(db_path, same_day) == 0
    assert store.deliver_due_daily(db_path, early) == 0

    real_scheduler = store.deliver_due_daily
    scheduled_at = due
    delivered = Event()

    def run_with_test_clock(path):
        result = real_scheduler(path, scheduled_at)
        if result:
            delivered.set()
        return result

    monkeypatch.setattr(store, "deliver_due_daily", run_with_test_clock)
    monkeypatch.setattr(main, "DAILY_POLL_SECONDS", 0.01)
    with TestClient(create_app(db_path)) as browser:
        browser.cookies.set(COOKIE_NAME, cookie)
        updated = current(browser)
        assert updated["version"] == journey["version"]
        assert len(updated["notifications"]) == 2
        assert datetime.fromisoformat(updated["notifications"][0]["at"]) == due
        assert real_scheduler(db_path, due + timedelta(minutes=5)) == 0
        marked = advance(browser, journey, "read")
        assert all(item["read"] for item in marked["notifications"])

        delivered.clear()
        scheduled_at = due + timedelta(days=1)
        assert delivered.wait(2)
        background = current(browser)
        assert len(background["notifications"]) == 3
        assert background["version"] == marked["version"]
        assert background["notifications"][0]["read"] is False


def test_wearable_import_switches_series_deduplicates_and_rejects_old_readings(client):
    journey = current(client)
    timestamp = datetime(2024, 8, 4, 3, 30, tzinfo=UTC)
    reading = {"measuredAt": timestamp.isoformat(), "source": "csv", "steps": 825}
    journey = advance(client, journey, "sync", reading=reading)
    assert [item["source"] for item in journey["readings"]] == ["csv"]
    journey = advance(client, journey, "caretaker", caretaker=CARETAKER)
    assert "04 Aug 2024, 09:00 IST (csv)" in journey["notifications"][0]["detail"]
    journey = advance(client, journey, "sync", reading={**reading, "steps": 900})
    assert [item["steps"] for item in journey["readings"]] == [900]

    future = (datetime.now(UTC) + timedelta(hours=1)).isoformat()
    assert action(client, journey, "sync", reading={**reading, "measuredAt": future}).status_code == 422
    for count in range(1, 30):
        measured = (timestamp + timedelta(hours=count)).isoformat()
        journey = advance(client, journey, "sync", reading={
            "measuredAt": measured, "source": "bluetooth", "heartRate": 74,
        })
    assert len(journey["readings"]) == 30
    assert journey["readings"][0]["source"] == "bluetooth"
    stale = {**reading, "measuredAt": (timestamp - timedelta(hours=1)).isoformat()}
    assert action(client, journey, "sync", reading=stale).status_code == 422
    journey = advance(client, journey, "sync", reading={**reading, "source": "simulated"})
    assert [item["source"] for item in journey["readings"]] == ["simulated"]
    assert advance(client, journey, "disconnect")["readings"] == []


def test_legacy_browser_gets_persistent_defaults_after_upgrade(tmp_path):
    db_path = tmp_path / "legacy.sqlite3"
    with TestClient(create_app(db_path)) as browser:
        existing = current(browser)
        cookie = browser.cookies[COOKIE_NAME]
    new_fields = {"patient", "doctor", "caretaker", "notifications", "prescriptions", "readings", "lastDailyOn"}
    legacy = {key: value for key, value in existing.items() if key not in new_fields}
    with store.connect(db_path, write=True) as connection:
        connection.execute("UPDATE sessions SET journey = ?", (json.dumps(legacy),))
    with TestClient(create_app(db_path)) as browser:
        browser.cookies.set(COOKIE_NAME, cookie)
        upgraded = current(browser)
        assert upgraded["id"] == existing["id"]
        assert upgraded["patient"] == existing["patient"]
        assert upgraded["readings"] and current(browser) == upgraded
