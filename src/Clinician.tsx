import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import {
  ArrowLeft, ArrowRight, CalendarClock, Check, CircleCheck, FileText,
  LockKeyhole, MessageSquare, ShieldCheck, TriangleAlert, X,
} from 'lucide-react'
import { getPacket, getRecord } from './api'
import type { Journey, MedicalRecord, Packet, PrescriptionInput, Reply } from './api'
import { ClinicianPrescriptions, WritePrescription } from './Prescription'
import { ActionLabel, Progress } from './Progress'
import { Vitals } from './Vitals'
import './clinician.css'

const responseOptions: { value: Reply; label: string; message: string }[] = [
  {
    value: 'visit',
    label: 'Visit the clinic today',
    message: 'Please come to the clinic today and bring your prescriptions.',
  },
  {
    value: 'phone',
    label: 'Call the clinic today',
    message: 'Please call the clinic today to speak with the doctor.',
  },
]

const handoffHints = ['Opening the shared handoff', 'Loading links to source records']
const recordHints = ['Opening the original document', 'Loading the record details']

const recordDateFormat = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium',
  timeZone: 'Asia/Kolkata',
})

const followUpFormat = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Kolkata',
})

function formatRecordDate(date: string) {
  return recordDateFormat.format(new Date(`${date}T00:00:00+05:30`))
}

type ClinicianProps = {
  journey: Journey
  onReply: (reply: Reply) => Promise<void>
  onPrescribe: (input: PrescriptionInput) => Promise<boolean>
  onJourney: () => void
  busy: boolean
}

type RequestContentProps = ClinicianProps & { packet: Packet }

export default function Clinician(props: ClinicianProps) {
  const { journey, onJourney } = props
  const canReview = (journey.stage === 'review' || journey.stage === 'replied' || journey.stage === 'complete')
    && (journey.recipient === 'primary' || (journey.recipient === 'covering' && journey.consent === 'granted'))

  return (
    <div className="clinician-view">
      <header className="clinician-page-head">
        <div>
          <h1>Clinician workspace</h1>
          <p>Review the handoff, reply to the call and send a prescription.</p>
        </div>
        <span className="clinician-pill clinician-pill-neutral">Simulated clinician</span>
      </header>

      {canReview ? (
        <Handoff key={`${journey.id}:${journey.recipient}`} {...props} />
      ) : (
        <section className="clinician-card clinician-card-pad clinician-empty">
          <span className="clinician-icon-tile"><LockKeyhole size={24} aria-hidden="true" /></span>
          <h2>{journey.consent === 'declined' ? 'Sharing was declined' : 'No handoff to review yet'}</h2>
          <p className="clinician-muted">
            {journey.consent === 'declined'
              ? `The patient’s records are private. The request remains open with ${journey.doctor.name}.`
              : 'A request will appear here after Saathi reaches the regular doctor or the patient agrees to share it with a covering clinician.'}
          </p>
          <button className="clinician-button clinician-button-secondary" onClick={onJourney}>
            <ArrowLeft size={16} aria-hidden="true" /> Return to patient journey
          </button>
        </section>
      )}
    </div>
  )
}

function Handoff(props: ClinicianProps) {
  const { id, recipient } = props.journey
  const [packet, setPacket] = useState<Packet | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    getPacket({ id, recipient }).then(
      (data) => { if (active) setPacket(data) },
      () => { if (active) setFailed(true) },
    )
    return () => { active = false }
  }, [id, recipient, attempt])

  if (packet) return <RequestContent {...props} packet={packet} />

  return (
    <section className="clinician-card clinician-card-pad clinician-empty">
      <span className="clinician-icon-tile"><FileText size={24} aria-hidden="true" /></span>
      {failed ? (
        <>
          <div role="alert"><h2>Couldn’t load the handoff</h2></div>
          <button className="clinician-button clinician-button-secondary" onClick={() => {
            setFailed(false)
            setAttempt(attempt + 1)
          }}>Try again</button>
        </>
      ) : (
        <>
          <h2>Patient handoff</h2>
          <div className="clinician-loading"><Progress label="Loading patient history…" hints={handoffHints} /></div>
        </>
      )}
    </section>
  )
}

function Portrait({ name, image, className = '' }: { name: string, image?: string, className?: string }) {
  const classes = `clinician-avatar ${className}`
  if (image) return <img className={classes} src={image} alt="" width={56} height={56} />

  const names = name.replace(/^Dr\.?\s+/i, '').trim().split(/\s+/)
  const initials = (names.length > 1 ? [names[0], names[names.length - 1]] : names)
    .map((part) => Array.from(part)[0]).join('').toUpperCase()
  return <span className={classes} aria-hidden="true">{initials}</span>
}

