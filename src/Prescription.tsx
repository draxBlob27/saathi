import { useEffect, useId, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ArrowRight, CircleCheck, FileText, Plus, Printer, X } from 'lucide-react'
import type { Journey, Prescription, PrescriptionInput } from './api'
import { useText } from './language'
import { ActionLabel } from './Progress'
import './prescription.css'

const fields = [
  { name: 'medicine', en: 'Medicine', hi: 'दवा' },
  { name: 'dosage', en: 'Dosage', hi: 'खुराक' },
  { name: 'frequency', en: 'Frequency', hi: 'कितनी बार लें' },
  { name: 'duration', en: 'Duration', hi: 'कितने दिन लें' },
] as const

function useIssuedDate() {
  const t = useText()
  const formatter = new Intl.DateTimeFormat(t('en-IN', 'hi-IN'), {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Kolkata',
  })
  return (value: string) => `${formatter.format(new Date(value))} ${t('IST', 'भारतीय समय')}`
}

type PrescriptionsProps = { journey: Journey }

type WritePrescriptionProps = {
  patient: string
  clinician: string
  busy: boolean
  onPrescribe: (input: PrescriptionInput) => Promise<boolean>
}

export function PrescriptionInbox({ journey }: PrescriptionsProps) {
  const t = useText()
  if (journey.prescriptions.length === 0) {
    return <p className="prescription-inbox-empty">{t('Prescriptions from your care team will appear here.', 'आपकी देखभाल टीम के भेजे पर्चे यहाँ दिखेंगे।')}</p>
  }
  return <PrescriptionList patient={journey.patient} prescriptions={journey.prescriptions} />
}

export function ClinicianPrescriptions({ journey }: PrescriptionsProps) {
  const t = useText()
  const heading = useId()
  const prescriptions = journey.prescriptions.filter((item) => item.journeyId === journey.id)
  if (prescriptions.length === 0) return null

  return (
    <section className="clinician-card clinician-card-pad prescription-panel" aria-labelledby={heading}>
      <header className="prescription-panel-head">
        <span className="prescription-icon"><FileText size={21} aria-hidden="true" /></span>
        <h2 id={heading}>{t('Sent prescriptions', 'भेजे गए पर्चे')}</h2>
      </header>
      <PrescriptionList patient={journey.patient} prescriptions={prescriptions} />
    </section>
  )
}

export function WritePrescription({ patient, clinician, busy, onPrescribe }: WritePrescriptionProps) {
  const t = useText()
  const [writing, setWriting] = useState(false)
  const [sent, setSent] = useState(false)

  return (
    <div className="prescription-action">
      <button type="button" className="outline prescription-write" disabled={busy} aria-haspopup="dialog" onClick={() => {
        setSent(false)
        setWriting(true)
      }}>
        <Plus size={17} aria-hidden="true" /> {t('Write prescription', 'दवा का पर्चा लिखें')}
      </button>
      {sent && <p className="prescription-status" role="status"><CircleCheck size={16} aria-hidden="true" /> {t('Prescription sent.', 'पर्चा भेज दिया गया।')}</p>}

      {writing && (
        <PrescriptionForm patient={patient} clinician={clinician} busy={busy} onPrescribe={onPrescribe}
          onClose={() => setWriting(false)} onSent={() => { setWriting(false); setSent(true) }} />
      )}
    </div>
  )
}

function PrescriptionList({ patient, prescriptions }: { patient: Journey['patient'], prescriptions: Prescription[] }) {
  const t = useText()
  const formatIssued = useIssuedDate()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const selected = prescriptions.find((item) => item.id === selectedId)

  return (
    <>
      <ul className="prescription-list" aria-label={t('Issued prescriptions', 'जारी किए गए पर्चे')}>
        {prescriptions.map((item) => (
          <li key={item.id}>
            <button type="button" className="prescription-list-button" aria-haspopup="dialog" onClick={() => setSelectedId(item.id)}>
              <span className="prescription-list-icon"><FileText size={18} aria-hidden="true" /></span>
              <span className="prescription-list-copy">
                <strong>{item.medicine}</strong>
                <small>{item.doctor} · <time dateTime={item.at}>{formatIssued(item.at)}</time></small>
              </span>
              <span className="prescription-list-link">{t('View', 'देखें')} <ArrowRight size={16} aria-hidden="true" /></span>
            </button>
          </li>
        ))}
      </ul>
      {selected && <PrescriptionViewer patient={patient} item={selected} onClose={() => setSelectedId(null)} />}
    </>
  )
}

function PrescriptionDialog({ title, note, onClose, locked = false, printable = false, children }: {
  title: string
  note?: string
  onClose: () => void
  locked?: boolean
  printable?: boolean
  children: ReactNode
}) {
  const t = useText()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const descriptionId = useId()

  useEffect(() => {
    const dialog = dialogRef.current!
    const opener = document.activeElement
    dialog.showModal()
    return () => {
      dialog.close()
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus()
    }
  }, [])

  return createPortal(
    <dialog ref={dialogRef} className={`prescription-dialog${printable ? ' prescription-print' : ''}`} aria-labelledby={titleId}
      aria-describedby={note ? descriptionId : undefined} onCancel={(event) => {
        event.preventDefault()
        if (!locked) onClose()
      }}>
      <header className="prescription-dialog-head">
        <div>
          <h2 id={titleId}>{title}</h2>
          {note && <p id={descriptionId}>{note}</p>}
        </div>
        <button type="button" className="prescription-close" aria-label={t('Close prescription', 'पर्चा बंद करें')} disabled={locked} onClick={onClose}>
          <X size={20} aria-hidden="true" />
        </button>
      </header>
      {children}
    </dialog>,
    document.body,
  )
}

