from datetime import UTC, date, datetime, time, timedelta
from time import perf_counter
from typing import Annotated, Literal
from uuid import uuid4

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from server.care import (
    INDIA_TIME,
    Caretaker,
    Doctor,
    DoctorInput,
    Notification,
    Patient,
    PatientInput,
    Prescription,
    PrescriptionInput,
    demo_doctor,
    demo_patient,
    send_daily,
    send_emergency,
    set_caretaker,
)
from server.handoff import build_packet
from server.metrics import Reading, demo_readings


Recipient = Literal["primary", "covering"]
ClinicianReply = Literal["visit", "phone"]
Stage = Literal["ready", "consent", "waiting", "review", "replied", "complete"]
REPORT_MAX_CHARS = 1000
Transcript = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=REPORT_MAX_CHARS)
]
COVERING_DOCTOR = "Dr. Arjun Sen"
READINGS_LIMIT = 30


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
    patient: Patient = Field(default_factory=demo_patient)
    doctor: Doctor = Field(default_factory=demo_doctor)
    caretaker: Caretaker | None = None
    notifications: list[Notification] = Field(default_factory=list)
    prescriptions: list[Prescription] = Field(default_factory=list)
    readings: list[Reading] = Field(default_factory=demo_readings)
    lastDailyOn: date | None = None

    def add_event(self, title: str, detail: str, *, at: datetime | None = None) -> None:
        self.events.append(Event(title=title, detail=detail, at=at or datetime.now(UTC)))

    def clinician_name(self, role: Recipient) -> str:
        return self.doctor.name if role == "primary" else COVERING_DOCTOR

    def reset_episode(self) -> "Journey":
        return Journey(
            patient=self.patient,
            doctor=self.doctor,
            caretaker=self.caretaker,
            notifications=self.notifications,
            prescriptions=self.prescriptions,
            readings=self.readings,
            lastDailyOn=self.lastDailyOn,
        )


