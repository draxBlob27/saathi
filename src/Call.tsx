import { useEffect, useRef, useState } from 'react'
import { ArrowRight, Check, Languages, Mic, Pause, Phone, PhoneIncoming, Play, RotateCcw, SkipForward, Volume2, VolumeX } from 'lucide-react'
import type { Action, Journey } from './api'
import lines from '../voice/lines.json'
import VoiceInput from './VoiceInput'

type Clip = keyof typeof lines
const english: Record<Clip, string> = {
  intro: 'Hello Savita ji, this is Saathi. How are you feeling today?',
  report: 'It was very foggy yesterday. Today it was hard even to get out of bed. My knees have hurt more for three days. Could you tell my doctor?',
  consent: 'Dr. Meera Rao is away. May I share your message, treatment history and past prescriptions with Dr. Arjun Sen?',
  grant: 'Yes, you can tell Dr. Sen.',
  decline: 'No, I’ll wait for Dr. Rao.',
  waiting: 'Of course. I haven’t shared anything with anyone else. I’ll call you as soon as Dr. Rao responds.',
  shared: 'Dr. Sen has received your message. I’ll call as soon as he replies.',
  primary: 'Dr. Rao has received your message. I’ll call as soon as she replies.',
  visit: 'Savita ji, your doctor has replied. Please come to the clinic today and bring your prescriptions.',
  phone: 'Savita ji, your doctor has replied. Please call the clinic today to speak with the doctor.',
  followup: 'I’ll call you again tomorrow at 5 PM.',
}

interface CallProps {
  journey: Journey
  available: boolean
  busy: boolean
  speech: boolean
  act: (action: Action) => Promise<Journey | undefined>
  toClinician: () => void
  onActive: (active: boolean) => void
  showLog: () => void
}

function lastLine(journey: Journey): Clip | null {
  switch (journey.stage) {
    case 'consent': return 'consent'
    case 'waiting': return 'waiting'
    case 'review': return journey.recipient === 'covering' ? 'shared' : 'primary'
    case 'complete': return 'followup'
    default: return null
  }
}

