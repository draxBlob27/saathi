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

from server import access, bedrock, delivery, identity, store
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
from server.scenarios import completed_journey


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

    def daily_reports():
        if notifications is None:
            return store.deliver_due_daily(db_path)
        return store.deliver_due_daily(db_path, delivery_settings=notifications)

    async def daily_scheduler() -> None:
        while True:
            await asyncio.sleep(DAILY_POLL_SECONDS)
            try:
                await run_in_threadpool(daily_reports)
            except sqlite3.Error:
                logger.exception("Could not update the caretaker inbox. Will retry on the next scheduled check.")

    async def relay_notifications() -> None:
        while True:
            try:
                await run_in_threadpool(delivery.flush, db_path, notifications)
            except Exception:
                # Keep polling after transient failures without logging message contents.
                logger.warning("Notification delivery is unavailable. Will check again.")
            await asyncio.sleep(5)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        store.initialize(db_path, delivery_settings=notifications)
        await run_in_threadpool(daily_reports)
        tasks = [asyncio.create_task(daily_scheduler())]
        if notifications:
            tasks.append(asyncio.create_task(relay_notifications()))
        try:
            yield
        finally:
            for task in tasks:
                task.cancel()
            for task in tasks:
                with suppress(asyncio.CancelledError):
                    await task

    app = FastAPI(title="Saathi Demo", lifespan=lifespan)
    authenticated = identity.install_auth(app, db_path)
    notifications = delivery.Settings.from_env(app.state.cognito.pool_id if authenticated else None)
    # Serialize mutations for one care space, without holding a database write lock
    # during a model call. The single-process demo has a bounded lock pool.
    locks = [Lock() for _ in range(128)]

    def account(request: Request) -> identity.Principal | None:
        return identity.principal(request) if authenticated else None

    def has_notifications(user: identity.Principal | None) -> bool:
        return bool(user and user.role == "patient" and notifications and notifications.applies_to(user.storage_key))

    @app.get("/api/health")
    def health():
        return {"status": "ok"}

    @app.get("/api/capabilities")
    def capabilities(request: Request):
        user = account(request)
        return {
            "bedrock": bool(user and user.role == "patient" and bedrock.is_configured()),
            "external": has_notifications(user),
        }

    @app.middleware("http")
    async def prevent_api_caching(request: Request, call_next):
        # A tab can be left open while a different person signs into this browser.
        # A one-way marker lets it invalidate stale views without exposing the cookie.
        marker = ""
        if authenticated and request.url.path.startswith("/api/"):
            cookie = request.cookies.get(identity.SESSION)
            if cookie:
                marker = hashlib.sha256(("saathi-view:" + cookie).encode()).hexdigest()
            expected = request.headers.get("x-saathi-view")
            if expected and expected != marker and not request.url.path.startswith("/api/auth/"):
                return JSONResponse(status_code=401, content={"detail": "Account changed. Reload Saathi."},
                                    headers={"Cache-Control": "no-store"})
        response = await call_next(request)
        if marker and request.url.path == "/api/auth/me":
            response.headers["X-Saathi-View"] = marker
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
    def get_journey(
        request: Request, response: Response, session: SessionCookie = None, demo: str | None = None
    ) -> Journey:
        user = account(request)
        if user:
            with store.connect(db_path) as connection:
                saved = store.load(connection, user.storage_key)
            if not saved:
                with store.connect(db_path, write=True) as connection:
                    saved = store.load(connection, user.storage_key)
                    if not saved:
                        saved = (Journey(), None)
                        store.create(connection, user.storage_key, saved[0])
            return access.view(saved[0], user)
        token_hash = hash_token(session)
        if token_hash:
            with store.connect(db_path) as connection:
                saved = store.load(connection, token_hash)
            if saved is not None:
                return saved[0]

        session = secrets.token_urlsafe(32)
        journey, packet = completed_journey() if demo == "judge" else (Journey(), None)
        with store.connect(db_path, write=True) as connection:
            store.create(connection, hash_token(session), journey, packet)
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

    def check_speech_session(journey_id: str, token_hash: str) -> None:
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

        user = await run_in_threadpool(account, request)
        access.require_patient(user)
        token_hash = user.storage_key if user else hash_token(session)
        await run_in_threadpool(check_speech_session, id, token_hash)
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

        await run_in_threadpool(check_speech_session, id, token_hash)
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
        await run_in_threadpool(check_speech_session, id, token_hash)
        if not text:
            raise HTTPException(status_code=422, detail="No speech was recognized. Try recording again.")
        if len(text) > REPORT_MAX_CHARS:
            raise HTTPException(status_code=422, detail="Try recording a shorter report.")
        return {"text": text}

    @app.post("/api/action")
    def update_journey(request: Request, action: Action, session: SessionCookie = None) -> Journey:
        user = account(request)
        access.authorize(user, action)
        if action.bedrock and not (user and action.action == "report" and bedrock.is_configured()):
            raise HTTPException(403, "Bedrock drafts are unavailable for this request.")
        if action.caretaker and action.caretaker.external and not has_notifications(user):
            raise HTTPException(403, "External notifications are unavailable for this care team.")
        token_hash = user.storage_key if user else hash_token(session)
        if not token_hash:
            raise HTTPException(404, "Open the demo to start a journey.")
        with locks[hash(token_hash) % len(locks)]:
            # Only these operations can invoke Strands. Recheck the revision before
            # saving, including scheduled reports, which don't change the version.
            prepared = None
            if action.action in {"grant", "return", "explore"} or (action.action == "report" and action.doctorAvailable):
                with store.connect(db_path) as connection:
                    saved = store.load(connection, token_hash)
                if not saved:
                    raise HTTPException(404, "Open the demo to start a journey.")
                previous_event_count = len(saved[0].events)
                prepared = apply_action(*saved, action)
            with store.connect(db_path, write=True) as connection:
                saved = store.load(connection, token_hash)
                if not saved:
                    raise HTTPException(404, "Open the demo to start a journey.")
                if prepared:
                    current = saved[0]
                    if current.id != action.id or current.version != action.version:
                        raise TransitionError("This journey has changed. Refresh and try again.")
                    journey, packet = prepared
                    if action.action != "explore":
                        journey.notifications = current.notifications
                        journey.lastDailyOn = current.lastDailyOn
                        journey.events.extend(current.events[previous_event_count:])
                        journey.events.sort(key=lambda event: event.at)
                else:
                    journey, packet = apply_action(*saved, action)
                store.save(connection, token_hash, journey, packet, delivery_settings=notifications)
        return access.view(journey, user)

    def clinician_packet(request: Request, id: str, role: Recipient, session: str | None) -> dict:
        user = account(request)
        access.require_clinician(user, role)
        token_hash = user.storage_key if user else hash_token(session)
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
    def get_packet(request: Request, id: JourneyId, role: Recipient, session: SessionCookie = None) -> dict:
        return clinician_packet(request, id, role, session)

    @app.get("/api/records/{record_id}")
    def view_record(
        request: Request, record_id: str, id: JourneyId, role: Recipient, session: SessionCookie = None
    ) -> dict:
        packet = clinician_packet(request, id, role, session)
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