function RequestContent({ journey, packet, ...actions }: RequestContentProps) {
  const [record, setRecord] = useState<Packet['records'][number] | null>(null)
  const { patient, doctor } = journey
  const covering = journey.recipient === 'covering'
  const assignedClinician = covering ? 'Dr. Arjun Sen' : doctor.name
  const primaryStatus = covering ? 'Unavailable' : journey.reply ? 'Replied' : 'Reviewing this request'
  const history = [...new Set([patient.history, ...packet.history].map((item) => item.trim()).filter(Boolean))]

  return (
    <div className="clinician-grid">
      <section className="clinician-card" aria-labelledby="clinician-patient">
        <header className="clinician-card-pad clinician-request-head">
          <div className="clinician-identity">
            <Portrait name={patient.name} image={patient.demo ? '/savita.webp' : undefined} />
            <div>
              <h2 id="clinician-patient">{patient.name}</h2>
              <p className="clinician-muted">{[`${patient.age} years`, patient.city].filter(Boolean).join(' · ')}</p>
            </div>
          </div>
          <div className="clinician-handoff-status">
            {covering && (
              <span className="clinician-pill"><ShieldCheck size={15} aria-hidden="true" /> Consent granted</span>
            )}
            {journey.handoffMs !== null && (
              <span className="clinician-handoff-time">Prepared in {journey.handoffMs} ms</span>
            )}
          </div>
          <WritePrescription patient={patient.name} clinician={assignedClinician} busy={actions.busy} onPrescribe={actions.onPrescribe} />
        </header>

        <div className="clinician-card-pad">
          <section className={`clinician-route${covering ? '' : ' clinician-route-primary'}`} aria-label="Care team and routing">
            <div className="clinician-route-person">
              <Portrait name={doctor.name} image={doctor.demo ? '/rao.webp' : undefined} className="clinician-route-avatar" />
              <div>
                <strong>{doctor.name}</strong>
                <p className="clinician-muted">Regular doctor · {primaryStatus}</p>
                {(doctor.specialty || doctor.clinic) && (
                  <p className="clinician-muted">{[doctor.specialty, doctor.clinic].filter(Boolean).join(' · ')}</p>
                )}
              </div>
            </div>
            {covering && (
              <>
                <ArrowRight className="clinician-route-arrow" size={19} aria-hidden="true" />
                <div className="clinician-route-person">
                  <Portrait name={assignedClinician} image="/sen.webp" className="clinician-route-avatar" />
                  <div>
                    <strong>{assignedClinician}</strong>
                    <p className="clinician-muted">Covering rheumatologist</p>
                  </div>
                </div>
              </>
            )}
          </section>

          <section className="clinician-section" aria-labelledby="clinician-change">
            <h3 id="clinician-change">{journey.customReport ? 'Patient report' : 'What changed'}</h3>
            <p>{packet.summary}</p>
            <blockquote className="clinician-quote">
              <p lang="hi">{packet.transcript}</p>
              {packet.translation.trim() && <p>{packet.translation}</p>}
            </blockquote>
          </section>

          {journey.readings.length > 0 && (
            <section className="clinician-section" aria-labelledby="clinician-readings">
              <h3 id="clinician-readings">Latest readings</h3>
              <Vitals readings={journey.readings} compact />
            </section>
          )}

          {history.length > 0 && (
            <section className="clinician-section" aria-labelledby="clinician-history">
              <h3 id="clinician-history">Relevant history</h3>
              <ul className="clinician-context">
                {history.map((item) => <li key={item}>{item}</li>)}
              </ul>
            </section>
          )}

          {packet.uncertainties.length > 0 && (
            <section className="clinician-section clinician-uncertainty" aria-labelledby="clinician-uncertainty">
              <h3 id="clinician-uncertainty"><TriangleAlert size={17} aria-hidden="true" /> Still to clarify</h3>
              <ul className="clinician-context">
                {packet.uncertainties.map((item) => <li key={item}>{item}</li>)}
              </ul>
            </section>
          )}

          {packet.records.length > 0 && (
            <section className="clinician-section" aria-labelledby="clinician-records">
              <h3 id="clinician-records">Source records</h3>
              <div className="clinician-record-list">
                {packet.records.map((item) => (
                  <button key={item.id} className="clinician-record" onClick={() => setRecord(item)} aria-haspopup="dialog">
                    <span className="clinician-icon-tile"><FileText size={18} aria-hidden="true" /></span>
                    <span className="clinician-record-copy">
                      <strong>{item.title}</strong>
                      <span className="clinician-muted">{formatRecordDate(item.date)}</span>
                    </span>
                    <span className="clinician-record-action">
                      <span>View record</span><ArrowRight size={16} aria-hidden="true" />
                    </span>
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      </section>

      <div className="clinician-actions">
        <ResponseCard journey={journey} {...actions} />
        <ClinicianPrescriptions journey={journey} />
      </div>

      {record && <RecordDialog key={record.id} journey={journey} record={record} onClose={() => setRecord(null)} />}
    </div>
  )
}

function ResponseCard({ journey, onReply, onJourney, busy }: ClinicianProps) {
  const [choice, setChoice] = useState<Reply | null>(null)
  const firstName = journey.patient.name.trim().split(/\s+/)[0]
  const sentResponse = responseOptions.find((option) => option.value === journey.reply)

  function sendReply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (choice && !busy) void onReply(choice)
  }

  if (sentResponse) {
    const complete = journey.stage === 'complete'
    const followUp = journey.followUpAt
      ? `${followUpFormat.format(new Date(journey.followUpAt))} IST`
      : 'Tomorrow at 5:00 PM IST'

    return (
      <section className="clinician-card clinician-card-pad" aria-labelledby="clinician-response-sent">
        <header className="clinician-reply-head">
          <span className="clinician-icon-tile"><CircleCheck size={22} aria-hidden="true" /></span>
          <div>
            <h2 id="clinician-response-sent">{complete ? 'Callback complete' : 'Reply sent'}</h2>
            <p className="clinician-muted">
              {complete ? `${firstName}’s simulated callback is complete.` : `Your reply is ready for ${firstName}’s Hindi callback.`}
            </p>
          </div>
        </header>
        <div className="clinician-sent-reply">
          <strong>{sentResponse.label}</strong>
          <p>{sentResponse.message}</p>
        </div>
        <p className="clinician-reply-note clinician-follow-up"><Check size={16} aria-hidden="true" /> Follow-up check-in · {followUp}</p>
        <button className="clinician-button clinician-reply-button" onClick={onJourney}>
          {complete ? 'Return to patient journey' : 'Continue to callback'} <ArrowRight size={17} aria-hidden="true" />
        </button>
      </section>
    )
  }

  return (
    <section className="clinician-card clinician-card-pad" aria-labelledby="clinician-response">
      <header className="clinician-reply-head">
        <span className="clinician-icon-tile"><MessageSquare size={21} aria-hidden="true" /></span>
        <div>
          <h2 id="clinician-response">Respond to {firstName}</h2>
          <p className="clinician-muted">Saathi will relay your reply on a Hindi callback.</p>
        </div>
      </header>
      <form onSubmit={sendReply}>
        <fieldset className="clinician-reply-options" disabled={busy}>
          <legend>Choose the next step</legend>
          {responseOptions.map((option) => (
            <label key={option.value} className="clinician-option">
              <input type="radio" name="clinician-reply" value={option.value} checked={choice === option.value} onChange={() => setChoice(option.value)} />
              <span>
                <strong>{option.label}</strong>
                <small>{option.message}</small>
              </span>
            </label>
          ))}
        </fieldset>
        <button type="submit" className="clinician-button clinician-reply-button" disabled={!choice || busy}>
          <ActionLabel action="reply">Send reply <ArrowRight size={17} aria-hidden="true" /></ActionLabel>
        </button>
        <p className="clinician-muted clinician-reply-note clinician-check-in"><CalendarClock size={16} aria-hidden="true" /> Saathi will check in tomorrow at 5:00 PM IST.</p>
      </form>
    </section>
  )
}

function RecordDialog({ journey, record, onClose }: {
  journey: Pick<Journey, 'id' | 'recipient'>
  record: Packet['records'][number]
  onClose: () => void
}) {
  const { id, recipient } = journey
  const dialog = useRef<HTMLDialogElement>(null)
  const [original, setOriginal] = useState<MedicalRecord | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const element = dialog.current
    if (element && !element.open) element.showModal()
  }, [])

  useEffect(() => {
    let active = true
    getRecord({ id, recipient }, record.id).then(
      (data) => { if (active) setOriginal(data) },
      () => { if (active) setFailed(true) },
    )
    return () => { active = false }
  }, [id, recipient, record.id, attempt])

  return (
    <dialog ref={dialog} className="clinician-dialog" aria-labelledby="clinician-original-title" onClose={onClose}>
      <header className="clinician-card-pad clinician-dialog-head">
        <div className="clinician-dialog-identity">
          <span className="clinician-icon-tile"><FileText size={20} aria-hidden="true" /></span>
          <div>
            <h2 id="clinician-original-title">{original?.title ?? record.title}</h2>
            <p className="clinician-muted">Simulated source record · {formatRecordDate(original?.date ?? record.date)}</p>
          </div>
        </div>
        <button type="button" className="clinician-dialog-close" aria-label="Close record" onClick={() => dialog.current?.close()}>
          <X size={20} aria-hidden="true" />
        </button>
      </header>
      <div className="clinician-card-pad">
        {original ? (
          <div className="clinician-original">
            <strong>{original.author}</strong>
            <ul>{original.lines.map((line) => <li key={line}>{line}</li>)}</ul>
          </div>
        ) : failed ? (
          <div>
            <p className="clinician-error" role="alert">Couldn’t load the record.</p>
            <button className="clinician-button clinician-button-secondary" onClick={() => {
              setFailed(false)
              setAttempt(attempt + 1)
            }}>Try again</button>
          </div>
        ) : (
          <div className="clinician-loading clinician-record-loading">
            <Progress label="Loading source record…" hints={recordHints} />
          </div>
        )}
      </div>
    </dialog>
  )
}
