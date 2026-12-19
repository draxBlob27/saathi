import json
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from server import journey as journey_module, store
from server.main import COOKIE_NAME, create_app
from server.metrics import INDIA_TIME


PROFILE = {
    "allergies": "Fictional allergy",
    "conditions": "Fictional condition",
    "medicines": "Fictional medicine",
    "emergencyName": "Fictional contact",
    "emergencyPhone": "+91 00000 12345",
}
ANSWERS = {"mood": 2, "pain": 1, "sleep": 0, "appetite": 1, "mobility": 2, "note": "Private note"}
PRESCRIPTION = {
    "medicine": "Demo medicine", "dosage": "Demo dose", "frequency": "As discussed", "duration": "As directed",
}
CARETAKER = {"name": "Demo caretaker", "relationship": "Child", "daily": True, "emergency": True}


@pytest.fixture
def clock(monkeypatch):
    class Clock(datetime):
        current = datetime(2026, 12, 19, 8, 45, 30, tzinfo=INDIA_TIME)

        @classmethod
        def now(cls, tz=None):
            return cls.current.astimezone(tz)

    monkeypatch.setattr(journey_module, "datetime", Clock)
    return Clock


@pytest.fixture
def client(tmp_path, clock):
    with TestClient(create_app(tmp_path / "wellbeing.sqlite3")) as browser:
        yield browser


def current(client):
    response = client.get("/api/journey")
    response.raise_for_status()
    return response.json()


def action(client, journey, name, **payload):
    return client.post("/api/action", json={"id": journey["id"], "version": journey["version"],
                                           "action": name, **payload})


def advance(client, journey, name, **payload):
    response = action(client, journey, name, **payload)
    response.raise_for_status()
    return response.json()


def prescribe(client):
    journey = advance(client, current(client), "report", doctorAvailable=True)
    return advance(client, journey, "prescribe", role="primary", prescription=PRESCRIPTION)


def reminder(journey, **overrides):
    return {"prescriptionId": journey["prescriptions"][0]["id"], "startDate": "2026-12-19",
            "endDate": "2026-12-20", "times": ["08:45", "13:00"], **overrides}


def test_profile_and_checkin_validation_and_daily_ist_upsert(client, clock):
    clock.current = datetime(2026, 12, 19, 23, 59, 59, tzinfo=INDIA_TIME)
    initial = current(client)
    assert set(initial["profile"]) == set(PROFILE) and not any(initial["profile"].values())
    for fields in ({"conditions": "x" * 501}, {"emergencyName": "x" * 81}, {"emergencyPhone": "x" * 33}):
        assert action(client, initial, "profile", profile={**PROFILE, **fields}).status_code == 422
    journey = advance(client, initial, "profile", profile={**PROFILE, "conditions": "  Fictional condition  "})
    assert journey["profile"] == PROFILE
    assert action(client, initial, "checkin", checkIn=ANSWERS).status_code == 409
    for fields in ({"mood": True}, {"pain": 3}, {"sleep": "1"}, {"day": "2026-12-19"}, {"note": "x" * 501}):
        assert action(client, journey, "checkin", checkIn={**ANSWERS, **fields}).status_code == 422

    journey = advance(client, journey, "checkin", checkIn=ANSWERS)
    first, = journey["checkIns"]
    assert first["day"] == "2026-12-19"
    assert datetime.fromisoformat(first["at"]) == clock.current
    identity = first["id"]
    journey = advance(client, journey, "checkin", checkIn={**ANSWERS, "mood": 0})
    updated, = journey["checkIns"]
    assert updated["id"] == identity and updated["mood"] == 0
    assert journey["stage"] == "ready" and journey["followUpAt"] is None

    clock.current += timedelta(seconds=1)
    journey = advance(client, journey, "checkin", checkIn=ANSWERS)
    assert [item["day"] for item in journey["checkIns"]] == ["2026-12-20", "2026-12-19"]
    assert journey["checkIns"][0]["id"] != identity
    assert current(client) == journey


@pytest.mark.parametrize("overrides", [
    {"prescriptionId": "other-patient"}, {"startDate": "2026-12-18"}, {"startDate": "2026-12-32"},
    {"startDate": "2026-12-19T00:00:00"}, {"endDate": "2026-12-18"}, {"endDate": "2027-12-20"},
    {"times": []}, {"times": ["8:45"]}, {"times": ["24:00"]}, {"times": ["08:45", "08:45"]},
    {"times": [f"00:0{i}" for i in range(7)]}, {"endDate": "2026-12-19", "times": ["08:44"]},
])
def test_rejects_invalid_reminder_schedules(client, overrides):
    journey = prescribe(client)
    assert action(client, journey, "schedule", schedule=reminder(journey, **overrides)).status_code == 422
    assert current(client) == journey


