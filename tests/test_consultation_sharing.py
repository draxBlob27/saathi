import secrets
from time import time

import pytest
from fastapi.testclient import TestClient

from server import delivery, identity, store
from server.main import create_app


CARETAKER = {"name": "Anjali Sharma", "relationship": "Daughter", "daily": False, "emergency": False}
PRESCRIPTION = {
    "medicine": "Sample tablet", "dosage": "Sample dose", "frequency": "Sample frequency",
    "duration": "Sample duration", "instructions": "Private prescription instructions",
}


@pytest.fixture
def browser(tmp_path):
    with TestClient(create_app(tmp_path / "test.sqlite3")) as client:
        yield client


def current(browser):
    return browser.get("/api/journey").raise_for_status().json()


def action(browser, journey, name, **fields):
    return browser.post("/api/action", json={
        "id": journey["id"], "version": journey["version"], "action": name, **fields,
    })


def advance(browser, journey, name, **fields):
    return action(browser, journey, name, **fields).raise_for_status().json()


def consultations(journey):
    return [notice for notice in journey["notifications"] if notice["kind"] == "consultation"]


def test_explicit_sharing_posts_one_summary_and_updates_after_callback(browser):
    journey = advance(browser, current(browser), "caretaker", caretaker=CARETAKER)
    journey = advance(browser, journey, "report", doctorAvailable=True)
    journey = advance(browser, journey, "prescribe", role="primary", prescription={
        **PRESCRIPTION, "medicine": "Previous call tablet",
    })
    journey = advance(browser, journey, "reset")

    journey = advance(browser, journey, "report", shareWithCaretaker=True, transcript="Private report")
    assert journey["shareWithCaretaker"] is True and journey["consent"] == "pending"
    assert action(browser, journey, "reply", role="covering", reply="visit").status_code == 403
    journey = advance(browser, journey, "decline")
    assert journey["shareWithCaretaker"] is True and journey["consent"] == "declined"
    assert action(browser, journey, "reply", role="covering", reply="visit").status_code == 403
    journey = advance(browser, journey, "return")
    journey = advance(browser, journey, "prescribe", role="primary", prescription=PRESCRIPTION)
    assert consultations(journey) == []

    journey = advance(browser, journey, "reply", role="primary", reply="visit")
    original, = consultations(journey)
    assert journey["stage"] == "replied" and journey["followUpAt"] is None
    assert journey["caretaker"] == {**CARETAKER, "external": False}
    assert "visit the clinic today" in original["detail"] and "क्लिनिक" in original["detailHi"]
    for field in ("medicine", "dosage", "frequency", "duration"):
        assert PRESCRIPTION[field] in original["detail"] and PRESCRIPTION[field] in original["detailHi"]
    for excluded in ("Previous call tablet", "Private report", PRESCRIPTION["instructions"], "Knee osteoarthritis"):
        assert excluded not in str(original)

    journey = advance(browser, journey, "finish")
    journey = advance(browser, journey, "caretaker", caretaker={**CARETAKER, "emergency": True})
    journey = advance(browser, journey, "read")
    journey = advance(browser, journey, "emergency")
    assert journey["notifications"][0]["kind"] == "emergency"
    assert consultations(journey)[0]["read"] is True
    journey = advance(browser, journey, "prescribe", role="primary", prescription={
        **PRESCRIPTION, "medicine": "Later tablet",
    })
    updated, = consultations(journey)
    assert updated == journey["notifications"][0]
    assert updated["id"] == original["id"] and updated["read"] is False
    assert updated["at"] >= original["at"]
    assert "Later tablet" in updated["detail"] and "Sample tablet" in updated["detail"]
    assert "Follow-up" not in updated["detail"]
    assert sum(event["title"] == "Consultation summary shared" for event in journey["events"]) == 1
    assert current(browser) == journey

    restarted = advance(browser, journey, "reset")
    assert restarted["shareWithCaretaker"] is False and consultations(restarted) == [updated]
    fresh = advance(browser, restarted, "fresh")
    assert fresh["shareWithCaretaker"] is False and consultations(fresh) == []


@pytest.mark.parametrize("share", [{}, {"shareWithCaretaker": False}])
def test_declining_or_omitting_caretaker_sharing_does_not_affect_covering_handoff(browser, share):
    journey = advance(browser, current(browser), "caretaker", caretaker=CARETAKER)
    journey = advance(browser, journey, "report", **share)
    journey = advance(browser, journey, "grant")
    assert journey["shareWithCaretaker"] is False and journey["consent"] == "granted"
    assert action(browser, journey, "reply", role="covering", reply="visit", shareWithCaretaker=True).status_code == 422
    journey = advance(browser, journey, "reply", role="covering", reply="phone")
    assert consultations(journey) == []


