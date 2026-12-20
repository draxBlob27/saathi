import { useId, useState } from 'react'
import { Droplets, Footprints, HeartPulse, Moon, Watch } from 'lucide-react'
import type { Reading } from './api'
import { useText } from './language'
import './vitals.css'

export const metrics = [
  { field: 'steps', title: 'Steps', titleHi: 'कदम', unit: 'steps', unitHi: 'कदम', icon: Footprints, minSpan: 100 },
  { field: 'heartRate', title: 'Heart rate', titleHi: 'हृदय गति', unit: 'bpm', unitHi: 'bpm', icon: HeartPulse, minSpan: 30 },
  { field: 'spo2', title: 'Blood oxygen', titleHi: 'रक्त में ऑक्सीजन', unit: '%', unitHi: '%', icon: Droplets, minSpan: 10 },
  { field: 'sleepHours', title: 'Sleep', titleHi: 'नींद', unit: 'h', unitHi: 'घंटे', icon: Moon, minSpan: 5 },
] as const

type Metric = typeof metrics[number]
const zone = { timeZone: 'Asia/Kolkata' }
export const timeIST = new Intl.DateTimeFormat('en-IN', { ...zone, dateStyle: 'medium', timeStyle: 'short' })
const hindiTimeIST = new Intl.DateTimeFormat('hi-IN', { ...zone, dateStyle: 'medium', timeStyle: 'short' })
const calendarDay = new Intl.DateTimeFormat('en-CA', zone)
const chartDates = {
  en: {
    weekday: new Intl.DateTimeFormat('en-IN', { ...zone, weekday: 'short' }),
    date: new Intl.DateTimeFormat('en-IN', { ...zone, day: 'numeric', month: 'short' }),
    today: 'Today',
  },
  hi: {
    weekday: new Intl.DateTimeFormat('hi-IN', { ...zone, weekday: 'short' }),
    date: new Intl.DateTimeFormat('hi-IN', { ...zone, day: 'numeric', month: 'short' }),
    today: 'आज',
  },
}
export const sampleWearableLabel = ['Sample wearable data', 'स्वास्थ्य डिवाइस के नमूना माप'] as const
const sources: Record<Reading['source'], readonly [string, string]> = {
  simulated: sampleWearableLabel,
  bluetooth: ['Bluetooth monitor', 'ब्लूटूथ मॉनिटर'],
  csv: ['CSV export', 'CSV फ़ाइल'],
}

export function dailyValues(readings: Reading[], metric: Metric, days: number, language: keyof typeof chartDates = 'en') {
  // Readings arrive newest first. Keep the last measurement of each day in India.
  const lastReading = new Map<string, Reading>()
  for (const reading of readings) {
    const day = calendarDay.format(new Date(reading.measuredAt))
    if (reading[metric.field] !== null && !lastReading.has(day)) lastReading.set(day, reading)
  }
  const now = Date.now()
  const labels = chartDates[language]
  return Array.from({ length: days }, (_, i) => {
    const date = now - (days - 1 - i) * 86400000
    const reading = lastReading.get(calendarDay.format(date))
    return {
      value: reading?.[metric.field] ?? undefined,
      source: reading?.source,
      label: i === days - 1 ? labels.today : labels.weekday.format(date),
      date: labels.date.format(date),
    }
  })
}

type Series = ReturnType<typeof dailyValues>

function plot(series: Series, metric: Metric) {
  const values = series.flatMap(day => day.value ?? [])
  const min = Math.min(...values)
  const max = Math.max(...values)
  // Keep small variations (especially 1% oxygen changes) in perspective.
  const span = Math.max(metric.minSpan, max - min)
  const ceiling = metric.field === 'spo2' ? 100 : metric.field === 'sleepHours' ? 24 : Infinity
  const low = metric.field === 'steps' ? 0 : Math.max(0, Math.min(ceiling - span, Math.floor((max + min - span) / 2)))
  const high = Math.max(low + span, max)
  const points = series.map(({ value, label, date }, i) => ({
    x: i / (series.length - 1) * 420,
    y: value === undefined ? 76 : 76 - (value - low) * 65 / (high - low),
    label, date, value,
  }))
  // Start a fresh path after a missing day. Never imply a reading in the gap.
  let line = ''
  let area = ''
  let start = 0
  points.forEach(({ x, y, value }, i) => {
    if (value === undefined) return
    const prev = points[i - 1]
    if (prev?.value === undefined) {
      start = x
      line += ' M' + x + ' ' + y
      area += ' M' + x + ' ' + y
    } else {
      const mid = (x + prev.x) / 2
      const curve = ` C${mid} ${prev.y} ${mid} ${y} ${x} ${y}`
      line += curve
      area += curve
    }
    if (points[i + 1]?.value === undefined) area += ' V85 H' + start + ' Z'
  })
  return { line, area, points, low, high }
}

