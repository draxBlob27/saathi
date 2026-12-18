import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import {
  ArrowLeft, ArrowRight, Check, CircleCheck, FileText, LockKeyhole,
  MessageSquare, ShieldCheck, X,
} from 'lucide-react'
import { getPacket, getRecord } from './api'
import type { Journey, MedicalRecord, Packet, Reply } from './api'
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
          <p>Review shared context and reply to the patient’s call.</p>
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
              ? 'The patient’s records are private. The request remains open with the regular doctor.'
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
  const { journey } = props
  const [packet, setPacket] = useState<Packet | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    getPacket(journey).then(
      (data) => { if (active) setPacket(data) },
      () => { if (active) setFailed(true) },
    )
    return () => { active = false }
  }, [journey, attempt])

  if (packet) return <RequestContent {...props} packet={packet} />

  return (
    <section className="clinician-card clinician-card-pad clinician-empty">
      <span className="clinician-icon-tile"><FileText size={24} aria-hidden="true" /></span>
      <h2 role={failed ? 'alert' : 'status'}>{failed ? 'Couldn’t load the handoff' : 'Loading the handoff…'}</h2>
      {failed && (
        <button className="clinician-button clinician-button-secondary" onClick={() => {
          setFailed(false)
          setAttempt(attempt + 1)
        }}>Try again</button>
      )}
    </section>
  )
}

function RequestContent({ journey, packet, ...actions }: RequestContentProps) {
  const [record, setRecord] = useState<Packet['records'][number] | null>(null)
  const covering = journey.recipient === 'covering'
  const primaryStatus = covering ? 'Unavailable' : journey.reply ? 'Replied' : 'Reviewing this request'

  return (
    <div className="clinician-grid">
      <section className="clinician-card" aria-labelledby="clinician-patient">
        <header className="clinician-card-pad clinician-request-head">
          <div className="clinician-identity">
            <img className="clinician-avatar" src="/savita.webp" alt="" width={56} height={56} />
            <div>
              <h2 id="clinician-patient">Savita Sharma</h2>
              <p className="clinician-muted">62 years · Arthritis care</p>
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
        </header>

        <div className="clinician-card-pad">
          <div className={`clinician-route${covering ? '' : ' clinician-route-primary'}`}>
            <div>
              <strong>Dr. Meera Rao</strong>
              <p className="clinician-muted">Regular doctor · {primaryStatus}</p>
            </div>
            {covering && (
              <>
                <ArrowRight className="clinician-route-arrow" size={19} aria-hidden="true" />
                <div>
                  <strong>Dr. Arjun Sen</strong>
                  <p className="clinician-muted">Covering rheumatologist</p>
                </div>
              </>
            )}
          </div>

          <section className="clinician-section" aria-labelledby="clinician-change">
            <h3 id="clinician-change">{journey.customReport ? 'Patient report' : 'What changed'}</h3>
            <p>{packet.summary}</p>
            <blockquote className="clinician-quote">
              <p lang="hi">{packet.transcript}</p>
              {packet.translation.trim() && <p>{packet.translation}</p>}
            </blockquote>
          </section>

          {packet.history.length > 0 && (
            <section className="clinician-section" aria-labelledby="clinician-history">
              <h3 id="clinician-history">Relevant history</h3>
              <ul className="clinician-context">
                {packet.history.map((item) => <li key={item}>{item}</li>)}
              </ul>
            </section>
          )}

          {packet.uncertainties.length > 0 && (
            <section className="clinician-section clinician-uncertainty" aria-labelledby="clinician-uncertainty">
              <h3 id="clinician-uncertainty">Still to clarify</h3>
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

      <ResponseCard journey={journey} {...actions} />

      {record && <RecordDialog journey={journey} record={record} onClose={() => setRecord(null)} />}
    </div>
  )
}

function ResponseCard({ journey, onReply, onJourney, busy }: ClinicianProps) {
  const [choice, setChoice] = useState<Reply | null>(null)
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
          <h2 id="clinician-response-sent">{complete ? 'Callback complete' : 'Reply sent'}</h2>
          <p className="clinician-muted">
            {complete ? 'Savita’s simulated callback is complete.' : 'Your reply is ready for Savita’s Hindi callback.'}
          </p>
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
        <h2 id="clinician-response">Respond to Savita</h2>
        <p className="clinician-muted">Saathi will relay your reply on a Hindi callback.</p>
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
          {busy ? 'Sending reply…' : 'Send reply'} <ArrowRight size={17} aria-hidden="true" />
        </button>
        <p className="clinician-muted clinician-reply-note">Saathi will check in tomorrow at 5:00 PM IST.</p>
      </form>
    </section>
  )
}

function RecordDialog({ journey, record, onClose }: {
  journey: Journey
  record: Packet['records'][number]
  onClose: () => void
}) {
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
    getRecord(journey, record.id).then(
      (data) => { if (active) setOriginal(data) },
      () => { if (active) setFailed(true) },
    )
    return () => { active = false }
  }, [journey, record.id, attempt])

  return (
    <dialog ref={dialog} className="clinician-dialog" aria-labelledby="clinician-original-title" onClose={onClose}>
      <header className="clinician-card-pad clinician-dialog-head">
        <div>
          <h2 id="clinician-original-title">{original?.title ?? record.title}</h2>
          <p className="clinician-muted">Simulated source record · {formatRecordDate(original?.date ?? record.date)}</p>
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
        ) : <p className="clinician-muted" role="status">Loading record…</p>}
      </div>
    </dialog>
  )
}
