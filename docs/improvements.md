# Saathi improvements

## Improvement 1 — Reduce repetitive “simulation” labels

**Status** — Implemented

Keep one visible **Demo mode** badge across the patient, doctor and caretaker
views with the disclosure “Fictional patient data and simulated calls.”
Use natural labels in English and Hindi for the rest of the walkthrough.

| Previous wording | Updated wording |
| --- | --- |
| Simulation | Demo mode |
| Simulated story | Savita’s story |
| Simulated clinician | Usual doctor or covering physician, based on the active role |
| Simulated source record | Sample medical record |
| Simulated wearable | Sample wearable data |
| Simulate Dr. Rao’s return | Dr. Rao returns |
| Reset demo | Restart scenario |

Keep sample readings and fictional prescriptions clearly marked, including
on printed prescriptions. Preserve the actual AWS Strands execution log.

## Improvement 2 — Fresh recording and completed judge demo

**Status** — Implemented

**Recording mode** (`/` in a new browser session) starts before Savita’s call. Keep her profile, medical
history, assigned doctor and 14 days of sample wearable readings. Start
without a completed consultation, newly issued prescriptions or a scheduled
follow-up.

**Judge mode** (`/?demo=judge` in a new browser session) opens on a completed fictional consultation. Show the doctor’s
reply, Hindi callback, scheduled follow-up, one sample prescription with
reminders, previous check-ins and the health timeline.
Include the activity log from an actual AWS Strands run for the sample case.

Preload a fictional caretaker linked to Savita. Show the caretaker’s name,
relationship to Savita and latest sample update on the opening screen so
judges can see them without opening another view or completing any setup.
Include a sample daily report and urgent check-in in the caretaker inbox.
Keep external delivery off.

Both links resume the existing journey when a session is already active.
Use **Explore completed journey** or **Start a fresh journey** to switch.
After confirmation, only that browser session’s demo data is replaced.
The switches are unavailable in signed-in care spaces.

## Improvement 3 — Ask before sharing the consultation with a caretaker

**Status** — Implemented

During a call with a linked caretaker, Saathi asks in Hindi whether to share
this consultation. This choice is separate from permission to contact the
covering doctor. Skipping the audio only reveals the choices.

If the patient chooses **Yes, share this summary**, the doctor's reply and
a summary of any prescriptions from this consultation appear immediately
in the caretaker's Saathi inbox. A later prescription updates that entry.
Choosing **Don’t share** leaves daily reports and urgent alerts unchanged.
Removing or replacing the caretaker cancels pending sharing. Each new call
requires a new decision. The summary is never published to SNS.
