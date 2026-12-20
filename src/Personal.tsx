import { useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import {
  BookHeart, CheckCircle2, ChevronDown, ClipboardCheck, FileText, HeartHandshake, History,
  Pencil, Phone, Pill, ShieldPlus, SlidersHorizontal, Stethoscope, UserRound, Watch,
} from 'lucide-react'
import type { HealthProfile, Journey } from './api'
import type { CareProps } from './CareSetup'
import { checkInAnswers } from './CheckIn'
import { useText } from './language'
import { ActionLabel } from './Progress'
import { metrics, sampleWearableLabel } from './Vitals'
import './personal.css'

type ProfileProps = CareProps & { setup: () => void, sharing: () => void, preferences: () => void }

export function Profile({ journey, busy, act, setup, sharing, preferences }: ProfileProps) {
  const t = useText()
  const { patient, doctor, caretaker } = journey
  return <div className="personal-page">
    <div className="page-head between personal-head">
      <h1>{t('My profile', 'मेरी प्रोफ़ाइल')}</h1>
      <button className="outline" disabled={busy} onClick={preferences}><SlidersHorizontal size={18}/>{t('Display preferences', 'डिस्प्ले सेटिंग्स')}</button>
    </div>
    <div className="personal-grid">
      <section className="panel personal-identity">
        {patient.demo ? <img width="80" height="80" src="/savita.webp" alt=""/>
          : <span className="personal-avatar"><UserRound size={32}/></span>}
        <div>
          <h2>{patient.name}</h2>
          <p>{patient.age} {t('years', 'वर्ष')} · {patient.city}</p>
        </div>
        {patient.history && <div className="personal-history">
          <h3>{t('Health history', 'स्वास्थ्य का इतिहास')}</h3>
          <p>{patient.demo ? t(patient.history, 'घुटने का ऑस्टियोआर्थराइटिस') : patient.history}</p>
        </div>}
      </section>

      <ProfileDetails key={journey.id} journey={journey} busy={busy} act={act}/>

      <section className="panel personal-team">
        <h2>{t('Care team', 'देखभाल टीम')}</h2>
        <div className="personal-member">
          {doctor.demo ? <img src="/rao.webp" alt="" width="48" height="48"/>
            : <span className="personal-avatar"><Stethoscope size={22}/></span>}
          <div>
            <h3>{doctor.name}</h3>
            <p>{t('Usual doctor', 'नियमित डॉक्टर')} · {doctor.demo ? t(doctor.specialty, 'सामान्य चिकित्सा') : doctor.specialty}</p>
            <p>{doctor.clinic}</p>
          </div>
        </div>
        <div className="personal-member">
          <img src="/sen.webp" alt="" width="48" height="48"/>
          <div><h3>{t('Dr. Arjun Sen', 'डॉ. अर्जुन सेन')}</h3>
            <p>{t('Covering specialist', 'वैकल्पिक विशेषज्ञ')}</p>
          </div>
        </div>
        <div className="personal-member">
          <span className="personal-avatar"><HeartHandshake size={22}/></span>
          <div>
            <h3>{caretaker?.name ?? t('No caretaker added', 'कोई देखभालकर्ता नहीं जोड़ा गया')}</h3>
            {caretaker && <p>{t('Caretaker', 'देखभालकर्ता')} · {caretaker.relationship}</p>}
            <button className="link" disabled={busy} onClick={sharing}>
              {caretaker ? t('Manage sharing', 'साझा करने के विकल्प') : t('Add caretaker', 'देखभालकर्ता जोड़ें')}
            </button>
          </div>
        </div>
        <button className="outline" disabled={busy} onClick={setup}>{t('Manage care team', 'देखभाल टीम बदलें')}</button>
      </section>
    </div>
  </div>
}

function ProfileDetails({ journey: { profile }, busy, act }: CareProps) {
  const t = useText()
  const [editing, setEditing] = useState<HealthProfile | null>()
  const [saved, setSaved] = useState(false)

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || changed || !editing) return
    const values = new FormData(event.currentTarget)
    const field = (key: keyof HealthProfile) => String(values.get(key) ?? '').trim()
    if (await act({ action: 'profile', profile: {
      allergies: field('allergies'), conditions: field('conditions'), medicines: field('medicines'),
      emergencyName: field('emergencyName'), emergencyPhone: field('emergencyPhone'),
    } })) {
      setEditing(null)
      setSaved(true)
    }
  }

  const health = [
    ['allergies', t('Allergies', 'एलर्जी')],
    ['conditions', t('Health conditions', 'स्वास्थ्य समस्याएँ')],
    ['medicines', t('Current medicines', 'वर्तमान दवाएँ')],
  ] as const
  const contact = [
    ['emergencyName', t('Contact name', 'संपर्क व्यक्ति का नाम')],
    ['emergencyPhone', t('Phone number', 'फ़ोन नंबर')],
  ] as const
  const changed = !!editing && [...health, ...contact].some(([key]) => editing[key] !== profile[key])
  const item = ([key, label]: readonly [keyof HealthProfile, string]) =>
    <div key={key}><dt>{label}</dt><dd>{profile[key] || <span>{t('Not added', 'नहीं जोड़ा गया')}</span>}</dd></div>

  return <section className="panel personal-details">
    <div className="between">
      <h2><BookHeart size={22}/>{t('Health details', 'स्वास्थ्य विवरण')}</h2>
      {!editing && <button className="outline" disabled={busy} autoFocus={editing === null}
        onClick={() => { setSaved(false); setEditing(profile) }}>
        <Pencil size={16}/>{t('Edit profile', 'प्रोफ़ाइल बदलें')}
      </button>}
    </div>
    <div role="status">{saved && <span><CheckCircle2 size={18}/>{t('Profile saved', 'प्रोफ़ाइल सहेजी गई')}</span>}</div>
    <form onSubmit={save} autoComplete="off">
      {editing ? <>
        <p>{t('All fields are optional. Use fictional details only.', 'सभी जानकारी वैकल्पिक है। केवल काल्पनिक विवरण भरें।')}</p>
        {health.map(([key, label]) => <label key={key}>{label}
          <textarea name={key} defaultValue={editing[key]} autoFocus={key === 'allergies'} disabled={busy} maxLength={500} rows={2}/>
        </label>)}
      </> : <dl>{health.map(item)}</dl>}
      <div className="personal-emergency">
        <h2><ShieldPlus size={22}/>{t('Emergency contact', 'आपातकालीन संपर्क')}</h2>
        <p>{t('Saving a contact here won’t make a call or turn on sharing.',
          'यहाँ संपर्क सहेजने से कोई कॉल नहीं जाएगी और जानकारी साझा नहीं होगी।')}</p>
        {editing ? <div className="personal-contact">
          {contact.map(([key, label]) => <label key={key}>{label}
            <input name={key} type={key === 'emergencyPhone' ? 'tel' : 'text'} defaultValue={editing[key]} disabled={busy}
              maxLength={key === 'emergencyPhone' ? 32 : 80}/>
          </label>)}
        </div> : <dl className="personal-contact">{contact.map(item)}</dl>}
      </div>
      {changed && <p role="alert">{t('This profile changed in another tab. Cancel and edit the updated profile.',
        'प्रोफ़ाइल दूसरे टैब में बदल गई है। रद्द करके नई प्रोफ़ाइल बदलें।')}</p>}
      {editing && <div className="action-row">
        <button className="outline" type="button" disabled={busy} onClick={() => setEditing(null)}>
          {t('Cancel', 'रद्द करें')}
        </button>
        <button className="primary" disabled={busy || changed}>
          <ActionLabel action="profile">{t('Save profile', 'प्रोफ़ाइल सहेजें')}</ActionLabel>
        </button>
      </div>}
    </form>
  </section>
}

