import secrets
from datetime import date, datetime, time, timedelta

import pytest
from fastapi.testclient import TestClient

from server import bedrock, delivery, identity, store
from server.main import COOKIE_NAME, create_app
from server.metrics import INDIA_TIME


def action(browser, journey, name, **fields):
    return browser.post("/api/action", json={
        "id": journey["id"], "version": journey["version"], "action": name, **fields,
    })


def packet(browser, journey, role="covering"):
    return browser.get("/api/clinician", params={"id": journey["id"], "role": role})


def assert_fresh(journey):
    assert journey["stage"] == "ready"
    assert journey["version"] == 0
    assert journey["patient"]["name"] == "Savita Sharma"
    assert journey["patient"]["history"] == "Knee osteoarthritis"
    assert journey["doctor"]["name"] == "Dr. Meera Rao"
    assert journey["followUpAt"] is journey["caretaker"] is journey["reply"] is None
    assert len(journey["readings"]) == 14
    assert all(reading["source"] == "simulated" for reading in journey["readings"])
    for field in ("events", "trace", "checkIns", "milestones", "notifications", "prescriptions", "schedules", "doses"):
        assert journey[field] == []


def test_judge_entry_runs_local_handoff_and_persists_with_browser_session(tmp_path, monkeypatch):
    def unexpected_bedrock(*args, **kwargs):
        pytest.fail("The fictional fixture must run entirely locally")

    monkeypatch.setattr(bedrock, "draft_english", unexpected_bedrock)
    path = tmp_path / "scenarios.sqlite3"
    with TestClient(create_app(path)) as judge, TestClient(create_app(path)) as recording:
        fresh = recording.get("/api/journey").json()
        assert_fresh(fresh)
        assert recording.get("/api/journey?demo=judge").json() == fresh

        completed = judge.get("/api/journey?demo=judge").json()
        cookie = judge.cookies[COOKIE_NAME]
        assert completed["stage"] == "complete"
        assert completed["version"] == 0
        assert completed["recipient"] == "covering" and completed["consent"] == "granted"
        assert completed["reply"] == "visit"
        assert completed["followUpAt"]
        assert any(event["title"] == "Hindi callback completed" for event in completed["events"])
        assert {row["id"] for row in completed["trace"]} == {"report", "history", "questions", "draft", "packet"}
        assert all(row["durationMs"] > 0 and row["status"] == "complete" for row in completed["trace"])
        rx, = completed["prescriptions"]
        schedule, = completed["schedules"]
        assert "sample" in rx["medicine"].lower()
        assert rx["journeyId"] == completed["id"]
        assert schedule["prescriptionId"] == rx["id"] and schedule["times"]
        assert len(completed["readings"]) == 14 and len(completed["checkIns"]) >= 2
        assert {entry["kind"] for entry in completed["milestones"]} == {"report", "grant", "reply", "finish"}
        caretaker = completed["caretaker"]
        assert caretaker["name"] and caretaker["relationship"] and not caretaker["external"]
        assert completed["shareWithCaretaker"] is True
        assert [item["kind"] for item in completed["notifications"]] == ["emergency", "daily", "consultation"]
        assert "Follow-up scheduled" in completed["notifications"][1]["detail"]
        assert rx["medicine"] in completed["notifications"][2]["detailHi"]
        assert packet(judge, completed).json()["assistance"] == "local"
        assert packet(judge, completed, role="primary").status_code == 403
        assert packet(recording, completed).status_code == 403
        assert action(recording, completed, "fresh").status_code == 409

    with TestClient(create_app(path)) as judge:
        judge.cookies.set(COOKIE_NAME, cookie)
        assert judge.get("/api/journey?demo=judge").json() == completed
        assert packet(judge, completed).status_code == 200


