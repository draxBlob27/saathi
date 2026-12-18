import { createRoot } from 'react-dom/client'
import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft, Check, ChevronDown, CircleHelp, ClipboardClock, History,
  FileText, HeartHandshake, ListChecks, RotateCcw, Route, Siren, SlidersHorizontal, Stethoscope, UserRoundPlus, Workflow, X,
} from 'lucide-react'
import '@fontsource-variable/dm-sans'
import '@fontsource-variable/lora'
import '@fontsource-variable/noto-sans-devanagari'
import './style.css'
import { getFeatures, getJourney, submit } from './api'
import type { Action, Journey } from './api'
import { ActionLabel, ActionProgress, PendingAction, Progress } from './Progress'
import { Call } from './Call'
import Clinician from './Clinician'
import { CareSetup } from './CareSetup'
import type { CareProps } from './CareSetup'
import { CaretakerForm, CaretakerInbox } from './Caretaker'
import { PrescriptionInbox } from './Prescription'
import Wearables from './Wearables'
import './care.css'
import { Activity, CareTeam, DemoNote, Timeline } from './JourneyPanels'

const screens = [
  { name: 'Care journey', icon: Route },
  { name: 'Clinician view', icon: Stethoscope },
  { name: 'Caretaker', icon: HeartHandshake },
  { name: 'Activity log', icon: History },
] as const
type Screen = typeof screens[number]['name']
const titles = {
  about: 'How it works', reset: 'Reset demo?', scenario: 'Choose a scenario',
  setup: 'Care setup', caretaker: 'Caretaker sharing', emergency: 'Alert caretaker?',
  prescriptions: 'Prescriptions', wearable: 'Connect a wearable',
}
type DialogType = keyof typeof titles

function Modal({ kind, close, open, journey, act, busy, available, setAvailable, navigate, error, inCall }: CareProps & {
  kind: DialogType
  close: () => void
  open: (kind: DialogType) => void
  available: boolean
  setAvailable: (value: boolean) => void
  navigate: (screen: Screen) => void
  error: string
  inCall: boolean
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => { el.close() }
  }, [])

  function goTo(screen: Screen) {
    close()
    navigate(screen)
  }

  return (
    <dialog ref={dialog} className={'modal ' + kind} onCancel={e => { e.preventDefault(); if (!busy) close() }}
      aria-labelledby="dialog-title" onClick={e => { if (!busy && e.target === dialog.current) close() }}>
      <div>
        <div className="between">
          <h2 id="dialog-title">{titles[kind]}</h2>
          <button className="icon" aria-label="Close" disabled={busy} onClick={close}><X size={20}/></button>
        </div>
        {kind === 'setup' && <CareSetup journey={journey} act={act} busy={busy} inCall={inCall}
          done={() => goTo('Care journey')} caretaker={() => open('caretaker')} reset={() => open('reset')}/>}
        {kind === 'caretaker' && <CaretakerForm journey={journey} act={act} busy={busy}
          onSaved={() => goTo('Caretaker')}/>}
        {kind === 'emergency' && journey.caretaker?.emergency && <>
          <p>Send an urgent check-in request to {journey.caretaker.name}’s demo inbox? This simulation does not contact anyone outside Saathi or call emergency services.</p>
          <div className="action-row">
            <button className="outline" disabled={busy} onClick={close}>Cancel</button>
            <button className="primary alert-action" disabled={busy} onClick={async () => {
              if (await act({ action: 'emergency' })) goTo('Caretaker')
            }}><ActionLabel action="emergency"><Siren size={17}/>Send demo alert</ActionLabel></button>
          </div>
        </>}
        {kind === 'prescriptions' && <PrescriptionInbox journey={journey}/>}
        {kind === 'wearable' && <Wearables readings={journey.readings} busy={busy}
          onSync={async reading => Boolean(await act({ action: 'sync', reading }))}
          onDisconnect={async () => Boolean(await act({ action: 'disconnect' }))}/>}
        {kind === 'about' && <>
          <p>Try Saathi with the sample patient or create fictional profiles in Care setup. All roles share this browser.</p>
          <ol>
            <li>Answer the Hindi call. Follow the English captions or record a fictional message if local transcription is enabled.</li>
            <li>If the usual doctor is away, decide whether to share the report, records and latest readings with Dr. Sen.</li>
            <li>Open Clinician view to review the handoff, send a demo prescription or reply.</li>
            <li>Return to the care journey to see the prescription and hear the callback after a reply.</li>
          </ol>
          <p>Calls, prescriptions and caretaker alerts are simulated. Use fictional data only.</p>
          <button className="primary" onClick={close}>Got it</button>
        </>}
        {kind === 'reset' && <>
          <p>This clears the call, activity log and scheduled check-in. Profiles, readings, prescriptions and caretaker messages stay saved. To start fresh, use Restore sample data in Care setup.</p>
          <div className="action-row">
            <button className="outline" disabled={busy} onClick={close}>Cancel</button>
            <button className="primary" disabled={busy} onClick={() => act({ action: 'reset' })}><ActionLabel action="reset">Reset demo</ActionLabel></button>
          </div>
        </>}
        {kind === 'scenario' && <>
          <p>Saathi contacts {journey.doctor.name} first. Choose what happens when {journey.patient.name} calls.</p>
          {[false, true].map(option => (
            <button className="option" key={String(option)} aria-pressed={available === option}
              onClick={() => { setAvailable(option); close() }}>
              <span>
                <strong>Doctor {option ? 'available' : 'away'}</strong>
                {option ? 'The usual doctor can reply directly.' : 'The patient decides whether to involve Dr. Sen.'}
              </span>
              {available === option && <Check size={20}/>}
            </button>
          ))}
        </>}
        {error && <div className="error" role="alert">{error}</div>}
      </div>
    </dialog>
  )
}