export function Trend({ series, metric, mini = false }: { series: Series, metric: Metric, mini?: boolean }) {
  const t = useText()
  const [selected, setSelected] = useState<number | null>(null)
  const gradient = useId()
  if (!series.some(day => day.value !== undefined)) return null
  const { points, line, area, low, high } = plot(series, metric)
  const days = series.length
  const tickInterval = days === 14 ? 2 : 1
  const graph = <svg viewBox="0 0 420 85" preserveAspectRatio="none" aria-hidden="true">
    <defs>
      <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
        <stop stopColor="currentColor" stopOpacity={mini ? .24 : .2}/>
        <stop offset="1" stopColor="currentColor" stopOpacity=".01"/>
      </linearGradient>
    </defs>
    {!mini && [11, 44, 76].map(y => <path key={y} stroke="var(--line)" strokeDasharray="4 4" d={'M0 ' + y + ' h420'}/>)}
    <path fill={'url(#' + gradient + ')'} d={area}/>
    <path fill="none" stroke="currentColor" strokeWidth={mini ? 1.8 : 2.5} d={line} vectorEffect="non-scaling-stroke"/>
  </svg>
  if (mini) return <span className="spark" aria-hidden="true">{graph}</span>

  return <div className="chart" role="group" aria-label={t(metric.title + ' per day', metric.titleHi + ' का दैनिक माप')} onMouseLeave={() => setSelected(null)}>
    <span className="axis" aria-hidden="true"><span>{high.toLocaleString('en-IN')}</span><span>{low.toLocaleString('en-IN')}</span></span>
    {graph}
    {points.map(({ x, y, label, value, date }, i) => {
      const daysAgo = days - 1 - i
      const formatted = value === undefined ? t('No reading', 'कोई माप नहीं') : value.toLocaleString('en-IN') + ' ' + t(metric.unit, metric.unitHi)
      return <button key={date} className="chart-day" disabled={value === undefined}
        style={{ left: (x / 420 * 100) + '%', width: (90 / (days - 1)) + '%' }}
        aria-label={label + ', ' + date + ', ' + formatted}
        onMouseEnter={() => setSelected(i)} onClick={() => setSelected(i)}
        onFocus={() => setSelected(i)} onBlur={() => setSelected(null)}>
        {value !== undefined && <span className="point" style={{ top: y + 'px' }}>
          {selected === i && <span className="tooltip">{date} · {formatted}</span>}
        </span>}
        {daysAgo % tickInterval === 0 &&
          <span className={daysAgo % (tickInterval * 2) ? 'minor-tick' : undefined}>{label}</span>}
      </button>
    })}
  </div>
}

type Options = { compact: true } | { compact?: false, metric: Metric, select: (metric: Metric) => void }

export function Vitals({ readings, ...options }: { readings: Reading[] } & Options) {
  const t = useText()
  const latest = readings[0]
  return <div className={options.compact ? 'vitals compact' : 'vitals'}>
    <div className="metric-grid" role="group" aria-label={t('Latest health metrics', 'स्वास्थ्य के नवीनतम माप')}>
      {metrics.map(metric => {
        const { field, title, titleHi, unit, unitHi, icon: Icon } = metric
        const value = latest?.[field]
        const content = <>
          <span className="metric-label"><Icon size={18}/>{t(title, titleHi)}</span>
          <span className="metric-value">{value == null
            ? <span aria-label={t('No measurement', 'कोई माप नहीं')}>—</span>
            : <>{value.toLocaleString('en-IN')}{field !== 'steps' && <small>{t(unit, unitHi)}</small>}</>}</span>
        </>
        if (options.compact || !latest) return <div key={field} className={field}>{content}</div>
        const week = dailyValues(readings, metric, 7)
        return <button key={field} className={field} aria-pressed={field === options.metric.field}
          onClick={() => options.select(metric)} aria-controls="metric-trend">
          {content}
          {week.some((d, i) => d.value !== undefined && week[i + 1]?.value !== undefined) &&
            <Trend series={week} metric={metric} mini/>}
        </button>
      })}
    </div>
    {latest ? <div className="vitals-source">
      <Watch size={14}/>{t(...sources[latest.source])} · <time dateTime={latest.measuredAt}>{t(timeIST.format(new Date(latest.measuredAt)) + ' IST', hindiTimeIST.format(new Date(latest.measuredAt)) + ' भारतीय समय')}</time>
    </div> : <p className="empty-metrics">{t('No readings yet. Connect a heart rate monitor, import a CSV or try a sample reading.', 'अभी कोई माप नहीं है। हृदय गति मॉनिटर जोड़ें, CSV फ़ाइल आयात करें या नमूना माप आज़माएँ।')}</p>}
  </div>
}