def test_switching_replaces_one_session_and_ignores_old_actions(tmp_path):
    app = create_app(tmp_path / "scenarios.sqlite3")
    with TestClient(app) as first, TestClient(app) as second:
        initial = first.get("/api/journey").json()
        neighbor = second.get("/api/journey?demo=judge").json()
        previous = action(first, initial, "checkin", checkIn={
            "mood": 2, "pain": 0, "sleep": 0, "appetite": 0, "mobility": 0, "note": "Custom note",
        }).json()
        completed = action(first, previous, "explore").json()
        assert completed["id"] not in {initial["id"], neighbor["id"]}
        assert completed["caretaker"] is not None
        assert all(check_in["note"] != "Custom note" for check_in in completed["checkIns"])
        assert completed["prescriptions"][0]["id"] != neighbor["prescriptions"][0]["id"]
        marked = action(first, completed, "read").json()
        assert all(item["read"] for item in marked["notifications"])
        assert first.get("/api/journey?demo=judge").json() == marked
        assert action(first, completed, "fresh").status_code == 409

        fresh = action(first, marked, "fresh").json()
        assert_fresh(fresh)
        assert fresh["id"] != completed["id"]
        assert packet(first, completed).status_code == 403
        assert first.get("/api/journey?demo=judge").json() == fresh
        assert second.get("/api/journey").json() == neighbor


def test_judge_caretaker_remains_local_during_scheduled_report(tmp_path, monkeypatch):
    path = tmp_path / "scenarios.sqlite3"
    settings = delivery.Settings(
        identity.storage_key("us-east-1_Example", "assigned"),
        "arn:aws:sns:us-east-1:123456789012:alerts", "us-east-1",
    )

    def unexpected_sns(*args, **kwargs):
        pytest.fail("A fictional caretaker must never send SNS alerts")

    monkeypatch.setattr(delivery, "sns_client", unexpected_sns)
    with TestClient(create_app(path)) as judge:
        journey = judge.get("/api/journey?demo=judge").json()
        caretaker = dict(journey["caretaker"], external=True)
        assert action(judge, journey, "caretaker", caretaker=caretaker).status_code == 403
        store.initialize(path, delivery_settings=settings)
        next_day = date.fromisoformat(journey["lastDailyOn"]) + timedelta(days=1)
        now = datetime.combine(next_day, time(9), INDIA_TIME)
        assert store.deliver_due_daily(path, now, delivery_settings=settings) == 1
        updated = judge.get("/api/journey").json()
        assert len(updated["notifications"]) == 4 and not updated["caretaker"]["external"]
        with store.connect(path) as connection:
            assert connection.execute("SELECT COUNT(*) FROM delivery_outbox").fetchone() == (0,)
        assert delivery.flush(path, settings, now=now) == 0


def test_authenticated_care_space_cannot_load_demo_scenarios(tmp_path, monkeypatch):
    settings = {
        "SAATHI_COGNITO_POOL_ID": "ap-south-1_Example", "SAATHI_COGNITO_CLIENT_ID": "testclient",
        "SAATHI_COGNITO_DOMAIN": "https://saathi-test.auth.ap-south-1.amazoncognito.com",
        "SAATHI_PUBLIC_ORIGIN": "https://saathi.example",
    }
    for name, value in settings.items():
        monkeypatch.setenv(name, value)
    path = tmp_path / "scenarios.sqlite3"
    app = create_app(path)
    origin = settings["SAATHI_PUBLIC_ORIGIN"]
    with TestClient(app, base_url=origin, headers={"Origin": origin}) as browser:
        assert browser.get("/api/journey?demo=judge").status_code == 401
        cookie = secrets.token_urlsafe(32)
        expires = int(datetime.now().timestamp()) + 600
        with store.connect(path, write=True) as connection:
            connection.execute("INSERT INTO auth_sessions VALUES (?, ?, ?, ?)", (
                app.state.cognito.digest(cookie), "patient", "assigned", expires,
            ))
        browser.cookies.set(identity.SESSION, cookie)
        actual = browser.get("/api/journey?demo=judge").json()
        assert_fresh(actual)
        assert action(browser, actual, "explore").status_code == 403
        assert action(browser, actual, "fresh").status_code == 403
        assert browser.get("/api/journey").json() == actual
        assert COOKIE_NAME not in browser.cookies
