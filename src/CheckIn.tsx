import { useEffect, useId, useRef, useState } from 'react'
import {
  ArrowLeft, ArrowRight, Check, CircleCheck, Footprints, HeartPulse,
  Moon, Pencil, Smile, Square, Utensils, Volume2, VolumeX,
} from 'lucide-react'
import type { CheckInData } from './api'
import type { CareProps } from './CareSetup'
import { istDay, useText } from './language'
import { ActionLabel } from './Progress'
import './check-in.css'

type Text = (en: string, hi: string) => string
type Answers = Omit<CheckInData, 'id' | 'at' | 'day' | 'note'>

function questions(t: Text) {
  return [
    {
      key: 'mood', icon: Smile, label: t('Mood', 'मन'),
      prompt: t('How is your mood today?', 'आज आपका मन कैसा है?'),
      choices: [t('Good', 'अच्छा'), t('Okay', 'ठीक-ठाक'), t('Low', 'उदास')],
    },
    {
      key: 'pain', icon: HeartPulse, label: t('Pain', 'दर्द'),
      prompt: t('How much pain do you feel today?', 'आज आपको कितना दर्द है?'),
      choices: [t('No pain', 'दर्द नहीं है'), t('Some pain', 'थोड़ा दर्द है'), t('A lot of pain', 'बहुत दर्द है')],
    },
    {
      key: 'sleep', icon: Moon, label: t('Sleep', 'नींद'),
      prompt: t('How did you sleep last night?', 'कल रात आपको कैसी नींद आई?'),
      choices: [t('Well', 'अच्छी'), t('Fairly well', 'ठीक-ठाक'), t('Poorly', 'अच्छी नहीं आई')],
    },
    {
      key: 'appetite', icon: Utensils, label: t('Appetite', 'भूख'),
      prompt: t('How is your appetite today?', 'आज आपको कैसी भूख लग रही है?'),
      choices: [t('As usual', 'रोज़ जैसी'), t('Less than usual', 'रोज़ से कम'), t('Very little or none', 'बहुत कम या बिल्कुल नहीं')],
    },
    {
      key: 'mobility', icon: Footprints, label: t('Mobility', 'चलना-फिरना'),
      prompt: t('How easy is it to move around today?', 'आज चलने-फिरने में कितनी आसानी है?'),
      choices: [t('Easy', 'आसान है'), t('A little difficult', 'थोड़ी मुश्किल है'), t('Very difficult', 'बहुत मुश्किल है')],
    },
  ] as const
}

export function checkInAnswers(checkIn: CheckInData, t: Text): string[] {
  return questions(t).map(({ key, label, choices }) => `${label} · ${choices[checkIn[key]]}`)
}

// Read only fixed prompts and choices. Never send the patient's note to a voice service.
function ReadAloud({ text }: { text: string }) {
  const t = useText()
  const lang = t('en-IN', 'hi-IN')
  const [failed, setFailed] = useState(false)
  const [reading, setReading] = useState(false)
  const active = useRef<SpeechSynthesisUtterance | null>(null)
  const synth = window.speechSynthesis

  function stop() {
    if (!active.current) return
    active.current.onend = active.current.onerror = null
    active.current = null
    synth.cancel()
  }

  useEffect(() => {
    if (!reading) return
    // Some speech engines never report completion or an unavailable voice.
    const timeout = window.setTimeout(() => {
      stop()
      setReading(false)
      setFailed(true)
    }, 20_000)
    return () => {
      window.clearTimeout(timeout)
      stop()
    }
  }, [reading])

  function read() {
    if (reading) {
      stop()
      setReading(false)
      return
    }
    try {
      const voices = synth.getVoices()
      const voice = voices.find(v => v.lang === lang) ?? voices.find(v => v.lang.split(/[-_]/)[0] === lang.slice(0, 2))
      // Some browsers populate voices only after the first speak call.
      if (voices.length && !voice) return setFailed(true)
      const utterance = new SpeechSynthesisUtterance(text)
      if (voice) utterance.voice = voice
      utterance.lang = lang
      utterance.rate = 0.9
      utterance.onend = () => {
        active.current = null
        setReading(false)
      }
      utterance.onerror = () => {
        active.current = null
        setFailed(true)
        setReading(false)
      }
      active.current = utterance
      setReading(true)
      synth.speak(utterance)
    } catch {
      active.current = null
      setFailed(true)
      setReading(false)
    }
  }

  if (!synth || !window.SpeechSynthesisUtterance || failed) {
    return <span role="status" className="check-in-silent">
      <VolumeX size={17}/>{t('Audio unavailable. Choose an answer below.', 'आवाज़ उपलब्ध नहीं है। नीचे से जवाब चुनें।')}
    </span>
  }
  return <button className="link" onClick={read}>
    {reading ? <><Square size={15}/>{t('Stop reading', 'रोकें')}</> : <><Volume2 size={18}/>{t('Read aloud', 'सवाल सुनें')}</>}
  </button>
}

