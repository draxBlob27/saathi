import { createRoot } from 'react-dom/client'
import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft, CalendarDays, ChevronDown, ClipboardClock, FileText,
  ListChecks, Siren, SlidersHorizontal,
} from 'lucide-react'
import '@fontsource-variable/dm-sans'
import '@fontsource-variable/lora'
import '@fontsource-variable/noto-sans-devanagari'
import './style.css'
import './care.css'
import { getCapabilities, getFeatures, getJourney, submit } from './api'
import type { Action, Capabilities, Journey, Role } from './api'
import { ActionProgress, PendingAction, Progress } from './Progress'
import { AccessGate } from './SignIn'
import { ExecutionGraph } from './ExecutionGraph'
import { Call } from './Call'
import Clinician from './Clinician'
import { CaretakerInbox } from './Caretaker'
import { Activity, CareTeam, Timeline } from './JourneyPanels'
import { Shell } from './Shell'
import type { DialogType, Screen } from './Shell'
import { LanguageContext, useText } from './language'
import { Modal } from './Dialogs'
import { usePreferences } from './Preferences'
import { Medicines } from './Medicines'
import { Profile, HealthTimeline } from './Personal'
import { CareToday, useToday, useClock, openTask } from './Today'
import { DemoScenarios } from './DemoScenarios'
import './shell.css'
import './themes.css'

