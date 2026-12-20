from __future__ import annotations

import json
import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import TYPE_CHECKING

from server.care import send_daily
from server.journey import Journey

if TYPE_CHECKING:
    from server.delivery import Settings


MAX_DELIVERY_ATTEMPTS = 3
DELIVERY_LEASE_SECONDS = 120


@dataclass(frozen=True)
class DeliveryJob:
    notification_id: str
    attempt: int


@contextmanager
def connect(db_path: Path, *, write: bool = False) -> Iterator[sqlite3.Connection]:
    connection = sqlite3.connect(db_path, timeout=10)
    try:
        with connection:
            if write:
                connection.execute("BEGIN IMMEDIATE")
            yield connection
    finally:
        connection.close()


def initialize(db_path: Path, *, delivery_settings: Settings | None = None) -> None:
    db_path.parent.mkdir(parents=True, exist_ok=True)
    with connect(db_path) as connection:
        connection.execute("PRAGMA journal_mode=WAL")
        connection.execute(
            """
            CREATE TABLE IF NOT EXISTS sessions (
                token_hash TEXT PRIMARY KEY,
                journey TEXT NOT NULL,
                packet TEXT
            )
            """
        )
    with connect(db_path, write=True) as connection:
        _initialize_delivery(connection, delivery_settings)
        legacy = connection.execute(
            "SELECT token_hash, journey FROM sessions WHERE json_type(journey, '$.patient') IS NULL"
        ).fetchall()
        for token_hash, journey_json in legacy:
            journey = Journey.model_validate_json(journey_json)
            connection.execute(
                "UPDATE sessions SET journey = ? WHERE token_hash = ?",
                (journey.model_dump_json(), token_hash),
            )


def load(
    connection: sqlite3.Connection, token_hash: str
) -> tuple[Journey, dict | None] | None:
    row = connection.execute(
        "SELECT journey, packet FROM sessions WHERE token_hash = ?", (token_hash,)
    ).fetchone()
    if row is None:
        return None
    return Journey.model_validate_json(row[0]), json.loads(row[1]) if row[1] else None


def create(
    connection: sqlite3.Connection, token_hash: str, journey: Journey, packet: dict | None = None
) -> None:
    packet_json = json.dumps(packet, ensure_ascii=False) if packet is not None else None
    connection.execute(
        "INSERT INTO sessions (token_hash, journey, packet) VALUES (?, ?, ?)",
        (token_hash, journey.model_dump_json(), packet_json),
    )


def save(
    connection: sqlite3.Connection,
    token_hash: str,
    journey: Journey,
    packet: dict | None,
    *,
    delivery_settings: Settings | None = None,
) -> None:
    _sync_delivery(connection, token_hash, journey, delivery_settings, datetime.now(UTC))
    packet_json = json.dumps(packet, ensure_ascii=False) if packet is not None else None
    connection.execute(
        "UPDATE sessions SET journey = ?, packet = ? WHERE token_hash = ?",
        (journey.model_dump_json(), packet_json, token_hash),
    )


def deliver_due_daily(
    db_path: Path, now: datetime | None = None, *, delivery_settings: Settings | None = None
) -> int:
    now = now or datetime.now(UTC)
    delivered = 0
    with connect(db_path, write=True) as connection:
        rows = connection.execute(
            "SELECT token_hash, journey FROM sessions WHERE json_extract(journey, '$.caretaker.daily') = 1"
        ).fetchall()
        for token_hash, journey_json in rows:
            journey = Journey.model_validate_json(journey_json)
            if send_daily(journey, now=now):
                _sync_delivery(connection, token_hash, journey, delivery_settings, now)
                connection.execute(
                    "UPDATE sessions SET journey = ? WHERE token_hash = ?",
                    (journey.model_dump_json(), token_hash),
                )
                delivered += 1
    return delivered


def _initialize_delivery(connection: sqlite3.Connection, settings: Settings | None) -> None:
    connection.execute(
        """
        CREATE TABLE IF NOT EXISTS delivery_scope (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            token_hash TEXT NOT NULL,
            topic_arn TEXT NOT NULL
        )
        """
    )
    connection.execute(
        """
        CREATE TABLE IF NOT EXISTS delivery_outbox (
            notification_id TEXT PRIMARY KEY,
            token_hash TEXT NOT NULL,
            kind TEXT NOT NULL,
            attempts INTEGER NOT NULL DEFAULT 0,
            available_at REAL NOT NULL
        )
        """
    )
    connection.execute(
        "CREATE INDEX IF NOT EXISTS delivery_outbox_due ON delivery_outbox (token_hash, available_at)"
    )
    previous = connection.execute("SELECT token_hash, topic_arn FROM delivery_scope").fetchone()
    current = (settings.token_hash, settings.topic_arn) if settings else None
    if previous == current:
        return

    connection.execute("DELETE FROM delivery_scope")
    connection.execute("DELETE FROM delivery_outbox")
    connection.execute(
        """
        UPDATE sessions SET journey = json_set(journey, '$.caretaker.external', json('false'))
        WHERE json_extract(journey, '$.caretaker.external') = 1
        """
    )
    if current is not None:
        connection.execute("INSERT INTO delivery_scope VALUES (1, ?, ?)", current)


