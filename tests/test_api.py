from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, time, timedelta
from threading import Event
from time import perf_counter

import pytest
from fastapi.testclient import TestClient

from server import transcribe as speech
from server.journey import INDIA_TIME
from server.main import COOKIE_NAME, create_app


@pytest.fixture
def client(tmp_path):
    with TestClient(create_app(tmp_path / "test.sqlite3")) as browser:
        yield browser


def action(client, journey, name, **fields):
    return client.post(
        "/api/action",
        json={"id": journey["id"], "version": journey["version"], "action": name, **fields},
    )


def clinician(client, journey, role="covering", path="/api/clinician"):
    return client.get(path, params={"id": journey["id"], "role": role})


def get_journey(client):
    response = client.get("/api/journey")
    response.raise_for_status()
    return response.json()


def advance(client, journey, name, **fields):
    response = action(client, journey, name, **fields)
    response.raise_for_status()
    return response.json()


def test_covering_handoff_requires_permission_and_clinician_reply(client):
    initial = client.get("/api/journey")
    cookie = initial.headers["set-cookie"]
    assert "HttpOnly" in cookie
    assert "SameSite=strict" in cookie
    assert initial.headers["cache-control"] == "no-store"

    journey = initial.json()
    assert journey["stage"] == "ready"
    assert action(client, journey, "grant").status_code == 409
    journey = advance(client, journey, "report", doctorAvailable=False)
    assert journey["stage"] == "consent"
    assert journey["consent"] == "pending"
    assert clinician(client, journey).status_code == 403
    assert clinician(client, journey, path="/api/records/rx-01").status_code == 403

    started = perf_counter()
    journey = advance(client, journey, "grant")
    assert journey["consent"] == "granted"
    assert journey["recipient"] == "covering"
    assert journey["stage"] == "review"
    assert journey["trace"]
    assert all(entry["name"] and entry["durationMs"] >= 0 for entry in journey["trace"])

    packet = clinician(client, journey)
    packet.raise_for_status()
    assert perf_counter() - started < 60
    assert 0 <= journey["handoffMs"] < 60000
    assert packet.headers["cache-control"] == "no-store"
    assert clinician(client, journey, "primary").status_code == 403
    assert clinician(client, journey, "primary", "/api/records/rx-01").status_code == 403
    fields = {"summary", "transcript", "translation", "history", "uncertainties", "records", "assistance"}
    assert set(packet.json()) == fields
    assert "rx-01" in [record["id"] for record in packet.json()["records"]]
    record = clinician(client, journey, path="/api/records/rx-01")
    record.raise_for_status()
    assert record.json()["id"] == "rx-01"
    assert record.json()["lines"]
    assert clinician(client, journey, path="/api/records/missing").status_code == 404

    assert get_journey(client) == journey
    assert action(client, journey, "finish").status_code == 409
    assert action(client, journey, "reply", reply="visit").status_code == 422
    assert action(client, journey, "reply", reply="visit", role="primary").status_code == 403
    journey = advance(client, journey, "reply", reply="visit", role="covering")
    assert journey["stage"] == "replied"
    assert journey["reply"] == "visit"
    assert journey["followUpAt"] is None
    assert action(client, journey, "reply", reply="phone", role="covering").status_code == 409

    journey = advance(client, journey, "finish")
    assert journey["stage"] == "complete"
    assert journey["events"][-1]["title"] == "Hindi callback completed"
    follow_up = datetime.fromisoformat(journey["followUpAt"]).astimezone(INDIA_TIME)
    last_event = datetime.fromisoformat(journey["events"][-1]["at"]).astimezone(INDIA_TIME)
    assert follow_up.date() == last_event.date() + timedelta(days=1)
    assert follow_up.time() == time(17)
    event_times = [datetime.fromisoformat(event["at"]) for event in journey["events"]]
    assert event_times == sorted(event_times)


