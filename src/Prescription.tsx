import { useEffect, useId, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ArrowRight, CircleCheck, FileText, Plus, Printer, X } from 'lucide-react'
import type { Journey, Prescription, PrescriptionInput } from './api'
import { ActionLabel } from './Progress'
import './prescription.css'

const issuedDate = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Kolkata',
})

const fields = [
  { name: 'medicine', label: 'Medicine' },
  { name: 'dosage', label: 'Dosage' },
  { name: 'frequency', label: 'Frequency' },
  { name: 'duration', label: 'Duration' },
] as const

const formatIssued = (value: string) => `${issuedDate.format(new Date(value))} IST`

type PrescriptionsProps = { journey: Journey }

type WritePrescriptionProps = {
  patient: string
  clinician: string
  busy: boolean
  onPrescribe: (input: PrescriptionInput) => Promise<boolean>
}

export function PrescriptionInbox({ journey }: PrescriptionsProps) {
  if (journey.prescriptions.length === 0) {
    return <p className="prescription-inbox-empty">Prescriptions from your care team will appear here.</p>
  }
  return <PrescriptionList patient={journey.patient} prescriptions={journey.prescriptions} />
}

export function ClinicianPrescriptions({ journey }: PrescriptionsProps) {
  const heading = useId()
  const prescriptions = journey.prescriptions.filter((item) => item.journeyId === journey.id)
  if (prescriptions.length === 0) return null

  return (
    <section className="clinician-card clinician-card-pad prescription-panel" aria-labelledby={heading}>
      <header className="prescription-panel-head">
        <span className="prescription-icon"><FileText size={21} aria-hidden="true" /></span>
        <h2 id={heading}>Sent prescriptions</h2>
      </header>
      <PrescriptionList patient={journey.patient} prescriptions={prescriptions} />
    </section>
  )
}

export function WritePrescription({ patient, clinician, busy, onPrescribe }: WritePrescriptionProps) {
  const [writing, setWriting] = useState(false)
  const [sent, setSent] = useState(false)

  return (
    <div className="prescription-action">
      <button type="button" className="outline prescription-write" disabled={busy} aria-haspopup="dialog" onClick={() => {
        setSent(false)
        setWriting(true)
      }}>
        <Plus size={17} aria-hidden="true" /> Write prescription
      </button>
      {sent && <p className="prescription-status" role="status"><CircleCheck size={16} aria-hidden="true" /> Prescription sent.</p>}

      {writing && (
        <PrescriptionForm patient={patient} clinician={clinician} busy={busy} onPrescribe={onPrescribe}
          onClose={() => setWriting(false)} onSent={() => { setWriting(false); setSent(true) }} />
      )}
    </div>
  )
}

function PrescriptionList({ patient, prescriptions }: { patient: Journey['patient'], prescriptions: Prescription[] }) {
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const selected = prescriptions.find((item) => item.id === selectedId)

  return (
    <>
      <ul className="prescription-list" aria-label="Issued prescriptions">
        {prescriptions.map((item) => (
          <li key={item.id}>
            <button type="button" className="prescription-list-button" aria-haspopup="dialog" onClick={() => setSelectedId(item.id)}>
              <span className="prescription-list-icon"><FileText size={18} aria-hidden="true" /></span>
              <span className="prescription-list-copy">
                <strong>{item.medicine}</strong>
                <small>{item.doctor} · <time dateTime={item.at}>{formatIssued(item.at)}</time></small>
              </span>
              <span className="prescription-list-link">View <ArrowRight size={16} aria-hidden="true" /></span>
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
        <button type="button" className="prescription-close" aria-label="Close prescription" disabled={locked} onClick={onClose}>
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
  const inFlight = useRef(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')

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
      setError('Enter the medicine, dosage, frequency and duration.')
      return
    }

    inFlight.current = true
    setSending(true)
    setError('')
    try {
      if (await onPrescribe(input)) onSent()
      else setError('Couldn’t send the prescription. Review the form and try again.')
    } catch {
      setError('Couldn’t send the prescription. Review the form and try again.')
    } finally {
      inFlight.current = false
      setSending(false)
    }
  }

  return (
    <PrescriptionDialog title="Write a prescription" note={`${clinician} · For ${patient}`} onClose={onClose} locked={sending}>
      <form className="prescription-content" onSubmit={(event) => void send(event)}>
        <p className="prescription-demo">Fictional demo only</p>
        <fieldset className="prescription-form-fields" aria-label="Prescription details" disabled={busy || sending}>
          {fields.map(({ name, label }) => (
            <label key={name}>{label}<input name={name} type="text" maxLength={100} required /></label>
          ))}
          <label className="prescription-note-field">
            Additional instructions (optional)
            <textarea name="instructions" maxLength={500} rows={3} />
          </label>
        </fieldset>
        {error && <p className="prescription-error" role="alert">{error}</p>}
        <div className="action-row prescription-footer">
          <button type="button" className="outline" disabled={sending} onClick={onClose}>Cancel</button>
          <button type="submit" className="primary" disabled={busy || sending}>
            <ActionLabel action="prescribe">Send prescription <ArrowRight size={17} aria-hidden="true" /></ActionLabel>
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
  return (
    <PrescriptionDialog title="Prescription" printable onClose={onClose}>
      <div className="prescription-content">
        <article className="prescription-sheet" aria-label="Issued prescription document">
          <header className="prescription-sheet-head">
            <div>
              <div className="prescription-sheet-brand">Saathi</div>
              <h3 className="prescription-print-title">Prescription</h3>
            </div>
            <p className="prescription-demo">Fictional demo only</p>
          </header>
          <dl className="prescription-details">
            <div><dt>Patient</dt><dd>{patient.name}</dd></div>
            <div><dt>Prescribed by</dt><dd>{item.doctor}</dd></div>
            <div><dt>Issued</dt><dd><time dateTime={item.at}>{formatIssued(item.at)}</time></dd></div>
          </dl>
          <section className="prescription-directions" aria-label="Medicine and directions">
            <dl className="prescription-details">
              {fields.map(({ name, label }) => <div key={name}><dt>{label}</dt><dd>{item[name]}</dd></div>)}
            </dl>
            {item.instructions && (
              <>
                <h4>Additional instructions</h4>
                <p>{item.instructions}</p>
              </>
            )}
          </section>
        </article>
        <div className="action-row prescription-footer">
          <button type="button" className="primary" onClick={() => window.print()}>
            <Printer size={17} aria-hidden="true" /> Print or save PDF
          </button>
        </div>
      </div>
    </PrescriptionDialog>
  )
}