def _delivery_scope_matches(connection: sqlite3.Connection, settings: Settings) -> bool:
    return connection.execute("SELECT token_hash, topic_arn FROM delivery_scope").fetchone() == (
        settings.token_hash, settings.topic_arn
    )


def _sync_delivery(
    connection: sqlite3.Connection,
    token_hash: str,
    journey: Journey,
    settings: Settings | None,
    now: datetime,
) -> None:
    caretaker = journey.caretaker
    if (
        caretaker is None or not caretaker.external or settings is None
        or not settings.applies_to(token_hash) or not _delivery_scope_matches(connection, settings)
    ):
        if caretaker is not None:
            caretaker.external = False
        connection.execute("DELETE FROM delivery_outbox WHERE token_hash = ?", (token_hash,))
        return

    row = connection.execute("SELECT journey FROM sessions WHERE token_hash = ?", (token_hash,)).fetchone()
    if row is None:
        return
    previous = Journey.model_validate_json(row[0])
    if previous.caretaker is not None and previous.caretaker.identity() != caretaker.identity():
        caretaker.external = False
        connection.execute("DELETE FROM delivery_outbox WHERE token_hash = ?", (token_hash,))
        return

    preferences = {"daily": caretaker.daily, "emergency": caretaker.emergency}
    connection.executemany(
        "DELETE FROM delivery_outbox WHERE token_hash = ? AND kind = ?",
        [(token_hash, kind) for kind, enabled in preferences.items() if not enabled],
    )
    existing_ids = {notice.id for notice in previous.notifications}
    connection.executemany(
        "INSERT INTO delivery_outbox (notification_id, token_hash, kind, available_at) VALUES (?, ?, ?, ?)",
        [
            (notice.id, token_hash, notice.kind, now.timestamp())
            for notice in journey.notifications
            if notice.id not in existing_ids and preferences.get(notice.kind, False)
        ],
    )


def claim_delivery(db_path: Path, settings: Settings, now: datetime) -> DeliveryJob | None:
    ready = now.timestamp()
    with connect(db_path, write=True) as connection:
        if not _delivery_scope_matches(connection, settings):
            return None
        connection.execute(
            "DELETE FROM delivery_outbox WHERE attempts >= ? AND available_at <= ?",
            (MAX_DELIVERY_ATTEMPTS, ready),
        )
        row = connection.execute(
            """
            SELECT notification_id, attempts FROM delivery_outbox
            WHERE token_hash = ? AND available_at <= ? AND attempts < ?
            ORDER BY available_at, notification_id LIMIT 1
            """,
            (settings.token_hash, ready, MAX_DELIVERY_ATTEMPTS),
        ).fetchone()
        if row is None:
            return None
        job = DeliveryJob(row[0], row[1] + 1)
        connection.execute(
            "UPDATE delivery_outbox SET attempts = ?, available_at = ? WHERE notification_id = ?",
            (job.attempt, ready + DELIVERY_LEASE_SECONDS, job.notification_id),
        )
        return job


def delivery_pending(db_path: Path, settings: Settings, job: DeliveryJob) -> bool:
    with connect(db_path) as connection:
        return connection.execute(
            """
            SELECT 1 FROM delivery_outbox JOIN delivery_scope USING (token_hash)
            WHERE notification_id = ? AND attempts = ? AND token_hash = ? AND topic_arn = ?
            """,
            (job.notification_id, job.attempt, settings.token_hash, settings.topic_arn),
        ).fetchone() is not None


def finish_delivery(db_path: Path, job: DeliveryJob, now: datetime, *, delivered: bool) -> None:
    with connect(db_path, write=True) as connection:
        if delivered or job.attempt >= MAX_DELIVERY_ATTEMPTS:
            connection.execute(
                "DELETE FROM delivery_outbox WHERE notification_id = ? AND attempts = ?",
                (job.notification_id, job.attempt),
            )
        else:
            next_attempt = now.timestamp() + 30 * 2 ** (job.attempt - 1)
            connection.execute(
                "UPDATE delivery_outbox SET available_at = ? WHERE notification_id = ? AND attempts = ?",
                (next_attempt, job.notification_id, job.attempt),
            )