def test_declined_permission_preserves_open_request_and_can_be_revisited(client):
    journey = advance(client, get_journey(client), "report")
    journey = advance(client, journey, "decline")
    assert journey["stage"] == "waiting"
    assert journey["consent"] == "declined"
    assert journey["recipient"] is journey["reply"] is journey["followUpAt"] is None
    assert journey["handoffMs"] is None
    assert get_journey(client) == journey
    for role in ("primary", "covering"):
        assert clinician(client, journey, role).status_code == 403
        assert clinician(client, journey, role, "/api/records/rx-01").status_code == 403
    assert action(client, journey, "finish").status_code == 409
    assert action(client, journey, "reply", reply="phone", role="covering").status_code == 403
    assert advance(client, journey, "grant")["stage"] == "review"


def test_available_primary_doctor_can_respond_directly(client):
    journey = advance(client, get_journey(client), "report", doctorAvailable=True)
    assert journey["stage"] == "review"
    assert journey["recipient"] == "primary"
    assert journey["consent"] is None
    assert clinician(client, journey, "primary").status_code == 200
    assert clinician(client, journey, "primary", "/api/records/rx-01").status_code == 200
    assert clinician(client, journey).status_code == 403
    assert clinician(client, journey, path="/api/records/rx-01").status_code == 403
    journey = advance(client, journey, "reply", reply="phone", role="primary")
    assert journey["reply"] == "phone"
    journey = advance(client, journey, "finish", captionOnly=True)
    assert journey["stage"] == "complete"
    assert journey["events"][-1]["title"] == "Callback simulated with captions"


def test_usual_doctor_return_preserves_refusal(client):
    journey = advance(client, get_journey(client), "report")
    assert action(client, journey, "return").status_code == 409
    journey = advance(client, journey, "decline")
    journey = advance(client, journey, "return")
    assert journey["stage"] == "review"
    assert journey["consent"] == "declined"
    assert journey["doctorAvailable"] is True
    assert journey["recipient"] == "primary"
    assert clinician(client, journey, "primary").status_code == 200
    assert clinician(client, journey).status_code == 403
    assert clinician(client, journey, path="/api/records/rx-01").status_code == 403
    assert action(client, journey, "grant").status_code == 409


def test_journeys_persist_and_remain_isolated_across_browsers_and_resets(tmp_path):
    db_path = tmp_path / "test.sqlite3"
    with TestClient(create_app(db_path)) as browser:
        journey = advance(browser, get_journey(browser), "report", doctorAvailable=True)
        cookie = browser.cookies[COOKIE_NAME]
        assert journey["id"] not in cookie

    with TestClient(create_app(db_path)) as first, TestClient(create_app(db_path)) as second:
        first.cookies.set(COOKIE_NAME, cookie)
        assert get_journey(first) == journey
        assert clinician(first, journey, "primary").status_code == 200
        assert get_journey(second)["id"] != journey["id"]
        assert clinician(second, journey, "primary").status_code == 403
        assert clinician(second, journey, "primary", "/api/records/rx-01").status_code == 403
        assert action(second, journey, "reply", reply="phone", role="primary").status_code == 409
        restarted = advance(first, journey, "reset")
        assert restarted["id"] != journey["id"]
        assert restarted["stage"] == "ready"
        assert restarted["events"] == []
        assert clinician(first, journey, "primary").status_code == 403
        assert action(first, journey, "reply", reply="phone", role="primary").status_code == 409


def test_simultaneous_actions_cannot_duplicate_handoff(client):
    journey = advance(client, get_journey(client), "report")
    with ThreadPoolExecutor(max_workers=2) as threads:
        grants = [threads.submit(action, client, journey, "grant") for _ in range(2)]
        assert sorted(grant.result().status_code for grant in grants) == [200, 409]
    saved = get_journey(client)
    assert saved["version"] == journey["version"] + 1
    assert [event["title"] for event in saved["events"]].count("Clinician handoff ready") == 1