export function CheckIn({ journey, busy, act, now, done }: CareProps & { now: Date, done: () => void }) {
  const t = useText()
  const items = questions(t)
  const today = istDay(now)
  const existing = journey.checkIns.find(item => item.day === today)
  const [started] = useState({ day: today, at: existing?.at })
  const [answers, setAnswers] = useState<Partial<Answers>>(() => {
    if (!existing) return {}
    const { mood, pain, sleep, appetite, mobility } = existing
    return { mood, pain, sleep, appetite, mobility }
  })
  const [note, setNote] = useState(existing?.note ?? '')
  const [step, setStep] = useState(existing ? items.length : 0)
  const [editing, setEditing] = useState(false)
  const [saved, setSaved] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const headingId = useId()
  const noteId = useId()
  const item = items[step]
  const changed = started.day !== today || started.at !== existing?.at
  const date = now.toLocaleDateString(t('en-IN', 'hi-IN'), { day: 'numeric', month: 'long', timeZone: 'Asia/Kolkata' })

  useEffect(() => {
    heading.current?.focus()
  }, [step, saved])

  async function save() {
    const { mood, pain, sleep, appetite, mobility } = answers
    if (busy || changed || mood === undefined || pain === undefined || sleep === undefined ||
        appetite === undefined || mobility === undefined) return
    if (await act({ action: 'checkin', checkIn: { mood, pain, sleep, appetite, mobility, note: note.trim() } })) {
      setSaved(true)
    }
  }

  if (saved) return <div className="check-in check-in-done">
    <CircleCheck size={44}/>
    <h3 ref={heading} tabIndex={-1}>{t('Check-in saved', 'आज के जवाब सहेजे गए')}</h3>
    <p>{t('You can come back today to change your answers.', 'आप आज फिर आकर अपने जवाब बदल सकते हैं।')}</p>
    <button className="primary" onClick={done}>{t('Done', 'हो गया')}</button>
  </div>

  if (!item) return <div className="check-in">
    <h3 ref={heading} tabIndex={-1}>{existing ? t('Edit today’s answers', 'आज के जवाब बदलें') : t('Review your answers', 'अपने जवाब जाँचें')}</h3>
    <div className="check-in-review">
      {items.map(({ key, icon: Icon, label, choices }, index) => (
        <button key={key} disabled={busy} onClick={() => { setEditing(true); setStep(index) }}>
          <Icon size={20}/><span>{label}</span>
          <strong>{choices[answers[key]!]}</strong>
          <span className="sr-only">{t('Edit', 'बदलें')}</span><Pencil size={16}/>
        </button>
      ))}
    </div>
    <div className="check-in-note">
      <label htmlFor={noteId}>{t('Note (optional)', 'नोट (वैकल्पिक)')}</label>
      <small id={noteId + '-limit'}>{note.length} / 500</small>
      <textarea id={noteId} rows={2} disabled={busy} value={note} maxLength={500}
        aria-describedby={noteId + '-limit'} onChange={event => setNote(event.target.value)}/>
    </div>
    {changed ? <p role="alert">{t('The date or saved answers changed. Reopen Daily check-in to see the latest entry.',
      'तारीख़ या सहेजे गए जवाब बदल गए हैं। ताज़ा जानकारी के लिए आज की सेहत फिर खोलें।')}</p>
      : <p>{t('Use fictional details only. Saving does not request a call or send an alert.',
        'सिर्फ़ काल्पनिक जानकारी लिखें। सहेजने पर कॉल का अनुरोध या अलर्ट नहीं भेजा जाएगा।')}</p>}
    <button className="primary" disabled={busy || changed} onClick={save}>
      <ActionLabel action="checkin"><Check size={19}/>{existing ? t('Save changes', 'बदलाव सहेजें') : t('Save check-in', 'जवाब सहेजें')}</ActionLabel>
    </button>
  </div>

  const { key, label, prompt, choices, icon: Icon } = item
  const reviewNext = editing || step === items.length - 1
  return <div className="check-in">
    <div className="between check-in-count">
      <span>{t(`Question ${step + 1} of ${items.length}`, `${items.length} में से सवाल ${step + 1}`)}</span>
      <time dateTime={today}>{date}</time>
    </div>
    <div className="check-in-track" aria-hidden="true">
      {items.map((q, index) => <span key={q.key} className={index <= step ? 'filled' : ''}/>)}
    </div>
    <div className="check-in-topic">
      <span><Icon size={22}/>{label}</span>
      <ReadAloud key={key} text={`${prompt} ${choices.join(t('. ', '। '))}`}/>
    </div>
    <h3 id={headingId} ref={heading} tabIndex={-1}>{prompt}</h3>
    <div key={key} role="radiogroup" aria-labelledby={headingId} className="check-in-choices">
      {choices.map((choice, index) => (
        <label key={choice}>
          <input type="radio" name={key} checked={answers[key] === index} disabled={busy}
            onChange={() => setAnswers({ ...answers, [key]: index })}/>
          {choice}
        </label>
      ))}
    </div>
    <div className="check-in-actions">
      {step > 0 && !editing && <button className="link" disabled={busy} onClick={() => setStep(step - 1)}>
        <ArrowLeft size={18}/>{t('Back', 'पीछे')}
      </button>}
      <button className="primary" disabled={busy || answers[key] === undefined}
        onClick={() => setStep(reviewNext ? items.length : step + 1)}>
        {reviewNext ? t('Review answers', 'जवाब जाँचें') : t('Next', 'आगे')} <ArrowRight size={18}/>
      </button>
    </div>
  </div>
}
