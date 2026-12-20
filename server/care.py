from __future__ import annotations

from datetime import UTC, datetime, time
from typing import TYPE_CHECKING, Annotated, Literal
from uuid import uuid4

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from server.metrics import INDIA_TIME, summary

if TYPE_CHECKING:
    from server.journey import Journey


DAILY_AT = time(9)
INBOX_LIMIT = 30
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
ShortText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
Notes = Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)]
Relationship = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=50)]


class PatientInput(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    name: Name
    age: int = Field(ge=1, le=120)
    city: Name
    history: Notes = ""


class Patient(PatientInput):
    demo: bool = False


class DoctorInput(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    name: Name
    specialty: Name
    clinic: ShortText


class Doctor(DoctorInput):
    demo: bool = False


class Caretaker(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    name: Name
    relationship: Relationship
    daily: bool
    emergency: bool
    external: bool = False

    def identity(self) -> tuple[str, str]:
        name = " ".join(self.name.casefold().split())
        relationship = " ".join(self.relationship.casefold().split())
        return name, relationship


class PrescriptionInput(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    medicine: ShortText
    dosage: ShortText
    frequency: ShortText
    duration: ShortText
    instructions: Notes = ""


class Prescription(PrescriptionInput):
    id: str = Field(default_factory=lambda: uuid4().hex)
    doctor: str
    at: datetime
    journeyId: str


class Notification(BaseModel):
    id: str = Field(default_factory=lambda: uuid4().hex)
    kind: Literal["daily", "emergency"]
    at: datetime
    title: str
    detail: str
    read: bool = False


def demo_patient() -> Patient:
    return Patient(name="Savita Sharma", age=62, city="Dehradun", history="Knee osteoarthritis", demo=True)


def demo_doctor() -> Doctor:
    return Doctor(name="Dr. Meera Rao", specialty="General medicine", clinic="Doon Family Clinic", demo=True)


def set_caretaker(journey: Journey, caretaker: Caretaker | None) -> None:
    previous = journey.caretaker
    was_daily = previous is not None and previous.daily
    changed_identity = (
        previous is None or caretaker is None or previous.identity() != caretaker.identity()
    )
    journey.caretaker = caretaker
    if changed_identity:
        journey.notifications.clear()
        journey.lastDailyOn = None
        if previous is not None and caretaker is not None:
            caretaker.external = False
    elif caretaker is not None:
        journey.notifications = [
            item for item in journey.notifications
            if (caretaker.daily if item.kind == "daily" else caretaker.emergency)
        ]
    if caretaker is not None and caretaker.daily and (changed_identity or not was_daily):
        send_daily(journey, immediate=True)


def daily_care_status(journey: Journey, now: datetime) -> str:
    match journey.stage:
        case "ready":
            return "No care call has started."
        case "consent":
            return "A care decision is pending."
        case "waiting" | "review":
            return "A clinician response is pending."
        case "replied":
            return "A callback is ready."
        case "complete":
            if journey.followUpAt is not None and journey.followUpAt >= now:
                follow_up = journey.followUpAt.astimezone(INDIA_TIME)
                return f"Follow-up scheduled for {follow_up:%d %b %Y, %H:%M} IST."
            return "The latest care call is complete."


def send_daily(journey: Journey, *, now: datetime | None = None, immediate: bool = False) -> bool:
    if not journey.caretaker or not journey.caretaker.daily:
        return False
    now = now or datetime.now(UTC)
    local = now.astimezone(INDIA_TIME)
    today = local.date()
    if journey.lastDailyOn is not None:
        if journey.lastDailyOn >= today or (not immediate and local.time() < DAILY_AT):
            return False

    journey.lastDailyOn = today
    status = daily_care_status(journey, now)
    add_notification(
        journey,
        Notification(
            kind="daily",
            at=now,
            title="Daily wellbeing summary",
            detail=f"{journey.patient.name} · {status} {summary(journey.readings)}",
        ),
    )
    return True


def send_emergency(journey: Journey) -> bool:
    if not journey.caretaker or not journey.caretaker.emergency:
        return False
    add_notification(
        journey,
        Notification(
            kind="emergency",
            at=datetime.now(UTC),
            title="Emergency check-in requested",
            detail=f"{journey.patient.name} requested an urgent check-in.",
        ),
    )
    return True


def add_notification(journey: Journey, notification: Notification) -> None:
    journey.notifications = [notification, *journey.notifications[:INBOX_LIMIT - 1]]
    title = "Daily summary delivered" if notification.kind == "daily" else "Emergency alert delivered"
    journey.add_event(
        title, "A notification is available in the caretaker inbox.", at=notification.at
    )