const icons = { checkins: ClipboardCheck, readings: Watch, prescriptions: FileText, doses: Pill, calls: Phone }
type Kind = keyof typeof icons
type Entry = {
  id: string
  kind: Kind
  at: string
  title: string
  summary: string
  details: string[]
}

function timelineEntries(journey: Journey, t: ReturnType<typeof useText>) {
  const entries: Entry[] = []
  const locale = t('en-IN', 'hi-IN')
  const clock = new Intl.DateTimeFormat(locale, { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })
  const stamp = (at: string) => clock.format(new Date(at)) + ' IST'
  for (const check of journey.checkIns) {
    const answers = checkInAnswers(check, t)
    entries.push({
      id: check.id, kind: 'checkins', at: check.at, title: t('Daily check-in', 'दैनिक हालचाल'),
      summary: answers.slice(0, 2).join(' · '),
      details: [...answers, check.note && t('Note', 'नोट') + ' · ' + check.note],
    })
  }
  const sources = {
    simulated: t(...sampleWearableLabel), csv: t('CSV import', 'CSV फ़ाइल'),
    bluetooth: t('Bluetooth monitor', 'ब्लूटूथ मॉनिटर'),
  }
  for (const reading of journey.readings) {
    const values = metrics.flatMap(metric => {
      const value = reading[metric.field]
      if (value === null) return []
      const unit = t(metric.unit, metric.unitHi)
      const quantity = value.toLocaleString(locale) + (unit === '%' ? '' : ' ') + unit
      return [{ quantity, label: t(metric.title, metric.titleHi) }]
    })
    entries.push({
      id: reading.measuredAt, kind: 'readings', at: reading.measuredAt, title: sources[reading.source],
      summary: values.slice(0, 2).map(value => value.quantity).join(' · '),
      details: values.map(value => value.label + ' · ' + value.quantity),
    })
  }
  for (const rx of journey.prescriptions) {
    entries.push({
      id: rx.id, kind: 'prescriptions', at: rx.at, title: t('Prescription', 'पर्चा') + ' · ' + rx.medicine,
      summary: rx.doctor,
      details: [
        t('Dosage', 'खुराक') + ' · ' + rx.dosage, t('Frequency', 'कितनी बार') + ' · ' + rx.frequency,
        t('Duration', 'अवधि') + ' · ' + rx.duration,
        rx.instructions && t('Instructions', 'निर्देश') + ' · ' + rx.instructions,
      ],
    })
  }
  const prescriptions = new Map(journey.prescriptions.map(rx => [rx.id, rx]))
  const schedules = new Map(journey.schedules.map(s => [s.id, prescriptions.get(s.prescriptionId)]))
  const outcomes = {
    taken: t('Dose taken', 'खुराक ली'), skipped: t('Dose skipped', 'खुराक छोड़ी'),
    snoozed: t('Reminder snoozed', 'रिमाइंडर टाला'),
  }
  for (const dose of journey.doses) {
    const rx = schedules.get(dose.scheduleId)
    entries.push({
      id: dose.scheduleId + dose.dueAt, kind: 'doses', at: dose.at, title: outcomes[dose.status],
      summary: rx ? rx.medicine + ' · ' + rx.dosage : t('Medicine reminder', 'दवा का रिमाइंडर'),
      details: [
        t('Scheduled dose', 'तय समय') + ' · ' + stamp(dose.dueAt),
        dose.snoozedUntil ? t('Snoozed until', 'अगला रिमाइंडर') + ' · ' + stamp(dose.snoozedUntil) : '',
      ],
    })
  }
  const calls = {
    report: [t('Call received', 'कॉल आई'), 'आपने साथी को अपनी परेशानी बताई।'],
    grant: [t('Sharing approved', 'साझा करने की अनुमति मिली'), 'आपने वैकल्पिक डॉक्टर के साथ कॉल साझा करने की अनुमति दी।'],
    decline: [t('Sharing declined', 'साझा करने से इनकार'), 'आपने अपने नियमित डॉक्टर की प्रतीक्षा करने का निर्णय लिया।'],
    return: [t('Usual doctor returned', 'नियमित डॉक्टर वापस आए'), 'आपके नियमित डॉक्टर आपका अनुरोध देखने के लिए वापस आए।'],
    reply: [t('Clinician replied', 'डॉक्टर ने जवाब दिया'), 'डॉक्टर ने आपके अनुरोध का जवाब दिया।'],
    finish: [t('Callback completed', 'वापसी कॉल पूरी हुई'), 'साथी ने डॉक्टर का जवाब बताया और अगली बातचीत का समय तय किया।'],
  }
  for (const event of journey.milestones) {
    const [title, hindi] = calls[event.kind]
    const current = event.journeyId === journey.id
    entries.push({
      id: event.id, kind: 'calls', at: event.at, title,
      summary: current ? t('Current call', 'वर्तमान कॉल') : t('Previous call', 'पिछली कॉल'),
      details: [
        t(event.detail, hindi),
        current && event.kind === 'finish' && journey.followUpAt
          ? t('Follow-up', 'अगली बातचीत') + ' · ' + stamp(journey.followUpAt) : '',
      ],
    })
  }

  // Preserve the order of events recorded within one millisecond by the server.
  return entries.sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || b.at.localeCompare(a.at))
}

