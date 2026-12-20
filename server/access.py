"""Role authorization and minimum views for the Cognito deployment."""
from fastapi import HTTPException

from server.identity import Principal
from server.journey import Action, Journey, Recipient, ClinicianAccessError, check_clinician_access


PATIENT_ACTIONS = {
    "patient", "doctor", "reset", "restore", "report", "grant", "decline", "return", "finish",
    "profile", "checkin", "schedule", "stop", "dose", "caretaker", "emergency", "sync", "disconnect",
}


def require_patient(user: Principal | None) -> None:
    if user and user.role != "patient":
        raise HTTPException(403, "Patient access required.")


def require_clinician(user: Principal | None, role: Recipient) -> None:
    if user and role != user.role:
        raise ClinicianAccessError


def authorize(user: Principal | None, action: Action) -> None:
    if user is None:
        return  # Explicit local simulation mode. Consent is enforced in apply_action too.
    if user.role == "patient" and action.action in PATIENT_ACTIONS:
        return
    if user.role == "caretaker" and action.action == "read":
        return
    if (user.role in {"primary", "covering"} and user.role == action.role
            and action.action in {"prescribe", "reply"}):
        return
    raise HTTPException(403, "This action is unavailable for your role.")


def view(journey: Journey, user: Principal | None) -> Journey:
    """Build a fresh view instead of mutating the record or filtering it in JS."""
    if user is None or user.role == "patient":
        return journey
    # Keep the shape for shared navigation. No demo identities or readings by default.
    restricted = Journey(
        id=journey.id, version=journey.version, readings=[],
        patient={"name": "Patient", "age": 1, "city": "—", "history": ""},
        doctor={"name": "Doctor", "specialty": "—", "clinic": "—"},
    )
    if user.role == "caretaker" and journey.caretaker:
        restricted.patient.name = journey.patient.name
        restricted.caretaker = journey.caretaker
        restricted.notifications = [
            n for n in journey.notifications
            if (journey.caretaker.daily if n.kind == "daily" else journey.caretaker.emergency)
        ]
    if user.role in {"primary", "covering"} and journey.recipient == user.role:
        try:
            check_clinician_access(journey, journey.recipient)
        except ClinicianAccessError:
            return restricted
        restricted.stage = journey.stage
        restricted.recipient = journey.recipient
        restricted.consent = journey.consent
        restricted.customReport = journey.customReport
        restricted.handoffMs = journey.handoffMs
        restricted.patient = journey.patient
        restricted.doctor = journey.doctor
        restricted.readings = journey.readings[:1]
        restricted.reply = journey.reply
        restricted.followUpAt = journey.followUpAt
        restricted.prescriptions = [rx for rx in journey.prescriptions if rx.journeyId == journey.id]
    return restricted
