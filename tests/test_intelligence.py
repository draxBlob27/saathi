"""Offline checks for Strands decisions and the opt-in Bedrock boundary."""

import json
import os
from threading import Event
from unittest.mock import MagicMock

import pytest
from botocore import UNSIGNED
from botocore.config import Config
from botocore.session import Session
from botocore.stub import Stubber

from server import bedrock, handoff
from server.journey import Action, Journey, apply_action


MESSAGE = "आज चलने में परेशानी हो रही है।"
DRAFT = {
    "summary": "The patient reports difficulty walking today.",
    "translation": "I am having trouble walking today.",
}


def response(text, stop="end_turn"):
    return {"stopReason": stop, "output": {"message": {"content": [{"text": text}]}}}


@pytest.fixture(autouse=True)
def sdk(monkeypatch):
    # Never construct a real AWS session, even if the test host has credentials.
    monkeypatch.setenv("SAATHI_BEDROCK_MODEL_ID", "test-model")
    session = MagicMock()
    monkeypatch.setattr(bedrock.boto3, "Session", session)
    client = MagicMock(spec_set=["converse", "close"])
    session.return_value.client.return_value = client
    client.converse.return_value = response(json.dumps(DRAFT))
    return session, client.converse


def packet(text=None, *, opt_in=False, patient=None):
    journey = Journey()
    return handoff.build_packet(
        "primary", text, use_bedrock=opt_in,
        patient=patient or journey.patient.model_dump(), doctor=journey.doctor.model_dump(),
    )


def test_graph_joins_original_evidence_and_keeps_trace_private(sdk):
    result = packet()
    assert "fog" in result["summary"]
    assert any("indoors" in item for item in result["uncertainties"])
    assert any("20 minutes" in item for item in result["history"])
    assert any("medication list unavailable" in item for item in result["history"])
    trace = result["trace"]
    assert {item["id"]: item["dependsOn"] for item in trace} == {
        "report": [], "history": [], "questions": ["report", "history"],
        "draft": ["report"], "packet": ["questions", "draft"],
    }
    assert all(item["status"] == "complete" and item["durationMs"] >= 0 for item in trace)
    for private in ("Savita", "fog", "pain", "20 minutes", "rx-01", result["transcript"]):
        assert private not in str(trace)
    assert result["assistance"] == "local"
    sdk[0].assert_not_called()


def test_questions_follow_record_text_instead_of_id_or_line_position(monkeypatch):
    sources = {
        "other": {
            "id": "other", "title": "Prior visit", "date": "2026-01-30",
            "lines": ["Medication list unavailable.", "Usually walks for 8 minutes.", "Physiotherapy referral."],
        },
    }
    monkeypatch.setattr(handoff, "RECORDS", sources)
    result = packet(MESSAGE)
    assert "Prior visit — Usually walks for 8 minutes." in result["history"]
    for question in ("Which medicines", "usual walk", "physiotherapy"):
        assert question in str(result["uncertainties"])
    assert "usual walk of 8 minutes" in str(result["uncertainties"])
    sources["other"]["lines"] = ["Medication list verified.", "No physiotherapy referral."]
    changed = packet(MESSAGE)
    assert changed["records"] == result["records"]
    assert changed["history"] == []
    for question in ("Which medicines", "usual walk", "physiotherapy"):
        assert question not in str(changed["uncertainties"])


def test_custom_report_and_profile_do_not_inherit_the_script():
    patient = {"demo": False, "history": "Normally walks a mile."}
    walking = packet(MESSAGE, patient=patient)
    assert "usual walk" in str(walking["uncertainties"])
    assert walking["history"] == [patient["history"]]
    assert walking["records"] == []
    assert walking["translation"] == ""
    for unrelated in ("Savita", "fog", "three days", "pain", "physiotherapy", "medicines"):
        assert unrelated not in str(walking)
    fever = packet("आज बुखार है।", patient=patient)
    assert "fever" in fever["summary"]
    assert "usual walk" not in str(fever["uncertainties"])
    assert "scale" in str(packet("मेरे घुटने में दर्द है।")["uncertainties"])
    assert "scale" not in str(packet("मेरे घुटने में दर्द 6/10 है।")["uncertainties"])


