from datetime import UTC, date, datetime, time, timedelta
from time import perf_counter
from typing import Annotated, Literal
from uuid import uuid4

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, StringConstraints, field_validator, model_validator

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
    share_consultation,
)
from server.handoff import build_packet
from server.metrics import Reading, demo_readings
from server.wellbeing import (
    MILESTONE_DETAILS,
    CheckIn,
    CheckInInput,
    Dose,
    DoseStatus,
    EntryId,
    HealthProfile,
    Milestone,
    Schedule,
    ScheduleInput,
    empty_health_profile,
)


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
    # Older saved traces have only a name and duration.
    id: str = ""
    dependsOn: list[str] = Field(default_factory=list)
    detail: str = ""
    status: Literal["complete", "fallback"] = "complete"


class Journey(BaseModel):
    id: str = Field(default_factory=lambda: uuid4().hex)
    version: int = 0
    stage: Stage = "ready"
    doctorAvailable: bool = False
    customReport: bool = False
    consent: Literal["pending", "granted", "declined"] | None = None
    shareWithCaretaker: bool = False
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
    profile: HealthProfile = Field(default_factory=empty_health_profile)
    checkIns: list[CheckIn] = Field(default_factory=list)
    schedules: list[Schedule] = Field(default_factory=list)
    doses: list[Dose] = Field(default_factory=list)
    milestones: list[Milestone] = Field(default_factory=list)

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
            profile=self.profile,
            checkIns=self.checkIns,
            schedules=self.schedules,
            doses=self.doses,
            milestones=self.milestones,
        )


