import { useContext, useEffect, useId, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { AlarmClock, ArrowRight, CalendarDays, Check, Clock3, FileText, History, Pill, Plus, X } from 'lucide-react'
import type { Action, Dose, Journey, Prescription, Schedule } from './api'
import type { CareProps } from './CareSetup'
import { istDay, useText } from './language'
import { ActionLabel, PendingAction } from './Progress'
import { todayDoses } from './reminders'
import type { ReminderDose } from './reminders'
import './medicines.css'

type ScheduleInput = Extract<Action, { action: 'schedule' }>['schedule']
type Translate = ReturnType<typeof useText>
type DateValue = string | Date

const timezone = 'Asia/Kolkata'
const datePattern = /^\d{4}-\d{2}-\d{2}$/
const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/

function showDate(value: DateValue, locale: string, year = true) {
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric', month: 'short', year: year ? 'numeric' : undefined, timeZone: timezone,
  }).format(new Date(value))
}

function showTime(value: DateValue, locale: string) {
  return new Intl.DateTimeFormat(locale, {
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: timezone,
  }).format(new Date(value))
}

function plusDays(day: string, count: number) {
  if (!datePattern.test(day)) return undefined
  const date = new Date(`${day}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + count)
  return date.getUTCFullYear() > 9999 ? '9999-12-31' : date.toISOString().slice(0, 10)
}

function stateLabel(state: ReminderDose['state'], t: Translate) {
  switch (state) {
    case 'due': return t('Due now', 'अभी का समय')
    case 'upcoming': return t('Upcoming', 'आने वाली')
    case 'taken': return t('Taken', 'ली गई')
    case 'skipped': return t('Skipped', 'छोड़ दी गई')
    case 'snoozed': return t('Snoozed', 'कुछ देर के लिए टाली गई')
  }
}

export function Medicines({ journey, busy, act, now, openInbox }: CareProps & { now: Date, openInbox: () => void }) {
  const t = useText()
  const today = istDay(now)
  const locale = t('en-IN', 'hi-IN')
  const [creating, setCreating] = useState<string>()
  const [stopping, setStopping] = useState<string>()
  const [message, setMessage] = useState('')
  const heading = useRef<HTMLHeadingElement>(null)
  const doses = todayDoses(journey, now)
  const nextStart = journey.schedules.filter(s => !s.stoppedAt && s.startDate > today).map(s => s.startDate).sort()[0]
  const prescription = journey.prescriptions.find(item => item.id === creating)
  const scheduleToStop = journey.schedules.find(item => item.id === stopping && !item.stoppedAt && item.endDate >= today)
  const prescriptionToStop = journey.prescriptions.find(item => item.id === scheduleToStop?.prescriptionId)

  function restoreFocus() {
    heading.current?.focus()
  }

  return <section className="medicines-page" aria-labelledby="medicines-title">
    <header className="medicines-heading">
      <div>
        <h1 id="medicines-title" ref={heading} tabIndex={-1}>{t('Medicines', 'दवाइयाँ')}</h1>
        <p>{t('View prescriptions and choose in-app reminders.', 'पर्चे देखें और ऐप में रिमाइंडर चुनें।')}</p>
      </div>
      <button className="outline" disabled={busy} onClick={openInbox} aria-haspopup="dialog">
        <FileText size={17} aria-hidden="true"/>{t('Open prescriptions', 'पर्चे खोलें')}
      </button>
    </header>
    <div className={message ? 'medicines-notice' : 'sr-only'} role="status">{message}</div>
    <div className="medicines-grid">
      <DoseList doses={doses} nextStart={nextStart} busy={busy} now={now} locale={locale} onRecord={async (dose, status) => {
        setMessage('')
        if (await act({ action: 'dose', scheduleId: dose.scheduleId, dueAt: dose.dueAt, status })) {
          setMessage(status === 'snoozed' ? t('Reminder snoozed for 10 minutes.', 'रिमाइंडर 10 मिनट के लिए टाल दिया गया।')
            : status === 'taken' ? t('Dose marked as taken.', 'खुराक ली गई के रूप में दर्ज हुई।')
            : t('Dose marked as skipped.', 'खुराक छोड़ी गई के रूप में दर्ज हुई।'))
        }
      }}/>
      <PrescriptionReminders prescriptions={journey.prescriptions} schedules={journey.schedules} today={today}
        locale={locale} busy={busy} onCreate={setCreating} onStop={setStopping}/>
      <DoseHistory journey={journey} locale={locale}/>
    </div>
    {prescription && <ScheduleDialog key={prescription.id} prescription={prescription} busy={busy} now={now} locale={locale}
      onClose={() => setCreating(undefined)} fallbackFocus={restoreFocus} onSave={async schedule => {
        setMessage('')
        const result = await act({ action: 'schedule', schedule })
        if (!result) return false
        setCreating(undefined)
        setMessage(t('Medicine reminder scheduled.', 'दवा का रिमाइंडर तय हो गया।'))
        return true
      }}/>}
    {scheduleToStop && prescriptionToStop && <StopDialog prescription={prescriptionToStop} busy={busy}
      onClose={() => setStopping(undefined)} fallbackFocus={restoreFocus} onStop={async () => {
        setMessage('')
        const result = await act({ action: 'stop', scheduleId: scheduleToStop.id })
        if (!result) return false
        setStopping(undefined)
        setMessage(t('Medicine reminder stopped.', 'दवा का रिमाइंडर बंद हो गया।'))
        return true
      }}/>}
  </section>
}

function DoseList({ doses, nextStart, busy, now, locale, onRecord }: {
  nextStart?: string
  doses: ReminderDose[], busy: boolean, now: Date, locale: string,
  onRecord: (dose: ReminderDose, status: Dose['status']) => Promise<void>,
}) {
  const t = useText()
  const day = istDay(now)
  const pending = useContext(PendingAction)
  return <section className="medicines-panel medicines-today" aria-labelledby="medicines-today-title">
    <header className="medicines-section-head">
      <div>
        <h2 id="medicines-today-title">{t('Today’s doses', 'आज की खुराकें')}</h2>
        <p><time dateTime={day}>{showDate(now, locale)}</time> · {t('India time (IST)', 'भारत का समय (IST)')}</p>
      </div>
      <span className="medicines-icon"><CalendarDays size={21} aria-hidden="true"/></span>
    </header>
    {doses.length ? <ul className="medicines-list">
      {doses.map(dose => {
        const title = dose.prescription.medicine
        const when = showTime(dose.dueAt, locale)
        const carryover = istDay(new Date(dose.dueAt)) !== day
        const canRecord = dose.state === 'due' || dose.state === 'snoozed'
        const active = pending?.action === 'dose' && pending.scheduleId === dose.scheduleId && pending.dueAt === dose.dueAt
        function actionLabel(status: Dose['status'], content: ReactNode) {
          return active && pending.status === status ? <ActionLabel action="dose">{content}</ActionLabel> : content
        }
        return <li className="medicine-dose" data-state={dose.state} key={`${dose.scheduleId}:${dose.dueAt}`}>
          <div className="medicine-entry-head">
            <div>
              <h3>{title}</h3>
              <p><time dateTime={dose.dueAt}>{carryover && `${showDate(dose.dueAt, locale, false)} · `}{when}</time>
                {dose.state === 'snoozed' && dose.snoozedUntil && <>
                  {' · '}{t('Snoozed until', 'रिमाइंडर का नया समय')} <time dateTime={dose.snoozedUntil}>
                    {istDay(new Date(dose.snoozedUntil)) !== day && `${showDate(dose.snoozedUntil, locale, false)} · `}
                    {showTime(dose.snoozedUntil, locale)}
                  </time>
                </>}
              </p>
            </div>
            <span className="medicine-state" data-state={dose.state}>{stateLabel(dose.state, t)}</span>
          </div>
          {canRecord && <div className="medicine-dose-actions">
            <button className="primary" disabled={busy} aria-label={t(`Mark taken, ${title}, ${when}`, `${title}, ${when} को ली गई दर्ज करें`)}
              onClick={() => void onRecord(dose, 'taken')}>
              {actionLabel('taken', <><Check size={16} aria-hidden="true"/>{t('Mark taken', 'ली गई दर्ज करें')}</>)}
            </button>
            <button className="outline" disabled={busy} aria-label={t(`Skip dose, ${title}, ${when}`, `${title}, ${when} की खुराक छोड़ें`)}
              onClick={() => void onRecord(dose, 'skipped')}>
              {actionLabel('skipped', t('Skip dose', 'खुराक छोड़ें'))}
            </button>
            {dose.state === 'due' && <button className="link" disabled={busy}
              aria-label={t(`Snooze 10 min, ${title}, ${when}`, `${title}, ${when} का रिमाइंडर 10 मिनट टालें`)}
              onClick={() => void onRecord(dose, 'snoozed')}>
              {actionLabel('snoozed', <><Clock3 size={16} aria-hidden="true"/>{t('Snooze 10 min', '10 मिनट टालें')}</>)}
            </button>}
          </div>}
        </li>
      })}
    </ul> : <div className="medicines-empty">
      <h3>{t('No reminders today', 'आज कोई रिमाइंडर नहीं')}</h3>
      <p>{nextStart
        ? t(`Your next reminders start on ${showDate(nextStart, locale)}.`, `अगले रिमाइंडर ${showDate(nextStart, locale)} से शुरू होंगे।`)
        : t('Add a reminder from a prescription when you have the times your doctor gave you.',
          'डॉक्टर के बताए समय मिलने पर अपने पर्चे से रिमाइंडर जोड़ें।')}</p>
    </div>}
  </section>
}

function PrescriptionReminders({ prescriptions, schedules, today, locale, busy, onCreate, onStop }: {
  prescriptions: Journey['prescriptions'], schedules: Journey['schedules'], today: string, locale: string, busy: boolean,
  onCreate: (id: string) => void, onStop: (id: string) => void,
}) {
  const t = useText()
  return <section className="medicines-panel medicines-prescriptions" aria-labelledby="medicine-reminders-title">
    <header className="medicines-section-head">
      <div>
        <h2 id="medicine-reminders-title">{t('Prescription reminders', 'पर्चों के रिमाइंडर')}</h2>
        <p>{t('Set times using your doctor’s directions.', 'डॉक्टर के निर्देशों के अनुसार समय तय करें।')}</p>
      </div>
      <span className="medicines-icon"><Pill size={21} aria-hidden="true"/></span>
    </header>
    {prescriptions.length ? <ul className="medicines-list">
      {prescriptions.map(item => {
        const active = schedules.find(schedule => schedule.prescriptionId === item.id && !schedule.stoppedAt && schedule.endDate >= today)
        const previous = schedules.find(schedule => schedule.prescriptionId === item.id)
        return <li key={item.id} className="medicine-prescription">
          <div className="medicine-entry-head">
            <div><h3>{item.medicine}</h3><p>{item.doctor} · <time dateTime={item.at}>{showDate(item.at, locale)}</time></p></div>
            {active && <span className="medicine-state" data-state={active.startDate > today ? 'upcoming' : 'taken'}>
              {active.startDate > today ? t('Scheduled', 'तय है') : t('Active', 'चालू')}
            </span>}
          </div>
          {active ? <div className="medicine-schedule">
            <div className="medicine-times">{active.times.map(time => <span key={time}>{time}</span>)}</div>
            <p><time dateTime={active.startDate}>{showDate(active.startDate, locale)}</time>{' – '}
              <time dateTime={active.endDate}>{showDate(active.endDate, locale)}</time> · IST</p>
            <button className="link" disabled={busy} onClick={() => onStop(active.id)} aria-haspopup="dialog">
              {t('Stop reminder', 'रिमाइंडर बंद करें')}
            </button>
          </div> : <button className="outline" disabled={busy} onClick={() => onCreate(item.id)} aria-haspopup="dialog">
            <Plus size={16} aria-hidden="true"/>{previous ? t('Schedule again', 'फिर से समय तय करें') : t('Set reminder', 'रिमाइंडर लगाएँ')}
          </button>}
        </li>
      })}
    </ul> : <div className="medicines-empty">
      <h3>{t('No prescriptions yet', 'अभी कोई पर्चा नहीं है')}</h3>
      <p>{t('A reminder can be added when your doctor issues a prescription.', 'डॉक्टर का पर्चा मिलने पर रिमाइंडर जोड़ सकते हैं।')}</p>
    </div>}
  </section>
}

function DoseHistory({ journey, locale }: { journey: Journey, locale: string }) {
  const t = useText()
  const [visible, setVisible] = useState(6)
  const prescriptions = new Map(journey.prescriptions.map(item => [item.id, item]))
  const schedules = new Map(journey.schedules.map(item => [item.id, item]))
  const doses = journey.doses.flatMap(dose => {
    const schedule = schedules.get(dose.scheduleId)
    const prescription = schedule && prescriptions.get(schedule.prescriptionId)
    return prescription && dose.status !== 'snoozed' ? [{ dose, prescription }] : []
  }).sort((a, b) => Date.parse(b.dose.at) - Date.parse(a.dose.at))

  return <section className="medicines-panel medicines-history" aria-labelledby="medicine-history-title">
    <header className="medicines-section-head">
      <div><h2 id="medicine-history-title">{t('Dose history', 'खुराक का इतिहास')}</h2></div>
      <span className="medicines-icon"><History size={20} aria-hidden="true"/></span>
    </header>
    {doses.length ? <>
      <ul className="medicines-list">
        {doses.slice(0, visible).map(({ dose, prescription }) => <li key={`${dose.scheduleId}:${dose.dueAt}`} className="medicine-history-entry">
          <div>
            <strong>{prescription.medicine}</strong>
            <p><time dateTime={dose.dueAt}>{showDate(dose.dueAt, locale)} · {showTime(dose.dueAt, locale)} IST</time></p>
          </div>
          <span className="medicine-state" data-state={dose.status}>{stateLabel(dose.status, t)}</span>
        </li>)}
      </ul>
      {doses.length > visible && <button className="link medicines-history-toggle" onClick={() => setVisible(visible + 6)}>
        {t('Show more doses', 'और खुराकें देखें')}
      </button>}
    </> : <div className="medicines-empty">
      <p>{t('Doses you mark as taken or skipped will appear here.', 'ली गई या छोड़ी गई दर्ज की गई खुराकें यहाँ दिखेंगी।')}</p>
    </div>}
  </section>
}

function MedicineDialog({ title, medicine, busy, onClose, fallbackFocus, children }: {
  title: string, medicine: string, busy: boolean, onClose: () => void, fallbackFocus: () => void, children: ReactNode,
}) {
  const t = useText()
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const titleId = useId()
  useEffect(() => {
    const element = dialog.current!
    const opener = document.activeElement
    element.showModal()
    return () => {
      if (element.open) element.close()
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus()
      else fallbackFocus()
    }
    // The opener belongs to the lifetime of this dialog.
  }, [])
  useEffect(() => { heading.current?.focus() }, [title])

  return <dialog ref={dialog} className="medicines-dialog" aria-labelledby={titleId} onCancel={event => {
    event.preventDefault()
    if (!busy) onClose()
  }}>
    <header className="medicines-dialog-heading">
      <div><h2 id={titleId} ref={heading} tabIndex={-1}>{title}</h2><p>{medicine}</p></div>
      <button type="button" className="medicines-close" disabled={busy} onClick={onClose} aria-label={t('Close', 'बंद करें')}>
        <X size={20} aria-hidden="true"/>
      </button>
    </header>
    {children}
  </dialog>
}

function ScheduleDialog({ prescription, busy, now, locale, onClose, fallbackFocus, onSave }: {
  prescription: Prescription, busy: boolean, now: Date, locale: string, onClose: () => void,
  fallbackFocus: () => void, onSave: (schedule: ScheduleInput) => Promise<boolean>,
}) {
  const t = useText()
  const today = istDay(now)
  const [startDate, setStartDate] = useState(today)
  const [endDate, setEndDate] = useState('')
  const [times, setTimes] = useState([{ id: 0, value: '' }])
  const [reviewed, setReviewed] = useState<ScheduleInput>()
  const [error, setError] = useState('')
  const nextTimeId = useRef(1)
  const maxEnd = plusDays(startDate, 365)

  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const values = times.map(item => item.value)
    const lastTodayTime = showTime(now, 'en-IN')
    if (!maxEnd || startDate < today || !datePattern.test(endDate) || endDate < startDate || endDate > maxEnd) {
      setError(t('Choose today or later and an end date no more than 365 days after the start.',
        'आज या बाद की शुरुआत चुनें, और अंतिम तारीख शुरुआत के 365 दिनों के अंदर रखें।'))
    } else if (values.some(value => !timePattern.test(value)) || new Set(values).size !== values.length) {
      setError(t('Enter a different time for each reminder.', 'हर रिमाइंडर के लिए अलग समय भरें।'))
    } else if (endDate === today && values.every(value => value < lastTodayTime)) {
      setError(t('Choose at least one reminder time from the current minute onward.', 'कम से कम एक रिमाइंडर अभी के समय या उसके बाद के लिए रखें।'))
    } else {
      setError('')
      setReviewed({ prescriptionId: prescription.id, startDate, endDate, times: values.sort() })
    }
  }

  async function confirm() {
    if (!reviewed || busy) return
    if (!await onSave(reviewed)) setError(t('Couldn’t save the reminder. Check the dates and times, then try again.',
      'रिमाइंडर सहेजा नहीं जा सका। तारीखें और समय जाँचकर फिर कोशिश करें।'))
  }

  return <MedicineDialog title={reviewed ? t('Review your reminder', 'रिमाइंडर की समीक्षा करें') : t('Set a medicine reminder', 'दवा का रिमाइंडर लगाएँ')}
    medicine={prescription.medicine} busy={busy} onClose={onClose} fallbackFocus={fallbackFocus}>
    {reviewed ? <div className="medicines-dialog-content">
      <div className="medicines-review">
        <strong>{t('Your daily reminder times', 'आपके रोज़ के रिमाइंडर का समय')}</strong>
        <div className="medicine-times">{reviewed.times.map(time => <span key={time}>{time}</span>)}</div>
        <p><time dateTime={reviewed.startDate}>{showDate(reviewed.startDate, locale)}</time>{' – '}
          <time dateTime={reviewed.endDate}>{showDate(reviewed.endDate, locale)}</time> · {t('India time (IST)', 'भारत का समय (IST)')}</p>
      </div>
      <p>{t('Confirm that these dates and times follow your doctor’s directions. Reminders appear in Saathi while the app is open.',
        'पुष्टि करें कि ये तारीखें और समय डॉक्टर के निर्देशों के अनुसार हैं। ऐप खुला रहने पर Saathi में रिमाइंडर दिखेंगे।')}</p>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="medicines-form-actions">
        <button type="button" className="outline" disabled={busy} onClick={() => { setError(''); setReviewed(undefined) }}>
          {t('Edit times', 'समय बदलें')}
        </button>
        <button type="button" className="primary" disabled={busy} onClick={() => void confirm()}>
          <ActionLabel action="schedule"><AlarmClock size={17} aria-hidden="true"/>{t('Confirm reminder', 'रिमाइंडर की पुष्टि करें')}</ActionLabel>
        </button>
      </div>
    </div> : <form className="medicines-dialog-content" onSubmit={review}>
      <section className="medicines-directions" aria-label={t('Prescription directions', 'पर्चे के निर्देश')}>
        <h3>{t('Directions on your prescription', 'आपके पर्चे पर दिए निर्देश')}</h3>
        <dl>
          <div><dt>{t('Dosage', 'खुराक')}</dt><dd>{prescription.dosage}</dd></div>
          <div><dt>{t('Frequency', 'कितनी बार')}</dt><dd>{prescription.frequency}</dd></div>
          <div><dt>{t('Duration', 'अवधि')}</dt><dd>{prescription.duration}</dd></div>
        </dl>
        {prescription.instructions && <p>{prescription.instructions}</p>}
      </section>
      <fieldset className="medicines-form-fields" disabled={busy} aria-label={t('Reminder dates and times', 'रिमाइंडर की तारीखें और समय')}>
        <div className="medicines-date-fields">
          <label>{t('Start date', 'शुरुआत की तारीख')}<input type="date" required min={today} value={startDate}
            onChange={event => setStartDate(event.target.value)}/></label>
          <label>{t('End date', 'अंतिम तारीख')}<input type="date" required min={startDate || today} max={maxEnd} value={endDate}
            onChange={event => setEndDate(event.target.value)}/></label>
        </div>
        <fieldset className="medicines-time-fields">
          <legend>{t('Daily times (IST)', 'रोज़ का समय (IST)')}</legend>
          {times.map(({ id, value }, index) => <div className="medicines-time-row" key={id}>
            <label>{t(`Time ${index + 1}`, `समय ${index + 1}`)}<input type="time" required step={60} value={value}
              onChange={event => {
                const value = event.target.value
                setTimes(previous => previous.map(item => item.id === id ? { id, value } : item))
              }}/></label>
            {times.length > 1 && <button type="button" className="medicines-time-remove"
              aria-label={t(`Remove time ${index + 1}`, `समय ${index + 1} हटाएँ`)}
              onClick={() => setTimes(previous => previous.filter(item => item.id !== id))}><X size={17} aria-hidden="true"/></button>}
          </div>)}
        </fieldset>
        {times.length < 6 && <button type="button" className="link" onClick={() => {
          const id = nextTimeId.current++
          setTimes(previous => [...previous, { id, value: '' }])
        }}><Plus size={16} aria-hidden="true"/>{t('Add a time', 'एक समय जोड़ें')}</button>}
      </fieldset>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="medicines-form-actions">
        <button type="button" className="outline" onClick={onClose} disabled={busy}>{t('Cancel', 'रद्द करें')}</button>
        <button type="submit" className="primary" disabled={busy}>
          {t('Review reminder', 'रिमाइंडर की समीक्षा करें')}<ArrowRight size={17} aria-hidden="true"/>
        </button>
      </div>
    </form>}
  </MedicineDialog>
}

function StopDialog({ prescription, busy, onClose, fallbackFocus, onStop }: {
  prescription: Prescription, busy: boolean, onClose: () => void, fallbackFocus: () => void, onStop: () => Promise<boolean>,
}) {
  const t = useText()
  const [error, setError] = useState('')
  return <MedicineDialog title={t('Stop this reminder?', 'यह रिमाइंडर बंद करें?')} medicine={prescription.medicine}
    busy={busy} onClose={onClose} fallbackFocus={fallbackFocus}>
    <div className="medicines-dialog-content">
      <p>{t('Future reminders stop and dose history stays available. Keep following your doctor’s prescription.',
        'आने वाले रिमाइंडर बंद हो जाएँगे और खुराक का इतिहास दिखता रहेगा। डॉक्टर के पर्चे का पालन करते रहें।')}</p>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="medicines-form-actions">
        <button className="outline" disabled={busy} onClick={onClose}>{t('Keep reminder', 'रिमाइंडर जारी रखें')}</button>
        <button className="primary" disabled={busy} onClick={async () => {
          setError('')
          if (!await onStop()) setError(t('Couldn’t stop the reminder. Try again.', 'रिमाइंडर बंद नहीं हो सका। फिर कोशिश करें।'))
        }}><ActionLabel action="stop">{t('Stop reminder', 'रिमाइंडर बंद करें')}</ActionLabel></button>
      </div>
    </div>
  </MedicineDialog>
}
