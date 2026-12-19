import { useContext, useState } from 'react'
import {
  CalendarCheck2, Check, ChevronRight, Activity as Pulse, HeartHandshake, Info, Phone,
  ShieldCheck, Stethoscope, Watch,
} from 'lucide-react'
import { dailyValues, metrics, Trend, Vitals } from './Vitals'
import type { Journey } from './api'
import { LanguageContext, useText } from './language'

export function Timeline({ journey, inCall }: { journey: Journey, inCall: boolean }) {
  const t = useText()
  const { stage, consent, recipient } = journey
  const primary = recipient === 'primary'
  const waitingFor = primary ? t('Waiting for the usual doctor', 'नियमित डॉक्टर के जवाब का इंतज़ार') : t('Waiting for Dr. Sen', 'डॉ. सेन के जवाब का इंतज़ार')
  const declined = consent === 'declined'
  const index = { ready: 0, consent: 1, waiting: 1, review: 2, replied: 3, complete: 4 }[stage]
  const steps = [
    { icon: Phone, title: t('Patient call', 'मरीज़ की कॉल'),
      note: index > 0 ? t('Patient shared a concern', 'मरीज़ ने अपनी परेशानी बताई')
        : inCall ? t('Listening to the patient', 'मरीज़ की बात सुन रहे हैं') : t('Listen to the patient’s concern', 'मरीज़ की परेशानी सुनें') },
    { icon: ShieldCheck, title: t('Consent & handoff', 'सहमति और डॉक्टर से संपर्क'),
      note: declined ? t('No sharing with Dr. Sen', 'डॉ. सेन के साथ रिकॉर्ड साझा नहीं किए')
        : primary ? t('Sent to the usual doctor', 'नियमित डॉक्टर को भेजा')
        : recipient ? t('Shared with permission', 'सहमति से साझा किया')
        : stage === 'consent' ? t('Patient decides who can review', 'मरीज़ तय करेंगे कि रिकॉर्ड कौन देख सकता है')
        : t('Ask before sharing records', 'रिकॉर्ड साझा करने से पहले पूछें') },
    { icon: Stethoscope, title: t('Clinician review', 'डॉक्टर की समीक्षा'),
      note: index > 2 ? t('Response received', 'जवाब मिला') : recipient ? waitingFor : t('Get a response from a doctor', 'डॉक्टर से जवाब लें') },
    { icon: CalendarCheck2, title: t('Callback & follow-up', 'वापसी कॉल और अगली बातचीत'),
      note: index === 4 ? t('Check-in scheduled', 'अगली बातचीत तय है') : t('Relay next steps in Hindi', 'आगे के कदम हिंदी में बताएँ') },
  ]
  return (
    <section className="panel timeline">
      <div className="between">
        <h2>{t('Care timeline', 'देखभाल के चरण')}</h2>
        <span className="count">
          <span className="segments" aria-hidden="true">
            {steps.map(({ title }, i) => <i key={title} className={i < index ? 'filled' : ''}/>)}
          </span>
          {t(`${index} of 4`, `4 में से ${index}`)}
        </span>
      </div>
      <ol>
        {steps.map(({ icon: Icon, title, note }, i) => (
          <li key={title} className={i < index ? 'done' : i === index ? 'current' : ''}
            aria-current={i === index ? 'step' : undefined}>
            <span className="node">{i < index ? <Check size={19}/> : <Icon size={19}/>}</span>
            <div>
              <h3>{title}</h3>
              <p>{note}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  )
}

export function CareTeam({ journey, busy, available, manage }: { journey: Journey, busy: boolean, available: boolean, manage: () => void }) {
  const t = useText()
  const { doctor, caretaker } = journey
  return (
    <section className="panel team">
      <h2>{t('Care team', 'देखभाल टीम')}</h2>
      {[
        { name: doctor.name, role: t('Usual doctor', 'नियमित डॉक्टर'), image: doctor.demo ? 'rao' : '', away: !available },
        { name: 'Dr. Arjun Sen', role: t('Covering specialist', 'वैकल्पिक विशेषज्ञ'), image: 'sen', away: false },
      ].map(({ name, role, image, away }) => (
        <div className="doctor" key={image}>
          {image ? <img src={'/' + image + '.webp'} alt="" width="48" height="48" />
            : <span className="initials"><Stethoscope size={22}/></span>}
          <div><h3>{name}</h3><p>{role}</p></div>
          <span className={'status ' + (away ? 'away' : '')}>{away ? t('Away', 'अनुपलब्ध') : t('Available', 'उपलब्ध')}</span>
        </div>
      ))}
      <button className="caretaker-link" disabled={busy} onClick={manage} aria-label={caretaker ? t('Manage', 'प्रबंधित करें') : t('Add caretaker', 'देखभालकर्ता जोड़ें')}>
        <span className="initials"><HeartHandshake size={23}/></span>
        <span>
          <strong>{caretaker ? caretaker.name : t('Add caretaker', 'देखभालकर्ता जोड़ें')}</strong>
          <span>{caretaker ? t('Caretaker', 'देखभालकर्ता') + ' · ' + caretaker.relationship : t('Share daily reports or urgent alerts', 'दैनिक रिपोर्ट या ज़रूरी अलर्ट साझा करें')}</span>
        </span>
        {caretaker ? <b>{t('Manage', 'प्रबंधित करें')}</b> : <ChevronRight size={19}/>}
      </button>
    </section>
  )
}

export function Activity({ journey, busy, connect }: { journey: Journey, busy: boolean, connect: () => void }) {
  const t = useText()
  const language = useContext(LanguageContext)
  const [days, setDays] = useState(7)
  const [metric, select] = useState<typeof metrics[number]>(metrics[0])
  const series = dailyValues(journey.readings, metric, days, language)
  const values = series.flatMap(day => day.value ?? [])
  const average = values.length ? (values.reduce((sum, value) => sum + value, 0) / values.length)
    .toLocaleString('en-IN', { maximumFractionDigits: metric.field === 'steps' ? 0 : 1 }) : null
  const showStory = metric.field === 'steps' && journey.patient.demo && journey.readings[0]?.source === 'simulated'
    && series.at(-1)?.value === 620 && series.at(-2)?.value === 620
  const reported = journey.stage !== 'ready'
  const note = journey.customReport
    ? t('Savita recorded her own message. Step counts alone can’t explain the change.',
      'सविता ने अपना संदेश रिकॉर्ड किया। सिर्फ कदमों की गिनती से बदलाव की वजह पता नहीं चलती।')
    : reported ? t('Yesterday was foggy. Today, Savita had trouble getting out of bed.',
      'कल कोहरा था। आज सविता को बिस्तर से उठने में परेशानी हुई।')
    : t('Two quieter mornings in a row. Only Savita can tell us why.', 'लगातार दो सुबह सविता कम सक्रिय रहीं। इसकी वजह वही बता सकती हैं।')
  return (
    <section className="panel activity">
      <div className="between">
        <h2><Pulse size={22}/>{t('Health overview', 'स्वास्थ्य की झलक')}</h2>
        <button className="link" disabled={busy} onClick={connect}><Watch size={17}/>{t('Connect wearable', 'स्वास्थ्य डिवाइस जोड़ें')}</button>
      </div>
      <Vitals readings={journey.readings} metric={metric} select={select}/>
      {journey.readings.length > 0 && <div id="metric-trend" className={metric.field}>
        <div className="between trend-head">
          <h3>{metric.field === 'steps' ? t('Daily steps', 'रोज़ के कदम') : t(metric.title + ' trend', metric.titleHi + ' का रुझान')}</h3>
          <div className="range" role="group" aria-label={t('Activity range', 'गतिविधि की अवधि')}>
            {[7, 14].map(range => <button key={range} aria-pressed={days === range}
              onClick={() => setDays(range)}>{t(`${range} days`, `${range} दिन`)}</button>)}
          </div>
        </div>
        {values.length ? <div className="chart-row">
          <div className="measure">
            <span>{t('Daily average', 'दैनिक औसत')}</span>
            <div><strong>{average}</strong> {t(metric.unit, metric.unitHi)}</div>
            <span>{t(`${values.length} of ${days} days recorded`, `${days} में से ${values.length} दिन दर्ज हैं`)}</span>
          </div>
          <Trend key={metric.field + days} series={series} metric={metric}/>
        </div> : <p className="empty-metrics">{t(`No ${metric.title.toLowerCase()} readings in the last ${days} days.`,
          `पिछले ${days} दिनों में इस माप (${metric.titleHi}) की कोई रीडिंग दर्ज नहीं है।`)}</p>}
        {showStory && <div className="insight">
          {reported ? <HeartHandshake size={18}/> : <Info size={17}/>}
          <span>{note}</span>
        </div>}
      </div>}
    </section>
  )
}

export function DemoNote() {
  const t = useText()
  return <p className="demo-note"><Watch size={15}/> {t('Simulation · Use fictional data only · No medical or emergency services',
    'डेमो · सिर्फ काल्पनिक जानकारी इस्तेमाल करें · चिकित्सा या आपातकालीन सेवाएँ उपलब्ध नहीं हैं')}</p>
}
