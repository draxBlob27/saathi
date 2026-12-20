from datetime import UTC, datetime, time, timedelta

import pytest
from botocore.exceptions import ClientError

from server import delivery, store
from server.care import Caretaker, send_emergency, set_caretaker
from server.identity import storage_key
from server.journey import Journey
from server.metrics import INDIA_TIME


POOL_ID = "us-east-1_Example"
CARE_ID = "assigned"
TOPIC_ARN = "arn:aws:sns:us-east-1:123456789012:alert-example"
EXPECTED_PUBLISH = {
    "TopicArn": TOPIC_ARN,
    "Subject": "Saathi update",
    "Message": "A new update is available. Open Saathi and sign in to view it.",
}


@pytest.fixture
def configured(tmp_path, monkeypatch):
    monkeypatch.setenv("SAATHI_SNS_TOPIC_ARN", TOPIC_ARN)
    monkeypatch.setenv("SAATHI_SNS_CARE_ID", CARE_ID)
    settings = delivery.Settings.from_env(POOL_ID)
    assert settings is not None
    path = tmp_path / "delivery.sqlite3"
    store.initialize(path, delivery_settings=settings)
    with store.connect(path, write=True) as connection:
        store.create(connection, settings.token_hash, Journey())
    return path, settings


@pytest.fixture(autouse=True)
def no_live_sns(monkeypatch):
    def forbidden(region):
        pytest.fail(f"SNS client must be stubbed ({region})")

    monkeypatch.setattr(delivery, "sns_client", forbidden)


class StubSNS:
    def __init__(self, monkeypatch, *, failing=False, before_publish=None):
        self.messages = []
        self.failing = failing
        self.before_publish = before_publish
        monkeypatch.setattr(delivery, "sns_client", self.client)

    def client(self, region):
        assert region == "us-east-1"
        return self

    def publish(self, **message):
        self.messages.append(message)
        if self.before_publish:
            self.before_publish()
        if self.failing:
            raise ClientError({"Error": {"Code": "ServiceUnavailable"}}, "Publish")
        return {"MessageId": "example-message"}


def preferences(path, settings, *, key=None, name="Maya Test", daily=True, emergency=True, external=False):
    key = key or settings.token_hash
    with store.connect(path, write=True) as connection:
        journey, packet = store.load(connection, key)
        caretaker = Caretaker(name=name, relationship="Daughter", daily=daily, emergency=emergency, external=external)
        set_caretaker(journey, caretaker)
        store.save(connection, key, journey, packet, delivery_settings=settings)
    return journey


def urgent(path, settings, *, key=None):
    key = key or settings.token_hash
    with store.connect(path, write=True) as connection:
        journey, packet = store.load(connection, key)
        assert send_emergency(journey)
        store.save(connection, key, journey, packet, delivery_settings=settings)


def test_delivery_configuration_requires_one_authenticated_care_space(monkeypatch, configured):
    _, settings = configured
    assert settings.applies_to(storage_key(POOL_ID, CARE_ID))
    assert not settings.applies_to(storage_key("us-east-1_Another", CARE_ID))
    assert not settings.applies_to(storage_key(POOL_ID, "other"))
    assert not settings.applies_to("a" * 64)
    assert delivery.Settings.from_env(None) is None
    for topic, care_id in (("", CARE_ID), (TOPIC_ARN + ".fifo", CARE_ID), (TOPIC_ARN, "bad id"), (TOPIC_ARN, "")):
        monkeypatch.setenv("SAATHI_SNS_TOPIC_ARN", topic)
        monkeypatch.setenv("SAATHI_SNS_CARE_ID", care_id)
        assert delivery.Settings.from_env(POOL_ID) is None


def test_publishes_only_new_opted_in_events_with_a_generic_message(configured, monkeypatch):
    path, settings = configured
    stub = StubSNS(monkeypatch)
    journey = preferences(path, settings)
    urgent(path, settings)
    preferences(path, settings, external=True)
    assert delivery.flush(path, settings) == 0

    urgent(path, settings)
    due = datetime.combine(journey.lastDailyOn + timedelta(days=1), time(9), INDIA_TIME)
    assert store.deliver_due_daily(path, due, delivery_settings=settings) == 1
    assert store.deliver_due_daily(path, due, delivery_settings=settings) == 0
    store.initialize(path, delivery_settings=settings)
    assert delivery.flush(path, settings, now=due) == 2
    assert delivery.flush(path, settings, now=due) == 0
    assert stub.messages == [EXPECTED_PUBLISH, EXPECTED_PUBLISH]