def test_dose_occurrence_snooze_final_response_and_stop(client, clock):
    journey = prescribe(client)
    settings = reminder(journey, times=["13:00", "08:44", "08:45"])
    journey = advance(client, journey, "schedule", schedule=settings)
    schedule, = journey["schedules"]
    assert schedule["times"] == ["08:44", "08:45", "13:00"]
    assert action(client, journey, "schedule", schedule=settings).status_code == 409

    base = {"scheduleId": schedule["id"], "status": "taken"}
    for invalid in ("2026-12-19T08:44:00+05:30", "2026-12-19T08:45:01+05:30", "2026-12-19T13:00:00+05:30",
                    "2026-12-19T08:45:00", "2026-12-18T08:45:00+05:30", 1797630600):
        assert action(client, journey, "dose", **base, dueAt=invalid).status_code == 422
    assert action(client, journey, "dose", **{**base, "scheduleId": "other-schedule"},
                  dueAt="2026-12-19T08:45:00+05:30").status_code == 422

    occurrence = {"scheduleId": schedule["id"], "dueAt": "2026-12-19T08:45:00+05:30"}
    before_snooze = journey
    journey = advance(client, journey, "dose", **occurrence, status="snoozed")
    response, = journey["doses"]
    assert response["status"] == "snoozed"
    assert datetime.fromisoformat(response["dueAt"]) == datetime(2026, 12, 19, 3, 15, tzinfo=UTC)
    assert datetime.fromisoformat(response["snoozedUntil"]) == clock.current + timedelta(minutes=10)
    assert action(client, before_snooze, "dose", **occurrence, status="taken").status_code == 409
    clock.current += timedelta(minutes=1)
    assert advance(client, journey, "dose", **occurrence, status="snoozed") == journey
    clock.current += timedelta(minutes=9)
    journey = advance(client, journey, "dose", **occurrence, status="snoozed")
    assert datetime.fromisoformat(journey["doses"][0]["snoozedUntil"]) == clock.current + timedelta(minutes=10)

    journey = advance(client, journey, "dose", **{**occurrence, "dueAt": response["dueAt"]}, status="taken")
    final, = journey["doses"]
    assert final["status"] == "taken" and final["snoozedUntil"] is None
    assert action(client, journey, "dose", **occurrence, status="skipped").status_code == 409
    journey = advance(client, journey, "stop", scheduleId=schedule["id"])
    assert datetime.fromisoformat(journey["schedules"][0]["stoppedAt"]) == clock.current
    assert advance(client, journey, "stop", scheduleId=schedule["id"]) == journey
    assert action(client, journey, "dose", **occurrence, status="snoozed").status_code == 409
    journey = advance(client, journey, "schedule", schedule=settings)
    assert len(journey["schedules"]) == 2 and journey["doses"] == [final]


@pytest.mark.parametrize("final_status", ["taken", "skipped"])
def test_stopping_and_recreating_a_schedule_cannot_reopen_a_final_dose(client, clock, final_status):
    journey = prescribe(client)
    settings = reminder(journey, times=["08:45", "08:46"])
    journey = advance(client, journey, "schedule", schedule=settings)
    original = journey["schedules"][0]["id"]
    journey = advance(client, journey, "dose", scheduleId=original,
                      dueAt="2026-12-19T08:45:00+05:30", status=final_status)
    journey = advance(client, journey, "stop", scheduleId=original)
    journey = advance(client, journey, "schedule", schedule=settings)
    replacement = journey["schedules"][0]["id"]
    assert replacement != original

    for status in ("taken", "skipped", "snoozed"):
        response = action(client, journey, "dose", scheduleId=replacement,
                          dueAt="2026-12-19T03:15:00Z", status=status)
        assert response.status_code == 409
        assert response.json()["detail"] == "This dose already has a recorded response."
    assert current(client) == journey

    journey = advance(client, journey, "prescribe", role="primary", prescription=PRESCRIPTION)
    journey = advance(client, journey, "schedule", schedule=reminder(journey, times=["08:45"]))
    other_prescription = journey["schedules"][0]["id"]
    journey = advance(client, journey, "dose", scheduleId=other_prescription,
                      dueAt="2026-12-19T08:45:00+05:30", status="taken")
    clock.current += timedelta(minutes=1)
    journey = advance(client, journey, "dose", scheduleId=replacement,
                      dueAt="2026-12-19T08:46:00+05:30", status="taken")
    assert [dose["scheduleId"] for dose in journey["doses"]] == [replacement, other_prescription, original]