class Action(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    id: str = Field(min_length=1, max_length=64)
    version: int = Field(ge=0)
    action: Literal[
        "report", "grant", "decline", "return", "reply", "finish", "reset", "restore",
        "patient", "doctor", "caretaker", "daily", "emergency", "read", "prescribe", "sync",
        "disconnect", "profile", "checkin", "schedule", "stop", "dose", "explore", "fresh",
    ]
    doctorAvailable: bool = False
    reply: ClinicianReply | None = None
    role: Recipient | None = None
    transcript: Transcript | None = None
    bedrock: bool = False
    captionOnly: bool = False
    shareWithCaretaker: bool = False
    patient: PatientInput | None = None
    doctor: DoctorInput | None = None
    caretaker: Caretaker | None = None
    prescription: PrescriptionInput | None = None
    reading: Reading | None = None
    profile: HealthProfile | None = None
    checkIn: CheckInInput | None = None
    schedule: ScheduleInput | None = None
    scheduleId: EntryId | None = None
    dueAt: AwareDatetime | None = None
    status: DoseStatus | None = None

    @field_validator("dueAt", mode="before")
    @classmethod
    def parse_due_at(cls, value: object) -> datetime | None:
        if value is None or isinstance(value, datetime):
            return value
        if isinstance(value, str) and "T" in value:
            return datetime.fromisoformat(value)
        raise ValueError("Enter an ISO timestamp with a time zone for the reminder.")

    @model_validator(mode="after")
    def check_caretaker_consent(self) -> "Action":
        if self.action != "report" and "shareWithCaretaker" in self.model_fields_set:
            raise ValueError("Caretaker sharing can only be chosen for a new report.")
        return self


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
    journey: Journey, recipient: Recipient, started: float, pending: dict | None
) -> dict:
    pending = pending or {}
    packet = build_packet(
        recipient, pending.get("pendingTranscript"),
        patient=journey.patient.model_dump(), doctor=journey.doctor.model_dump(),
        use_bedrock=pending.get("pendingBedrock") is True,
    )
    journey.handoffMs = round((perf_counter() - started) * 1000)
    journey.trace = [TraceEntry.model_validate(entry) for entry in packet.pop("trace", [])]
    journey.recipient = recipient
    journey.stage = "review"
    clinician = journey.clinician_name(recipient)
    journey.add_event(
        "Clinician handoff ready",
        f"AWS Strands prepared the packet and source links for {clinician}. "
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

    if action.action in {"restore", "fresh"}:
        return Journey(), None

    if action.action == "explore":
        from server.scenarios import completed_journey

        return completed_journey()

    if action.action in {"patient", "doctor"} and journey.stage != "ready":
        raise TransitionError("Start a new call before changing the patient or usual doctor.")

    now = datetime.now(UTC)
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
        case "profile":
            if action.profile is None:
                raise InvalidCareActionError("Enter the health profile details.")
            journey.profile = action.profile
        case "checkin":
            if action.checkIn is None:
                raise InvalidCareActionError("Answer the daily check-in questions.")
            day = now.astimezone(INDIA_TIME).date()
            existing = next((entry for entry in journey.checkIns if entry.day == day), None)
            entry = CheckIn(**action.checkIn.model_dump(), day=day, at=now)
            if existing is not None:
                entry.id = existing.id
            journey.checkIns = [entry, *(item for item in journey.checkIns if item.day != day)]
        case "schedule":
            schedule = action.schedule
            if schedule is None:
                raise InvalidCareActionError("Choose a prescription and enter the reminder dates and times.")
            if not any(item.id == schedule.prescriptionId for item in journey.prescriptions):
                raise InvalidCareActionError("Choose a prescription for this patient.")
            local = now.astimezone(INDIA_TIME)
            today = local.date().isoformat()
            if schedule.startDate < today:
                raise InvalidCareActionError("Use today or a future date for the start of reminders in India.")
            if schedule.endDate == today and schedule.times[-1] < local.strftime("%H:%M"):
                raise InvalidCareActionError("Choose at least one reminder time from the current minute onward.")
            if any(item.prescriptionId == schedule.prescriptionId and item.stoppedAt is None
                   and item.endDate >= today for item in journey.schedules):
                raise TransitionError("This prescription already has a reminder schedule.")
            journey.schedules.insert(0, Schedule(**schedule.model_dump(), createdAt=now))
        case "stop":
            schedule = next((item for item in journey.schedules if item.id == action.scheduleId), None)
            if schedule is None:
                raise InvalidCareActionError("Choose a reminder schedule for this patient.")
            if schedule.stoppedAt is not None:
                return journey, packet
            schedule.stoppedAt = now
        case "dose":
            schedule = next((item for item in journey.schedules if item.id == action.scheduleId), None)
            due_at = action.dueAt
            if schedule is None or due_at is None or action.status is None:
                raise InvalidCareActionError("Choose a scheduled reminder and a response.")
            if due_at > now or not schedule.includes(due_at):
                raise InvalidCareActionError("Choose a reminder occurrence that is due for this schedule.")
            if schedule.stoppedAt is not None:
                raise TransitionError("This reminder schedule has stopped.")
            prescription_schedules = {
                item.id for item in journey.schedules if item.prescriptionId == schedule.prescriptionId
            }
            if any(item.scheduleId in prescription_schedules and item.dueAt == due_at
                   and item.status in {"taken", "skipped"} for item in journey.doses):
                raise TransitionError("This dose already has a recorded response.")
            existing = next((item for item in journey.doses
                             if item.scheduleId == schedule.id and item.dueAt == due_at), None)
            if (existing is not None and action.status == "snoozed" and existing.snoozedUntil is not None
                    and existing.snoozedUntil > now):
                return journey, packet
            entry = Dose(
                scheduleId=schedule.id, dueAt=due_at.astimezone(UTC), status=action.status, at=now,
                snoozedUntil=now + timedelta(minutes=10) if action.status == "snoozed" else None,
            )
            journey.doses = [entry, *(item for item in journey.doses if item is not existing)]
        case "report":
            if journey.stage != "ready":
                raise TransitionError("A report is already open for this journey.")
            started = perf_counter()
            journey.doctorAvailable = action.doctorAvailable
            journey.customReport = action.transcript is not None
            journey.shareWithCaretaker = action.shareWithCaretaker and journey.caretaker is not None
            if journey.patient.demo and not journey.customReport:
                detail = "Savita asked Saathi to tell her doctor about three days of increased knee pain."
            else:
                detail = f"{journey.patient.name} shared a report for their doctor."
            journey.add_event(
                "Hindi call received",
                detail,
            )
            journey.add_event("Usual doctor contacted", f"Saathi contacted {journey.doctor.name} first.")
            # Keep this report's opt-in with its private content. A later grant or
            # return can authorize the recipient but cannot enable cloud drafting.
            packet = {"pendingTranscript": action.transcript, "pendingBedrock": action.bedrock}
            if journey.doctorAvailable:
                packet = prepare_handoff(journey, "primary", started, packet)
            else:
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
            packet = prepare_handoff(journey, "covering", started, packet)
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
            packet = prepare_handoff(journey, "primary", started, packet)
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
            share_consultation(journey)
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
            share_consultation(journey)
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

    if detail := MILESTONE_DETAILS.get(action.action):
        journey.milestones.append(Milestone(journeyId=journey.id, kind=action.action, at=now, detail=detail))

    journey.version += 1
    return journey, packet