function Log({ journey, back }: { journey: Journey, back: () => void }) {
  return (
    <div className="log">
      <div className="between log-head">
        <h1>Activity log</h1>
        <button className="link" onClick={back}><ArrowLeft size={17}/> Care journey</button>
      </div>
      <div className="layout">
        <section className="panel events">
          <h2><ClipboardClock size={21}/> Journey events</h2>
          {!journey.events.length && <p>Answer the call to begin the log.</p>}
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
            <p>Local handoff prepared in <strong>{journey.handoffMs} ms</strong>. Each step runs on the server with fictional data.</p>
            {journey.trace.map(step => (
              <div key={step.name} className="between">
                <span><Check size={16}/> {step.name}</span>
                <small>{step.durationMs < 1 ? '<1' : Math.round(step.durationMs)} ms</small>
              </div>
            ))}
            <p>These steps organize the patient’s report and records. The clinician decides how to respond.</p>
          </> : <p>{journey.consent === 'declined'
            ? 'Sharing declined. No handoff has run and the covering specialist cannot access the records.'
            : 'The local workflow runs once a clinician has permission to review the patient’s records.'}</p>}
        </section>
      </div>
    </div>
  )
}

function App() {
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
    if (kind === 'prescriptions') setSeenPrescription(latestPrescription?.id)
    setModal(kind)
  }

  const toJourney = () => navigate('Care journey')
  return <PendingAction.Provider value={changedScreen ? null : currentAction}>
    <header className="site-header">
      <div className="wrap">
        <button className="brand" onClick={toJourney} aria-label="Saathi home">
          <img src="/saathi.svg" alt="" />Saathi
        </button>
        <nav aria-label="Main navigation">
          {screens.map(({ name, icon: Icon }) => (
            <button key={name} onClick={() => { if (screen !== name) navigate(name) }}
              aria-current={screen === name ? 'page' : undefined}>
              <Icon size={18}/>{name}
              {name === 'Caretaker' && journey?.notifications.some(n => !n.read) && <span className="notify" title="Unread updates"/>}
              {name === 'Clinician view' && journey?.stage === 'review' && <span className="notify"/>}
            </button>
          ))}
        </nav>
        <div className="utilities">
          <button className="icon" title="How it works" aria-label="How it works" disabled={!journey || busy} onClick={() => open('about')}>
            <CircleHelp size={21}/>
          </button>
          <button className="outline reset setup-trigger" disabled={!journey || busy} onClick={() => open('setup')}>
            <UserRoundPlus size={17}/>Care setup
          </button>
          <button className="icon reset-trigger" title="Reset demo" aria-label="Reset demo" disabled={!journey || busy} onClick={() => open('reset')}>
            <RotateCcw size={19}/>
          </button>
        </div>
      </div>
    </header>
    <main className="wrap">
      {backgroundAction && screen !== 'Care journey' && <div className="background-progress">
        <ActionProgress pending={backgroundAction}/>
      </div>}
      {error && !modal && <div className="error" role="alert">{error}
        <button className="link" onClick={() => window.location.reload()}>Reload</button>
      </div>}
      {!journey && !error && <div className="opening">
        <Progress label="Opening your care journey…" hints={['Loading your latest check-in…']}/>
      </div>}
      {journey && screen === 'Care journey' && <>
        <div className="between page-head">
          <div className="title-row">
            <h1>{journey.stage === 'complete' ? 'Follow-up scheduled' : journey.stage === 'replied' ? 'Doctor’s response' : 'Morning check-in'}</h1>
            <span className="demo"><span/>Simulation</span>
          </div>
          <div className="action-row shortcuts">
            {journey.caretaker?.emergency && <button className="link danger" disabled={busy} onClick={() => open('emergency')}>
              <Siren size={17}/>Alert caretaker</button>}
            <button className="link" disabled={busy} onClick={() => open('prescriptions')}><FileText size={17}/>Prescriptions
              {journey.prescriptions.length > 0 && <span className="rx-count">{journey.prescriptions.length}</span>}
            </button>
            {journey.stage === 'ready' && !inCall ?
              <button className="outline scenario" disabled={busy} onClick={() => open('scenario')}>
                <SlidersHorizontal size={16}/><span>Scenario</span> Doctor {available ? 'available' : 'away'} <ChevronDown size={16}/>
              </button> :
              <button className="link" onClick={() => navigate('Activity log')}><ListChecks size={18}/>View log</button>}
          </div>
        </div>
        {latestPrescription && latestPrescription.journeyId === journey.id && latestPrescription.id !== seenPrescription &&
          <div className="rx-delivered" role="status">
            <FileText size={21}/>
            <div><strong>Prescription received</strong><span>From {latestPrescription.doctor}</span></div>
            <button className="link" aria-label="Prescription received · View inbox" disabled={busy} onClick={() => open('prescriptions')}>View inbox</button>
          </div>}
        <div className="layout">
          <div className="column">
            {/* A newly mounted player must start from the stage returned by the pending write. */}
            {backgroundAction ? <section className="panel pending-call">
              <h2>{journey.patient.name}</h2>
              <ActionProgress pending={backgroundAction}/>
            </section> : <Call key={journey.id + refreshKey} journey={journey} busy={busy} act={act} speech={speech}
              available={available} toClinician={() => navigate('Clinician view')} onActive={setInCall}
              pausedByDialog={!!modal} showLog={() => navigate('Activity log')}/>}
            <Activity journey={journey} busy={busy} connect={() => open('wearable')}/>
          </div>
          <aside className="column">
            <Timeline journey={journey} inCall={inCall} />
            <CareTeam journey={journey} busy={busy} manage={() => open('caretaker')} available={journey.stage === 'ready' ? available : journey.doctorAvailable} />
          </aside>
        </div>
      </>}
      {journey && screen === 'Clinician view' && <Clinician journey={journey} busy={busy} onJourney={toJourney}
        onPrescribe={async prescription => Boolean(await act({ action: 'prescribe', prescription }))}
        onReply={async reply => { await act({ action: 'reply', reply }) }}/>}
      {journey && screen === 'Caretaker' && <CaretakerInbox journey={journey} busy={busy} act={act}
        manage={() => open('caretaker')} back={toJourney}/>}
      {journey && screen === 'Activity log' && <Log journey={journey} back={toJourney} />}
      {journey && <DemoNote/>}
    </main>
    {modal && journey && <Modal key={modal} kind={modal} close={() => { setModal(undefined); setError('') }}
      open={open} journey={journey} busy={busy} act={act} inCall={inCall} error={error}
      navigate={navigate} available={available} setAvailable={setAvailable}/>}
  </PendingAction.Provider>
}

createRoot(document.getElementById('root')!).render(<App/>)
