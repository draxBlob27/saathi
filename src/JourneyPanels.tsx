import { useState } from 'react'
import {
  CalendarCheck2, Check, ChevronRight, Activity as Pulse, HeartHandshake, Info, Phone,
  ShieldCheck, Stethoscope, Watch,
} from 'lucide-react'
import { dailyValues, metrics, Trend, Vitals } from './Vitals'
import type { Journey } from './api'

export function Timeline({ journey, inCall }: { journey: Journey, inCall: boolean }) {
  const { stage, consent, recipient } = journey
  const primary = recipient === 'primary'
  const waitingFor = primary ? 'Waiting for the usual doctor' : 'Waiting for Dr. Sen'
  const declined = consent === 'declined'
  const index = { ready: 0, consent: 1, waiting: 1, review: 2, replied: 3, complete: 4 }[stage]
  const steps = [
    { icon: Phone, title: 'Patient call',
      note: index > 0 ? 'Patient shared a concern' : inCall ? 'Listening to the patient' : 'Listen to the patient’s concern' },
    { icon: ShieldCheck, title: 'Consent & handoff',
      note: declined ? 'No sharing with Dr. Sen' : primary ? 'Sent to the usual doctor' :
        recipient ? 'Shared with permission' : stage === 'consent' ? 'Patient decides who can review' : 'Ask before sharing records' },
    { icon: Stethoscope, title: 'Clinician review',
      note: index > 2 ? 'Response received' : recipient ? waitingFor :
        'Get a response from a doctor' },
    { icon: CalendarCheck2, title: 'Callback & follow-up',
      note: index === 4 ? 'Check-in scheduled' : 'Relay next steps in Hindi' },
  ]
  return (
    <section className="panel timeline">
      <div className="between">
        <h2>Care timeline</h2>
        <span className="count">
          <span className="segments" aria-hidden="true">
            {steps.map(({ title }, i) => <i key={title} className={i < index ? 'filled' : ''}/>)}
          </span>
          {index} of 4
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
  const { doctor, caretaker } = journey
  return (
    <section className="panel team">
      <h2>Care team</h2>
      {[
        { name: doctor.name, role: 'Usual doctor', image: doctor.demo ? 'rao' : '', away: !available },
        { name: 'Dr. Arjun Sen', role: 'Covering specialist', image: 'sen', away: false },
      ].map(({ name, role, image, away }) => (
        <div className="doctor" key={image}>
          {image ? <img src={'/' + image + '.webp'} alt="" width="48" height="48" />
            : <span className="initials"><Stethoscope size={22}/></span>}
          <div><h3>{name}</h3><p>{role}</p></div>
          <span className={'status ' + (away ? 'away' : '')}>{away ? 'Away' : 'Available'}</span>
        </div>
      ))}
      <button className="caretaker-link" disabled={busy} onClick={manage} aria-label={caretaker ? 'Manage' : 'Add caretaker'}>
        <span className="initials"><HeartHandshake size={23}/></span>
        <span>
          <strong>{caretaker ? caretaker.name : 'Add caretaker'}</strong>
          <span>{caretaker ? 'Caretaker · ' + caretaker.relationship : 'Share daily reports or urgent alerts'}</span>
        </span>
        {caretaker ? <b>Manage</b> : <ChevronRight size={19}/>}
      </button>
    </section>
  )
}

export function Activity({ journey, busy, connect }: { journey: Journey, busy: boolean, connect: () => void }) {
  const [days, setDays] = useState(7)
  const [metric, select] = useState<typeof metrics[number]>(metrics[0])
  const series = dailyValues(journey.readings, metric, days)
  const values = series.flatMap(day => day.value ?? [])
  const average = values.length ? (values.reduce((sum, value) => sum + value, 0) / values.length)
    .toLocaleString('en-IN', { maximumFractionDigits: metric.field === 'steps' ? 0 : 1 }) : null
  const showStory = metric.field === 'steps' && journey.patient.demo && journey.readings[0]?.source === 'simulated'
    && series.at(-1)?.value === 620 && series.at(-2)?.value === 620
  const reported = journey.stage !== 'ready'
  const note = journey.customReport
    ? 'Savita recorded her own message. Step counts alone can’t explain the change.'
    : reported ? 'Yesterday was foggy. Today, Savita had trouble getting out of bed.'
    : 'Two quieter mornings in a row. Only Savita can tell us why.'
  return (
    <section className="panel activity">
      <div className="between">
        <h2><Pulse size={22}/>Health overview</h2>
        <button className="link" disabled={busy} onClick={connect}><Watch size={17}/>Connect wearable</button>
      </div>
      <Vitals readings={journey.readings} metric={metric} select={select}/>
      {journey.readings.length > 0 && <div id="metric-trend" className={metric.field}>
        <div className="between trend-head">
          <h3>{metric.field === 'steps' ? 'Daily steps' : metric.title + ' trend'}</h3>
          <div className="range" role="group" aria-label="Activity range">
            {[7, 14].map(range => <button key={range} aria-pressed={days === range}
              onClick={() => setDays(range)}>{range} days</button>)}
          </div>
        </div>
        {values.length ? <div className="chart-row">
          <div className="measure">
            <span>Daily average</span>
            <div><strong>{average}</strong> {metric.unit}</div>
            <span>{values.length} of {days} days recorded</span>
          </div>
          <Trend key={metric.field + days} series={series} metric={metric}/>
        </div> : <p className="empty-metrics">No {metric.title.toLowerCase()} readings in the last {days} days.</p>}
        {showStory && <div className="insight">
          {reported ? <HeartHandshake size={18}/> : <Info size={17}/>}
          <span>{note}</span>
        </div>}
      </div>}
    </section>
  )
}

export function DemoNote() {
  return <p className="demo-note"><Watch size={15}/> Simulation · Use fictional data only · No medical or emergency services</p>
}
