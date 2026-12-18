import { createRoot } from 'react-dom/client'
import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft, Check, ChevronDown, CircleHelp, ClipboardClock, History,
  ListChecks, RotateCcw, Route, SlidersHorizontal, Stethoscope, Workflow, X,
} from 'lucide-react'
import '@fontsource-variable/dm-sans'
import '@fontsource-variable/noto-sans-devanagari'
import './style.css'
import { getFeatures, getJourney, submit } from './api'
import type { Action, Journey } from './api'
import { Call } from './Call'
import Clinician from './Clinician'
import { Activity, CareTeam, DemoNote, Timeline } from './JourneyPanels'

const screens = [
  { name: 'Care journey', icon: Route },
  { name: 'Clinician view', icon: Stethoscope },
  { name: 'Activity log', icon: History },
] as const
type Screen = typeof screens[number]['name']
type DialogType = 'reset' | 'about' | 'scenario'

function Modal({ kind, close, reset, busy, available, setAvailable }: {
  kind: DialogType
  close: () => void
  reset: () => void
  busy: boolean
  available: boolean
  setAvailable: (value: boolean) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => { el.close() }
  }, [])

  return (
    <dialog ref={dialog} className="modal" onCancel={close} aria-labelledby="dialog-title"
      onClick={e => { if (e.target === dialog.current) close() }}>
      <div>
        <div className="between">
          <h2 id="dialog-title">{{ about: 'How it works', reset: 'Reset demo?', scenario: 'Choose a scenario' }[kind]}</h2>
          <button className="icon" aria-label="Close" onClick={close}><X size={20}/></button>
        </div>
        {kind === 'about' && <>
          <p>Follow Savita’s call to her doctor. The scripted voices are synthesized in Hindi, with English captions. You can also record a fictional Hindi message during the opening dialogue when local speech recognition is enabled.</p>
          <ol>
            <li>Answer the call to hear why Savita missed two walks.</li>
            <li>If her doctor is away, decide whether to share her records with a covering specialist.</li>
            <li>Switch to the clinician view, check the source records and choose a reply.</li>
            <li>Call Savita back and confirm the next check-in.</li>
          </ol>
          <p>All people, calls, records and wearable readings are simulated. The activity log shows how AWS Strands runs locally to prepare the handoff.</p>
          <button className="primary" onClick={close}>Got it</button>
        </>}
        {kind === 'reset' && <>
          <p>This will clear this journey, its activity log and any scheduled check-in. You can then try a different scenario.</p>
          <div className="action-row">
            <button className="outline" onClick={close}>Cancel</button>
            <button className="primary" disabled={busy} onClick={reset}>Reset demo</button>
          </div>
        </>}
        {kind === 'scenario' && <>
          <p>Saathi contacts Dr. Rao first. Choose what happens when Savita calls.</p>
          {[false, true].map(option => (
            <button className="option" key={String(option)} aria-pressed={available === option}
              onClick={() => { setAvailable(option); close() }}>
              <span>
                <strong>Doctor {option ? 'available' : 'away'}</strong>
                {option ? 'Dr. Rao can reply directly.' : 'Savita decides whether to involve Dr. Sen.'}
              </span>
              {available === option && <Check size={20}/>}
            </button>
          ))}
        </>}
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
          {!journey.events.length && <p>Answer Savita’s call to begin the log.</p>}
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
            : 'The local workflow runs once a clinician has permission to review Savita’s records.'}</p>}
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
  const [busy, setBusy] = useState(false)
  const [available, setAvailable] = useState(false)
  const [inCall, setInCall] = useState(false)
  const [revision, setRevision] = useState(0)
  const [speech, setSpeech] = useState(false)
  const pending = useRef(false)

  useEffect(() => {
    getFeatures().then(features => setSpeech(features.speech)).catch(() => setSpeech(false))
  }, [])

  function navigate(next: Screen) {
    setScreen(next)
    if (next !== screen) setInCall(false)
    window.scrollTo(0, 0)
  }

  useEffect(() => {
    let active = true
    const refresh = async () => {
      if (document.hidden || pending.current) return
      try {
        const latest = await getJourney()
        if (!active || pending.current) return
        setSession(previous => {
          const current = previous.journey
          if (current?.id === latest.id && current.version >= latest.version) return previous
          // A change in another tab invalidates the current audio clip and any open records.
          return { journey: latest, refreshKey: previous.refreshKey + 1 }
        })
      } catch {
        setError('Unable to load the journey. Check your connection and try again.')
      }
    }
    refresh()
    document.addEventListener('visibilitychange', refresh)
    return () => {
      active = false
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [revision])

  async function act(action: Action) {
    if (pending.current || !journey) return
    pending.current = true
    setBusy(true)
    setError('')
    try {
      const updated = await submit(journey, action)
      setSession({ journey: updated, refreshKey })
      if (action.action === 'reset') {
        navigate('Care journey')
        setModal(undefined)
        setAvailable(false)
        setInCall(false)
      }
      return updated
    } catch (e) {
      setModal(undefined)
      setError(e instanceof Error ? e.message : 'Something went wrong. Please retry.')
      setRevision(r => r + 1)
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  const toJourney = () => navigate('Care journey')
  return <>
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
              {name === 'Clinician view' && journey?.stage === 'review' && <span className="notify"/>}
            </button>
          ))}
        </nav>
        <div className="utilities">
          <button className="icon" title="How it works" aria-label="How it works" onClick={() => setModal('about')}>
            <CircleHelp size={21}/>
          </button>
          <button className="outline reset" disabled={!journey || busy} onClick={() => setModal('reset')}>
            <RotateCcw size={16}/>Reset demo
          </button>
        </div>
      </div>
    </header>
    <main className="wrap">
      {error && <div className="error" role="alert">{error}
        <button className="link" onClick={() => window.location.reload()}>Reload</button>
      </div>}
      {!journey && !error && <p role="status">Loading journey…</p>}
      {journey && screen === 'Care journey' && <>
        <div className="between page-head">
          <div className="title-row">
            <h1>{journey.stage === 'complete' ? 'Follow-up scheduled' : journey.stage === 'replied' ? 'Doctor’s response' : 'Morning check-in'}</h1>
            <span className="demo"><span/>Simulation</span>
          </div>
          {journey.stage === 'ready' && !inCall ?
            <button className="outline scenario" onClick={() => setModal('scenario')}>
              <SlidersHorizontal size={16}/><span>Scenario</span> Doctor {available ? 'available' : 'away'} <ChevronDown size={16}/>
            </button> :
            <button className="link" onClick={() => navigate('Activity log')}><ListChecks size={18}/>View log</button>}
        </div>
        <div className="layout">
          <div className="column">
            <Call key={journey.id + refreshKey} journey={journey} busy={busy} act={act} speech={speech}
              available={available} toClinician={() => navigate('Clinician view')} onActive={setInCall}
              showLog={() => navigate('Activity log')}/>
            <Activity reported={journey.stage !== 'ready'} custom={journey.customReport}/>
          </div>
          <aside className="column">
            <Timeline journey={journey} inCall={inCall} />
            <CareTeam available={journey.stage === 'ready' ? available : journey.doctorAvailable} />
          </aside>
        </div>
      </>}
      {journey && screen === 'Clinician view' && <Clinician journey={journey} busy={busy} onJourney={toJourney}
        onReply={async reply => { await act({ action: 'reply', reply }) }}/>}
      {journey && screen === 'Activity log' && <Log journey={journey} back={toJourney} />}
      {journey && <DemoNote/>}
    </main>
    {modal && <Modal kind={modal} close={() => setModal(undefined)} busy={busy}
      reset={() => act({ action: 'reset' })} available={available} setAvailable={setAvailable}/>}
  </>
}

createRoot(document.getElementById('root')!).render(<App/>)
