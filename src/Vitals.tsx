import { Droplets, Footprints, HeartPulse, Moon } from 'lucide-react'
import type { Reading } from './api'
import './vitals.css'

const metrics = [
  { field: 'steps', title: 'Steps', unit: '', icon: Footprints },
  { field: 'heartRate', title: 'Heart rate', unit: 'bpm', icon: HeartPulse },
  { field: 'spo2', title: 'Blood oxygen', unit: '%', icon: Droplets },
  { field: 'sleepHours', title: 'Sleep', unit: 'h', icon: Moon },
] as const

export const timeIST = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short',
})

const source = { simulated: 'Simulated watch', bluetooth: 'Bluetooth monitor', csv: 'CSV export' }

export function Vitals({ readings, compact }: { readings: Reading[], compact?: boolean }) {
  const latest = readings[0]
  return <div className={compact ? 'vitals compact' : 'vitals'}>
    <dl aria-label="Latest health metrics">
      {metrics.map(({ field, title, unit, icon: Icon }) => {
        const value = latest?.[field]
        return <div key={field} className={field}>
          <dt><Icon size={17}/>{title}</dt>
          <dd>{value == null
            ? <span aria-label="No measurement">—</span>
            : <>{value.toLocaleString('en-IN')}<small>{unit}</small></>}</dd>
        </div>
      })}
    </dl>
    {latest ? <div className="vitals-source">{source[latest.source]} · <time dateTime={latest.measuredAt}>{timeIST.format(new Date(latest.measuredAt))} IST</time></div>
      : <p className="empty-metrics">No readings yet. Connect a heart rate monitor, import a CSV or try the simulated watch.</p>}
  </div>
}
