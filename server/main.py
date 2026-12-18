import asyncio
import hashlib
import logging
import os
import re
import secrets
import sqlite3
from contextlib import asynccontextmanager, suppress
from pathlib import Path
from threading import Lock
from typing import Annotated

from fastapi import Cookie, FastAPI, HTTPException, Query, Request, Response
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.concurrency import run_in_threadpool

from server import store
from server.handoff import get_record
from server.journey import (
    Action,
    ClinicianAccessError,
    InvalidCareActionError,
    InvalidReplyError,
    Journey,
    REPORT_MAX_CHARS,
    Recipient,
    TransitionError,
    apply_action,
    check_clinician_access,
)


ROOT = Path(__file__).resolve().parent.parent
COOKIE_NAME = "saathi_demo"
COOKIE_MAX_AGE = 30 * 24 * 60 * 60
COOKIE_FORMAT = re.compile(r"[A-Za-z0-9_-]{43}")
SessionCookie = Annotated[str | None, Cookie(alias=COOKIE_NAME)]
JourneyId = Annotated[str, Query(min_length=1, max_length=64)]
PCM_BYTES_PER_SECOND = 16_000 * 2
MAX_PCM_BYTES = 25 * PCM_BYTES_PER_SECOND
DAILY_POLL_SECONDS = 30
logger = logging.getLogger(__name__)
recognizer_lock = Lock()


def hash_token(token: str | None) -> str:
    if token is None or COOKIE_FORMAT.fullmatch(token) is None:
        return ""
    return hashlib.sha256(token.encode()).hexdigest()


