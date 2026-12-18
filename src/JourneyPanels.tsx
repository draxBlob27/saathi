import { useState } from 'react'
import {
  CalendarCheck2, Check, ChevronDown, Activity as Pulse, HeartHandshake, Info, Phone, UserRoundPlus,
  ShieldCheck, Stethoscope, TrendingDown, Watch,
} from 'lucide-react'
import { Vitals } from './Vitals'
import type { Journey, Reading } from './api'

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
        recipient ? 'Shared with permission' : stage === 'consent' ? 'Waiting for patient consent' : 'Ask before sharing records' },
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
        <span className="count">{index} of 4</span>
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

export function CareTeam({ journey, available, manage }: { journey: Journey, available: boolean, manage: () => void }) {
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
      <div className="doctor caretaker-link">
        <span className="initials"><HeartHandshake size={22}/></span>
        {caretaker ? <>
          <div><h3>{caretaker.name}</h3><p>Caretaker · {caretaker.relationship}</p></div>
          <button onClick={manage} className="link">Manage</button>
        </> : <button className="link" onClick={manage}><UserRoundPlus size={16}/> Add caretaker</button>}
      </div>
    </section>
  )
}

const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' })
const weekday = new Intl.DateTimeFormat('en-IN', { weekday: 'short', timeZone: 'Asia/Kolkata' })

function dailySteps(readings: Reading[], days: number) {
  // The newest measurement for a day wins. Missing days stay empty.
  const map = new Map<string, number>()
  for (const reading of readings) {
    const day = dayFormat.format(new Date(reading.measuredAt))
    if (reading.steps !== null && !map.has(day)) map.set(day, reading.steps)
  }
  return Array.from({ length: days }, (_, i) => {
    const date = Date.now() - (days - 1 - i) * 86400000
    return { value: map.get(dayFormat.format(date)), label: i === days - 1 ? 'Today' : weekday.format(date) }
  })
}

function StepChart({ series }: { series: ReturnType<typeof dailySteps> }) {
  const [selected, setSelected] = useState<number | null>(null)
  const days = series.length
  const high = Math.max(100, ...series.map(day => day.value ?? 0))
  const points = series.map(({ value, label }, i) => ({
    x: i / (days - 1) * 420,
    y: 76 - (value ?? 0) * 65 / high, label, value,
  }))
  let path = ''
  let fill = ''
  let start = 0
  points.forEach(({ x, y, value }, i) => {
    if (value === undefined) return
    const prev = points[i - 1]
    if (prev?.value === undefined) {
      start = x
      path += ' M' + x + ' ' + y
      fill += ' M' + x + ' ' + y
    } else {
      const mid = (x + prev.x) / 2
      const curve = ` C${mid} ${prev.y} ${mid} ${y} ${x} ${y}`
      path += curve
      fill += curve
    }
    if (points[i + 1]?.value === undefined) fill += ' V85 H' + start + ' Z'
  })
  return (
    <div className="chart" role="group" aria-label="Steps per day" onMouseLeave={() => setSelected(null)}>
      <svg viewBox="0 0 420 85" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id="wash" x1="0" y1="0" x2="0" y2="1">
            <stop stopColor="#70c6b5" stopOpacity=".44" />
            <stop offset="1" stopColor="#9cd9cc" stopOpacity=".05" />
          </linearGradient>
        </defs>
        {[14, 44, 75].map(y => <path key={y} stroke="#dae3de" strokeDasharray="4 4" d={'M0 ' + y + ' h420'}/>)}
        <path fill="url(#wash)" d={fill}/>
        <path fill="none" stroke="#168a76" strokeWidth="2.5" d={path} vectorEffect="non-scaling-stroke"/>
      </svg>
      {points.map(({ x, y, label, value }, i) => (
        <button key={i} className={'chart-day' + (value !== undefined && value < high / 3 ? ' low' : '')}
          disabled={value === undefined}
          style={{ left: (x / 420 * 100) + '%', width: (90 / (days - 1)) + '%' }}
          aria-label={label + ', ' + (days - 1 - i) + ' days ago, ' + (value === undefined ? 'no reading' : value + ' steps')}
          onMouseEnter={() => setSelected(i)} onClick={() => setSelected(i)}
          onFocus={() => setSelected(i)} onBlur={() => setSelected(null)}>
          {value !== undefined && <span className="point" style={{ top: y + 'px' }}>
            {selected === i && <span className="tooltip">{value.toLocaleString('en-IN')} steps</span>}
          </span>}
          <span>{days === 7 || i % 2 === 1 ? label : ''}</span>
        </button>
      ))}
    </div>
  )
}

export function Activity({ journey, connect }: { journey: Journey, connect: () => void }) {
  const [days, setDays] = useState(7)
  const recent = dailySteps(journey.readings, 14)
  const series = recent.slice(-days)
  const history = series.slice(0, -2).flatMap(day => day.value ?? [])
  const avg = history.length ? history.reduce((total, value) => total + value, 0) / history.length : 0
  const today = series.at(-1)?.value
  const showStory = journey.patient.demo && journey.readings[0]?.source === 'simulated'
    && today === 620 && series.at(-2)?.value === 620
  const reported = journey.stage !== 'ready'
  const note = journey.customReport
    ? 'Savita recorded her own message. Step counts alone can’t explain the change.'
    : reported ? 'Yesterday was foggy. Today, Savita had trouble getting out of bed.'
    : 'Two quieter mornings in a row. Only Savita can tell us why.'
  return (
    <section className="panel activity">
      <div className="between">
        <h2><Pulse size={22}/>Health overview</h2>
        <button className="link" onClick={connect}><Watch size={17}/>Connect wearable</button>
      </div>
      <Vitals readings={journey.readings}/>
      {recent.some(day => day.value !== undefined) && <>
        <div className="between trend-head">
          <h3>Daily steps</h3>
          <label className="range">
            Last {days} days <ChevronDown size={15}/>
            <select value={days} aria-label="Activity range" onChange={e => setDays(Number(e.target.value))}>
              <option value={7}>Last 7 days</option>
              <option value={14}>Last 14 days</option>
            </select>
          </label>
        </div>
        {series.some(day => day.value !== undefined) ? <div className="chart-row">
          <div className="measure">
            <span>{showStory ? 'Today' : 'Daily average'}</span>
            {showStory ? <>
              <div><strong>{today}</strong> steps</div>
              {avg > today && <span className="change"><TrendingDown size={16}/>{Math.round(100 - today * 100 / avg)}% below usual</span>}
            </> : <div><strong>{averageSteps(series)}</strong> steps</div>}
          </div>
          <StepChart key={days} series={series}/>
        </div> : <p className="empty-metrics">No step readings in the last {days} days.</p>}
        {showStory && <div className="insight">
          {reported ? <HeartHandshake size={18}/> : <Info size={17}/>}
          <span>{note}</span>
        </div>}
      </>}
    </section>
  )
}

function averageSteps(series: ReturnType<typeof dailySteps>) {
  const values = series.flatMap(day => day.value ?? [])
  return Math.round(values.reduce((sum, v) => sum + v, 0) / values.length).toLocaleString('en-IN')
}

export function DemoNote() {
  return <p className="demo-note"><Watch size={15}/> Simulation · Use fictional data only · No medical or emergency services</p>
}