class Action(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    id: str = Field(min_length=1, max_length=64)
    version: int = Field(ge=0)
    action: Literal[
        "report", "grant", "decline", "return", "reply", "finish", "reset", "restore",
        "patient", "doctor", "caretaker", "daily", "emergency", "read", "prescribe", "sync",
        "disconnect",
    ]
    doctorAvailable: bool = False
    reply: ClinicianReply | None = None
    role: Recipient | None = None
    transcript: Transcript | None = None
    captionOnly: bool = False
    patient: PatientInput | None = None
    doctor: DoctorInput | None = None
    caretaker: Caretaker | None = None
    prescription: PrescriptionInput | None = None
    reading: Reading | None = None


class TransitionError(Exception):
    """An action is out of sequence for the current journey."""


class ClinicianAccessError(Exception):
    """The selected role does not have access to this journey."""


class InvalidReplyError(Exception):
    """The action is missing the clinician's reply or role."""


class InvalidCareActionError(Exception):
    """The action requires additional or corrected input."""


def check_clinician_access(journey: Journey, role: Recipient) -> None:
    if journey.recipient != role or journey.stage not in {"review", "replied", "complete"}:
        raise ClinicianAccessError
    if role == "covering" and journey.consent != "granted":
        raise ClinicianAccessError


def prepare_handoff(
    journey: Journey, recipient: Recipient, started: float, transcript: str | None
) -> dict:
    packet = dict(build_packet(
        recipient, transcript, patient=journey.patient.model_dump(), doctor=journey.doctor.model_dump()
    ))
    journey.handoffMs = round((perf_counter() - started) * 1000)
    journey.trace = [TraceEntry.model_validate(entry) for entry in packet.pop("trace", [])]
    journey.recipient = recipient
    journey.stage = "review"
    clinician = journey.clinician_name(recipient)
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
        return journey.reset_episode(), None

    if action.action == "restore":
        return Journey(), None

    if action.action in {"patient", "doctor"} and journey.stage != "ready":
        raise TransitionError("Start a new call before changing the patient or usual doctor.")

    match action.action:
        case "patient":
            if action.patient is None:
                raise InvalidCareActionError("Enter the new patient’s details.")
            return Journey(
                patient=Patient(**action.patient.model_dump()), doctor=journey.doctor, readings=[]
            ), None
        case "doctor":
            if action.doctor is None:
                raise InvalidCareActionError("Enter the usual doctor’s details.")
            name = " ".join(action.doctor.name.casefold().replace(".", "").split())
            if name.removeprefix("dr ") == COVERING_DOCTOR.removeprefix("Dr. ").casefold():
                raise InvalidCareActionError("Choose a usual doctor other than the covering clinician.")
            journey.doctor = Doctor(**action.doctor.model_dump())
        case "caretaker":
            if "caretaker" not in action.model_fields_set:
                raise InvalidCareActionError("Set or remove the caretaker explicitly.")
            set_caretaker(journey, action.caretaker)
        case "daily":
            if journey.caretaker is None or not journey.caretaker.daily:
                raise TransitionError("The patient has not enabled daily caretaker summaries.")
            if not send_daily(journey, immediate=True):
                return journey, packet
        case "emergency":
            if not send_emergency(journey):
                raise TransitionError("The patient has not enabled emergency caretaker alerts.")
        case "read":
            for notification in journey.notifications:
                notification.read = True
        case "sync":
            reading = action.reading
            if reading is None:
                raise InvalidCareActionError("Enter a wearable reading to sync.")
            if reading.measuredAt > datetime.now(UTC):
                raise InvalidCareActionError("Use a timestamp in the past or present.")
            simulated = reading.source == "simulated"
            readings = [
                item for item in journey.readings
                if (item.source == "simulated") == simulated and item.measuredAt != reading.measuredAt
            ]
            readings.append(reading)
            readings.sort(key=lambda item: item.measuredAt, reverse=True)
            if readings.index(reading) >= READINGS_LIMIT:
                raise InvalidCareActionError("This reading is older than the 30 most recent readings.")
            journey.readings = readings[:READINGS_LIMIT]
        case "disconnect":
            journey.readings = []
        case "report":
            if journey.stage != "ready":
                raise TransitionError("A report is already open for this journey.")
            started = perf_counter()
            journey.doctorAvailable = action.doctorAvailable
            journey.customReport = action.transcript is not None
            if journey.patient.demo and not journey.customReport:
                detail = "Savita asked Saathi to tell her doctor about three days of increased knee pain."
            else:
                detail = f"{journey.patient.name} shared a report for their doctor."
            journey.add_event(
                "Hindi call received",
                detail,
            )
            journey.add_event("Usual doctor contacted", f"Saathi contacted {journey.doctor.name} first.")
            if journey.doctorAvailable:
                packet = prepare_handoff(journey, "primary", started, action.transcript)
            else:
                if action.transcript is not None:
                    packet = {"pendingTranscript": action.transcript}
                journey.consent = "pending"
                journey.stage = "consent"
                journey.add_event(
                    "Permission requested",
                    f"{journey.doctor.name} is away. Saathi asked {journey.patient.name} for permission "
                    f"to share their history with {COVERING_DOCTOR}.",
                )
        case "grant":
            if journey.stage not in {"consent", "waiting"}:
                raise TransitionError("There is no open request for permission.")
            started = perf_counter()
            journey.consent = "granted"
            journey.add_event(
                "Permission granted",
                f"{journey.patient.name} agreed to share their relevant history and records with "
                f"{COVERING_DOCTOR}.",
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
                f"The request remains open for {journey.doctor.name}. "
                f"Saathi will call {journey.patient.name} when their doctor replies.",
            )
        case "return":
            if journey.stage != "waiting":
                raise TransitionError("There is no waiting request for the usual doctor.")
            started = perf_counter()
            journey.doctorAvailable = True
            journey.add_event(
                "Usual doctor returned",
                f"{journey.doctor.name} is available to review the waiting request.",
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
                f"The clinician asked {journey.patient.name} to arrange a clinic visit."
                if action.reply == "visit"
                else f"The clinician asked to speak with {journey.patient.name} by phone."
            )
            journey.add_event("Clinician replied", detail)
        case "prescribe":
            if action.role is None or action.prescription is None:
                raise InvalidCareActionError("Select the clinician and enter the prescription details.")
            check_clinician_access(journey, action.role)
            clinician = journey.clinician_name(action.role)
            prescription = Prescription(
                **action.prescription.model_dump(), doctor=clinician, at=datetime.now(UTC), journeyId=journey.id
            )
            journey.prescriptions.insert(0, prescription)
            journey.add_event("Prescription sent", f"{clinician} sent a prescription to the patient.")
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