function PrescriptionForm({ patient, clinician, busy, onPrescribe, onClose, onSent }: WritePrescriptionProps & {
  onClose: () => void
  onSent: () => void
}) {
  const t = useText()
  const inFlight = useRef(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<'incomplete' | 'send' | null>(null)

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || inFlight.current) return

    const data = new FormData(event.currentTarget)
    const input = {
      medicine: String(data.get('medicine') ?? '').trim(),
      dosage: String(data.get('dosage') ?? '').trim(),
      frequency: String(data.get('frequency') ?? '').trim(),
      duration: String(data.get('duration') ?? '').trim(),
      instructions: String(data.get('instructions') ?? '').trim(),
    }

    if (fields.some(({ name }) => !input[name])) {
      setError('incomplete')
      return
    }

    inFlight.current = true
    setSending(true)
    setError(null)
    try {
      if (await onPrescribe(input)) onSent()
      else setError('send')
    } catch {
      setError('send')
    } finally {
      inFlight.current = false
      setSending(false)
    }
  }

  return (
    <PrescriptionDialog title={t('Write a prescription', 'दवा का पर्चा लिखें')} note={t(`${clinician} · For ${patient}`, `${clinician} · ${patient} के लिए`)} onClose={onClose} locked={sending}>
      <form className="prescription-content" onSubmit={(event) => void send(event)}>
        <p className="prescription-demo">{t('Fictional demo only', 'केवल काल्पनिक डेमो')}</p>
        <fieldset className="prescription-form-fields" aria-label={t('Prescription details', 'पर्चे का विवरण')} disabled={busy || sending}>
          {fields.map(({ name, en, hi }) => (
            <label key={name}>{t(en, hi)}<input name={name} type="text" maxLength={100} required /></label>
          ))}
          <label className="prescription-note-field">
            {t('Additional instructions (optional)', 'अतिरिक्त निर्देश (ज़रूरी नहीं)')}
            <textarea name="instructions" maxLength={500} rows={3} />
          </label>
        </fieldset>
        {error && <p className="prescription-error" role="alert">{error === 'incomplete'
          ? t('Enter the medicine, dosage, frequency and duration.', 'दवा, खुराक, कितनी बार और कितने दिन लेनी है, भरें।')
          : t('Couldn’t send the prescription. Review the form and try again.', 'पर्चा नहीं भेजा जा सका। फ़ॉर्म देखकर फिर कोशिश करें।')}</p>}
        <div className="action-row prescription-footer">
          <button type="button" className="outline" disabled={sending} onClick={onClose}>{t('Cancel', 'रद्द करें')}</button>
          <button type="submit" className="primary" disabled={busy || sending}>
            <ActionLabel action="prescribe">{t('Send prescription', 'पर्चा भेजें')} <ArrowRight size={17} aria-hidden="true" /></ActionLabel>
          </button>
        </div>
      </form>
    </PrescriptionDialog>
  )
}

function PrescriptionViewer({ patient, item, onClose }: {
  patient: Journey['patient']
  item: Prescription
  onClose: () => void
}) {
  const t = useText()
  const formatIssued = useIssuedDate()
  return (
    <PrescriptionDialog title={t('Prescription', 'दवा का पर्चा')} printable onClose={onClose}>
      <div className="prescription-content">
        <article className="prescription-sheet" aria-label={t('Issued prescription document', 'जारी किया गया दवा का पर्चा')}>
          <header className="prescription-sheet-head">
            <div>
              <div className="prescription-sheet-brand">{t('Saathi', 'साथी')}</div>
              <h3 className="prescription-print-title">{t('Prescription', 'दवा का पर्चा')}</h3>
            </div>
            <p className="prescription-demo">{t('Fictional demo only', 'केवल काल्पनिक डेमो')}</p>
          </header>
          <dl className="prescription-details">
            <div><dt>{t('Patient', 'मरीज़')}</dt><dd>{patient.name}</dd></div>
            <div><dt>{t('Prescribed by', 'पर्चा लिखने वाले डॉक्टर')}</dt><dd>{item.doctor}</dd></div>
            <div><dt>{t('Issued', 'जारी करने का समय')}</dt><dd><time dateTime={item.at}>{formatIssued(item.at)}</time></dd></div>
          </dl>
          <section className="prescription-directions" aria-label={t('Medicine and directions', 'दवा और निर्देश')}>
            <dl className="prescription-details">
              {fields.map(({ name, en, hi }) => <div key={name}><dt>{t(en, hi)}</dt><dd>{item[name]}</dd></div>)}
            </dl>
            {item.instructions && (
              <>
                <h4>{t('Additional instructions', 'अतिरिक्त निर्देश')}</h4>
                <p>{item.instructions}</p>
              </>
            )}
          </section>
        </article>
        <div className="action-row prescription-footer">
          <button type="button" className="primary" onClick={() => window.print()}>
            <Printer size={17} aria-hidden="true" /> {t('Print or save PDF', 'प्रिंट करें या PDF सहेजें')}
          </button>
        </div>
      </div>
    </PrescriptionDialog>
  )
}
