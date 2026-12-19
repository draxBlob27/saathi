import { createRoot } from 'react-dom/client'
import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft, CalendarDays, Check, ChevronDown, ClipboardClock, FileText,
  ListChecks, Siren, SlidersHorizontal, Workflow,
} from 'lucide-react'
import '@fontsource-variable/dm-sans'
import '@fontsource-variable/lora'
import '@fontsource-variable/noto-sans-devanagari'
import './style.css'
import './care.css'
import { getFeatures, getJourney, submit } from './api'
import type { Action, Journey } from './api'
import { ActionProgress, PendingAction, Progress } from './Progress'
import { Call } from './Call'
import Clinician from './Clinician'
import { CaretakerInbox } from './Caretaker'
import { Activity, CareTeam, DemoNote, Timeline } from './JourneyPanels'
import { Shell } from './Shell'
import type { DialogType, Screen } from './Shell'
import { LanguageContext, useText } from './language'
import { Modal } from './Dialogs'
import { usePreferences } from './Preferences'
import { Medicines } from './Medicines'
import { Profile, HealthTimeline } from './Personal'
import { CareToday, useToday, useClock, openTask } from './Today'
import './shell.css'
import './themes.css'

function Log({ journey, back }: { journey: Journey, back: () => void }) {
  const t = useText()
  return (
    <div className="log">
      <div className="between log-head">
        <h1>{t('Activity log', 'गतिविधि लॉग')}</h1>
        <button className="link" onClick={back}><ArrowLeft size={17}/> {t('Care journey', 'मरीज़ की देखभाल')}</button>
      </div>
      <div className="layout">
        <section className="panel events">
          <h2><ClipboardClock size={21}/> {t('Journey events', 'देखभाल की गतिविधियाँ')}</h2>
          {!journey.events.length && <p>{t('Answer the call to begin the log.', 'लॉग शुरू करने के लिए कॉल उठाएँ।')}</p>}
          {journey.events.map(({ title, detail, at }) => (
            <article key={at + title}>
              <time dateTime={at}>{new Date(at).toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata' })} IST</time>
              <h3>{title}</h3><p>{detail}</p>
            </article>
          ))}
        </section>
        <section className="panel trace">
          <h2><Workflow size={22}/> AWS Strands</h2>
          {journey.trace.length ? <>
            <p>{t('Local handoff prepared in ', 'रिपोर्ट तैयार हुई · ')}<strong>{journey.handoffMs} ms</strong>. {t('Each step runs on the server with fictional data.', 'हर चरण सर्वर पर काल्पनिक डेटा के साथ चलता है।')}</p>
            {journey.trace.map(step => (
              <div key={step.name} className="between">
                <span><Check size={16}/> {step.name}</span>
                <small>{step.durationMs < 1 ? '<1' : Math.round(step.durationMs)} ms</small>
              </div>
            ))}
            <p>{t('These steps organize the patient’s report and records. The clinician decides how to respond.', 'इन चरणों में मरीज़ की रिपोर्ट और रिकॉर्ड व्यवस्थित होते हैं। जवाब डॉक्टर तय करते हैं।')}</p>
          </> : <p>{journey.consent === 'declined'
            ? t('Sharing declined. No handoff has run and the covering specialist cannot access the records.', 'साझा करने की अनुमति नहीं मिली। दूसरे डॉक्टर रिकॉर्ड नहीं देख सकते।')
            : t('The local workflow runs once a clinician has permission to review the patient’s records.', 'डॉक्टर को रिकॉर्ड देखने की अनुमति मिलने के बाद प्रक्रिया शुरू होगी।')}</p>}
        </section>
      </div>
    </div>
  )
}

function App() {
  const settings = usePreferences()
  return <LanguageContext.Provider value={settings.preferences.language}>
    <Workspace settings={settings}/>
  </LanguageContext.Provider>
}

function Workspace({ settings }: { settings: ReturnType<typeof usePreferences> }) {
  const t = useText()
  const now = useClock()
  const [{ journey, refreshKey }, setSession] = useState<{ journey?: Journey, refreshKey: number }>({ refreshKey: 0 })
  const [screen, setScreen] = useState<Screen>('Care journey')
  const [modal, setModal] = useState<DialogType>()
  const [error, setError] = useState('')
  const [currentAction, setCurrentAction] = useState<Action | null>(null)
  const [changedScreen, setChangedScreen] = useState(false)
  const busy = currentAction !== null
  const backgroundAction = changedScreen ? currentAction : null
  const [available, setAvailable] = useState(false)
  const [inCall, setInCall] = useState(false)
  const revision = useRef(0)
  const [speech, setSpeech] = useState(false)
  const [seenPrescription, setSeenPrescription] = useState<string>()
  const today = useToday(journey, now)
  const latestPrescription = journey?.prescriptions[0]
  const pending = useRef(false)

  useEffect(() => {
    getFeatures().then(features => setSpeech(features.speech)).catch(() => setSpeech(false))
  }, [])

  function navigate(next: Screen) {
    setScreen(next)
    if (next !== screen) {
      if (pending.current) setChangedScreen(true)
      setInCall(false)
    }
    window.scrollTo(0, 0)
  }

  useEffect(() => {
    let active = true
    let refreshing = false
    const refresh = async () => {
      if (document.hidden || pending.current || refreshing) return
      refreshing = true
      const whenStarted = revision.current
      try {
        const latest = await getJourney()
        if (!active || whenStarted !== revision.current) return
        const replaced = journey?.id !== latest.id
        if (!replaced && (journey.version > latest.version || (journey.version === latest.version &&
          journey.notifications[0]?.id === latest.notifications[0]?.id))) return
        // A scheduled notification must not interrupt a call or unsaved form.
        const restart = replaced || journey.stage !== latest.stage || journey.doctor.name !== latest.doctor.name
        if (restart) setInCall(false)
        if (replaced || JSON.stringify(journey.caretaker) !== JSON.stringify(latest.caretaker)) setModal(undefined)
        if (replaced) setAvailable(false)
        if (!journey) setError('')
        setSession(previous => ({ journey: latest, refreshKey: previous.refreshKey + Number(restart) }))
      } catch {
        if (active && !journey) setError('Unable to load the journey. Check your connection and try again.')
      } finally {
        refreshing = false
      }
    }
    if (!journey) void refresh()
    const timer = window.setInterval(refresh, 5000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      active = false
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [journey])

  async function act(action: Action) {
    if (pending.current || !journey) return
    revision.current++
    pending.current = true
    setCurrentAction(action)
    setError('')
    try {
      const updated = await submit(journey, action)
      setSession({ journey: updated, refreshKey })
      if (action.action === 'reset' || action.action === 'restore') {
        navigate('Care journey')
        setModal(undefined)
        setAvailable(false)
        setInCall(false)
      }
      return updated
    } catch (e) {
      if (e instanceof DOMException && e.name === 'TimeoutError') {
        setError('Saathi hasn’t confirmed this update. Check the latest information before trying again.')
      } else {
        setError(e instanceof Error ? e.message : 'Something went wrong. Please retry.')
      }
    } finally {
      pending.current = false
      setCurrentAction(null)
      setChangedScreen(false)
    }
  }

  function open(kind: DialogType) {
    setError('')
    if (kind === 'prescriptions') {
      setSeenPrescription(latestPrescription?.id)
      today.mark(journey?.prescriptions.map(rx => rx.id) ?? [])
    }
    setModal(kind)
  }

  const toJourney = () => navigate('Care journey')
  const hour = (now.getUTCHours() + Math.floor((now.getUTCMinutes() + 330) / 60)) % 24
  const greeting = hour < 5 ? t('Hello,', 'नमस्ते,') : hour < 12 ? t('Good morning,', 'सुप्रभात,')
    : hour < 17 ? t('Good afternoon,', 'नमस्ते,') : t('Good evening,', 'शुभ संध्या,')
  const date = now.toLocaleDateString(t('en-IN', 'hi-IN'), {
    timeZone: 'Asia/Kolkata', weekday: 'long', day: 'numeric', month: 'long',
  })
  return <PendingAction.Provider value={changedScreen ? null : currentAction}>
    <Shell screen={screen} journey={journey} busy={busy} unread={today.unread} open={open} navigate={navigate}
      toggleLanguage={() => settings.setPreferences({ ...settings.preferences, language: settings.preferences.language === 'hi' ? 'en' : 'hi' })}/>
    <main className="wrap">
      {backgroundAction && screen !== 'Care journey' && <div className="background-progress">
        <ActionProgress pending={backgroundAction}/>
      </div>}
      {error && !modal && <div className="error" role="alert">{error}
        <button className="link" onClick={() => window.location.reload()}>{t('Reload', 'फिर से लोड करें')}</button>
      </div>}
      {!journey && !error && <div className="opening">
        <Progress label={t('Opening your care journey…', 'आपका पेज खुल रहा है…')} hints={[t('Loading your latest check-in…', 'आपकी ताज़ा जानकारी लोड हो रही है…')]}/>
      </div>}
      {journey && screen === 'Care journey' && <>
        <div className="between page-head day-head">
          <h1 className="date-label">
            <CalendarDays size={19}/>
            {journey.stage === 'complete' ? t('Follow-up scheduled', 'फ़ॉलो-अप तय हुआ') :
              journey.stage === 'replied' ? t('Doctor’s response', 'डॉक्टर का जवाब') : date}
          </h1>
          <div className="action-row shortcuts">
            {journey.caretaker?.emergency && <button className="link danger" disabled={busy} onClick={() => open('emergency')}>
              <Siren size={17}/>{t('Alert caretaker', 'सहायक को सूचना दें')}</button>}
            <button className="link" disabled={busy} onClick={() => open('prescriptions')}><FileText size={17}/>{t('Prescriptions', 'डॉक्टर के पर्चे')}
              {journey.prescriptions.length > 0 && <span className="rx-count">{journey.prescriptions.length}</span>}
            </button>
            {journey.stage === 'ready' && !inCall ?
              <button className="outline scenario" disabled={busy} onClick={() => open('scenario')}>
                <SlidersHorizontal size={16}/><span>{t('Scenario', 'स्थिति')}</span>
                {available ? t('Doctor available', 'डॉक्टर उपलब्ध') : t('Doctor away', 'डॉक्टर अनुपलब्ध')} <ChevronDown size={16}/>
              </button> :
              <button className="link" onClick={() => navigate('Activity log')}><ListChecks size={18}/>{t('View log', 'लॉग देखें')}</button>}
          </div>
        </div>
        {latestPrescription && latestPrescription.journeyId === journey.id && latestPrescription.id !== seenPrescription &&
          <div className="rx-delivered" role="status">
            <FileText size={21}/>
            <div><strong>{t('Prescription received', 'पर्चा मिला')}</strong><span>{t('From ', 'डॉक्टर · ')}{latestPrescription.doctor}</span></div>
            <button className="link" aria-label={t('Prescription received · View inbox', 'पर्चा मिला · इनबॉक्स देखें')} disabled={busy} onClick={() => open('prescriptions')}>{t('View inbox', 'इनबॉक्स देखें')}</button>
          </div>}
        <div className="layout dashboard">
          <div className="column">
            {/* A newly mounted player must start from the stage returned by the pending write. */}
            {backgroundAction ? <section className="panel pending-call">
              <h2>{journey.patient.name}</h2>
              <ActionProgress pending={backgroundAction}/>
            </section> : <Call key={journey.id + refreshKey} journey={journey} busy={busy} act={act} speech={speech} greeting={greeting}
              available={available} toClinician={() => navigate('Clinician view')} onActive={setInCall}
              pausedByDialog={!!modal} showLog={() => navigate('Activity log')}/>}
            <Activity journey={journey} busy={busy} connect={() => open('wearable')}/>
          </div>
          <aside className="column">
            {(inCall || journey.stage !== 'ready' && journey.stage !== 'complete') && <Timeline journey={journey} inCall={inCall}/>}
            <CareToday items={today.items} busy={busy} go={target => openTask(target, open, navigate)}/>
            <CareTeam journey={journey} busy={busy} manage={() => open('caretaker')} available={journey.stage === 'ready' ? available : journey.doctorAvailable} />
          </aside>
        </div>
      </>}
      {journey && screen === 'Medicines' && <Medicines key={journey.id} journey={journey} act={act} busy={busy} now={now}
        openInbox={() => open('prescriptions')}/>}
      {journey && screen === 'Profile' && <Profile key={journey.id} journey={journey} act={act} busy={busy}
        setup={() => open('setup')} sharing={() => open('caretaker')} preferences={() => open('preferences')}/>}
      {journey && screen === 'Health' && <div className="health-page">
        <h1>{t('My health', 'मेरी सेहत')}</h1>
        <Activity journey={journey} busy={busy} connect={() => open('wearable')}/>
        <HealthTimeline journey={journey}/>
      </div>}
      {journey && screen === 'Clinician view' && <Clinician journey={journey} busy={busy} onJourney={toJourney}
        onPrescribe={async prescription => Boolean(await act({ action: 'prescribe', prescription }))}
        onReply={async reply => { await act({ action: 'reply', reply }) }}/>}
      {journey && screen === 'Caretaker' && <CaretakerInbox journey={journey} busy={busy} act={act}
        manage={() => open('caretaker')} back={toJourney}/>}
      {journey && screen === 'Activity log' && <Log journey={journey} back={toJourney} />}
      {journey && <DemoNote/>}
    </main>
    {modal && journey && <Modal key={modal} kind={modal} today={today} now={now} settings={settings} close={() => { setModal(undefined); setError('') }}
      open={open} journey={journey} busy={busy} act={act} inCall={inCall} error={error}
      navigate={navigate} available={available} setAvailable={setAvailable}/>}
  </PendingAction.Provider>
}

createRoot(document.getElementById('root')!).render(<App/>)