def create_app(db_path: Path | None = None) -> FastAPI:
    if db_path is None:
        db_path = Path(os.environ.get("SAATHI_DB_PATH", ROOT / ".data" / "saathi.sqlite3"))

    async def daily_scheduler() -> None:
        while True:
            await asyncio.sleep(DAILY_POLL_SECONDS)
            try:
                await run_in_threadpool(store.deliver_due_daily, db_path)
            except sqlite3.Error:
                logger.exception("Could not update the caretaker inbox. Will retry on the next scheduled check.")

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        store.initialize(db_path)
        await run_in_threadpool(store.deliver_due_daily, db_path)
        scheduler = asyncio.create_task(daily_scheduler())
        try:
            yield
        finally:
            scheduler.cancel()
            with suppress(asyncio.CancelledError):
                await scheduler

    app = FastAPI(title="Saathi Demo", lifespan=lifespan)

    @app.middleware("http")
    async def prevent_api_caching(request: Request, call_next):
        response = await call_next(request)
        if request.url.path.startswith("/api/"):
            response.headers["Cache-Control"] = "no-store"
        return response

    @app.exception_handler(TransitionError)
    async def transition_conflict(request: Request, exc: TransitionError):
        return JSONResponse(status_code=409, content={"detail": str(exc)})

    @app.exception_handler(ClinicianAccessError)
    async def access_denied(request: Request, exc: ClinicianAccessError):
        return JSONResponse(
            status_code=403, content={"detail": "No clinician access for this journey and role."}
        )

    @app.exception_handler(InvalidReplyError)
    async def invalid_reply(request: Request, exc: InvalidReplyError):
        return JSONResponse(
            status_code=422, content={"detail": "Select a clinician role and a reply."}
        )

    @app.exception_handler(InvalidCareActionError)
    async def invalid_care_action(request: Request, exc: InvalidCareActionError):
        return JSONResponse(status_code=422, content={"detail": str(exc)})

    @app.get("/api/journey")
    def get_journey(request: Request, response: Response, session: SessionCookie = None) -> Journey:
        token_hash = hash_token(session)
        if token_hash:
            with store.connect(db_path) as connection:
                saved = store.load(connection, token_hash)
            if saved is not None:
                return saved[0]

        session = secrets.token_urlsafe(32)
        journey = Journey()
        with store.connect(db_path, write=True) as connection:
            store.create(connection, hash_token(session), journey)
        response.set_cookie(
            COOKIE_NAME,
            session,
            max_age=COOKIE_MAX_AGE,
            httponly=True,
            samesite="strict",
            secure=request.url.scheme == "https",
        )
        return journey

    @app.get("/api/features")
    def features() -> dict[str, bool]:
        from server import transcribe as speech

        return {"speech": speech.is_available()}

    def check_speech_session(journey_id: str, session: str | None) -> None:
        token_hash = hash_token(session)
        if not token_hash:
            raise HTTPException(status_code=403, detail="Open an active journey to record a report.")
        with store.connect(db_path) as connection:
            saved = store.load(connection, token_hash)
        if saved is None or saved[0].id != journey_id:
            raise HTTPException(status_code=403, detail="Open an active journey to record a report.")
        if saved[0].stage != "ready":
            raise TransitionError("A report is already open for this journey.")

    @app.post("/api/transcribe")
    async def transcribe_report(
        request: Request, id: JourneyId, session: SessionCookie = None
    ) -> dict[str, str]:
        from server import transcribe as speech

        await run_in_threadpool(check_speech_session, id, session)
        media_type = request.headers.get("content-type", "").split(";", 1)[0].strip().lower()
        if media_type != "application/octet-stream":
            raise HTTPException(status_code=415, detail="Send 16 kHz mono PCM audio.")

        declared_length = request.headers.get("content-length")
        content_length = None
        if declared_length is not None:
            try:
                content_length = int(declared_length)
            except ValueError:
                raise HTTPException(status_code=400, detail="Invalid audio length.") from None
            if content_length < 0:
                raise HTTPException(status_code=400, detail="Invalid audio length.")
            if content_length > MAX_PCM_BYTES:
                raise HTTPException(status_code=413, detail="Record 25 seconds of audio or less.")

        if not await run_in_threadpool(speech.is_available):
            raise HTTPException(status_code=503, detail="Local Hindi speech recognition is unavailable.")

        pcm = bytearray()
        async for chunk in request.stream():
            if len(pcm) + len(chunk) > MAX_PCM_BYTES:
                raise HTTPException(status_code=413, detail="Record 25 seconds of audio or less.")
            pcm.extend(chunk)
        if content_length is not None and len(pcm) != content_length:
            raise HTTPException(status_code=400, detail="Invalid audio length.")
        if len(pcm) < PCM_BYTES_PER_SECOND or len(pcm) % 2:
            raise HTTPException(status_code=422, detail="Record at least one second of valid audio.")

        await run_in_threadpool(check_speech_session, id, session)
        if not recognizer_lock.acquire(blocking=False):
            raise HTTPException(status_code=429, detail="The recognizer is busy. Try again shortly.")
        try:
            text = (await run_in_threadpool(speech.transcribe, bytes(pcm))).strip()
        except RuntimeError:
            raise HTTPException(
                status_code=503, detail="Local Hindi speech recognition is unavailable."
            ) from None
        except ValueError:
            raise HTTPException(status_code=422, detail="The audio could not be recognized.") from None
        finally:
            recognizer_lock.release()
        await run_in_threadpool(check_speech_session, id, session)
        if not text:
            raise HTTPException(status_code=422, detail="No speech was recognized. Try recording again.")
        if len(text) > REPORT_MAX_CHARS:
            raise HTTPException(status_code=422, detail="Try recording a shorter report.")
        return {"text": text}

    @app.post("/api/action")
    def update_journey(action: Action, session: SessionCookie = None) -> Journey:
        token_hash = hash_token(session)
        if not token_hash:
            raise HTTPException(status_code=404, detail="Open the demo to start a journey.")
        with store.connect(db_path, write=True) as connection:
            saved = store.load(connection, token_hash)
            if saved is None:
                raise HTTPException(status_code=404, detail="Open the demo to start a journey.")
            journey, packet = apply_action(*saved, action)
            store.save(connection, token_hash, journey, packet)
        return journey

    def clinician_packet(id: str, role: Recipient, session: str | None) -> dict:
        token_hash = hash_token(session)
        if not token_hash:
            raise ClinicianAccessError
        with store.connect(db_path) as connection:
            saved = store.load(connection, token_hash)
        if saved is None:
            raise ClinicianAccessError
        journey, packet = saved
        if journey.id != id or packet is None:
            raise ClinicianAccessError
        check_clinician_access(journey, role)
        return packet

    @app.get("/api/clinician")
    def get_packet(id: JourneyId, role: Recipient, session: SessionCookie = None) -> dict:
        return clinician_packet(id, role, session)

    @app.get("/api/records/{record_id}")
    def view_record(
        record_id: str, id: JourneyId, role: Recipient, session: SessionCookie = None
    ) -> dict:
        packet = clinician_packet(id, role, session)
        if any(record["id"] == record_id for record in packet["records"]):
            record = get_record(record_id)
            if record is not None:
                return record
        raise HTTPException(status_code=404, detail="Source record not found.")

    dist = ROOT / "dist"
    if dist.is_dir():
        app.mount("/", StaticFiles(directory=dist, html=True), name="web")

    return app


app = create_app()
