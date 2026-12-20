import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import {
  ArrowLeft, ArrowRight, CalendarClock, ChevronDown, CircleCheck, ClipboardList, FileText,
  LockKeyhole, MessageSquare, PencilLine, ShieldCheck, Stethoscope, TriangleAlert, X,
} from 'lucide-react'
import { getPacket, getRecord } from './api'
import type { Journey, MedicalRecord, Packet, PrescriptionInput, Reply } from './api'
import { useText } from './language'
import { ClinicianPrescriptions, WritePrescription } from './Prescription'
import { ActionLabel, Progress } from './Progress'
import { Vitals } from './Vitals'
import './clinician.css'

const responseOptions = [
  {
    value: 'visit',
    label: ['Visit the clinic today', 'आज क्लिनिक आएँ'],
    message: ['Please come to the clinic today and bring your prescriptions.', 'कृपया आज क्लिनिक आएँ और अपने पर्चे साथ लाएँ।'],
  },
  {
    value: 'phone',
    label: ['Call the clinic today', 'आज क्लिनिक को फ़ोन करें'],
    message: ['Please call the clinic today to speak with the doctor.', 'डॉक्टर से बात करने के लिए कृपया आज क्लिनिक को फ़ोन करें।'],
  },
] as const

function useClinicalDates() {
  const t = useText()
  const locale = t('en-IN', 'hi-IN')
  const record = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'Asia/Kolkata' })
  const followUp = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' })
  return {
    record: (date: string) => record.format(new Date(`${date}T00:00:00+05:30`)),
    followUp: (date: string) => `${followUp.format(new Date(date))} ${t('IST', 'भारतीय समय')}`,
  }
}

type ClinicianProps = {
  journey: Journey
  onReply: (reply: Reply) => Promise<void>
  onPrescribe: (input: PrescriptionInput) => Promise<boolean>
  onJourney: () => void
  busy: boolean
  restricted?: boolean
}

type RequestContentProps = ClinicianProps & { packet: Packet }

export default function Clinician(props: ClinicianProps) {
  const t = useText()
  const { journey, onJourney, restricted } = props
  const canReview = (journey.stage === 'review' || journey.stage === 'replied' || journey.stage === 'complete')
    && (journey.recipient === 'primary' || (journey.recipient === 'covering' && journey.consent === 'granted'))
  const declined = journey.consent === 'declined'
  const roleLabel = journey.recipient === 'covering' ? t('Covering physician', 'वैकल्पिक डॉक्टर')
    : restricted && !journey.recipient ? t('Clinician access', 'चिकित्सक की पहुँच') : t('Usual doctor', 'नियमित डॉक्टर')

  return (
    <div className="clinician-view">
      <header className="clinician-page-head">
        <h1>{t('Clinician workspace', 'चिकित्सक कार्यक्षेत्र')}</h1>
        <span className="clinician-pill clinician-pill-neutral"><Stethoscope size={15} aria-hidden="true" /> {roleLabel}</span>
      </header>

      {canReview ? (
        <Handoff key={`${journey.id}:${journey.recipient}`} {...props} />
      ) : (
        <section className="clinician-card clinician-card-pad clinician-empty">
          <span className="clinician-icon-tile"><LockKeyhole size={24} aria-hidden="true" /></span>
          <h2>{declined ? t('Sharing was declined', 'साझा करने की अनुमति नहीं मिली') : t('No handoff to review yet', 'समीक्षा के लिए अभी कोई अनुरोध नहीं है')}</h2>
          <p className="clinician-muted">
            {declined
              ? restricted
                ? t('The patient’s records are private. The request remains open with the regular doctor.', 'मरीज़ के रिकॉर्ड निजी हैं। अनुरोध नियमित डॉक्टर के पास खुला है।')
                : t(`The patient’s records are private. The request remains open with ${journey.doctor.name}.`, `मरीज़ के रिकॉर्ड निजी हैं। अनुरोध अभी ${journey.doctor.name} के पास खुला है।`)
              : t('A request will appear here after Saathi reaches the regular doctor or the patient agrees to share it with a covering clinician.', 'नियमित डॉक्टर से संपर्क होने पर या मरीज़ की अनुमति से किसी वैकल्पिक डॉक्टर को भेजने पर अनुरोध यहाँ दिखेगा।')}
          </p>
          {!restricted && (
            <button className="clinician-button clinician-button-secondary" onClick={onJourney}>
              <ArrowLeft size={16} aria-hidden="true" /> {t('Return to patient journey', 'मरीज़ की देखभाल पर लौटें')}
            </button>
          )}
        </section>
      )}
    </div>
  )
}

