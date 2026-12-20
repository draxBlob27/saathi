import { useEffect, useId, useRef, useState } from 'react'
import { ArrowRight, AudioLines, Check, Languages, Mic, Pause, Phone, PhoneIncoming, Play, RotateCcw, SkipForward, Volume2, VolumeX } from 'lucide-react'
import type { Action, Journey } from './api'
import lines from '../voice/lines.json'
import genericLines from '../voice/generic.json'
import VoiceInput from './VoiceInput'
import { ActionLabel, PendingStatus, Progress } from './Progress'
import { useText } from './language'
import './conversation.css'

type Clip = keyof typeof lines
type Playback = 'paused' | 'loading' | 'playing' | 'error'
const alternatives: Partial<Record<Clip, { speaker: string, hindi: string, english: string }>> = genericLines
const english: Record<Clip, string> = {
  intro: 'Hello Savita ji, this is Saathi. How are you feeling today?',
  report: 'It was very foggy yesterday. Today it was hard even to get out of bed. My knees have hurt more for three days. Could you tell my doctor?',
  caretakerConsent: 'When the doctor replies, may I send your caretaker a summary of the advice and any prescription right away?',
  consent: 'Dr. Meera Rao is away. May I share your message, treatment history and past prescriptions with Dr. Arjun Sen? This includes your latest wearable readings if available.',
  grant: 'Yes, you can tell Dr. Sen.',
  decline: 'No, I’ll wait for Dr. Rao.',
  waiting: 'Of course. I haven’t shared anything with anyone else. I’ll call you as soon as Dr. Rao responds.',
  shared: 'Dr. Sen has received your message. I’ll call as soon as he replies.',
  primary: 'Dr. Rao has received your message. I’ll call as soon as she replies.',
  visit: 'Savita ji, your doctor has replied. Please come to the clinic today and bring your prescriptions.',
  phone: 'Savita ji, your doctor has replied. Please call the clinic today to speak with the doctor.',
  prescription: 'Your new prescription is ready. Open Prescriptions in the app to view it.',
  followup: 'I’ll call you again tomorrow at 5 PM.',
}

