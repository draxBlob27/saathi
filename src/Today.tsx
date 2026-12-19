import { useEffect, useState } from 'react'
import {
  CalendarCheck2, Check, CheckCheck, ChevronRight, CircleCheck, FileText, HeartPulse,
  ListChecks, MessageCircleHeart, Pill, Smile, Stethoscope,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { Journey } from './api'
import { istDay, useText } from './language'
import type { DialogType, Screen } from './Shell'
import { todayDoses } from './reminders'

const zone = { timeZone: 'Asia/Kolkata' }

export function useClock() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const update = () => setNow(new Date())
    const timer = window.setInterval(update, 15000)
    document.addEventListener('visibilitychange', update)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', update)
    }
  }, [])
  return now
}

type Destination = 'checkin' | 'Medicines' | 'timeline' | 'prescriptions' | 'Care journey'
interface Item {
  key: string
  title: string
  note: string
  icon: LucideIcon
  target: Destination
  tone: 'mint' | 'gold' | 'iris' | 'blue'
}

const seenKey = 'saathi.seen'
function loadSeen(): string[] {
  try {
    const ids = JSON.parse(localStorage.getItem(seenKey) || '[]')
    if (Array.isArray(ids)) return ids.filter(id => typeof id === 'string')
  } catch { /* Read indicators are optional in private sessions. */ }
  return []
}

function useSeen() {
  const [seen, setSeen] = useState(loadSeen)
  useEffect(() => {
    const sync = (event: StorageEvent) => { if (event.key === seenKey) setSeen(loadSeen()) }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])
  function mark(ids: string[]) {
    const next = Array.from(new Set([...ids, ...seen])).slice(0, 150)
    setSeen(next)
    try { localStorage.setItem(seenKey, JSON.stringify(next)) } catch { /* Session only. */ }
  }
  return { seen, mark }
}

export function useToday(journey: Journey | undefined, now: Date) {
  const t = useText()
  const { seen, mark } = useSeen()
  const today = istDay(now)
  const time = (at: string) => new Date(at).toLocaleTimeString(t('en-IN', 'hi-IN'), { ...zone, hour: 'numeric', minute: '2-digit' })
  const date = (at: string) => new Date(at).toLocaleDateString(t('en-IN', 'hi-IN'), { ...zone, day: 'numeric', month: 'short' })
  const items: Item[] = []
  const notices: Item[] = []
  if (journey) {
    const check = journey.checkIns.find(c => c.day === today)
    const checkItem: Item = {
      key: 'check-' + journey.id + today, icon: check ? CircleCheck : Smile, tone: 'mint',
      title: t('Daily check-in', 'आज की सेहत'), target: 'checkin',
      note: check ? t('Completed at ', 'पूरा हुआ · ') + time(check.at) : t('How are you feeling today?', 'आज आप कैसा महसूस कर रहे हैं?'),
    }
    items.push(checkItem)
    const doses = todayDoses(journey, now)
    const due = doses.filter(dose => dose.state === 'due')
    const next = doses.filter(dose => dose.state === 'snoozed' || dose.state === 'upcoming')
      .sort((a, b) => Date.parse(a.snoozedUntil ?? a.dueAt) - Date.parse(b.snoozedUntil ?? b.dueAt))[0]
    const summary: Item = {
      key: 'medicine', icon: Pill, tone: 'gold', target: 'Medicines',
      title: t('Medicine reminders', 'दवा की याद'),
      note: due.length ? t('Due now', 'अभी का रिमाइंडर') + ' · ' + due[0].prescription.medicine + (due.length > 1 ? ' +' + (due.length - 1) : '')
        : next ? time(next.snoozedUntil ?? next.dueAt) + ' · ' + next.prescription.medicine
        : doses.length ? t('All reminders logged today', 'आज की सभी दवाएँ दर्ज हैं')
        : journey.schedules.some(s => !s.stoppedAt && s.startDate > today) ? t('See upcoming reminders', 'आने वाले रिमाइंडर देखें')
        : journey.prescriptions.length ? t('Review your schedule', 'दवा का समय देखें') : t('Set up from a prescription', 'पर्चे से रिमाइंडर बनाएं'),
    }
    for (const dose of due) notices.push({
      ...summary, key: dose.scheduleId + (dose.snoozedUntil ?? dose.dueAt),
      title: t('Medicine reminder', 'दवा की याद'), note: dose.prescription.medicine + ' · ' + time(dose.snoozedUntil ?? dose.dueAt),
    })
    items.push(summary)
    const followUp = journey.followUpAt
    const status: Item = {
      key: journey.id + journey.stage, icon: followUp ? CalendarCheck2 : journey.reply ? MessageCircleHeart : Stethoscope,
      title: followUp ? t('Doctor follow-up', 'डॉक्टर का फ़ॉलो-अप') : t('Care timeline', 'देखभाल के चरण'),
      target: journey.stage === 'replied' ? 'Care journey' : 'timeline', tone: 'iris',
      note: followUp ? date(followUp) + ' · ' + time(followUp) + ' IST'
        : journey.stage === 'ready' ? t('See how your call works', 'कॉल के चरण देखें')
        : journey.stage === 'consent' ? t('Choose who can review', 'तय करें कौन देख सकता है')
        : journey.stage === 'replied' ? t('Hear the doctor’s response', 'डॉक्टर का जवाब सुनें')
        : t('Awaiting a response', 'जवाब का इंतज़ार है'),
    }
    items.push(status)
    if (journey.stage === 'replied' || followUp || journey.stage === 'consent') {
      notices.push({ ...status, title: journey.stage === 'replied' ? t('Your doctor replied', 'डॉक्टर का जवाब आया') : status.title, target: 'Care journey' })
    }
    for (const rx of journey.prescriptions.slice(0, 12)) {
      notices.push({ key: rx.id, title: t('Prescription received', 'पर्चा मिला'), note: rx.doctor + ' · ' + date(rx.at), icon: FileText, target: 'prescriptions', tone: 'blue' })
    }
    if (!check) notices.push(checkItem)
    else notices.push({
      ...checkItem, key: check.id, title: t('Check-in saved', 'सेहत दर्ज हुई'), icon: HeartPulse,
    })
  }
  const unread = notices.filter(item => !seen.includes(item.key)).length
  return { items, notices, seen, mark, unread }
}

