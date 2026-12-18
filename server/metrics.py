"""Point-in-time readings from the demo watch and optional user imports."""
from datetime import UTC, datetime, timedelta, timezone
from typing import Literal, Self

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, model_validator


INDIA_TIME = timezone(timedelta(hours=5, minutes=30))


class Reading(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)

    source: Literal["simulated", "csv", "bluetooth"]
    measuredAt: AwareDatetime
    steps: int | None = Field(default=None, ge=0, le=150000, strict=True)
    heartRate: int | None = Field(default=None, ge=20, le=250, strict=True)
    spo2: int | None = Field(default=None, ge=1, le=100, strict=True)
    sleepHours: float | None = Field(default=None, ge=0, le=24, strict=True)

    @model_validator(mode="after")
    def check_measurements(self) -> Self:
        values = [self.steps, self.heartRate, self.spo2, self.sleepHours]
        if all(value is None for value in values):
            raise ValueError("At least one measurement is required.")
        if self.source == "bluetooth" and (self.heartRate is None or any(
            value is not None for value in (self.steps, self.spo2, self.sleepHours)
        )):
            raise ValueError("The Bluetooth heart rate service supplies pulse only.")
        return self


def demo_readings() -> list[Reading]:
    now = datetime.now(UTC)
    steps = [620, 620, 3670, 4150, 3410, 4050, 3720, 3500, 4100, 3340, 4250, 3400, 3650, 3200]
    return [
        Reading(
            source="simulated",
            measuredAt=now - timedelta(days=offset),
            steps=count,
            heartRate=[76, 73, 71, 75, 72, 69, 70][offset % 7],
            spo2=[98, 97, 98, 98, 97, 97, 99][offset % 7],
            sleepHours=[6.5, 7, 7.2, 6.8, 7.4, 7, 7.1][offset % 7],
        )
        for offset, count in enumerate(steps)
    ]


def summary(readings: list[Reading]) -> str:
    if not readings:
        return "No wearable readings have been shared."
    reading = readings[0]
    measured_at = reading.measuredAt.astimezone(INDIA_TIME)
    metrics = []
    if reading.steps is not None:
        metrics.append(f"{reading.steps:,} steps")
    if reading.heartRate is not None:
        metrics.append(f"pulse {reading.heartRate} bpm")
    if reading.spo2 is not None:
        metrics.append(f"oxygen {reading.spo2}%")
    if reading.sleepHours is not None:
        metrics.append(f"sleep {reading.sleepHours:g} h")
    return f"{measured_at:%d %b %Y, %H:%M} IST ({reading.source}) · " + ", ".join(metrics) + "."
