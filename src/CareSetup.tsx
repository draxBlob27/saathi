import { useState } from 'react'
import type { FormEvent } from 'react'
import { ArrowLeft, ArrowRight, CheckCircle2, ChevronRight, HeartHandshake, RotateCcw, Stethoscope, UserRound } from 'lucide-react'
import { ActionLabel } from './Progress'
import type { Action, Journey } from './api'
import { useText } from './language'

export type CareProps = {
  journey: Journey
  busy: boolean
  act: (action: Action) => Promise<Journey | undefined>
}

type Profile = Extract<Action, { action: 'patient' | 'doctor' }>

export function CareSetup({ restricted = false, journey, busy, act, caretaker, done, reset, inCall }: CareProps & {
  restricted?: boolean
  caretaker: () => void
  done: () => void
  reset: () => void
  inCall: boolean
}) {
  const t = useText()
  const [step, setStep] = useState<'choose' | 'patient' | 'doctor' | 'review' | 'saved' | 'restore'>('choose')
  const [profile, setProfile] = useState<Profile>()
  const [error, setError] = useState<[string, string]>()
  const editable = journey.stage === 'ready' && !inCall
  const patient = profile?.action === 'patient' ? profile.patient : undefined
  const doctor = profile?.action === 'doctor' ? profile.doctor : undefined

  function goBack() {
    setError(undefined)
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
      if (!stripped || !field('clinic') || !field('specialty')) {
        return setError(['Enter the doctor’s name, specialty and clinic.', 'डॉक्टर का नाम, विशेषज्ञता और क्लिनिक दर्ज करें।'])
      }
      if (/^arjun\s+sen$/i.test(stripped)) {
        return setError(['Dr. Arjun Sen is the covering specialist. Enter another doctor.', 'डॉ. अर्जुन सेन वैकल्पिक विशेषज्ञ हैं। किसी दूसरे डॉक्टर का नाम दर्ज करें।'])
      }
      setProfile({ action: 'doctor', doctor: {
        name: 'Dr. ' + stripped, specialty: field('specialty'), clinic: field('clinic'),
      } })
    } else {
      if (!name || !field('city')) return setError(['Enter the patient’s name and city.', 'मरीज़ का नाम और शहर दर्ज करें।'])
      setProfile({ action: 'patient', patient: {
        name, age: Number(field('age')), city: field('city'), history: field('history'),
      } })
    }
    setError(undefined)
    setStep('review')
  }

  if (step === 'choose') return <>
    <p>{restricted ? t('These are fictional profiles. Editing names does not change which accounts have access. Ask your administrator to change care team membership.',
      'ये काल्पनिक प्रोफ़ाइल हैं। नाम बदलने से खातों की पहुँच नहीं बदलती। टीम की सदस्यता बदलने के लिए व्यवस्थापक से संपर्क करें।') : t('Set up one patient and their care team in this browser. Use fictional details only.',
      'इस ब्राउज़र में एक मरीज़ और उनकी देखभाल टीम जोड़ें। सिर्फ काल्पनिक जानकारी भरें।')}</p>
    {editable ? <>
      <button className="option role-option" onClick={() => setStep('patient')}>
        <UserRound/><span><strong>{t('Register patient', 'मरीज़ का पंजीकरण')}</strong>{t('Current patient', 'मौजूदा मरीज़')} · {journey.patient.name}</span><ChevronRight size={18}/>
      </button>
      <button className="option role-option" onClick={() => setStep('doctor')}>
        <Stethoscope/><span><strong>{t('Register doctor', 'डॉक्टर का पंजीकरण')}</strong>{t('Usual doctor', 'नियमित डॉक्टर')} · {journey.doctor.name}</span><ChevronRight size={18}/>
      </button>
    </> : <div className="setup-note">{t('To change patient or doctor, reset the current call first.', 'मरीज़ या डॉक्टर बदलने के लिए पहले मौजूदा कॉल रीसेट करें।')}
      <button className="link" onClick={reset}>{t('Reset demo', 'डेमो रीसेट करें')} <ArrowRight size={16}/></button>
    </div>}
    <button className="option role-option" onClick={caretaker}>
      <HeartHandshake/><span>
        <strong>{journey.caretaker ? t('Manage caretaker', 'देखभालकर्ता का प्रबंधन') : t('Add caretaker', 'देखभालकर्ता जोड़ें')}</strong>
        {t('Daily reports and emergency alerts', 'दैनिक रिपोर्ट और आपातकालीन अलर्ट')}
      </span><ChevronRight size={18}/>
    </button>
    <button className="link restore" onClick={() => setStep('restore')}><RotateCcw size={15}/> {t('Restore sample data', 'नमूना डेटा बहाल करें')}</button>
  </>

  if (step === 'restore') return <>
    <h3>{t('Restore Savita’s example?', 'सविता का उदाहरण बहाल करें?')}</h3>
    <p>{t('This deletes the current journey, profiles, prescriptions, wearable readings and caretaker inbox, then restores the original demo.',
      'इससे मौजूदा देखभाल यात्रा, प्रोफ़ाइल, दवा के पर्चे, डिवाइस के माप और देखभालकर्ता के संदेश मिट जाएँगे। फिर मूल डेमो बहाल हो जाएगा।')}</p>
    <div className="action-row">
      <button className="outline" disabled={busy} onClick={goBack}>{t('Cancel', 'रद्द करें')}</button>
      <button className="primary" disabled={busy} onClick={() => act({ action: 'restore' })}><ActionLabel action="restore">{t('Restore sample data', 'नमूना डेटा बहाल करें')}</ActionLabel></button>
    </div>
  </>

  if (step === 'saved') return <>
    <div className="setup-success" role="status"><CheckCircle2/>{patient ? t('Patient registered', 'मरीज़ का पंजीकरण पूरा हुआ') : t('Doctor registered', 'डॉक्टर का पंजीकरण पूरा हुआ')}</div>
    <p>{t(`${journey.doctor.name} is now the usual doctor for ${journey.patient.name}. Select “Doctor available” on the care journey to try a direct handoff.`,
      `अब ${journey.doctor.name}, ${journey.patient.name} के नियमित डॉक्टर हैं। सीधे डॉक्टर से संपर्क का डेमो देखने के लिए देखभाल यात्रा में “डॉक्टर उपलब्ध” चुनें।`)}</p>
    <div className="action-row">
      <button className="primary" onClick={done}>{t('Go to care journey', 'देखभाल यात्रा पर जाएँ')} <ArrowRight size={17}/></button>
      {patient && <button className="link" onClick={() => { setProfile(undefined); setStep('doctor') }}>{t('Register doctor', 'डॉक्टर का पंजीकरण')}</button>}
      {!journey.caretaker && <button className="link" onClick={caretaker}>{t('Add caretaker', 'देखभालकर्ता जोड़ें')}</button>}
    </div>
  </>

  if (step === 'review' && profile) return <>
    <h3>{patient ? t('Review patient details', 'मरीज़ की जानकारी जाँचें') : t('Review doctor details', 'डॉक्टर की जानकारी जाँचें')}</h3>
    <small>{t('Step 2 of 2 · Confirm the profile below.', 'चरण 2/2 · नीचे दी गई प्रोफ़ाइल की पुष्टि करें।')}</small>
    <div className="setup-note">
      {patient && <><strong>{patient.name}</strong>{t(`${patient.age} years`, `${patient.age} वर्ष`)} · {patient.city}
        {patient.history && <div>{patient.history}</div>}</>}
      {doctor && <><strong>{doctor.name}</strong>{doctor.specialty} · {doctor.clinic}</>}
    </div>
    <p>{patient
      ? <>{t('This replaces ', 'इससे ')}<strong>{journey.patient.name}</strong>{t(
        ` and clears their history, prescriptions, wearable readings and caretaker inbox. ${journey.doctor.name} stays on as the usual doctor.`,
        ` की जगह नए मरीज़ की प्रोफ़ाइल आएगी। पुराने मरीज़ का स्वास्थ्य इतिहास, दवा के पर्चे, डिवाइस के माप और देखभालकर्ता के संदेश मिट जाएँगे। ${journey.doctor.name} नियमित डॉक्टर रहेंगे।`,
      )}</>
      : <>{t(`This replaces ${journey.doctor.name} as the usual doctor for `, `इससे ${journey.doctor.name} की जगह नए डॉक्टर `)}
        <strong>{journey.patient.name}</strong>{t(
          `. Saathi will contact ${doctor?.name} first on the next call.`,
          ` के नियमित डॉक्टर बनेंगे। अगली कॉल में साथी पहले ${doctor?.name} से संपर्क करेगा।`,
        )}</>}</p>
    <div className="action-row">
      <button className="outline" disabled={busy} onClick={() => setStep(profile.action)}>{t('Edit details', 'जानकारी बदलें')}</button>
      <button className="primary" disabled={busy || !editable} onClick={async () => {
        if (await act(profile)) setStep('saved')
      }}><ActionLabel action={profile.action}>{patient ? t('Confirm patient', 'मरीज़ की पुष्टि करें') : t('Confirm doctor', 'डॉक्टर की पुष्टि करें')}</ActionLabel></button>
    </div>
  </>

  return <form className="setup-form" onSubmit={review} autoComplete="off">
    <h3>{step === 'patient' ? t('Register patient', 'मरीज़ का पंजीकरण') : t('Register doctor', 'डॉक्टर का पंजीकरण')}</h3>
    <p>{t('Step 1 of 2 · Enter fictional details for the demo.', 'चरण 1/2 · डेमो के लिए काल्पनिक जानकारी भरें।')}</p>
    {step === 'patient' ? <>
      <label>{t('Patient name', 'मरीज़ का नाम')}<input name="name" defaultValue={patient?.name} required maxLength={80}/></label>
      <div className="profile-pair">
        <label>{t('Age', 'उम्र')}<input name="age" type="number" min={1} max={120} defaultValue={patient?.age} required/></label>
        <label>{t('City', 'शहर')}<input name="city" defaultValue={patient?.city} required maxLength={80}/></label>
      </div>
      <label>{t('Health history (optional)', 'स्वास्थ्य इतिहास (वैकल्पिक)')}<textarea name="history" defaultValue={patient?.history} rows={3} maxLength={500}/></label>
    </> : <>
      <label>{t('Doctor name', 'डॉक्टर का नाम')}<input name="name" defaultValue={doctor?.name.replace(/^Dr\. /, '')} required maxLength={76}/></label>
      <label>{t('Specialty', 'विशेषज्ञता')}<input name="specialty" defaultValue={doctor?.specialty} required maxLength={80}/></label>
      <label>{t('Clinic or hospital', 'क्लिनिक या अस्पताल')}<input name="clinic" defaultValue={doctor?.clinic} required maxLength={100}/></label>
    </>}
    {error && <div className="error" role="alert">{t(...error)}</div>}
    <div className="between">
      <button type="button" className="link" onClick={goBack}><ArrowLeft size={16}/>{t('Back', 'वापस')}</button>
      <button className="primary">{t('Review details', 'जानकारी जाँचें')} <ArrowRight size={16}/></button>
    </div>
  </form>
}