interface CallProps {
  journey: Journey
  available: boolean
  busy: boolean
  speech: boolean
  restricted: boolean
  bedrockAvailable: boolean
  greeting?: string
  pausedByDialog?: boolean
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

// A decorative sound pattern for the seek control. The fill tracks media time.
const wave = Array.from({ length: 84 }, (_, i) => {
  const size = 1 + Math.abs(Math.sin(i * 0.23) * (9 + 6 * Math.sin(i * 1.9)))
  return `M${2 + i * 5} ${18 - size}v${size * 2}`
}).join('')

function clock(seconds: number) {
  return `0:${String(Math.floor(seconds)).padStart(2, '0')}`
}

function SeekBar({ elapsed, duration, onSeek, disabled }: {
  elapsed: number, duration: number, onSeek: (seconds: number) => void, disabled: boolean
}) {
  const t = useText()
  const fill = useId()
  const percent = duration ? elapsed / duration * 100 : 0
  return <>
    <div className="line-track">
      <svg viewBox="0 0 420 36" preserveAspectRatio="none" aria-hidden="true">
        <linearGradient id={fill}>
          <stop offset={percent + '%'} stopColor="var(--teal)"/>
          <stop offset={percent + '%'} stopColor="#abc7bd"/>
        </linearGradient>
        <path d={wave} stroke={`url(#${fill})`} strokeWidth="3" strokeLinecap="round"/>
      </svg>
      <input type="range" min={0} max={duration} step={0.1} value={elapsed}
        aria-label={t('Seek within line', 'वाक्य में आगे या पीछे जाएँ')}
        aria-valuetext={t(`${clock(elapsed)} of ${clock(duration)}`, `कुल ${clock(duration)} में से ${clock(elapsed)}`)}
        disabled={disabled || !duration} onChange={event => onSeek(event.target.valueAsNumber)}/>
    </div>
    <span className="line-time" aria-hidden="true">
      <b>{clock(elapsed)}</b> / {duration ? clock(duration) : '–:––'}
    </span>
  </>
}

export function Call({ restricted, bedrockAvailable, journey, available, busy, act, toClinician, onActive, showLog, speech, greeting, pausedByDialog }: CallProps) {
  const t = useText()
  const [clip, setClip] = useState<Clip | null>(() => lastLine(journey))
  const [playback, setPlayback] = useState<Playback>('paused')
  const [elapsed, setElapsed] = useState(0)
  const [duration, setDuration] = useState(0)
  const playing = playback === 'playing' || playback === 'loading'
  const [bedrock, setBedrock] = useState(false)
  const [muted, setMuted] = useState(false)
  const [recordingMode, setRecordingMode] = useState(false)
  const [promptPending, setPromptPending] = useState(false)
  const [pendingReport, setPendingReport] = useState<{ transcript?: string, name: string, relationship: string }>()
  const askingCaretaker = clip === 'caretakerConsent'
  const sameCaretaker = !!journey.caretaker && journey.caretaker.name === pendingReport?.name
    && journey.caretaker.relationship === pendingReport.relationship
  const audio = useRef<HTMLAudioElement>(null)
  const captionOnly = useRef(false)
  const { stage, reply, patient, doctor } = journey
  const useGeneric = !patient.demo || !doctor.demo
  const names = patient.name.trim().split(/\s+/)
  const firstName = names[0]
  const initials = (names.length > 1 ? [firstName, names[names.length - 1]] : names)
    .map(part => Array.from(part)[0]).join('').toUpperCase()
  const doctorName = doctor.demo ? t('Dr. Rao', 'डॉ. राव') : doctor.name
  const disclosureId = useId()
  const callback = stage === 'replied'
  const finished = stage === 'complete'
  const hasNewPrescription = journey.prescriptions.some(item => item.journeyId === journey.id)

  useEffect(() => {
    const player = audio.current!
    return () => { player.pause() }
  }, [])

  useEffect(() => {
    // Leave playback paused after the dialog closes so the listener can resume.
    if (pausedByDialog) audio.current?.pause()
  }, [pausedByDialog, clip])

  function audioFailed() {
    setPlayback('error')
    setPromptPending(false)
  }

  useEffect(() => {
    if (playback !== 'loading') return
    const timer = window.setTimeout(() => {
      audio.current?.pause()
      audioFailed()
    }, 15000)
    return () => window.clearTimeout(timer)
  }, [playback, clip])

  function dialogue(key: Clip) {
    const alternate = useGeneric ? alternatives[key] : undefined
    const line = alternate ?? lines[key]
    return {
      key,
      src: `/audio/${key}${alternate ? 'Generic' : ''}.mp3`,
      speaker: line.speaker === 'Saathi' ? t('Saathi', 'साथी') : firstName,
      hindi: line.hindi,
      english: alternate?.english ?? english[key],
    }
  }

  function play(next: Clip) {
    const player = audio.current!
    setClip(next)
    if (next === 'consent' || next === 'caretakerConsent') setPromptPending(true)
    const { src } = dialogue(next)
    if (player.getAttribute('src') !== src || playback === 'error') {
      setElapsed(0)
      setDuration(0)
      player.src = src
    }
    if (pausedByDialog) return
    setPlayback('loading')
    player.play().catch(error => {
      if (error.name !== 'AbortError' && player.getAttribute('src') === src) audioFailed()
    })
  }

  function reviewReport(transcript?: string) {
    if (!journey.caretaker) return sendReport(transcript)
    const { name, relationship } = journey.caretaker
    setPendingReport({ transcript, name, relationship })
    setRecordingMode(false)
    play('caretakerConsent')
  }

  async function sendReport(transcript?: string, shareWithCaretaker = false) {
    if (shareWithCaretaker && (!sameCaretaker || !askingCaretaker || promptPending)) return
    audio.current?.pause()
    const result = await act({
      action: 'report', doctorAvailable: available, transcript,
      ...(shareWithCaretaker && { shareWithCaretaker: true }), ...(bedrock && { bedrock: true }),
    })
    if (result && audio.current) {
      onActive(false)
      setPendingReport(undefined)
      setRecordingMode(false)
      play(result.stage === 'consent' ? 'consent' : 'primary')
    }
  }

  async function advance(skipped = false) {
    if (busy || pausedByDialog || !clip) return
    const player = audio.current!
    if (callback && (skipped || player.muted)) captionOnly.current = true
    player.pause()
    if (skipped) player.currentTime = 0
    setPlayback('paused')
    if (clip === 'intro') play('report')
    if (clip === 'report') await reviewReport()
    if (clip === 'consent' || askingCaretaker) setPromptPending(false)
    if (clip === 'grant') play('shared')
    if (clip === 'decline') play('waiting')
    if (clip === 'visit' || clip === 'phone') play(hasNewPrescription ? 'prescription' : 'followup')
    if (clip === 'prescription') play('followup')
    if (clip === 'followup' && callback) await act({ action: 'finish', captionOnly: captionOnly.current })
  }

  async function decide(action: 'grant' | 'decline' | 'return') {
    audio.current!.pause()
    const result = await act({ action })
    if (result && audio.current) play(action === 'return' ? 'primary' : action)
  }

  const soundLabel = muted ? t('Unmute call', 'कॉल की आवाज़ खोलें') : t('Mute call', 'कॉल की आवाज़ बंद करें')
  const playLabel = playing ? t('Pause', 'रोकें') : t('Play line', 'वाक्य सुनें')
  const skipLabel = t('Skip line', 'आगे बढ़ें')
  const sound = (
    <button className="sound" aria-label={soundLabel} title={soundLabel}
      onClick={() => {
        if (callback && playing) captionOnly.current = true
        setMuted(!muted)
      }}>{muted ? <VolumeX size={20}/> : <Volume2 size={20}/>}</button>
  )
  const followUpDate = journey.followUpAt && new Date(journey.followUpAt).toLocaleDateString(t('en-IN', 'hi-IN'),
    { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })
  const nextAvailable = (stage === 'ready' && !askingCaretaker) || clip === 'grant' || clip === 'decline' || callback || promptPending
  const line = clip && dialogue(clip)
  return (
    <section className="call" id="patient-call" tabIndex={-1} aria-label={t('Hindi call', 'हिंदी कॉल')}>
      <audio ref={audio} onEnded={() => advance()} muted={muted}
        onDurationChange={({currentTarget: player}) => setDuration(Number.isFinite(player.duration) ? player.duration : 0)}
        onTimeUpdate={event => setElapsed(event.currentTarget.currentTime)}
        onWaiting={event => { if (!event.currentTarget.paused) setPlayback('loading') }}
        onStalled={({currentTarget: player}) => {
          if (!player.paused && player.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) setPlayback('loading')
        }}
        onError={audioFailed}
        onPlaying={() => setPlayback('playing')}
        onPause={event => {
          if (event.currentTarget.paused) setPlayback(state => state === 'error' ? state : 'paused')
        }}/>
      {!line ? (
        <div className={patient.demo ? 'hero' : 'hero custom-patient'}>
          <div className="hero-body">
            <span className="incoming"><span />{callback ? t('Callback ready', 'वापस कॉल कर सकते हैं') : t('Incoming call', 'कॉल आ रही है')}</span>
            {greeting && !callback && <p className="hello-line">{greeting}</p>}
            <h2>{patient.name}</h2>
            <p className="identity">{patient.age} {t(patient.age === 1 ? 'year' : 'years', 'वर्ष')} <b>·</b> {patient.city} <b>·</b> <Languages size={17} /> {t('Hindi', 'हिंदी')}</p>
            <div className="hero-actions">
              <button className="primary answer" onClick={() => {
                onActive(!callback)
                play(reply ?? 'intro')
              }}>
                <Phone size={20} fill="currentColor"/>{callback ? t(`Call ${firstName} back`, `${firstName} को वापस कॉल करें`) : t('Answer call', 'कॉल उठाएँ')}
              </button>
              {sound}
            </div>
          </div>
        </div>
      ) : (
        <div className="conversation panel">
          <div className="call-header">
            <div className="caller">
              {patient.demo ? <img src="/savita.webp" alt="" /> : <span className="initials" aria-hidden="true">{initials}</span>}
              <div><h2>{patient.name}</h2><p><PhoneIncoming size={14}/> {callback || finished ? t('Hindi callback', 'हिंदी में जवाबी कॉल') : t('Hindi call', 'हिंदी में कॉल')}</p></div>
            </div>
            {!recordingMode && sound}
          </div>
          {recordingMode ? (
            <VoiceInput journeyId={journey.id} patientName={firstName} doctorName={doctorName} busy={busy} onSubmit={reviewReport}
              pausedByDialog={pausedByDialog}
              onFallback={() => { setRecordingMode(false); play('report') }}/>
          ) : <>
            <div className="line-player">
              <button className="play-line" disabled={busy} aria-label={playLabel} title={playLabel}
                onClick={() => playing ? audio.current!.pause() : play(line.key)}>
                {playing ? <Pause size={19} fill="currentColor"/> : <Play size={19} fill="currentColor"/>}
              </button>
              <SeekBar elapsed={elapsed} duration={duration} disabled={busy || playback === 'error'}
                onSeek={time => {
                  const player = audio.current!
                  if (callback && time > player.currentTime) captionOnly.current = true
                  player.currentTime = time
                  setElapsed(time)
                }}/>
              {nextAvailable &&
                <button className="skip-line" aria-label={skipLabel} title={skipLabel} disabled={busy}
                  onClick={() => advance(true)}><SkipForward size={18}/><span>{skipLabel}</span></button>}
            </div>
            {playback === 'loading' && !busy && <Progress label={t('Preparing audio…', 'आवाज़ तैयार हो रही है…')}
              hints={[t('You can read the captions while the audio loads.', 'तब तक आप बातचीत पढ़ सकते हैं।')]}/>}
            {playback === 'error' && <p className="audio-error" role="alert">{t('Audio unavailable. Press play to retry or follow the captions.', 'आवाज़ उपलब्ध नहीं है। फिर से सुनने के लिए प्ले दबाएँ या बातचीत पढ़ें।')}</p>}
            <div className="caption" aria-live="polite" aria-atomic="true">
              <div className="speaker"><AudioLines size={18} aria-hidden="true"/>{line.speaker}</div>
              <p lang="hi" id={clip === 'consent' || askingCaretaker ? disclosureId + '-hi' : undefined}>{line.hindi}</p>
              <p lang="en" id={clip === 'consent' || askingCaretaker ? disclosureId : undefined}>{line.english}</p>
            </div>
          </>}
          <PendingStatus actions={['report', 'finish']}/>
          {askingCaretaker && pendingReport && stage === 'ready' && (
            <div className="decision">
              <p>{!sameCaretaker
                ? t('Your caretaker changed. Continue without sharing this summary.', 'देखभालकर्ता बदल गया है। यह सारांश साझा किए बिना आगे बढ़ें।')
                : restricted
                ? t('This consultation only. All caretaker accounts on your care team can read this summary in Saathi.',
                    'सिर्फ़ इस बार। आपकी टीम के सभी देखभालकर्ता अपने साथी खाते में यह सारांश पढ़ सकेंगे।')
                : t(`This consultation only · ${pendingReport.name}’s Saathi inbox. Daily reports and urgent alerts won’t change.`,
                    `सिर्फ़ इस बार · ${pendingReport.name} के साथी इनबॉक्स में। दैनिक रिपोर्ट और ज़रूरी अलर्ट पहले जैसे रहेंगे।`)}</p>
              <div className="action-row">
                {sameCaretaker && <button className="primary" disabled={busy || promptPending}
                  aria-describedby={t(disclosureId, disclosureId + '-hi')} onClick={() => sendReport(pendingReport.transcript, true)}>
                  <Check size={17}/> {t('Yes, share this summary', 'हाँ, यह सारांश भेजें')}
                </button>}
                <button className="outline" disabled={busy || promptPending} onClick={() => sendReport(pendingReport.transcript)}>
                  {t('Don’t share', 'साझा न करें')}
                </button>
              </div>
            </div>
          )}
          {speech && stage === 'ready' && !recordingMode && !askingCaretaker && (
            <button className="link record-own" disabled={busy} onClick={() => {
              audio.current?.pause()
              setPlayback('paused')
              setRecordingMode(true)
            }}><Mic size={16}/>{t('Record my own Hindi message', 'अपना संदेश हिंदी में रिकॉर्ड करें')}</button>
          )}
          {stage === 'consent' && (
            <div className="decision">
              <p>{promptPending
                ? t('Listen to the question or skip to choose a response.', 'जवाब चुनने के लिए सवाल सुनें या आगे बढ़ें।')
                : t(`Who should review ${firstName}’s message?`, `${firstName} का संदेश कौन देखे?`)}</p>
              <div className="action-row">
                <button disabled={busy || promptPending} className="primary" onClick={() => decide('grant')}
                  aria-describedby={t(disclosureId, disclosureId + '-hi')}><ActionLabel action="grant"><Check size={17}/> {t('Share with Dr. Sen', 'डॉ. सेन से साझा करें')}</ActionLabel></button>
                <button disabled={busy || promptPending} className="outline" onClick={() => decide('decline')}>
                  <ActionLabel action="decline">{t(`Wait for ${doctorName}`, `${doctorName} का इंतज़ार करें`)}</ActionLabel>
                </button>
              </div>
            </div>
          )}
          {stage === 'review' && (
            <div className="action-row">
              {!restricted && <button disabled={busy} className="primary" onClick={toClinician}>{t('Open clinician view', 'डॉक्टर का पेज खोलें')} <ArrowRight size={18}/></button>}
              <button className="link" onClick={showLog}>{t('View handoff log', 'संदेश भेजने का विवरण देखें')}</button>
            </div>
          )}
          {stage === 'waiting' && (
            <div className="decision">
              <p>{t('Request open · Dr. Sen has no access', 'अनुरोध खुला है · डॉ. सेन जानकारी नहीं देख सकते')}</p>
              <button disabled={busy} className="outline" onClick={() => decide('return')}>
                <ActionLabel action="return">{t(`${doctorName} returns`, `${doctorName} की वापसी`)} <ArrowRight size={17}/></ActionLabel>
              </button>
            </div>
          )}
          {finished && journey.followUpAt && reply && (
            <div className="confirmation">
              <div><Check size={17}/> {t(`Check-in scheduled for ${followUpDate}, 5 PM IST`,
                `अगली कॉल ${followUpDate} को शाम 5 बजे (भारतीय समय) तय हुई है`)}</div>
              <p>{t(dialogue(reply).english.split('replied. ')[1], dialogue(reply).hindi)}</p>
              <button className="link" onClick={() => play(reply)}><RotateCcw size={15}/> {t('Replay callback', 'जवाबी कॉल फिर सुनें')}</button>
            </div>
          )}
          {stage === 'ready' && !recordingMode && clip === 'report' && !playing && !busy &&
            <button className="link" onClick={() => advance(true)}>{t('Continue', 'आगे बढ़ें')} <ArrowRight size={16}/></button>}
        </div>
      )}
      {stage === 'ready' && bedrockAvailable && <label className="cloud-draft">
        <input type="checkbox" checked={bedrock} disabled={busy} onChange={event => setBedrock(event.target.checked)}/>
        <span>{t('Use Amazon Bedrock for this call', 'इस कॉल के लिए Amazon Bedrock इस्तेमाल करें')}
          <small>{t('Once a doctor is authorized, send the Hindi transcript to AWS for a draft English summary and translation. Only use fictional details. Leave off for local processing.',
            'डॉक्टर को अनुमति मिलने पर अंग्रेज़ी सारांश और अनुवाद के लिए हिंदी संदेश AWS को भेजें। सिर्फ़ काल्पनिक जानकारी दें। इसे बंद रखने पर संदेश यहीं तैयार होगा।')}</small>
        </span>
      </label>}
    </section>
  )
}
