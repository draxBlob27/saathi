"""Patient-entered wellbeing data and in-app medication reminders."""

from datetime import date, datetime, timedelta
from typing import Annotated, Literal, Self
from uuid import uuid4

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, StringConstraints, field_validator, model_validator

from server.care import Notes
from server.metrics import INDIA_TIME


class HealthProfile(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    allergies: Notes
    conditions: Notes
    medicines: Notes
    emergencyName: Annotated[str, StringConstraints(strip_whitespace=True, max_length=80)]
    emergencyPhone: Annotated[str, StringConstraints(strip_whitespace=True, max_length=32)]


def empty_health_profile() -> HealthProfile:
    return HealthProfile(allergies="", conditions="", medicines="", emergencyName="", emergencyPhone="")


CheckInAnswer = Annotated[int, Field(ge=0, le=2)]


class CheckInInput(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    mood: CheckInAnswer
    pain: CheckInAnswer
    sleep: CheckInAnswer
    appetite: CheckInAnswer
    mobility: CheckInAnswer
    note: Notes = ""


class CheckIn(CheckInInput):
    id: str = Field(default_factory=lambda: uuid4().hex)
    day: date
    at: AwareDatetime


ScheduleDate = Annotated[str, StringConstraints(pattern=r"^[0-9]{4}-[0-9]{2}-[0-9]{2}$")]
ReminderTime = Annotated[str, StringConstraints(pattern=r"^(?:[01][0-9]|2[0-3]):[0-5][0-9]$")]
EntryId = Annotated[str, StringConstraints(min_length=1, max_length=64)]


class ScheduleInput(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    prescriptionId: EntryId
    startDate: ScheduleDate
    endDate: ScheduleDate
    times: list[ReminderTime] = Field(min_length=1, max_length=6)

    @field_validator("startDate", "endDate")
    @classmethod
    def validate_date(cls, value: str) -> str:
        date.fromisoformat(value)
        return value

    @field_validator("times")
    @classmethod
    def validate_times(cls, value: list[str]) -> list[str]:
        if len(set(value)) != len(value):
            raise ValueError("Use each reminder time once.")
        return sorted(value)

    @model_validator(mode="after")
    def validate_date_range(self) -> Self:
        duration = (date.fromisoformat(self.endDate) - date.fromisoformat(self.startDate)).days
        if not 0 <= duration <= 365:
            raise ValueError("The end date must be on or up to 365 days after the start date.")
        return self


class Schedule(ScheduleInput):
    id: str = Field(default_factory=lambda: uuid4().hex)
    createdAt: AwareDatetime
    stoppedAt: AwareDatetime | None = None

    def includes(self, due_at: datetime) -> bool:
        local = due_at.astimezone(INDIA_TIME)
        day = local.date().isoformat()
        first_minute = self.createdAt.replace(second=0, microsecond=0)
        return (
            self.startDate <= day <= self.endDate
            and local.strftime("%H:%M") in self.times
            and local.second == local.microsecond == 0
            and due_at >= first_minute
        )


DoseStatus = Literal["taken", "skipped", "snoozed"]


class Dose(BaseModel):
    scheduleId: str
    dueAt: AwareDatetime
    status: DoseStatus
    at: AwareDatetime
    snoozedUntil: AwareDatetime | None = None


MilestoneKind = Literal["report", "grant", "decline", "return", "reply", "finish"]


class Milestone(BaseModel):
    id: str = Field(default_factory=lambda: uuid4().hex)
    journeyId: str
    kind: MilestoneKind
    at: AwareDatetime
    detail: str


MILESTONE_DETAILS: dict[MilestoneKind, str] = {
    "report": "You shared a concern with Saathi.",
    "grant": "You agreed to share the call with the covering clinician.",
    "decline": "You chose to wait for your usual doctor.",
    "return": "Your usual doctor returned to review your request.",
    "reply": "A clinician replied to your request.",
    "finish": "Saathi relayed the response and scheduled a follow-up.",
}