export function HealthTimeline({ journey }: { journey: Journey }) {
  const t = useText()
  const [filter, setFilter] = useState<Kind | 'all'>('all')
  const [oldest, setOldest] = useState(false)
  const [limit, setLimit] = useState(10)
  const entries = useMemo(() => timelineEntries(journey, t), [journey, t])
  const matching = entries.filter(entry => filter === 'all' || entry.kind === filter)
  if (oldest) matching.reverse()
  const filters = {
    all: t('All', 'सभी'), checkins: t('Check-ins', 'हालचाल'), readings: t('Readings', 'रीडिंग'),
    prescriptions: t('Prescriptions', 'पर्चे'), doses: t('Doses', 'खुराक'), calls: t('Calls', 'कॉल'),
  }
  const date = new Intl.DateTimeFormat(t('en-IN', 'hi-IN'),
    { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })

  return <section className="panel health-history" aria-labelledby="health-history-heading">
    <div className="between">
      <h2 id="health-history-heading"><History size={22}/>{t('Health timeline', 'स्वास्थ्य का क्रमवार विवरण')}</h2>
      <select aria-label={t('Timeline order', 'समय का क्रम')} value={oldest ? 'asc' : 'desc'}
        onChange={e => { setOldest(e.target.value === 'asc'); setLimit(10) }}>
        <option value="desc">{t('Newest first', 'नवीनतम पहले')}</option>
        <option value="asc">{t('Oldest first', 'पुराने पहले')}</option>
      </select>
    </div>
    <div className="history-filters" role="group" aria-label={t('Filter timeline', 'विवरण छाँटें')}>
      {(Object.keys(filters) as (keyof typeof filters)[]).map(key =>
        <button key={key} aria-pressed={key === filter} onClick={() => { setFilter(key); setLimit(10) }}>
          {filters[key]}
        </button>)}
    </div>
    <p role="status">{matching.length
      ? t(`Showing ${Math.min(limit, matching.length)} of ${matching.length} · All times IST`,
        `${matching.length} में से ${Math.min(limit, matching.length)} · भारतीय समय`)
      : filter !== 'all' ? t('No entries in this category yet.', 'इस श्रेणी में अभी कोई जानकारी नहीं है।')
      : t('Your check-ins, readings, prescriptions, doses and calls will appear here.',
        'आपके हालचाल, रीडिंग, पर्चे, खुराक और कॉल यहाँ दिखेंगे।')}</p>
    <ol>
      {matching.slice(0, limit).map(entry => {
        const Icon = icons[entry.kind]
        return <li key={entry.kind + entry.id}>
          <details>
            <summary>
              <span className={'history-icon ' + entry.kind}><Icon size={20}/></span>
              <span className="history-caption"><strong>{entry.title}</strong><span>{entry.summary}</span></span>
              <time dateTime={entry.at}>{date.format(new Date(entry.at))}</time>
              <ChevronDown size={19}/>
            </summary>
            <div className="history-details">
              {entry.details.map((detail, i) => detail && <p key={i}>{detail}</p>)}
            </div>
          </details>
        </li>
      })}
    </ol>
    {limit < matching.length && <button className="outline" onClick={() => setLimit(limit + 10)}>
      {t('Show more', 'और दिखाएँ')}<ChevronDown size={16}/>
    </button>}
  </section>
}