@pytest.mark.parametrize("decline", [False, True])
def test_custom_report_stays_private_until_routed(client, decline):
    transcript = "आज चलने में परेशानी हो रही है।"
    journey = get_journey(client)
    for invalid in ("   ", "x" * 1001):
        assert action(client, journey, "report", transcript=invalid).status_code == 422
    journey = advance(client, journey, "report", transcript=f" {transcript} ")
    assert journey["customReport"] is True
    assert transcript not in str(get_journey(client))
    assert "three days" not in str(journey["events"])
    for role in ("primary", "covering"):
        denied = clinician(client, journey, role)
        assert denied.status_code == 403
        assert transcript not in denied.text

    if decline:
        journey = advance(client, journey, "decline")
        assert transcript not in str(get_journey(client))
        assert clinician(client, journey).status_code == 403
        journey = advance(client, journey, "return")
        assert clinician(client, journey).status_code == 403
        authorized = clinician(client, journey, "primary")
    else:
        journey = advance(client, journey, "grant")
        authorized = clinician(client, journey)
    authorized.raise_for_status()
    assert authorized.json()["transcript"] == transcript
    assert transcript not in str(get_journey(client))

    journey = advance(client, journey, "reset")
    assert journey["customReport"] is False
    journey = advance(client, journey, "report", doctorAvailable=True)
    assert clinician(client, journey, "primary").json()["transcript"] != transcript


PCM = b"\x00\x00" * 16_000


def recognize(client, journey, payload=PCM, content_type="application/octet-stream"):
    return client.post(
        "/api/transcribe",
        params={"id": journey["id"]},
        headers={"Content-Type": content_type},
        content=payload,
    )


def test_optional_speech_checks_session_audio_and_recognizer_output(client, monkeypatch):
    transcript = "मुझे डॉक्टर से बात करनी है।"
    monkeypatch.setattr(speech, "is_available", lambda: False)
    assert client.get("/api/features").json() == {"speech": False}
    assert recognize(client, {"id": "unowned"}).status_code == 403
    journey = get_journey(client)
    assert recognize(client, journey).status_code == 503

    monkeypatch.setattr(speech, "is_available", lambda: True)

    def recognize_pcm(pcm):
        assert pcm == PCM
        return f" {transcript} "

    monkeypatch.setattr(speech, "transcribe", recognize_pcm)
    assert client.get("/api/features").json() == {"speech": True}
    assert recognize(client, journey, content_type="audio/wav").status_code == 415
    assert recognize(client, journey, PCM[:-2]).status_code == 422
    assert recognize(client, journey, PCM + b"\x00").status_code == 422
    assert recognize(client, journey, PCM * 26).status_code == 413
    assert recognize(client, journey, iter([PCM * 25, PCM])).status_code == 413
    response = recognize(client, journey)
    assert response.json() == {"text": transcript}
    assert response.headers["cache-control"] == "no-store"
    assert get_journey(client) == journey

    monkeypatch.setattr(speech, "transcribe", lambda pcm: " ")
    assert recognize(client, journey).status_code == 422
    journey = advance(client, journey, "report", transcript=transcript)
    assert recognize(client, journey).status_code == 409


def test_concurrent_speech_does_not_block_journey_updates(client, monkeypatch):
    monkeypatch.setattr(speech, "is_available", lambda: True)
    started = Event()
    release = Event()

    def slow_recognizer(pcm):
        started.set()
        assert release.wait(5)
        return "आज चलने में परेशानी हो रही है।"

    monkeypatch.setattr(speech, "transcribe", slow_recognizer)
    journey = get_journey(client)
    with ThreadPoolExecutor(max_workers=1) as threads:
        recognition = threads.submit(recognize, client, journey)
        try:
            assert started.wait(5)
            assert recognize(client, journey).status_code == 429
            assert advance(client, journey, "reset")["id"] != journey["id"]
        finally:
            release.set()
        assert recognition.result(timeout=5).status_code == 403
