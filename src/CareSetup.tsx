import { useState } from 'react'
import type { FormEvent } from 'react'
import { ArrowLeft, ArrowRight, CheckCircle2, ChevronRight, HeartHandshake, RotateCcw, Stethoscope, UserRound } from 'lucide-react'
import { ActionLabel } from './Progress'
import type { Action, Journey } from './api'

export type CareProps = {
  journey: Journey
  busy: boolean
  act: (action: Action) => Promise<Journey | undefined>
}

type Profile = Extract<Action, { action: 'patient' | 'doctor' }>

export function CareSetup({ journey, busy, act, caretaker, done, reset, inCall }: CareProps & {
  caretaker: () => void
  done: () => void
  reset: () => void
  inCall: boolean
}) {
  const [step, setStep] = useState<'choose' | 'patient' | 'doctor' | 'review' | 'saved' | 'restore'>('choose')
  const [profile, setProfile] = useState<Profile>()
  const [error, setError] = useState('')
  const editable = journey.stage === 'ready' && !inCall
  const patient = profile?.action === 'patient' ? profile.patient : undefined
  const doctor = profile?.action === 'doctor' ? profile.doctor : undefined

  function goBack() {
    setError('')
    setStep('choose')
    setProfile(undefined)
  }

  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const field = (key: string) => String(data.get(key) ?? '').trim()
    const name = field('name')
    if (step === 'doctor') {
      const stripped = name.replace(/^dr\.?(?:\s+|$)/i, '').trim()
      if (!stripped || !field('clinic') || !field('specialty')) return setError('Enter the doctor’s name, specialty and clinic.')
      if (/^arjun\s+sen$/i.test(stripped)) return setError('Dr. Arjun Sen is the covering specialist. Enter another doctor.')
      setProfile({ action: 'doctor', doctor: {
        name: 'Dr. ' + stripped, specialty: field('specialty'), clinic: field('clinic'),
      } })
    } else {
      if (!name || !field('city')) return setError('Enter the patient’s name and city.')
      setProfile({ action: 'patient', patient: {
        name, age: Number(field('age')), city: field('city'), history: field('history'),
      } })
    }
    setError('')
    setStep('review')
  }

  if (step === 'choose') return <>
    <p>Set up one patient and their care team in this browser. Use fictional details only.</p>
    {editable ? <>
      <button className="option role-option" onClick={() => setStep('patient')}>
        <UserRound/><span><strong>Register patient</strong>Current patient · {journey.patient.name}</span><ChevronRight size={18}/>
      </button>
      <button className="option role-option" onClick={() => setStep('doctor')}>
        <Stethoscope/><span><strong>Register doctor</strong>Usual doctor · {journey.doctor.name}</span><ChevronRight size={18}/>
      </button>
    </> : <div className="setup-note">To change patient or doctor, reset the current call first.
      <button className="link" onClick={reset}>Reset demo <ArrowRight size={16}/></button>
    </div>}
    <button className="option role-option" onClick={caretaker}>
      <HeartHandshake/><span><strong>{journey.caretaker ? 'Manage' : 'Add'} caretaker</strong>Daily reports and emergency alerts</span><ChevronRight size={18}/>
    </button>
    <button className="link restore" onClick={() => setStep('restore')}><RotateCcw size={15}/> Restore sample data</button>
  </>

  if (step === 'restore') return <>
    <h3>Restore Savita’s example?</h3>
    <p>This deletes the current journey, profiles, prescriptions, wearable readings and caretaker inbox, then restores the original demo.</p>
    <div className="action-row">
      <button className="outline" disabled={busy} onClick={goBack}>Cancel</button>
      <button className="primary" disabled={busy} onClick={() => act({ action: 'restore' })}><ActionLabel action="restore">Restore sample data</ActionLabel></button>
    </div>
  </>

  if (step === 'saved') return <>
    <div className="setup-success" role="status"><CheckCircle2/>{patient ? 'Patient registered' : 'Doctor registered'}</div>
    <p>{journey.doctor.name} is now the usual doctor for {journey.patient.name}. Select “Doctor available” on the care journey to try a direct handoff.</p>
    <div className="action-row">
      <button className="primary" onClick={done}>Go to care journey <ArrowRight size={17}/></button>
      {patient && <button className="link" onClick={() => { setProfile(undefined); setStep('doctor') }}>Register doctor</button>}
      {!journey.caretaker && <button className="link" onClick={caretaker}>Add caretaker</button>}
    </div>
  </>

  if (step === 'review' && profile) return <>
    <h3>Review {profile.action} details</h3>
    <small>Step 2 of 2 · Confirm the profile below.</small>
    <div className="setup-note">
      {patient && <><strong>{patient.name}</strong>{patient.age} years · {patient.city}
        {patient.history && <div>{patient.history}</div>}</>}
      {doctor && <><strong>{doctor.name}</strong>{doctor.specialty} · {doctor.clinic}</>}
    </div>
    <p>{patient
      ? <>This replaces <strong>{journey.patient.name}</strong> and clears their history, prescriptions, wearable readings and caretaker inbox. {journey.doctor.name} stays on as the usual doctor.</>
      : <>This replaces {journey.doctor.name} as the usual doctor for <strong>{journey.patient.name}</strong>. Saathi will contact {doctor?.name} first on the next call.</>}</p>
    <div className="action-row">
      <button className="outline" disabled={busy} onClick={() => setStep(profile.action)}>Edit details</button>
      <button className="primary" disabled={busy || !editable} onClick={async () => {
        if (await act(profile)) setStep('saved')
      }}><ActionLabel action={profile.action}>Confirm {profile.action}</ActionLabel></button>
    </div>
  </>

  return <form className="setup-form" onSubmit={review} autoComplete="off">
    <h3>{step === 'patient' ? 'Register patient' : 'Register doctor'}</h3>
    <p>Step 1 of 2 · Enter fictional details for the demo.</p>
    {step === 'patient' ? <>
      <label>Patient name<input name="name" defaultValue={patient?.name} required maxLength={80}/></label>
      <div className="profile-pair">
        <label>Age<input name="age" type="number" min={1} max={120} defaultValue={patient?.age} required/></label>
        <label>City<input name="city" defaultValue={patient?.city} required maxLength={80}/></label>
      </div>
      <label>Health history (optional)<textarea name="history" defaultValue={patient?.history} rows={3} maxLength={500}/></label>
    </> : <>
      <label>Doctor name<input name="name" defaultValue={doctor?.name.replace(/^Dr\. /, '')} required maxLength={76}/></label>
      <label>Specialty<input name="specialty" defaultValue={doctor?.specialty} required maxLength={80}/></label>
      <label>Clinic or hospital<input name="clinic" defaultValue={doctor?.clinic} required maxLength={100}/></label>
    </>}
    {error && <div className="error" role="alert">{error}</div>}
    <div className="between">
      <button type="button" className="link" onClick={goBack}><ArrowLeft size={16}/>Back</button>
      <button className="primary">Review details <ArrowRight size={16}/></button>
    </div>
  </form>
}