def test_expired_schedule_can_be_replaced_including_end_date_boundary(client, clock):
    journey = prescribe(client)
    settings = reminder(journey, endDate="2026-12-19", times=["08:45"])
    journey = advance(client, journey, "schedule", schedule=settings)
    clock.current += timedelta(days=1)
    new_settings = {**settings, "startDate": "2026-12-20", "endDate": "2027-12-20"}
    journey = advance(client, journey, "schedule", schedule=new_settings)
    assert [item["endDate"] for item in journey["schedules"]] == ["2027-12-20", "2026-12-19"]


def test_milestones_persist_on_reset_without_sharing_private_data(tmp_path, clock):
    db_path = tmp_path / "wellbeing.sqlite3"
    with TestClient(create_app(db_path)) as browser:
        journey = advance(browser, current(browser), "profile", profile=PROFILE)
        journey = advance(browser, journey, "checkin", checkIn=ANSWERS)
        journey = advance(browser, journey, "caretaker", caretaker=CARETAKER)
        journey = advance(browser, journey, "report")
        journey = advance(browser, journey, "decline")
        query = {"id": journey["id"], "role": "covering"}
        assert browser.get("/api/clinician", params=query).status_code == 403
        journey = advance(browser, journey, "grant")
        packet = browser.get("/api/clinician", params=query)
        packet.raise_for_status()
        assert not {"profile", "checkIns", "schedules", "doses", "milestones"} & packet.json().keys()
        for private_value in (*PROFILE.values(), ANSWERS["note"]):
            assert private_value not in packet.text
            assert all(private_value not in notice["detail"] for notice in journey["notifications"])

        journey = advance(browser, journey, "prescribe", role="covering", prescription=PRESCRIPTION)
        journey = advance(browser, journey, "schedule", schedule=reminder(journey))
        journey = advance(browser, journey, "dose", scheduleId=journey["schedules"][0]["id"],
                          dueAt="2026-12-19T08:45:00+05:30", status="skipped")
        journey = advance(browser, journey, "reply", role="covering", reply="phone")
        journey = advance(browser, journey, "finish")
        assert [item["kind"] for item in journey["milestones"]] == ["report", "decline", "grant", "reply", "finish"]
        assert {item["journeyId"] for item in journey["milestones"]} == {journey["id"]}
        reset = advance(browser, journey, "reset")
        assert browser.get("/api/clinician", params=query).status_code == 403
        assert reset["id"] != journey["id"] and not reset["events"] and reset["followUpAt"] is None
        retained = ("profile", "checkIns", "schedules", "doses", "milestones")
        assert all(reset[key] == journey[key] for key in retained)
        cookie = browser.cookies[COOKIE_NAME]

    with TestClient(create_app(db_path)) as browser:
        browser.cookies.set(COOKIE_NAME, cookie)
        restarted = current(browser)
        assert all(restarted[key] == reset[key] for key in retained)
        replaced = advance(browser, restarted, "patient", patient={"name": "New patient", "age": 63, "city": "Pune"})
        assert all(not replaced[key] for key in retained[1:]) and not any(replaced["profile"].values())
        journey = advance(browser, replaced, "profile", profile=PROFILE)
        journey = advance(browser, journey, "report")
        journey = advance(browser, journey, "decline")
        journey = advance(browser, journey, "return")
        assert [item["kind"] for item in journey["milestones"]] == ["report", "decline", "return"]
        restored = advance(browser, journey, "restore")
        assert all(not restored[key] for key in retained[1:]) and not any(restored["profile"].values())


def test_legacy_row_loads_new_defaults_without_changing_the_episode(tmp_path):
    db_path = tmp_path / "legacy.sqlite3"
    new_fields = ("profile", "checkIns", "schedules", "doses", "milestones")
    with TestClient(create_app(db_path)) as browser:
        initial = current(browser)
        cookie = browser.cookies[COOKIE_NAME]
    old_row = {key: value for key, value in initial.items() if key not in new_fields}
    with store.connect(db_path, write=True) as connection:
        connection.execute("UPDATE sessions SET journey = ?", (json.dumps(old_row),))
    with TestClient(create_app(db_path)) as browser:
        browser.cookies.set(COOKIE_NAME, cookie)
        assert current(browser) == initial
        saved = advance(browser, initial, "profile", profile=PROFILE)
        assert current(browser) == saved