@pytest.mark.parametrize("route", ["grant", "return", "primary"])
def test_cloud_draft_only_after_authorization_and_only_transcript(sdk, route):
    session, converse = sdk
    journey = Journey()
    payload = None

    def advance(name, **fields):
        nonlocal journey, payload
        action = Action(id=journey.id, version=journey.version, action=name, **fields)
        journey, payload = apply_action(journey, payload, action)
        assert MESSAGE not in journey.model_dump_json()
        assert DRAFT["summary"] not in journey.model_dump_json()

    advance("report", doctorAvailable=route == "primary", transcript=MESSAGE, bedrock=True)
    if route != "primary":
        assert journey.stage == "consent"
        session.assert_not_called()
        if route == "return":
            advance("decline")
            assert journey.stage == "waiting"
            session.assert_not_called()
        advance(route)
    assert journey.stage == "review"
    assert payload["assistance"] == "bedrock" and payload["transcript"] == MESSAGE
    assert {key: payload[key] for key in DRAFT} == DRAFT
    assert all("pending" not in key for key in payload)
    assert "Bedrock draft" in str(journey.trace)
    assert "test-model" not in str(journey)
    assert payload["uncertainties"] == packet(MESSAGE)["uncertainties"]
    config = session.return_value.client.call_args.kwargs["config"]
    assert config.read_timeout <= 5 and config.retries["total_max_attempts"] == 1
    converse.assert_called_once()
    request = converse.call_args.kwargs
    assert request["messages"] == [{"role": "user", "content": [{"text": MESSAGE}]}]
    for value in ("Savita", "Dr.", "rx-01", "arthritis", journey.id):
        assert value not in str(request)


def test_scripted_opt_in_and_missing_configuration(sdk, monkeypatch):
    session, converse = sdk
    assert bedrock.is_configured()
    scripted = packet(opt_in=True)
    assert scripted["assistance"] == "bedrock"
    assert converse.call_args.kwargs["messages"][0]["content"][0]["text"] == scripted["transcript"]
    monkeypatch.delenv("SAATHI_BEDROCK_MODEL_ID")
    assert not bedrock.is_configured()
    local = packet(opt_in=True)
    assert local["assistance"] == "fallback" and local["translation"]
    session.assert_called_once()


def test_opt_in_does_not_survive_reset_or_activate_on_grant(sdk):
    journey, pending = Journey(), None
    for name, enabled in (("report", True), ("reset", False), ("report", False), ("grant", True)):
        action = Action(id=journey.id, version=journey.version, action=name, bedrock=enabled)
        journey, pending = apply_action(journey, pending, action)
    assert pending["assistance"] == "local"
    sdk[0].assert_not_called()


@pytest.mark.parametrize("bad_result", [
    response("not JSON"),
    response(json.dumps(DRAFT), stop="max_tokens"),
    response(json.dumps({**DRAFT, "summary": "   "})),
    response(json.dumps({**DRAFT, "translation": "x" * 2001})),
    response(json.dumps({**DRAFT, "summary": "Take a pill."})),
    response(json.dumps({**DRAFT, "summary": "You have pneumonia."})),
    response(json.dumps({**DRAFT, "records": []})),
    PermissionError("secret SDK error"),
])
def test_cloud_error_or_invalid_draft_keeps_local_packet_and_trace(sdk, bad_result):
    sdk[1].side_effect = [bad_result]
    result = packet(MESSAGE, opt_in=True)
    assert "secret" not in str(result)
    assert result["assistance"] == "fallback"
    assert [node["id"] for node in result["trace"] if node["status"] == "fallback"] == ["draft"]
    expected = packet(MESSAGE)
    for key in ("summary", "transcript", "translation", "history", "records", "uncertainties"):
        assert result[key] == expected[key]


def test_slow_sdk_discovery_cannot_submit_a_late_transcript(sdk, monkeypatch):
    session, converse = sdk
    release, closed = Event(), Event()
    client = session.return_value.client.return_value
    session.return_value.client.side_effect = lambda *a, **kw: release.wait(3) and client
    client.close.side_effect = closed.set
    monkeypatch.setattr(bedrock, "DEADLINE_SECONDS", 0.1)
    try:
        result = packet(MESSAGE, opt_in=True)
        assert result["assistance"] == "fallback"
        assert not closed.is_set()
    finally:
        release.set()
    assert closed.wait(2)
    converse.assert_not_called()


def test_real_bedrock_client_can_submit_and_close_without_network(sdk, monkeypatch):
    # Use the installed SDK's real interface, stubbing only the AWS response.
    for name in ("AWS_PROFILE", "AWS_DEFAULT_PROFILE"):
        monkeypatch.delenv(name, raising=False)
    for name in ("AWS_CONFIG_FILE", "AWS_SHARED_CREDENTIALS_FILE"):
        monkeypatch.setenv(name, os.devnull)
    client = Session().create_client(
        "bedrock-runtime", region_name="ap-south-1", config=Config(signature_version=UNSIGNED),
    )
    close = MagicMock(wraps=client.close)
    monkeypatch.setattr(client, "close", close)
    sdk[0].return_value.client.return_value = client
    with Stubber(client) as stub:
        stub.add_response("converse", {
            "output": {"message": {"role": "assistant", "content": [{"text": json.dumps(DRAFT)}]}},
            "stopReason": "end_turn",
            "usage": {"inputTokens": 100, "outputTokens": 35, "totalTokens": 135},
            "metrics": {"latencyMs": 150},
        })
        result = packet(MESSAGE, opt_in=True)
        stub.assert_no_pending_responses()
    close.assert_called_once_with()
    assert result["assistance"] == "bedrock"
    assert result["translation"] == DRAFT["translation"]