function Handoff(props: ClinicianProps) {
  const t = useText()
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
          <div role="alert"><h2>{t('Couldn’t load the handoff', 'अनुरोध नहीं खुल सका')}</h2></div>
          <button className="clinician-button clinician-button-secondary" onClick={() => {
            setFailed(false)
            setAttempt(attempt + 1)
          }}>{t('Try again', 'फिर कोशिश करें')}</button>
        </>
      ) : (
        <>
          <h2>{t('Patient handoff', 'मरीज़ का अनुरोध')}</h2>
          <div className="clinician-loading"><Progress label={t('Loading patient history…', 'मरीज़ का इतिहास खुल रहा है…')}
            hints={[t('Opening the shared handoff', 'साझा किया गया अनुरोध खुल रहा है'), t('Loading links to source records', 'मूल रिकॉर्ड के लिंक खुल रहे हैं')]} /></div>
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

function SummaryProvenance({ assistance, hasRecords }: { assistance: Packet['assistance']; hasRecords: boolean }) {
  const t = useText()
  if (!assistance) return null

  const fallback = assistance === 'fallback'
  const bedrock = assistance === 'bedrock'
  const Icon = fallback ? TriangleAlert : bedrock ? PencilLine : FileText
  const label = fallback ? t('Local fallback summary', 'सर्वर पर तैयार वैकल्पिक सारांश')
    : bedrock ? t('Amazon Bedrock draft', 'Amazon Bedrock का मसौदा')
      : t('Locally prepared summary', 'सर्वर पर तैयार सारांश')
  const review = hasRecords
    ? t('Verify the draft against the call transcript and source records before replying.', 'जवाब देने से पहले कॉल में कही गई बात और मूल रिकॉर्ड से मसौदे की पुष्टि करें।')
    : t('Verify the draft against the call transcript before replying.', 'जवाब देने से पहले कॉल में कही गई बात से मसौदे की पुष्टि करें।')

  return (
    <aside className="clinician-provenance" data-assistance={assistance} aria-label={t('Summary source', 'सारांश का स्रोत')}>
      <span className="clinician-provenance-icon"><Icon size={18} aria-hidden="true" /></span>
      <div>
        <h3>{label}</h3>
        {bedrock && <p>{review}</p>}
        {fallback && <p>{t('A Bedrock draft was unavailable. The handoff uses the server-prepared summary.', 'Bedrock का मसौदा उपलब्ध नहीं था। इस अनुरोध में सर्वर पर तैयार सारांश इस्तेमाल हुआ।')}</p>}
      </div>
    </aside>
  )
}

function RequestContent({ journey, packet, ...actions }: RequestContentProps) {
  const t = useText()
  const dates = useClinicalDates()
  const [record, setRecord] = useState<Packet['records'][number] | null>(null)
  const { patient, doctor } = journey
  const covering = journey.recipient === 'covering'
  const assignedClinician = covering ? 'Dr. Arjun Sen' : doctor.name
  const history = [...new Set([patient.history, ...packet.history].map((item) => item.trim()).filter(Boolean))]
  const status = journey.stage === 'complete'
    ? t('Follow-up scheduled', 'अगली जाँच तय है')
    : journey.reply ? t('Awaiting callback', 'वापसी कॉल का इंतज़ार') : t('Awaiting review', 'समीक्षा का इंतज़ार')
  const metrics = [t(`${patient.age} years`, `${patient.age} वर्ष`), patient.city].filter(Boolean).join(' · ')

  return (
    <>
      <section className="clinician-request-head clinician-card-pad" aria-labelledby="clinician-patient">
        <div className="clinician-identity">
          <Portrait name={patient.name} image={patient.demo ? '/savita.webp' : undefined} />
          <div>
            <p className="clinician-kicker">{t('Current request', 'मौजूदा अनुरोध')}</p>
            <h2 id="clinician-patient">{patient.name}</h2>
            <p className="clinician-muted">{metrics}</p>
          </div>
        </div>
        <div className="clinician-request-controls">
          <WritePrescription patient={patient.name} clinician={assignedClinician} busy={actions.busy} onPrescribe={actions.onPrescribe} />
          <a className="clinician-mobile-reply" href="#clinician-response-card">
            {journey.reply ? t('View reply', 'जवाब देखें') : t('Go to reply', 'जवाब पर जाएँ')} <ArrowRight size={15} aria-hidden="true" />
          </a>
        </div>
        <div className="clinician-handoff-status">
          <span className="clinician-pill clinician-stage"><span aria-hidden="true" />{status}</span>
          {covering && (
            <span className="clinician-permission"><ShieldCheck size={16} aria-hidden="true" /> {t('Consent granted', 'साझा करने की अनुमति मिली')}</span>
          )}
          {journey.handoffMs !== null && (
            <span className="clinician-handoff-time">{t(`Prepared in ${journey.handoffMs} ms`, `${journey.handoffMs} मि.से. में तैयार`)}</span>
          )}
        </div>
      </section>

      <div className="clinician-grid">
        <div className="clinician-stack">
          <section className="clinician-card clinician-card-pad" aria-labelledby="clinician-change">
            <header className="clinician-card-heading">
              <span className="clinician-icon-tile"><ClipboardList size={22} aria-hidden="true" /></span>
              <div>
                <p className="clinician-kicker">{t('Patient handoff', 'मरीज़ का अनुरोध')}</p>
                <h2 id="clinician-change">{journey.customReport ? t('Patient report', 'मरीज़ की रिपोर्ट') : t('What changed', 'क्या बदला')}</h2>
              </div>
            </header>
            <SummaryProvenance assistance={packet.assistance} hasRecords={packet.records.length > 0} />
            <p className="clinician-summary" lang="en">{packet.summary}</p>
            {packet.transcript.trim() && (
              <details className="clinician-transcript" open={journey.customReport}>
                <summary>{t('Read call transcript', 'कॉल में कही गई बात पढ़ें')} <ChevronDown size={16} aria-hidden="true" /></summary>
                <blockquote className="clinician-quote">
                  <p lang="hi">{packet.transcript}</p>
                  {packet.translation.trim() && <p lang="en">{packet.translation}</p>}
                </blockquote>
              </details>
            )}

            {packet.uncertainties.length > 0 && (
              <section className="clinician-section clinician-uncertainty" aria-labelledby="clinician-uncertainty">
                <h3 id="clinician-uncertainty"><TriangleAlert size={17} aria-hidden="true" /> {t('Still to clarify', 'इन बातों की पुष्टि बाकी है')}</h3>
                <ul className="clinician-context">
                  {packet.uncertainties.map((item) => <li key={item} lang="en">{item}</li>)}
                </ul>
              </section>
            )}

            {journey.readings.length > 0 && (
              <section className="clinician-section" aria-labelledby="clinician-readings">
                <h3 id="clinician-readings">{t('Latest readings', 'सबसे हाल की रीडिंग')}</h3>
                <Vitals readings={journey.readings} compact />
              </section>
            )}

            {history.length > 0 && (
              <section className="clinician-section" aria-labelledby="clinician-history">
                <h3 id="clinician-history">{t('Relevant history', 'संबंधित चिकित्सा इतिहास')}</h3>
                <ul className="clinician-context">
                  {history.map((item) => <li key={item} dir="auto">{item}</li>)}
                </ul>
              </section>
            )}
          </section>

          {packet.records.length > 0 && (
            <section className="clinician-card clinician-card-pad" aria-labelledby="clinician-records">
              <header className="clinician-card-heading clinician-record-heading">
                <span className="clinician-icon-tile"><FileText size={21} aria-hidden="true" /></span>
                <h2 id="clinician-records">{t('Source records', 'मूल रिकॉर्ड')}</h2>
              </header>
              <div className="clinician-record-list">
                {packet.records.map((item) => (
                  <button key={item.id} className="clinician-record" onClick={() => setRecord(item)} aria-haspopup="dialog">
                    <span className="clinician-record-copy">
                      <strong lang="en">{item.title}</strong>
                      <span className="clinician-muted">{dates.record(item.date)}</span>
                    </span>
                    <span className="clinician-record-action">
                      <span>{t('View record', 'रिकॉर्ड देखें')}</span><ArrowRight size={16} aria-hidden="true" />
                    </span>
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>

        <div className="clinician-stack">
          <ResponseCard journey={journey} {...actions} />
          <ClinicianPrescriptions journey={journey} />
          <section className="clinician-card clinician-card-pad" aria-labelledby="clinician-team">
            <header className="clinician-card-heading clinician-record-heading">
              <span className="clinician-icon-tile"><Stethoscope size={21} aria-hidden="true" /></span>
              <h2 id="clinician-team">{t('Care team', 'देखभाल टीम')}</h2>
            </header>
            <div className="clinician-route">
              {covering && (
                <div className="clinician-route-person">
                  <Portrait name={assignedClinician} image="/sen.webp" className="clinician-route-avatar" />
                  <div>
                    <strong>{assignedClinician}</strong>
                    <p className="clinician-muted">{t('Covering rheumatologist', 'वैकल्पिक गठिया विशेषज्ञ')}</p>
                  </div>
                </div>
              )}
              <div className="clinician-route-person">
                <Portrait name={doctor.name} image={doctor.demo ? '/rao.webp' : undefined} className="clinician-route-avatar" />
                <div>
                  <strong>{doctor.name}</strong>
                  <p className="clinician-muted">{covering ? t('Regular doctor · Unavailable', 'नियमित डॉक्टर · उपलब्ध नहीं') : t('Regular doctor', 'नियमित डॉक्टर')}</p>
                  {(doctor.specialty || doctor.clinic) && (
                    <p className="clinician-muted">{[doctor.specialty, doctor.clinic].filter(Boolean).join(' · ')}</p>
                  )}
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>

      {record && <RecordDialog key={record.id} journey={journey} record={record} onClose={() => setRecord(null)} />}
    </>
  )
}

function ResponseCard({ journey, onReply, onJourney, busy, restricted }: ClinicianProps) {
  const t = useText()
  const dates = useClinicalDates()
  const [choice, setChoice] = useState<Reply | null>(null)
  const firstName = journey.patient.name.trim().split(/\s+/)[0]
  const sentResponse = responseOptions.find((option) => option.value === journey.reply)

  function sendReply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (choice && !busy) void onReply(choice)
  }

  if (sentResponse) {
    const complete = journey.stage === 'complete'
    const followUp = journey.followUpAt ? dates.followUp(journey.followUpAt) : t('Tomorrow at 5:00 PM IST', 'कल शाम 5:00 बजे (भारतीय समय)')

    return (
      <section id="clinician-response-card" className="clinician-card clinician-card-pad clinician-response-card" aria-labelledby="clinician-response-sent" tabIndex={-1}>
        <header className="clinician-card-heading clinician-reply-head">
          <span className="clinician-icon-tile"><CircleCheck size={22} aria-hidden="true" /></span>
          <div>
            <h2 id="clinician-response-sent">{complete ? t('Callback complete', 'वापसी कॉल पूरी हुई') : t('Reply sent', 'जवाब भेजा गया')}</h2>
            <p className="clinician-muted">
              {complete ? t(`${firstName}’s Hindi callback is complete.`, `${firstName} की हिंदी में वापसी कॉल पूरी हुई।`)
                : t(`Your reply is ready for ${firstName}’s Hindi callback.`, `${firstName} को हिंदी में वापसी कॉल पर आपका जवाब दिया जाएगा।`)}
            </p>
          </div>
        </header>
        <div className="clinician-sent-reply">
          <strong>{t(sentResponse.label[0], sentResponse.label[1])}</strong>
          <p>{t(sentResponse.message[0], sentResponse.message[1])}</p>
        </div>
        <div className="clinician-follow-up">
          <CalendarClock size={18} aria-hidden="true" />
          <div>
            <strong>{t('Follow-up check-in', 'अगली जाँच')}</strong>
            {journey.followUpAt ? <time dateTime={journey.followUpAt}>{followUp}</time> : <p>{followUp}</p>}
          </div>
        </div>
        {!restricted && (
          <button className="clinician-button clinician-reply-button" onClick={onJourney}>
            {complete ? t('Return to patient journey', 'मरीज़ की देखभाल पर लौटें') : t('Continue to callback', 'वापसी कॉल पर जाएँ')} <ArrowRight size={17} aria-hidden="true" />
          </button>
        )}
      </section>
    )
  }

  return (
    <section id="clinician-response-card" className="clinician-card clinician-card-pad clinician-response-card" aria-labelledby="clinician-response" tabIndex={-1}>
      <header className="clinician-card-heading clinician-reply-head">
        <span className="clinician-icon-tile"><MessageSquare size={21} aria-hidden="true" /></span>
        <div>
          <h2 id="clinician-response">{t(`Respond to ${firstName}`, `${firstName} को जवाब दें`)}</h2>
          <p className="clinician-muted">{t('Saathi will relay your reply on a Hindi callback.', 'साथी आपका जवाब हिंदी में वापसी कॉल पर देगा।')}</p>
        </div>
      </header>
      <form onSubmit={sendReply}>
        <fieldset className="clinician-reply-options" disabled={busy}>
          <legend>{t('Choose the next step', 'अगला कदम चुनें')}</legend>
          {responseOptions.map((option) => (
            <label key={option.value} className="clinician-option">
              <input type="radio" name="clinician-reply" value={option.value} checked={choice === option.value} onChange={() => setChoice(option.value)} />
              <span>
                <strong>{t(option.label[0], option.label[1])}</strong>
                <small>{t(option.message[0], option.message[1])}</small>
              </span>
            </label>
          ))}
        </fieldset>
        <button type="submit" className="clinician-button clinician-reply-button" disabled={!choice || busy}>
          <ActionLabel action="reply">{t('Send reply', 'जवाब भेजें')} <ArrowRight size={17} aria-hidden="true" /></ActionLabel>
        </button>
        <p className="clinician-muted clinician-reply-note clinician-check-in"><CalendarClock size={16} aria-hidden="true" /> {t('Saathi will check in tomorrow at 5:00 PM IST.', 'साथी कल शाम 5:00 बजे (भारतीय समय) हाल पूछेगा।')}</p>
      </form>
    </section>
  )
}

function RecordDialog({ journey, record, onClose }: {
  journey: Pick<Journey, 'id' | 'recipient' | 'patient'>
  record: Packet['records'][number]
  onClose: () => void
}) {
  const t = useText()
  const dates = useClinicalDates()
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
            <h2 id="clinician-original-title" lang="en">{original?.title ?? record.title}</h2>
            <p className="clinician-muted">{journey.patient.demo ? t('Sample medical record', 'नमूना मेडिकल रिकॉर्ड') : t('Medical record', 'मेडिकल रिकॉर्ड')} · {dates.record(original?.date ?? record.date)}</p>
          </div>
        </div>
        <button type="button" className="clinician-dialog-close" aria-label={t('Close record', 'रिकॉर्ड बंद करें')} onClick={() => dialog.current?.close()}>
          <X size={20} aria-hidden="true" />
        </button>
      </header>
      <div className="clinician-card-pad">
        {original ? (
          <div className="clinician-original" lang="en">
            <strong>{original.author}</strong>
            <ul>{original.lines.map((line) => <li key={line}>{line}</li>)}</ul>
          </div>
        ) : failed ? (
          <div>
            <p className="clinician-error" role="alert">{t('Couldn’t load the record.', 'रिकॉर्ड नहीं खुल सका।')}</p>
            <button className="clinician-button clinician-button-secondary" onClick={() => {
              setFailed(false)
              setAttempt(attempt + 1)
            }}>{t('Try again', 'फिर कोशिश करें')}</button>
          </div>
        ) : (
          <div className="clinician-loading clinician-record-loading">
            <Progress label={t('Loading source record…', 'मूल रिकॉर्ड खुल रहा है…')}
              hints={[t('Opening the original document', 'मूल दस्तावेज़ खुल रहा है'), t('Loading the record details', 'रिकॉर्ड का विवरण खुल रहा है')]} />
          </div>
        )}
      </div>
    </dialog>
  )
}
