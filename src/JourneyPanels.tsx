import { useState } from 'react'
import {
  CalendarCheck2, Check, ChevronDown, Footprints, HeartHandshake, Info, Phone,
  ShieldCheck, Stethoscope, TrendingDown, Watch,
} from 'lucide-react'
import type { Journey } from './api'

export function Timeline({ journey, inCall }: { journey: Journey, inCall: boolean }) {
  const { stage, consent, recipient } = journey
  const primary = recipient === 'primary'
  const declined = consent === 'declined'
  const index = { ready: 0, consent: 1, waiting: 1, review: 2, replied: 3, complete: 4 }[stage]
  const steps = [
    { icon: Phone, title: 'Patient call',
      note: index > 0 ? 'Savita shared her concern' : inCall ? 'Listening to Savita' : 'Listen to Savita’s concern' },
    { icon: ShieldCheck, title: 'Consent & handoff',
      note: declined ? 'No sharing with Dr. Sen' : primary ? 'Sent to her usual doctor' :
        recipient ? 'Shared with permission' : stage === 'consent' ? 'Waiting for Savita’s decision' : 'Ask before sharing records' },
    { icon: Stethoscope, title: 'Clinician review',
      note: index > 2 ? 'Response received' : recipient ? 'Waiting for Dr. ' + (primary ? 'Rao' : 'Sen') :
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

export function CareTeam({ available }: { available: boolean }) {
  return (
    <section className="panel team">
      <h2>Care team</h2>
      {[
        { name: 'Dr. Meera Rao', role: 'Usual doctor', image: 'rao', away: !available },
        { name: 'Dr. Arjun Sen', role: 'Covering specialist', image: 'sen', away: false },
      ].map(({ name, role, image, away }) => (
        <div className="doctor" key={image}>
          <img src={'/' + image + '.webp'} alt="" width="48" height="48" />
          <div><h3>{name}</h3><p>{role}</p></div>
          <span className={'status ' + (away ? 'away' : '')}>{away ? 'Away' : 'Available'}</span>
        </div>
      ))}
    </section>
  )
}

const steps = [3200, 3650, 3400, 4250, 3340, 4100, 3500, 3720, 4050, 3410, 4150, 3670, 620, 620]
const formatDay = new Intl.DateTimeFormat('en-IN', { weekday: 'short', timeZone: 'Asia/Kolkata' })

function StepChart({ days }: { days: number }) {
  const [selected, setSelected] = useState<number | null>(null)
  const values = steps.slice(-days)
  const points = values.map((value, i) => ({
    x: i / (days - 1) * 420,
    y: 78 - value / 60,
    label: i === days - 1 ? 'Today' : formatDay.format(Date.now() - (days - i - 1) * 86400000),
    value,
  }))
  let path = 'M0 ' + points[0].y
  points.slice(1).forEach(({ x, y }, i) => {
    const mid = (x + points[i].x) / 2
    path += ` C${mid} ${points[i].y} ${mid} ${y} ${x} ${y}`
  })
  return (
    <div className="chart" role="group" aria-label="Morning steps per day" onMouseLeave={() => setSelected(null)}>
      <svg viewBox="0 0 420 85" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id="wash" x1="0" y1="0" x2="0" y2="1">
            <stop stopColor="#70c6b5" stopOpacity=".44" />
            <stop offset="1" stopColor="#9cd9cc" stopOpacity=".05" />
          </linearGradient>
        </defs>
        {[14, 44, 75].map(y => <path key={y} stroke="#dae3de" strokeDasharray="4 4" d={'M0 ' + y + ' h420'}/>)}
        <path fill="url(#wash)" d={path + ' V85 H0 Z'}/>
        <path fill="none" stroke="#168a76" strokeWidth="2.5" d={path} vectorEffect="non-scaling-stroke"/>
      </svg>
      {points.map(({ x, y, label, value }, i) => (
        <button key={i} className={'chart-day' + (i >= days - 2 ? ' low' : '')}
          style={{ left: (x / 420 * 100) + '%', width: (90 / (days - 1)) + '%' }}
          aria-label={label + ', ' + (days - 1 - i) + ' days ago, ' + value + ' steps'}
          onMouseEnter={() => setSelected(i)} onClick={() => setSelected(i)}
          onFocus={() => setSelected(i)} onBlur={() => setSelected(null)}>
          <span className="point" style={{ top: y + 'px' }}>
            {selected === i && <span className="tooltip">{value.toLocaleString('en-IN')} steps</span>}
          </span>
          <span>{days === 7 || i % 2 === 1 ? label : ''}</span>
        </button>
      ))}
    </div>
  )
}

export function Activity({ reported, custom }: { reported: boolean, custom: boolean }) {
  const [days, setDays] = useState(7)
  const normal = steps.slice(-days, -2)
  const avg = normal.reduce((total, value) => total + value, 0) / normal.length
  const note = custom
    ? 'Savita recorded her own message. Step counts alone can’t explain the change.'
    : reported ? 'Yesterday was foggy. Today, Savita had trouble getting out of bed.'
    : 'Two quieter mornings in a row. Only Savita can tell us why.'
  return (
    <section className="panel activity">
      <div className="between">
        <h2><Footprints size={22} />Morning activity</h2>
        <label className="range">
          Last {days} days <ChevronDown size={15}/>
          <select value={days} aria-label="Activity range" onChange={e => setDays(Number(e.target.value))}>
            <option value={7}>Last 7 days</option>
            <option value={14}>Last 14 days</option>
          </select>
        </label>
      </div>
      <div className="chart-row">
        <div className="measure">
          <span>Today</span>
          <div><strong>620</strong> steps</div>
          <span className="change"><TrendingDown size={16}/>{Math.round(100 - 62000 / avg)}% below usual</span>
        </div>
        <StepChart key={days} days={days}/>
      </div>
      <div className="insight">
        {reported ? <HeartHandshake size={18}/> : <Info size={17}/>}
        <span>{note}</span>
      </div>
    </section>
  )
}

export function DemoNote() {
  return <p className="demo-note"><Watch size={15}/> Simulated calls, clinicians and wearable data · Fictional patient</p>
}
