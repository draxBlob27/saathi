# Saathi

**How can an older adult reach her doctor on a difficult winter morning without opening an app or booking an appointment first?**

## Two missed walks

Savita is 62 and lives with arthritis. Yesterday, dense fog kept her from her morning walk. Today, she struggled to get out of bed. Her step count looks the same on both days.

> “Teen din se ghutnon mein zyada dard hai. Kya aap mere doctor ko bata denge?”
>
> “My knees have hurt more for three days. Could you tell my doctor?”

Savita already has a doctor. Yet getting that message through can mean navigating an unfamiliar app, finding old prescription photos and deciding for herself whether she needs a visit. When her doctor is away, she may have to find another specialist and explain years of care all over again.

**Savita should only have to tell her story once.** Saathi takes on the work of reaching the right clinician and getting a reply back to her.

## Run the interactive demo

Use Node.js 22.12+ (tested on 24), npm, Python 3.12 and [uv](https://docs.astral.sh/uv/). The scripted demo runs locally without credentials.

```sh
npm ci
uv sync --frozen
npm run build
npm start
```

Open the app on port 3000. For frontend development, run `npm run dev` in another terminal. Vite forwards API requests to the server on port 3000.

### Patient walkthrough

For a new browser session, open `/` to record from the start or `/?demo=judge` to explore a completed consultation. The completed example includes the callback, follow-up, prescription, reminders, previous check-ins, Strands activity log and caretaker Anjali’s consultation summary, daily report and urgent check-in. Caretaker messages stay inside the demo.

Both links resume an existing session. On **Patient**, choose **Start a fresh journey** or **Explore completed journey** and confirm to replace that browser session’s demo data. Other visitors keep their own progress. These controls are only available in the shared demo without Cognito sign-in.

The shared demo opens on **Patient** with Savita’s sample profile. On a phone, use the bottom patient navigation to switch between **Home**, **Medicines**, **Health** and **Profile**. The top **Demo mode** strip switches between patient, doctor and caretaker views and includes **Care setup**, **Activity log** and **Restart scenario**. Larger screens also show **How it works**. Switch between **English** and **हिन्दी** from the language control. **Preferences** offers larger text, higher contrast, dark colors and reduced motion. These settings apply across views on this device and are saved in browser storage. Original records and prescriptions retain the language in which they were entered. The interface uses labeled controls, keyboard focus management and live status announcements.

On **Patient**, open **Daily check-in** to record how the patient feels and whether anything has changed. Saved entries appear in the health timeline with dated care events and wearable readings. The timeline uses India dates. The patient view can also show the current care steps and pending notifications.

In **Care setup**, register fictional patient and usual doctor profiles in either order, review the details and confirm them. One patient is active in a browser session. Changing that patient clears the previous patient's care data while retaining the usual doctor. New profiles do not inherit Savita's records or readings. The scripted call remains a fictional knee pain example, so reset the journey before switching profiles after a call has started.

When a doctor sends a prescription, open **Medicines** and choose **Set reminder** beside that prescription. Enter the daily reminder times and start and end dates, then review and save the schedule. Medicine directions come from the doctor’s prescription. Times are interpreted and displayed in India time (IST). For a due dose, choose **Mark taken**, **Skip dose** or **Snooze 10 min**. A snoozed reminder returns after ten minutes. You can still mark the dose taken or skipped while it is snoozed. Stopping and recreating a reminder keeps completed entries for the same prescription and time. Recorded taken and skipped doses appear in the history. Reminders are in-app demo notifications and do not deliver real push alerts or contact a pharmacy.

The **Notifications** center shows demo updates and can take you to the related task. Caretaker reports and alerts stay in the browser's **Caretaker** inbox. Daily reports can be enabled to share the current care call status and latest wearable readings. They do not include the separate Daily check-in answers. Patient-triggered alerts can also be enabled. Neither sends a message outside the demo or contacts emergency services. Scheduled updates avoid interrupting an active call or an unfinished form.

### Try a care call

1. **Answer call** and listen to the Hindi dialogue with English captions. The two low step counts are identical. Savita explains why the mornings were different. If a caretaker is linked, choose **Yes, share this summary** or **Don’t share** for this consultation only.
2. **Share with Dr. Sen** after the consent question. **Activity log** shows the local Strands run and packet preparation time. Switch to **Doctor** to open a source record and review the uncertainties.
3. Send a clinician reply. If Savita opted in, open **Caretaker** to see the advice and prescription summary immediately. Any prescription added later in the same consultation updates that entry. The transcript and free-text instructions stay private. Return to **Doctor**, then select **Continue to callback** and **Call Savita back**. The Hindi reply reflects that choice. Completing the simulation schedules a check-in for 5 PM the next day in India.
4. **Restart scenario** and try **Wait for Dr. Rao**. The covering view stays locked. Select **Dr. Rao returns** to continue with her. To reach her directly, choose **Doctor available** under **Scenario** before answering.

While a request runs, Saathi shows a short message next to the action after 180 ms. Longer waits can show a rotating hint. The original announcement stays available to screen readers, and reduced motion keeps the message still. The app accepts one update at a time. You can switch views during the update. Background checks for changes in other tabs run quietly every five seconds while this tab is visible.

### Care team, records and reset

**Care setup** also manages the patient's usual doctor and assigned care team. Review and confirm each profile. Saathi keeps one active patient per browser session. A new patient starts without Savita’s records or readings.

- **Prescriptions** are available to the assigned clinician as soon as an authorized handoff opens. Select **Write prescription**, fill in fictional directions and send. The patient can open the document immediately, print it or save it as a PDF. Sending a prescription leaves the request open for a reply. A new prescription is also announced during the callback. No pharmacy receives it.
- **Caretaker** supports one person per patient. Enable daily summaries, patient-triggered alerts or both. Daily summaries show care call status and the latest wearable reading, omitting transcripts, prescriptions and clinician names. The first summary arrives on enrolment. While the server is running, it checks for reports due at 9 AM IST every 30 seconds. On restart it catches up for the current day. Use **Alert caretaker** to simulate an urgent check-in request. Read updates in **Caretaker**. Removing the caretaker clears the inbox. These notifications stay within the demo and never contact emergency services.
- **Restart scenario** clears the active call, activity log and scheduled follow-up. It keeps the patient and doctor, health timeline, check-ins, prescriptions, caretaker messages, medicine reminders and dose history. **Restore sample data** in Care setup clears all session data and restores the original example. Preferences are stored separately in this browser. All roles share one browser session, so this demo does not provide private accounts or separate credentials.

### Try wearable readings

Open **Connect wearable** below the call. The simulated watch supplies a fictional sample. **Import CSV** offers a downloadable example. Files up to 1 MB are checked in the browser. Only the newest row's supported measurements and timestamp are submitted after confirmation. Supply a timestamp with a time zone and at least one measurement.

```csv
measuredAt,steps,heartRate,spo2,sleepHours
2026-01-15T08:00:00+05:30,2450,76,98,7.5
```

**Bluetooth monitor** uses Web Bluetooth over HTTPS or localhost in supported browsers. It requests a device broadcasting the Bluetooth LE Heart Rate Service, takes one pulse reading and disconnects before review. For testing, use a simulated sensor. This is a one-time read. There is no continuous monitoring, Apple Health or Health Connect integration.

Saathi stores up to 30 readings. Switching between simulated and imported data replaces the previous set. The health overview shows one timestamped reading and leaves unavailable measurements blank. Select **Steps**, **Heart rate**, **Blood oxygen** or **Sleep** to compare the last 7 or 14 days. The chart takes the latest available measurement of that metric for each day in India. Missing days leave gaps and do not count toward the average. Hover, tap or use the keyboard to inspect a point. **Disconnect** clears wearable history. Previously delivered summaries stay in the inbox until sharing is revoked.

### Optional microphone

With local transcription installed, select **Record my own Hindi message** during the opening dialogue. Use a fictional example. Review, correct or re-record the Hindi draft before sending. After confirmation, the text follows the same consent rules as the scripted call. The server processes audio in memory and stores the confirmed text in the local journey. [Speech setup and verification](voice/ASR.md)

### What runs locally

The React and TypeScript client plays synthetic calls and lets one operator switch roles. FastAPI keeps each browser’s journey in SQLite under `.data/`. The server checks the journey, assigned role and sharing decision before releasing the handoff or a linked record. Reset invalidates old links. All roles share a single browser session without separate credentials. The session has access to the patient data, including the caretaker inbox. There is no real doctor verification, prescribing, telephone delivery or emergency response. Use fictional data only.

After authorization, an [AWS Strands graph](server/handoff.py) reads the confirmed Hindi report and links source records in parallel. The report feeds an English draft. Both the report and the records inform follow-up questions. The final step combines the draft and questions for clinician review. Open **Activity log** to inspect dependencies, timings and any fallback. The default graph runs locally without AWS credentials. The clinician selects the response.

### Optional AWS deployment

Use fictional data throughout. Run `deploy/deploy.sh --dry-run` to check the deployment plan offline. [Deployment and teardown](docs/deploy.md) covers the HTTPS endpoint, EC2 host, persistent storage and costs. Applying the plan consumes AWS credits or incurs charges. A final database snapshot can continue to incur storage charges after teardown.

- [Amazon Cognito](docs/identity.md) gives each participant a separate sign-in. A care ID links the assigned team. The stack creates the role groups, and an administrator provisions the people who can sign in.
- **Amazon Bedrock** can draft an English summary and translation when a model is configured and a signed-in patient opts in. Only the confirmed transcript goes to the model. Saathi falls back to local processing if a draft is unavailable or fails validation.
- [Amazon SNS](docs/delivery.md) can send an opted-in caretaker a generic reminder to sign in. The care details stay in Saathi. This feature requires a dedicated topic, confirmed subscription and patient consent.

### Tests and credits

Run `uv run --frozen pytest -q` for API, consent, persistence and concurrent action tests. For browser tests, run `npx playwright install chromium` or set `CHROMIUM_PATH` to an installed Chromium executable, then run `npm run test:e2e`.

Built with Codex, React, Vite, FastAPI and AWS Strands Agents. Illustrations were generated with OpenAI ImageGen. Icons are from Lucide. DM Sans, Lora and Noto Sans Devanagari are supplied by Fontsource. [Synthetic voice credits and regeneration](voice/README.md)

## What Saathi should do

1. **Listen.** Savita can call or answer a check-in in Hindi. A change in activity can prompt a question. Only Savita can explain why she missed her walk and whether she wants help.
2. **Keep her doctor involved.** Contact her usual doctor first. If they’re unavailable, ask before sharing anything with a covering specialist. With her consent, give that clinician a readable history, links to relevant prescriptions and a clear indication of anything uncertain.
3. **Call her back.** Relay the clinician’s response in Savita’s language and arrange follow-up. If nobody has responded, keep the request open and tell her what happens next.

Clinicians decide whether a visit or treatment is needed. The demo will use fictional records and clearly identify any simulated calls, wearable data or clinician roles.

## Our target for Winter Hacks

**Aim for first place by demonstrating the hardest case.** Savita’s regular doctor is away, yet she still gets a clinician’s reply without starting over.

| Our demo targets | What the judges should see |
| --- | --- |
| One ordinary phone call to ask for help | A first-time caller speaks Hindi without installing an app, typing, uploading records or asking family for help. |
| A handoff within 60 seconds of consent | The covering clinician can see what changed and check the original records. Repeat with consent declined and no records reach that clinician. |
| A reply Savita can act on | The clinician responds, Savita hears the next step by voice, and Saathi schedules a follow-up. |

## Winter Hacks 2026 · Key rules

Build from **17 December at 8:00 AM IST** and submit before **midnight IST at the end of Sunday, 20 December 2026**. The deadline is strict.

- **Entry.** University students in India aged 18+ can enter alone or in teams of up to four. Each member must register with WeMakeDevs, check in and verify enrolment on AWS Builder Center. Verification can happen before or after submission. One team per person and one entry per team.
- **Originality.** Planning and practice can happen beforehand. Build a new project within the event window, with matching repository history. Credit reused work and check that its licence permits use. List AI coding tools in the write-up.
- **AWS.** Show AWS in action in the video. Local AWS open-source tools such as Strands Agents, AWS cloud services or both qualify. Local and cloud builds are judged equally.
- **Submission.** Use the event form to submit a public repository, a short write-up covering the problem, build and AWS contribution, and a public or unlisted YouTube demo **under three minutes**. Check the links while signed out.
- **Judging.** The panel considers the idea and impact, AWS use, design and usability, execution and demo quality. There’s no live presentation. Show every capability we want judged.

[Official brief, schedule and judging criteria](https://www.wemakedevs.org/aws/winter) · [Full competition rules](https://www.wemakedevs.org/aws/winter/rules)