export function CareToday({ items, busy, go }: {
  items: Item[], busy: boolean, go: (target: Destination) => void,
}) {
  const t = useText()
  return <section className="panel today-panel">
    <div className="between"><h2>{t('Today’s care', 'आज की देखभाल')}</h2><ListChecks size={23}/></div>
    {items.map(({ key, title, note, icon: Icon, target, tone }) =>
      <button key={key} className="today-item" onClick={() => go(target)} aria-label={title} disabled={busy}>
        <span className={'today-icon ' + tone}><Icon size={23}/></span>
        <span><strong>{title}</strong><span>{note}</span></span>
        <ChevronRight size={18}/>
      </button>)}
  </section>
}

export function NotificationCenter({ today, go }: {
  today: ReturnType<typeof useToday>, go: (target: Destination) => void,
}) {
  const t = useText()
  return <div className="notice-list">
    <div className="between">
      <span>{today.unread ? t(today.unread + ' unread', today.unread + ' अपठित') : t('All caught up', 'सभी पढ़ी गईं')}</span>
      {today.unread > 0 && <button className="link" onClick={() => today.mark(today.notices.map(item => item.key))}>
        <CheckCheck size={17}/>{t('Mark all read', 'सभी को पढ़ा मानें')}
      </button>}
    </div>
    {today.notices.map(({ key, title, note, icon: Icon, target, tone }) =>
      <button key={key} className="today-item" onClick={() => { today.mark([key]); go(target) }}>
        <span className={'today-icon ' + tone}><Icon size={21}/></span>
        <span><strong>{title}</strong><span>{note}</span></span>
        {today.seen.includes(key) ? <Check size={17}/> : <span className="unread-dot" aria-label={t('Unread', 'अपठित')}/>}
      </button>)}
  </div>
}

export function openTask(target: Destination, open: (dialog: DialogType) => void, navigate: (screen: Screen) => void) {
  if (target === 'Care journey' || target === 'Medicines') navigate(target)
  else open(target)
}
