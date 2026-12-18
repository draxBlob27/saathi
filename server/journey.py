from datetime import UTC, datetime, time, timedelta, timezone
from time import perf_counter
from typing import Annotated, Literal
from uuid import uuid4

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from server.handoff import build_packet


Recipient = Literal["primary", "covering"]
ClinicianReply = Literal["visit", "phone"]
Stage = Literal["ready", "consent", "waiting", "review", "replied", "complete"]
REPORT_MAX_CHARS = 1000
Transcript = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=REPORT_MAX_CHARS)
]
INDIA_TIME = timezone(timedelta(hours=5, minutes=30))


class Event(BaseModel):
    title: str
    detail: str
    at: datetime


class TraceEntry(BaseModel):
    name: str
    durationMs: float


class Journey(BaseModel):
    id: str = Field(default_factory=lambda: uuid4().hex)
    version: int = 0
    stage: Stage = "ready"
    doctorAvailable: bool = False
    customReport: bool = False
    consent: Literal["pending", "granted", "declined"] | None = None
    recipient: Recipient | None = None
    handoffMs: int | None = None
    reply: ClinicianReply | None = None
    followUpAt: datetime | None = None
    events: list[Event] = Field(default_factory=list)
    trace: list[TraceEntry] = Field(default_factory=list)

    def add_event(self, title: str, detail: str) -> None:
        self.events.append(Event(title=title, detail=detail, at=datetime.now(UTC)))


class Action(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    id: str = Field(min_length=1, max_length=64)
    version: int = Field(ge=0)
    action: Literal["report", "grant", "decline", "return", "reply", "finish", "reset"]
    doctorAvailable: bool = False
    reply: ClinicianReply | None = None
    role: Recipient | None = None
    transcript: Transcript | None = None
    captionOnly: bool = False


class TransitionError(Exception):
    """An action is out of sequence for the current journey."""


class ClinicianAccessError(Exception):
    """The selected role does not have access to this journey."""


class InvalidReplyError(Exception):
    """The action is missing the clinician's reply or role."""


def check_clinician_access(journey: Journey, role: Recipient) -> None:
    if journey.recipient != role or journey.stage not in {"review", "replied", "complete"}:
        raise ClinicianAccessError
    if role == "covering" and journey.consent != "granted":
        raise ClinicianAccessError


def prepare_handoff(
    journey: Journey, recipient: Recipient, started: float, transcript: str | None
) -> dict:
    packet = dict(build_packet(recipient, transcript))
    journey.handoffMs = round((perf_counter() - started) * 1000)
    journey.trace = [TraceEntry.model_validate(entry) for entry in packet.pop("trace", [])]
    journey.recipient = recipient
    journey.stage = "review"
    clinician = "Dr. Meera Rao" if recipient == "primary" else "Dr. Arjun Sen"
    journey.add_event(
        "Clinician handoff ready",
        f"Local AWS Strands prepared the packet and source links for {clinician}. "
        "The request stays open while the clinician reviews it.",
    )
    return packet


def apply_action(
    journey: Journey, packet: dict | None, action: Action
) -> tuple[Journey, dict | None]:
    if action.id != journey.id or action.version != journey.version:
        raise TransitionError("This journey has changed. Refresh and try again.")

    if action.action == "reset":
        return Journey(), None

    match action.action:
        case "report":
            if journey.stage != "ready":
                raise TransitionError("A report is already open for this journey.")
            started = perf_counter()
            journey.doctorAvailable = action.doctorAvailable
            journey.customReport = action.transcript is not None
            detail = (
                "Savita shared a Hindi report for her doctor."
                if journey.customReport
                else "Savita asked Saathi to tell her doctor about three days of increased knee pain."
            )
            journey.add_event(
                "Hindi call received",
                detail,
            )
            journey.add_event("Usual doctor contacted", "Saathi contacted Dr. Meera Rao first.")
            if journey.doctorAvailable:
                packet = prepare_handoff(journey, "primary", started, action.transcript)
            else:
                if action.transcript is not None:
                    packet = {"pendingTranscript": action.transcript}
                journey.consent = "pending"
                journey.stage = "consent"
                journey.add_event(
                    "Permission requested",
                    "Dr. Meera Rao is away. Saathi asked Savita for permission to share her "
                    "history with Dr. Arjun Sen.",
                )
        case "grant":
            if journey.stage not in {"consent", "waiting"}:
                raise TransitionError("There is no open request for permission.")
            started = perf_counter()
            journey.consent = "granted"
            journey.add_event(
                "Permission granted",
                "Savita agreed to share her relevant history and records with Dr. Arjun Sen.",
            )
            transcript = packet.get("pendingTranscript") if packet else None
            packet = prepare_handoff(journey, "covering", started, transcript)
        case "decline":
            if journey.stage != "consent":
                raise TransitionError("There is no pending request for permission.")
            journey.consent = "declined"
            journey.stage = "waiting"
            journey.add_event(
                "Permission declined",
                "The request remains open for Dr. Meera Rao. "
                "Saathi will call Savita when her doctor replies.",
            )
        case "return":
            if journey.stage != "waiting":
                raise TransitionError("There is no waiting request for the usual doctor.")
            started = perf_counter()
            journey.doctorAvailable = True
            journey.add_event(
                "Usual doctor returned",
                "Dr. Meera Rao is available to review Savita’s waiting request.",
            )
            transcript = packet.get("pendingTranscript") if packet else None
            packet = prepare_handoff(journey, "primary", started, transcript)
        case "reply":
            if action.reply is None or action.role is None:
                raise InvalidReplyError
            check_clinician_access(journey, action.role)
            if journey.stage != "review":
                raise TransitionError("The clinician has already replied.")
            journey.reply = action.reply
            journey.stage = "replied"
            detail = (
                "The clinician asked Savita to arrange a clinic visit."
                if action.reply == "visit"
                else "The clinician asked to speak with Savita by phone."
            )
            journey.add_event("Clinician replied", detail)
        case "finish":
            if journey.stage != "replied":
                raise TransitionError("A clinician reply is needed before this callback.")
            tomorrow = datetime.now(INDIA_TIME).date() + timedelta(days=1)
            journey.followUpAt = datetime.combine(tomorrow, time(17), INDIA_TIME)
            journey.stage = "complete"
            if action.captionOnly:
                journey.add_event(
                    "Callback simulated with captions",
                    "Saathi scheduled a check-in for tomorrow at 5 PM IST. Audio was skipped or muted.",
                )
            else:
                journey.add_event(
                    "Hindi callback completed",
                    "Saathi relayed the clinician’s response and scheduled a check-in "
                    "for tomorrow at 5:00 PM IST.",
                )

    journey.version += 1
    return journey, packet
