import { createContext, useContext, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { useText } from './language'
import type { Action } from './api'
import './progress.css'

export const PendingAction = createContext<Action | null>(null)
type Operation = Action['action']

type Description = { label: string, hints?: readonly string[] }

function describe(pending: Action, t: ReturnType<typeof useText>): Description {
  switch (pending.action) {
    case 'profile': return { label: t('Saving health details…', 'स्वास्थ्य की जानकारी सहेजी जा रही है…') }
    case 'checkin': return { label: t('Saving your check-in…', 'आज की सेहत सहेजी जा रही है…') }
    case 'schedule': return { label: t('Setting reminders…', 'रिमाइंडर बन रहे हैं…') }
    case 'stop': return { label: t('Stopping reminders…', 'रिमाइंडर बंद हो रहे हैं…') }
    case 'dose': return { label: pending.status === 'snoozed'
      ? t('Snoozing reminder…', 'रिमाइंडर टाल रहे हैं…') : t('Saving dose log…', 'दवा की जानकारी सहेजी जा रही है…') }
    case 'patient': return { label: t('Saving patient profile…', 'मरीज़ की प्रोफ़ाइल सहेज रहे हैं…') }
    case 'doctor': return { label: t('Saving doctor profile…', 'डॉक्टर की प्रोफ़ाइल सहेज रहे हैं…') }
    case 'caretaker': return { label: pending.caretaker ? t('Saving sharing choices…', 'साझा करने के विकल्प सहेज रहे हैं…') : t('Stopping sharing…', 'साझा करना बंद कर रहे हैं…') }
    case 'daily': return { label: t('Preparing daily report…', 'रोज़ की रिपोर्ट बन रही है…') }
    case 'emergency': return { label: t('Sending caretaker alert…', 'देखभालकर्ता को सूचना भेज रहे हैं…') }
    case 'read': return { label: t('Marking as read…', 'पढ़ा हुआ दर्ज कर रहे हैं…') }
    case 'restore': return { label: t('Restoring sample data…', 'उदाहरण का डेटा वापस ला रहे हैं…') }
    case 'disconnect': return { label: t('Clearing readings…', 'रीडिंग हटा रहे हैं…') }
    case 'sync': return { label: t('Saving reading…', 'रीडिंग सहेज रहे हैं…'), hints: [t('Updating health metrics…', 'स्वास्थ्य के आँकड़े अपडेट हो रहे हैं…')] }
    case 'prescribe': return { label: t('Sending prescription…', 'पर्चा भेज रहे हैं…'), hints: [t('Updating the patient’s inbox…', 'मरीज़ का इनबॉक्स अपडेट हो रहा है…')] }
    case 'report': return pending.doctorAvailable
      ? { label: t('Preparing the handoff…', 'डॉक्टर के लिए रिपोर्ट बन रही है…'), hints: [t('Preparing the doctor’s summary…', 'डॉक्टर के लिए सारांश तैयार हो रहा है…')] }
      : { label: t('Saving the patient’s message…', 'मरीज़ का संदेश सहेज रहे हैं…'), hints: [t('Preparing the consent request…', 'सहमति का अनुरोध तैयार हो रहा है…')] }
    case 'grant': return { label: t('Preparing the handoff…', 'डॉक्टर के लिए रिपोर्ट बन रही है…'), hints: [t('Sharing with Dr. Sen…', 'डॉ. सेन से साझा कर रहे हैं…')] }
    case 'decline': return { label: t('Saving your choice…', 'आपकी पसंद सहेजी जा रही है…') }
    case 'return': return { label: t('Checking back…', 'दोबारा संपर्क कर रहे हैं…') }
    case 'finish': return { label: t('Scheduling the follow-up…', 'फ़ॉलो-अप तय हो रहा है…') }
    case 'reset': return { label: t('Restarting scenario…', 'स्थिति फिर से शुरू हो रही है…') }
    case 'explore': return { label: t('Loading the completed journey…', 'पूरा सफ़र खोला जा रहा है…') }
    case 'fresh': return { label: t('Opening a fresh journey…', 'नया सफ़र शुरू हो रहा है…') }
    case 'reply': return { label: t('Sending reply…', 'जवाब भेज रहे हैं…'), hints: [t('Preparing the callback…', 'वापसी कॉल तैयार हो रही है…')] }
  }
}

// Suppress flashes on fast connections. The request itself never waits for the animation.
export function Progress({ label, hints, fallback = null }: Description & { fallback?: ReactNode }) {
  const [index, setIndex] = useState(-1)
  const count = (hints?.length ?? 0) + 1

  useEffect(() => {
    let rotation: number | undefined
    const delay = window.setTimeout(() => {
      setIndex(0)
      if (count > 1 && document.documentElement.dataset.reduced !== 'true' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        rotation = window.setInterval(() => setIndex(i => (i + 1) % count), 3000)
      }
    }, 180)
    return () => {
      window.clearTimeout(delay)
      window.clearInterval(rotation)
    }
  }, [count])

  if (index < 0) return fallback
  return <span className="progress" role="status">
    <span className="sr-only">{label}</span>
    <span className="progress-ring" aria-hidden="true"/>
    <span className="progress-text" aria-hidden="true" key={index}>{hints?.[index - 1] ?? label}</span>
  </span>
}

export function ActionProgress({ pending }: { pending: Action }) {
  const t = useText()
  return <Progress {...describe(pending, t)}/>
}

export function ActionLabel({ action, children }: { action: Operation, children: ReactNode }) {
  const pending = useContext(PendingAction)
  const t = useText()
  return pending?.action === action ? <Progress {...describe(pending, t)} fallback={children}/> : children
}

export function PendingStatus({ actions }: { actions: Operation[] }) {
  const pending = useContext(PendingAction)
  return pending && actions.includes(pending.action) ? <ActionProgress pending={pending}/> : null
}