export function Call({ journey, available, busy, act, toClinician, onActive, showLog, speech }: CallProps) {
  const [clip, setClip] = useState<Clip | null>(() => lastLine(journey))
  const [playing, setPlaying] = useState(false)
  const [playbackError, setPlaybackError] = useState(false)
  const [muted, setMuted] = useState(false)
  const [recordingMode, setRecordingMode] = useState(false)
  const [promptPending, setPromptPending] = useState(false)
  const audio = useRef<HTMLAudioElement>(null)
  const captionOnly = useRef(false)
  const { stage, reply } = journey
  const callback = stage === 'replied'
  const finished = stage === 'complete'

  useEffect(() => {
    const player = audio.current!
    return () => { player.pause() }
  }, [])

  function play(next: Clip) {
    const player = audio.current!
    setClip(next)
    if (next === 'consent') setPromptPending(true)
    setPlaybackError(false)
    if (player.getAttribute('src') !== '/audio/' + next + '.mp3') {
      player.src = '/audio/' + next + '.mp3'
    }
    player.play().catch(error => {
      if (error.name !== 'AbortError') {
        setPlaybackError(true)
        setPromptPending(false)
      }
    })
  }

  async function sendReport(transcript?: string) {
    const result = await act({ action: 'report', doctorAvailable: available, transcript })
    if (result && audio.current) {
      onActive(false)
      setRecordingMode(false)
      play(result.stage === 'consent' ? 'consent' : 'primary')
    }
  }

  async function advance(skipped = false) {
    if (busy || !clip) return
    const player = audio.current!
    if (callback && (skipped || player.muted)) captionOnly.current = true
    player.pause()
    player.currentTime = 0
    setPlaybackError(false)
    if (clip === 'intro') play('report')
    if (clip === 'report') await sendReport()
    if (clip === 'consent') setPromptPending(false)
    if (clip === 'grant') play('shared')
    if (clip === 'decline') play('waiting')
    if (clip === 'visit' || clip === 'phone') play('followup')
    if (clip === 'followup' && callback) await act({ action: 'finish', captionOnly: captionOnly.current })
  }

  async function decide(action: 'grant' | 'decline' | 'return') {
    audio.current!.pause()
    const result = await act({ action })
    if (result && audio.current) play(action === 'return' ? 'primary' : action)
  }

  const sound = (
    <button className="sound" aria-label={muted ? 'Unmute call' : 'Mute call'} title={muted ? 'Unmute call' : 'Mute call'}
      onClick={() => {
        if (callback && playing) captionOnly.current = true
        setMuted(!muted)
      }}>{muted ? <VolumeX size={20}/> : <Volume2 size={20}/>}</button>
  )
  const nextAvailable = stage === 'ready' || clip === 'grant' || clip === 'decline' || callback || promptPending
  return (
    <section className="call" aria-label="Simulated Hindi call">
      <audio ref={audio} onEnded={() => advance()} muted={muted}
        onPlaying={() => setPlaying(true)} onPause={() => setPlaying(false)}/>
      {!clip ? (
        <div className="hero">
          <div className="hero-body">
            <span className="incoming"><span />{callback ? 'Callback ready' : 'Incoming call'}</span>
            <h2>Savita Sharma</h2>
            <p className="identity">62 years <b>·</b> Dehradun <b>·</b> <Languages size={17} /> Hindi</p>
            <div className="hero-actions">
              <button className="primary answer" onClick={() => {
                onActive(!callback)
                play(reply ?? 'intro')
              }}>
                <Phone size={20} fill="currentColor"/>{callback ? 'Call Savita back' : 'Answer call'}
              </button>
              {sound}
            </div>
          </div>
        </div>
      ) : (
        <div className="conversation panel">
          <div className="between">
            <div className="caller">
              <img src="/savita.webp" alt="" />
              <div><h2>Savita Sharma</h2><p><PhoneIncoming size={14}/> {callback || finished ? 'Hindi callback' : 'Hindi call'}</p></div>
            </div>
            {!recordingMode && <div className="controls">
              <button className="sound" aria-label={playing ? 'Pause' : 'Play line'}
                onClick={() => playing ? audio.current!.pause() : play(clip)}>
                {playing ? <Pause size={17}/> : <Play size={17}/>}
              </button>
              {sound}
              {nextAvailable &&
                <button className="sound" aria-label="Skip line" title="Skip line" disabled={busy} onClick={() => advance(true)}><SkipForward size={17}/></button>}
            </div>}
          </div>
          {recordingMode ? (
            <VoiceInput journey={journey} busy={busy} onSubmit={sendReport}
              onFallback={() => { setRecordingMode(false); play('report') }}/>
          ) : <div className="caption" aria-live="polite">
            <div className="speaker">
              {lines[clip].speaker}
              <span aria-hidden="true" className={playing ? 'bars playing' : 'bars'}>
                {Array.from({ length: 13 }, (_, i) => <i key={i} style={{ animationDelay: -i * .17 + 's' }}/>)}
              </span>
            </div>
            <p lang="hi">{lines[clip].hindi}</p>
            <p>{english[clip]}</p>
          </div>}
          {speech && stage === 'ready' && !recordingMode && (
            <button className="link record-own" disabled={busy} onClick={() => {
              audio.current?.pause()
              setPlaybackError(false)
              setRecordingMode(true)
            }}><Mic size={16}/>Record my own Hindi message</button>
          )}
          {playbackError && <p role="alert">Audio paused. Press play to retry or follow the captions.</p>}
          {stage === 'consent' && (
            <div className="decision">
              <p>{promptPending ? 'Listen to the question or skip to choose a response.' : 'Choose Savita’s response'}</p>
              <div className="action-row">
                <button disabled={busy || promptPending} className="primary" onClick={() => decide('grant')}><Check size={17}/> Share with Dr. Sen</button>
                <button disabled={busy || promptPending} className="outline" onClick={() => decide('decline')}>Wait for Dr. Rao</button>
              </div>
            </div>
          )}
          {stage === 'review' && (
            <div className="action-row">
              <button disabled={busy} className="primary" onClick={toClinician}>Open clinician view <ArrowRight size={18}/></button>
              <button className="link" onClick={showLog}>View handoff log</button>
            </div>
          )}
          {stage === 'waiting' && (
            <div className="decision">
              <p>Request open · Dr. Sen has no access</p>
              <button disabled={busy} className="outline" onClick={() => decide('return')}>Simulate Dr. Rao’s return <ArrowRight size={17}/></button>
            </div>
          )}
          {finished && journey.followUpAt && (
            <div className="confirmation">
              <div><Check size={17}/> Check-in scheduled for {new Date(journey.followUpAt).toLocaleDateString('en-IN',
                { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })}, 5 PM IST</div>
              <p>{english[reply!].split('replied. ')[1]}</p>
              <button className="link" onClick={() => play(reply!)}><RotateCcw size={15}/> Replay callback</button>
            </div>
          )}
          {stage === 'ready' && !recordingMode && clip === 'report' && !playing && !busy &&
            <button className="link" onClick={() => advance(true)}>Continue <ArrowRight size={16}/></button>}
        </div>
      )}
    </section>
  )
}