@pytest.mark.parametrize("change", [None, {**CARETAKER, "name": "Maya Sharma"}])
def test_changing_caretaker_invalidates_pending_sharing_and_clears_inbox(browser, change):
    journey = advance(browser, current(browser), "caretaker", caretaker=CARETAKER)
    journey = advance(browser, journey, "report", doctorAvailable=True, shareWithCaretaker=True)
    journey = advance(browser, journey, "caretaker", caretaker=change)
    journey = advance(browser, journey, "caretaker", caretaker=CARETAKER)
    journey = advance(browser, journey, "reply", role="primary", reply="phone")
    assert journey["shareWithCaretaker"] is False and consultations(journey) == []

    journey = advance(browser, journey, "reset")
    journey = advance(browser, journey, "report", doctorAvailable=True, shareWithCaretaker=True)
    journey = advance(browser, journey, "reply", role="primary", reply="phone")
    assert len(consultations(journey)) == 1
    replaced = advance(browser, journey, "caretaker", caretaker=change)
    replaced = advance(browser, replaced, "prescribe", role="primary", prescription=PRESCRIPTION)
    assert replaced["shareWithCaretaker"] is False and consultations(replaced) == []


def test_adding_caretaker_after_report_does_not_enable_sharing(browser):
    journey = advance(browser, current(browser), "report", doctorAvailable=True, shareWithCaretaker=True)
    journey = advance(browser, journey, "caretaker", caretaker=CARETAKER)
    journey = advance(browser, journey, "reply", role="primary", reply="phone")
    assert journey["shareWithCaretaker"] is False and consultations(journey) == []


def test_authenticated_consultation_is_visible_only_in_linked_inbox_and_never_queued(tmp_path, monkeypatch):
    pool_id = "ap-south-1_Example"
    origin = "https://saathi.example"
    for name, value in {
        "SAATHI_COGNITO_POOL_ID": pool_id, "SAATHI_COGNITO_CLIENT_ID": "testclient",
        "SAATHI_COGNITO_DOMAIN": "https://saathi-test.auth.ap-south-1.amazoncognito.com",
        "SAATHI_PUBLIC_ORIGIN": origin, "SAATHI_SNS_CARE_ID": "assigned",
        "SAATHI_SNS_TOPIC_ARN": "arn:aws:sns:ap-south-1:123456789012:alerts",
    }.items():
        monkeypatch.setenv(name, value)

    def unexpected_sns(*args, **kwargs):
        pytest.fail("Consultation notifications must never be sent to SNS")

    monkeypatch.setattr(delivery, "sns_client", unexpected_sns)
    path = tmp_path / "test.sqlite3"
    app = create_app(path)

    def sign_in(client, role, care_id="assigned"):
        handle = secrets.token_urlsafe(32)
        with store.connect(path, write=True) as connection:
            connection.execute("INSERT INTO auth_sessions VALUES (?, ?, ?, ?)", (
                app.state.cognito.digest(handle), role, care_id, int(time()) + 600,
            ))
        client.cookies.set(identity.SESSION, handle)

    with TestClient(app, base_url=origin, headers={"Origin": origin}) as client:
        sign_in(client, "patient")
        journey = advance(client, current(client), "caretaker", caretaker={**CARETAKER, "external": True})
        assert journey["caretaker"]["external"] is True
        journey = advance(client, journey, "report", doctorAvailable=True, shareWithCaretaker=True)
        sign_in(client, "primary")
        assert current(client)["shareWithCaretaker"] is False
        journey = advance(client, journey, "reply", role="primary", reply="phone")
        assert journey["notifications"] == []
        journey = advance(client, journey, "prescribe", role="primary", prescription=PRESCRIPTION)

        sign_in(client, "caretaker")
        view = current(client)
        shared, = consultations(view)
        assert "call the clinic today" in shared["detail"] and "फ़ोन" in shared["detailHi"]
        assert view["prescriptions"] == view["readings"] == view["events"] == []
        assert view["patient"]["history"] == "" and view["shareWithCaretaker"] is False
        assert client.get("/api/clinician", params={"id": journey["id"], "role": "primary"}).status_code == 403
        assert action(client, view, "report", shareWithCaretaker=True).status_code == 403
        sign_in(client, "caretaker", care_id="unrelated")
        assert current(client)["notifications"] == []

        with store.connect(path) as connection:
            assert connection.execute("SELECT COUNT(*) FROM delivery_outbox").fetchone() == (0,)
        settings = delivery.Settings.from_env(pool_id)
        assert settings is not None and delivery.flush(path, settings) == 0
