import { ArrowUpRight, ChevronRight, HeartHandshake, RotateCcw } from 'lucide-react'
import type { DemoScenarioAction, Journey } from './api'
import { NoticeDetail } from './Caretaker'
import { useText } from './language'
import './demo-scenarios.css'

export function DemoScenarios({ journey, busy, select, inbox }: {
  journey: Journey, busy: boolean, select: (action: DemoScenarioAction) => void, inbox: () => void,
}) {
  const t = useText()
  const { caretaker, notifications } = journey
  const latest = notifications[0]
  const latestReport = notifications.find(notice => notice.kind === 'daily') ?? (latest?.kind === 'emergency' ? latest : undefined)
  const consultationShared = notifications.some(notice => notice.kind === 'consultation' && notice.id === `consultation-${journey.id}`)
  const statuses = [
    latest?.kind === 'emergency' && latestReport?.kind === 'daily' && t('Urgent check-in requested', 'तुरंत हाल पूछने का अनुरोध'),
    consultationShared && t('Consultation summary shared', 'परामर्श का सारांश साझा हुआ'),
  ].filter(Boolean).join(' · ')
  return <div className="demo-scenarios">
    <div className="demo-scenario-actions" role="group" aria-label={t('Journey options', 'देखभाल के सफ़र के विकल्प')}>
      <button className="outline" aria-haspopup="dialog" disabled={busy} onClick={() => select('explore')}>
        <ArrowUpRight size={17} aria-hidden="true"/>{t('Explore completed journey', 'पूरा हुआ सफ़र देखें')}
      </button>
      <button className="outline" aria-haspopup="dialog" disabled={busy} onClick={() => select('fresh')}>
        <RotateCcw size={16} aria-hidden="true"/>{t('Start a fresh journey', 'नया सफ़र शुरू करें')}
      </button>
    </div>
    {caretaker && latest && <section className="caretaker-preview" aria-label={t('Latest caretaker update', 'देखभालकर्ता की ताज़ा जानकारी')}>
      <span className="caretaker-preview-icon"><HeartHandshake size={21} aria-hidden="true"/></span>
      <div className="caretaker-preview-body">
        <p><strong>{caretaker.name}</strong> · {caretaker.relationship.toLowerCase() === 'daughter' ? t(caretaker.relationship, 'बेटी') : caretaker.relationship}</p>
        {statuses && <p className="caretaker-preview-status">{statuses}</p>}
        {latestReport && <>
          <p className="caretaker-preview-label">{latestReport.kind === 'daily' ? t('Latest daily report', 'ताज़ा दैनिक रिपोर्ट') : t('Urgent check-in requested', 'तुरंत हाल पूछने का अनुरोध')}
            {' · '}
            <time dateTime={latestReport.at}>{new Date(latestReport.at).toLocaleDateString(t('en-IN', 'hi-IN'), { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' })}</time>
          </p>
          <p dir="auto"><NoticeDetail notice={latestReport}/></p>
        </>}
      </div>
      <button className="icon" disabled={busy} onClick={inbox} aria-label={t('Open caretaker inbox', 'देखभालकर्ता का इनबॉक्स खोलें')}
        title={t('Open caretaker inbox', 'देखभालकर्ता का इनबॉक्स खोलें')}><ChevronRight size={19} aria-hidden="true"/></button>
    </section>}
  </div>
}