function Log({ journey, back, preparing }: { journey: Journey, back: () => void, preparing: boolean }) {
  const t = useText()
  return (
    <div className="log">
      <div className="between log-head">
        <h1>{t('Activity log', 'गतिविधि लॉग')}</h1>
        <button className="link" onClick={back}><ArrowLeft size={17}/> {t('Care journey', 'मरीज़ की देखभाल')}</button>
      </div>
      <div className="layout">
        <ExecutionGraph journey={journey} preparing={preparing}/>
        <section className="panel events">
          <h2><ClipboardClock size={21}/> {t('Journey events', 'देखभाल की गतिविधियाँ')}</h2>
          {!journey.events.length && <p>{t('Answer the call to begin the log.', 'लॉग शुरू करने के लिए कॉल उठाएँ।')}</p>}
          {journey.events.map(({ title, detail, at }) => (
            <article key={at + title}>
              <time dateTime={at}>{new Date(at).toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata' })} IST</time>
              <h3>{title === 'Callback simulated with captions' ? t('Callback completed with captions', 'वापसी कॉल कैप्शन के साथ पूरी हुई') : title}</h3><p>{detail}</p>
            </article>
          ))}
        </section>
      </div>
    </div>
  )
}

function App() {
  const settings = usePreferences()
  const toggleLanguage = () => settings.setPreferences({
    ...settings.preferences, language: settings.preferences.language === 'hi' ? 'en' : 'hi',
  })
  return <LanguageContext.Provider value={settings.preferences.language}>
    <AccessGate toggleLanguage={toggleLanguage}>
      {role => <Workspace settings={settings} role={role} toggleLanguage={toggleLanguage}/>}
    </AccessGate>
  </LanguageContext.Provider>
}

function Workspace({ settings, role, toggleLanguage }: {
  settings: ReturnType<typeof usePreferences>, role: Role | null, toggleLanguage: () => void,
}) {
  const t = useText()
  const now = useClock()
  const [judgeLink] = useState(() => new URLSearchParams(window.location.search).get('demo') === 'judge')
  const [{ journey, refreshKey }, setSession] = useState<{ journey?: Journey, refreshKey: number }>({ refreshKey: 0 })
  const initial = role === 'caretaker' ? 'Caretaker'
    : role === 'primary' || role === 'covering' ? 'Clinician view' : 'Care journey'
  const [screen, setScreen] = useState<Screen>(initial)
  const [cloud, setCloud] = useState<Capabilities>({ bedrock: false, external: false })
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
  const scenarioBase = useRef<Journey | undefined>(undefined)
  const scenarioChanged = scenarioBase.current?.id !== journey?.id || scenarioBase.current?.version !== journey?.version
  const today = useToday(journey, now)
  const latestPrescription = journey?.prescriptions[0]
  const pending = useRef(false)

  useEffect(() => {
    if (role === 'patient') getCapabilities().then(setCloud).catch(() => setError(t(
      'Cloud options could not be loaded. Reload to try again.', 'क्लाउड विकल्प उपलब्ध नहीं हैं। फिर से लोड करें।')))
    getFeatures().then(features => setSpeech(features.speech)).catch(() => setSpeech(false))
  }, [])

  function navigate(next: Screen) {
    if (role && role !== 'patient' && next !== initial) return
    if (role === 'patient' && (next === 'Caretaker' || next === 'Clinician view')) return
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
        const latest = await getJourney(!journey && !role && judgeLink ? 'judge' : undefined)
        if (!active || whenStarted !== revision.current) return
        const replaced = journey?.id !== latest.id
        if (!replaced && (journey.version > latest.version || (journey.version === latest.version &&
          journey.notifications[0]?.id === latest.notifications[0]?.id))) return
        // A scheduled notification must not interrupt a call or unsaved form.
        const restart = replaced || journey.stage !== latest.stage || journey.doctor.name !== latest.doctor.name
        if (restart) setInCall(false)
        if (replaced || JSON.stringify(journey.caretaker) !== JSON.stringify(latest.caretaker)) {
          setModal(current => current === 'explore' || current === 'fresh' ? current : undefined)
        }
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
  }, [journey, judgeLink, role])

  async function act(action: Action) {
    if (pending.current || !journey) return
    const switching = action.action === 'explore' || action.action === 'fresh'
    if (switching && (role || scenarioChanged)) return
    revision.current++
    pending.current = true
    setCurrentAction(action)
    setError('')
    try {
      const updated = await submit(journey, action)
      setSession({ journey: updated, refreshKey })
      if (switching || action.action === 'reset' || action.action === 'restore') {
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
    if (kind === 'explore' || kind === 'fresh') scenarioBase.current = journey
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
      toggleLanguage={toggleLanguage} role={role}/>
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
        {!role && <DemoScenarios journey={journey} busy={busy} select={open} inbox={() => navigate('Caretaker')}/>}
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
            </section> : <Call key={journey.id + refreshKey} journey={journey} busy={busy} act={act} speech={speech} greeting={greeting} restricted={!!role} bedrockAvailable={cloud.bedrock}
              available={available} toClinician={() => navigate('Clinician view')} onActive={setInCall}
              pausedByDialog={!!modal} showLog={() => navigate('Activity log')}/>}
            <Activity journey={journey} linkToCall={!backgroundAction} busy={busy} connect={() => open('wearable')}/>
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
      {journey && screen === 'Clinician view' && <Clinician restricted={!!role} journey={journey} busy={busy} onJourney={toJourney}
        onPrescribe={async prescription => Boolean(await act({ action: 'prescribe', prescription }))}
        onReply={async reply => { await act({ action: 'reply', reply }) }}/>}
      {journey && screen === 'Caretaker' && <CaretakerInbox restricted={!!role} journey={journey} busy={busy} act={act}
        manage={() => open('caretaker')} back={toJourney}/>}
      {journey && screen === 'Activity log' && <Log journey={journey} back={toJourney}
        preparing={currentAction?.action === 'grant' || currentAction?.action === 'return'
          || (currentAction?.action === 'report' && currentAction.doctorAvailable)}/>}
    </main>
    {modal && journey && <Modal restricted={!!role} externalAvailable={cloud.external} key={modal} kind={modal} today={today} now={now} settings={settings} close={() => { setModal(undefined); setError('') }}
      open={open} journey={journey} busy={busy} act={act} inCall={inCall} error={error}
      navigate={navigate} available={available} setAvailable={setAvailable} scenarioChanged={scenarioChanged}/>}
  </PendingAction.Provider>
}

createRoot(document.getElementById('root')!).render(<App/>)
