"""Build a private copy of the completed fictional care journey."""

from datetime import datetime, time, timedelta

from server.care import Caretaker, PrescriptionInput
from server.journey import Action, Journey, apply_action
from server.metrics import INDIA_TIME
from server.wellbeing import CheckIn, ScheduleInput


def completed_journey() -> tuple[Journey, dict]:
    journey = Journey()
    packet = None

    def advance(**fields) -> None:
        nonlocal journey, packet
        action = Action(id=journey.id, version=journey.version, **fields)
        journey, packet = apply_action(journey, packet, action)

    caretaker = Caretaker(name="Anjali Sharma", relationship="Daughter", daily=False, emergency=True)
    advance(action="caretaker", caretaker=caretaker)
    # Run the same local Strands handoff as the interactive sample call.
    advance(action="report", shareWithCaretaker=True)
    advance(action="grant")
    advance(action="prescribe", role="covering", prescription=PrescriptionInput(
        medicine="Demo tablet (sample)", dosage="Sample dose", frequency="Sample schedule",
        duration="Three-day walkthrough", instructions="Fictional example for the walkthrough.",
    ))
    advance(action="reply", role="covering", reply="visit")
    advance(action="finish")

    today = datetime.now(INDIA_TIME).date()
    start = today + timedelta(days=1)
    advance(action="schedule", schedule=ScheduleInput(
        prescriptionId=journey.prescriptions[0].id,
        startDate=start.isoformat(), endDate=(start + timedelta(days=2)).isoformat(), times=["08:00", "20:00"],
    ))
    for offset, pain, mobility, note in [
        (1, 2, 2, "Getting up from a chair was harder today."),
        (2, 2, 1, "Knee pain shortened my morning walk."),
        (3, 1, 1, "My knee felt stiff after waking up."),
    ]:
        day = today - timedelta(days=offset)
        journey.checkIns.append(CheckIn(
            day=day, at=datetime.combine(day, time(8, 30), INDIA_TIME),
            mood=1, pain=pain, sleep=1, appetite=0, mobility=mobility, note=note,
        ))

    advance(action="caretaker", caretaker=caretaker.model_copy(update={"daily": True}))
    advance(action="emergency")
    journey.version = 0
    assert packet is not None
    return journey, packet