def test_demo_and_other_signed_in_care_spaces_cannot_enable_delivery(configured):
    path, settings = configured
    for key in ("a" * 64, storage_key(POOL_ID, "other")):
        with store.connect(path, write=True) as connection:
            store.create(connection, key, Journey())
        journey = preferences(path, settings, key=key, external=True)
        assert not journey.caretaker.external
        urgent(path, settings, key=key)
    assert delivery.flush(path, settings) == 0


def test_revoke_toggle_or_replacement_cancels_pending_delivery(configured, monkeypatch):
    path, settings = configured
    stub = StubSNS(monkeypatch)
    preferences(path, settings, external=True)
    urgent(path, settings)
    preferences(path, settings, external=True, daily=False)
    assert delivery.flush(path, settings) == 1

    urgent(path, settings)
    preferences(path, settings, daily=False)
    preferences(path, settings, external=True, daily=False)
    assert delivery.flush(path, settings) == 0

    urgent(path, settings)
    replacement = preferences(path, settings, name="Neha Test", external=True)
    assert not replacement.caretaker.external
    assert delivery.flush(path, settings) == 0

    preferences(path, settings, name="Neha Test", external=True)
    urgent(path, settings)
    with store.connect(path, write=True) as connection:
        journey, packet = store.load(connection, settings.token_hash)
        set_caretaker(journey, None)
        store.save(connection, settings.token_hash, journey, packet, delivery_settings=settings)
    assert delivery.flush(path, settings) == 0
    assert stub.messages == [EXPECTED_PUBLISH]


def test_recipient_change_revokes_consent_and_discards_pending_delivery(configured, monkeypatch):
    path, settings = configured
    preferences(path, settings, external=True)
    urgent(path, settings)
    monkeypatch.setenv("SAATHI_SNS_TOPIC_ARN", TOPIC_ARN + "-replacement")
    replacement = delivery.Settings.from_env(POOL_ID)
    store.initialize(path, delivery_settings=replacement)
    with store.connect(path) as connection:
        journey, _ = store.load(connection, settings.token_hash)
    assert not journey.caretaker.external
    assert len(journey.notifications) == 2
    assert delivery.flush(path, settings) == 0
    assert delivery.flush(path, replacement) == 0


def test_outbox_rolls_back_with_inbox(configured):
    path, settings = configured
    with pytest.raises(ValueError), store.connect(path, write=True) as connection:
        journey, packet = store.load(connection, settings.token_hash)
        set_caretaker(journey, Caretaker(name="Maya Test", relationship="Daughter", daily=True, emergency=True, external=True))
        store.save(connection, settings.token_hash, journey, packet, delivery_settings=settings)
        raise ValueError("simulate failed commit")
    with store.connect(path) as connection:
        journey, _ = store.load(connection, settings.token_hash)
    assert not journey.notifications
    assert delivery.flush(path, settings) == 0


def test_failed_publishes_are_bounded_and_do_not_hold_write_lock(configured, monkeypatch):
    path, settings = configured
    preferences(path, settings, daily=False, external=True)
    urgent(path, settings)
    start = datetime.now(UTC)

    def use_database_during_publish():
        with store.connect(path, write=True) as connection:
            assert connection.execute("SELECT COUNT(*) FROM delivery_outbox").fetchone() == (1,)
        assert store.claim_delivery(path, settings, start) is None

    stub = StubSNS(monkeypatch, failing=True, before_publish=use_database_during_publish)
    for elapsed in (0, 29, 30, 89, 90, 300):
        assert delivery.flush(path, settings, now=start + timedelta(seconds=elapsed)) == 0
    assert stub.messages == [EXPECTED_PUBLISH] * 3
    with store.connect(path) as connection:
        assert connection.execute("SELECT COUNT(*) FROM delivery_outbox").fetchone() == (0,)


def test_rechecks_revocation_after_sdk_setup(configured, monkeypatch):
    path, settings = configured
    preferences(path, settings, external=True)
    stub = StubSNS(monkeypatch)

    def revoke_before_publish(region):
        preferences(path, settings, external=False)
        return stub.client(region)

    monkeypatch.setattr(delivery, "sns_client", revoke_before_publish)
    assert delivery.flush(path, settings) == 0
    assert stub.messages == []


def test_claimed_reminder_recovers_after_worker_restart(configured, monkeypatch):
    path, settings = configured
    preferences(path, settings, external=True, emergency=False)
    start = datetime.now(UTC)
    job = store.claim_delivery(path, settings, start)
    assert job is not None
    store.initialize(path, delivery_settings=settings)
    assert delivery.flush(path, settings, now=start + timedelta(seconds=119)) == 0
    stub = StubSNS(monkeypatch)
    assert delivery.flush(path, settings, now=start + timedelta(seconds=120)) == 1
    assert stub.messages == [EXPECTED_PUBLISH]
