import json
import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime
from pathlib import Path

from server.care import send_daily
from server.journey import Journey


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


def initialize(db_path: Path) -> None:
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


def create(connection: sqlite3.Connection, token_hash: str, journey: Journey) -> None:
    connection.execute(
        "INSERT INTO sessions (token_hash, journey) VALUES (?, ?)",
        (token_hash, journey.model_dump_json()),
    )


def save(
    connection: sqlite3.Connection, token_hash: str, journey: Journey, packet: dict | None
) -> None:
    packet_json = json.dumps(packet, ensure_ascii=False) if packet is not None else None
    connection.execute(
        "UPDATE sessions SET journey = ?, packet = ? WHERE token_hash = ?",
        (journey.model_dump_json(), packet_json, token_hash),
    )


def deliver_due_daily(db_path: Path, now: datetime | None = None) -> int:
    now = now or datetime.now(UTC)
    delivered = 0
    with connect(db_path, write=True) as connection:
        rows = connection.execute(
            "SELECT token_hash, journey FROM sessions WHERE json_extract(journey, '$.caretaker.daily') = 1"
        ).fetchall()
        for token_hash, journey_json in rows:
            journey = Journey.model_validate_json(journey_json)
            if send_daily(journey, now=now):
                connection.execute(
                    "UPDATE sessions SET journey = ? WHERE token_hash = ?",
                    (journey.model_dump_json(), token_hash),
                )
                delivered += 1
    return delivered
