import { ActionLabel, Progress } from './Progress'
import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft, Bluetooth as BluetoothIcon, Check, ChevronRight, Download, FileSpreadsheet,
  HeartPulse, ShieldCheck, Upload, Watch,
} from 'lucide-react'
import type { Reading } from './api'
import './wearables.css'

// Only the standard Bluetooth LE Heart Rate Service is requested.
type HeartRateCharacteristic = EventTarget & {
  value: DataView | null
  startNotifications(): Promise<unknown>
}
type Monitor = EventTarget & {
  name?: string
  gatt?: {
    connect(): Promise<{
      getPrimaryService(service: string): Promise<{
        getCharacteristic(name: string): Promise<HeartRateCharacteristic>
      }>
    }>
    disconnect(): void
  }
}
type Bluetooth = {
  requestDevice(options: { filters: { services: string[] }[] }): Promise<Monitor>
}

function heartRate(value: DataView | null) {
  if (!value || value.byteLength < 2) return
  const flags = value.getUint8(0)
  // Contact support set but contact not detected. Wait for a fresh reading.
  if ((flags & 6) === 4) return
  if ((flags & 1) && value.byteLength < 3) return
  return flags & 1 ? value.getUint16(1, true) : value.getUint8(1)
}

function readMonitor(bluetooth: Bluetooth, onStatus: (message: string) => void,
  onRate: (bpm: number, name: string) => void, onError: (message: string) => void) {
  let device: Monitor | undefined
  let sensor: HeartRateCharacteristic | undefined
  let timeout: number | undefined
  let stopped = false

  function stop() {
    if (stopped) return
    stopped = true
    window.clearTimeout(timeout)
    sensor?.removeEventListener('characteristicvaluechanged', receive)
    device?.removeEventListener('gattserverdisconnected', disconnected)
    device?.gatt?.disconnect()
  }
  function fail(message: string) {
    if (stopped) return
    stop()
    onError(message)
  }
  function disconnected() {
    fail('The monitor disconnected. Keep it nearby and try again.')
  }
  function receive() {
    if (stopped || !sensor) return
    const bpm = heartRate(sensor.value)
    if (!bpm || bpm < 20 || bpm > 250) return
    stop()
    onRate(bpm, device?.name || 'Heart rate monitor')
  }
  async function connect() {
    onStatus('Choose a heart rate monitor in the Bluetooth window.')
    device = await bluetooth.requestDevice({ filters: [{ services: ['heart_rate'] }] })
    if (stopped) return
    if (!device.gatt) return fail('This device does not support Bluetooth LE. Try a different monitor.')
    onStatus('Connecting to your monitor…')
    timeout = window.setTimeout(() => fail('No reading received. Check the fit and turn on heart rate broadcasting.'), 30000)
    device.addEventListener('gattserverdisconnected', disconnected)
    const server = await device.gatt.connect()
    if (stopped) return device.gatt.disconnect()
    const service = await server.getPrimaryService('heart_rate')
    if (stopped) return
    sensor = await service.getCharacteristic('heart_rate_measurement')
    if (stopped) return
    onStatus('Connected. Keep the sensor against your skin while it takes a reading.')
    sensor.addEventListener('characteristicvaluechanged', receive)
    await sensor.startNotifications()
  }
  connect().catch(error => {
    if (error.name === 'NotFoundError' && !device) fail('No monitor selected. Try again or import a CSV file.')
    else if (['SecurityError', 'NotAllowedError'].includes(error.name)) {
      fail('Bluetooth access was blocked. Check your browser permissions or import a CSV file.')
    } else fail('Couldn’t read the monitor. Check that it broadcasts Bluetooth heart rate and try again.')
  })
  return stop
}

const sources = {
  bluetooth: { name: 'Bluetooth monitor', icon: BluetoothIcon, hint: 'Read heart rate from a nearby sensor' },
  csv: { name: 'Import CSV', icon: FileSpreadsheet, hint: 'Review the latest reading in a wearable export' },
  simulated: { name: 'Simulated watch', icon: Watch, hint: 'Try a fictional reading without a device' },
}
const metrics = [
  { key: 'steps', label: 'Steps', unit: '', min: 0, max: 150000, aliases: ['steps', 'stepcount'] },
  { key: 'heartRate', label: 'Heart rate', unit: ' bpm', min: 20, max: 250, aliases: ['heartrate', 'bpm', 'heartratebpm'] },
  { key: 'spo2', label: 'SpO₂', unit: '%', min: 1, max: 100, aliases: ['spo2', 'oxygensaturation'] },
  { key: 'sleepHours', label: 'Sleep', unit: ' h', min: 0, max: 24, aliases: ['sleephours', 'sleephrs'] },
] as const
const timeFormat = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit',
})

// Accept a single line per snapshot and quoted fields such as "2,450".
function csvRow(line: string, row: number) {
  const cells: string[] = []
  const field = /(?:\s*"((?:[^"]|"")*)"\s*|([^,"]*)),/y
  const input = line + ','
  while (field.lastIndex < input.length) {
    const match = field.exec(input)
    if (!match) throw new Error(`Row ${row} has invalid CSV formatting. Check the quotes and commas.`)
    cells.push((match[1]?.replaceAll('""', '"') ?? match[2]).trim())
  }
  return cells
}

function readTime(raw: string, row: number) {
  const day = raw.slice(0, 10)
  const timestamp = /^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,6})?)?(?:Z|[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00))$/
  const date = new Date(raw)
  if (!timestamp.test(raw) || !Number.isFinite(date.getTime()) || date.getUTCFullYear() < 1 ||
      new Date(day).toISOString().slice(0, 10) !== day) {
    throw new Error(`Row ${row} needs a valid date, time and time zone, like 2026-01-15T08:00:00+05:30.`)
  }
  if (date.getTime() > Date.now()) throw new Error(`Row ${row} is in the future. Check the date and time zone.`)
  return date.toISOString()
}

function parseExport(text: string) {
  const lines = text.trim().split(/\r\n?|\n/)
  const headers = csvRow(lines[0], 1).map(h => h.toLowerCase().replace(/[ _()%-]/g, ''))
  function column(names: readonly string[]) {
    const matches = headers.flatMap((h, i) => names.includes(h) ? [i] : [])
    if (matches.length > 1) throw new Error(`Use only one ${names[0]} column.`)
    return matches[0] ?? -1
  }
  const time = column(['measuredat', 'timestamp', 'datetime', 'date'])
  const columns = metrics.map(metric => ({ ...metric, index: column(metric.aliases) }))
  if (time < 0 || !columns.some(c => c.index >= 0)) {
    throw new Error('Include measuredAt and at least one of steps, heartRate, spo2 or sleepHours.')
  }

  let latest: Reading | undefined
  let duplicate = false
  let count = 0
  for (let i = 1; i < lines.length; i++) {
    if (!lines[i].trim()) continue
    const row = i + 1
    const cells = csvRow(lines[i], row)
    if (cells.length !== headers.length) throw new Error(`Row ${row} should have ${headers.length} columns.`)
    const raw = cells[time]
    const daily = headers[time] === 'date' && /^\d{4}-\d\d-\d\d$/.test(raw)
    const measuredAt = readTime(daily ? raw + 'T00:00:00+05:30' : raw, row)
    const reading: Reading = { source: 'csv', measuredAt, steps: null, heartRate: null, spo2: null, sleepHours: null }
    let hasValue = false
    for (const { index, key, min, max } of columns) {
      const value = cells[index]
      if (!value) continue
      const grouped = key === 'steps' && /^\d{1,3},\d{3}$/.test(value)
      const normalized = grouped ? value.replace(',', '') : value
      const number = Number(normalized)
      if (!/^\d+(?:\.\d+)?$/.test(normalized) || number < min || number > max ||
          (key !== 'sleepHours' && !Number.isInteger(number))) {
        const kind = key === 'sleepHours' ? 'a number' : 'a whole number'
        throw new Error(`Row ${row} needs ${kind} from ${min} to ${max} for ${key}.`)
      }
      reading[key] = number
      hasValue = true
    }
    if (!hasValue) throw new Error(`Row ${row} has no measurements. Enter at least one value.`)
    if (!latest || latest.measuredAt < measuredAt) {
      latest = reading
      duplicate = false
    } else if (latest.measuredAt === measuredAt) duplicate = true
    count++
  }
  if (!latest) throw new Error('Add at least one reading below the CSV header.')
  if (duplicate) throw new Error('Multiple rows share the latest timestamp. Keep one reading for that time.')
  return { reading: latest, note: count === 1 ? 'One reading found.' : `Only the newest of ${count} readings will be saved.` }
}

const example = 'measuredAt,steps,heartRate,spo2,sleepHours\n2026-01-15T08:00:00+05:30,2450,76,98,7.5\n'
function ReadingSummary({ reading }: { reading: Reading }) {
  const label = reading.source === 'csv' ? 'CSV export' : sources[reading.source].name
  return <div className="wear-summary">
    <strong>{label}</strong>
    <time dateTime={reading.measuredAt}>{timeFormat.format(new Date(reading.measuredAt))} IST</time>
    <dl>
      {metrics.map(({ key, label, unit }) => {
        const value = reading[key]
        return value === null ? null : <div key={key}>
          <dt>{label}</dt><dd>{key === 'steps' ? value.toLocaleString('en-IN') : value}{unit}</dd>
        </div>
      })}
    </dl>
  </div>
}

function replacementNotice(saved: Reading[], reading: Reading) {
  if (!saved.length) return
  const simulated = reading.source === 'simulated'
  if (simulated !== (saved[0].source === 'simulated')) return simulated
    ? 'Syncing the simulated watch will replace all saved CSV and Bluetooth readings.'
    : 'Saving this reading will replace all simulated watch readings.'
  if (saved.some(r => Date.parse(r.measuredAt) === Date.parse(reading.measuredAt))) {
    return 'Saving will replace the reading at this same time.'
  }
  if (saved.length >= 30) return 'Saathi keeps the 30 most recent readings. A newer reading replaces the oldest.'
}

interface WearablesProps {
  readings: Reading[]
  busy: boolean
  onSync: (reading: Reading) => Promise<boolean>
  onDisconnect: () => Promise<boolean>
}
type View = 'menu' | 'disconnect' | 'csv' | 'bluetooth' | { reading: Reading, note: string }

export default function Wearables({ readings, busy, onSync, onDisconnect }: WearablesProps) {
  const [view, setView] = useState<View>('menu')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [progress, setProgress] = useState('')
  const stop = useRef<(() => void) | undefined>(undefined)
  const input = useRef<HTMLInputElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const bluetooth = (navigator as Navigator & { bluetooth?: Bluetooth }).bluetooth
  const canConnect = window.isSecureContext && !!bluetooth?.requestDevice
  const notice = typeof view === 'object' && replacementNotice(readings, view.reading)

  useEffect(() => () => stop.current?.(), [])

  function show(next: View, status = '') {
    stop.current?.()
    stop.current = undefined
    setProgress('')
    setError('')
    setMessage(status)
    setView(next)
    content.current?.focus()
  }

  function chooseSource(source: Reading['source']) {
    if (source !== 'simulated') return show(source)
    show({
      reading: { source, measuredAt: new Date().toISOString(), steps: 620, heartRate: 78, spo2: 98, sleepHours: 6.5 },
      note: 'This is a fictional reading for the demo.',
    })
  }

  async function importFile(file: File) {
    if (!/\.csv$/i.test(file.name)) return setError('Choose a CSV file with a .csv extension.')
    if (file.size > 1_000_000) return setError('Choose a CSV file up to 1 MB.')
    let cancelled = false
    stop.current = () => { cancelled = true }
    setError('')
    setProgress('Checking your CSV…')
    try {
      const text = await file.text()
      if (!cancelled) show(parseExport(text))
    } catch (e) {
      if (!cancelled) {
        setProgress('')
        setError(e instanceof Error && !(e instanceof DOMException) ? e.message : 'Couldn’t read the file. Choose a CSV export.')
      }
    }
  }

  function pair() {
    if (!canConnect) return
    setError('')
    stop.current = readMonitor(bluetooth, setProgress, (heartRate, name) => show({
      reading: { source: 'bluetooth', measuredAt: new Date().toISOString(), steps: null, heartRate, spo2: null, sleepHours: null },
      note: `One reading from ${name}. The Bluetooth connection has ended.`,
    }), reason => {
      setProgress('')
      setError(reason)
    })
  }

  return <div className="wear" ref={content} tabIndex={-1} role="group" aria-label="Wearable readings">
    {view === 'menu' && <>
      {message && <div className="wear-success" role="status"><Check size={17}/>{message}</div>}
      {readings.length > 0 && <>
        <div className="between">
          <h3>Latest saved reading</h3>
          <button className="link" disabled={busy} onClick={() => show('disconnect')}>Disconnect</button>
        </div>
        <ReadingSummary reading={readings[0]}/>
      </>}
      <p>Choose a source to preview one reading. Use test data only.</p>
      {(Object.keys(sources) as Reading['source'][]).map(source => {
        const { icon: Icon, name, hint } = sources[source]
        return <button key={source} className="wear-source" disabled={busy} onClick={() => chooseSource(source)}>
          <span className={'wear-icon ' + source}><Icon size={21}/></span>
          <span><strong>{name}</strong>
            {source === 'bluetooth' && !canConnect ? 'Unavailable here · See how to connect' : hint}
          </span>
          <ChevronRight size={18}/>
        </button>
      })}
    </>}

    {(view === 'csv' || view === 'bluetooth') &&
      <button className="link" onClick={() => show('menu')}><ArrowLeft size={16}/>All sources</button>}
    {view === 'csv' && <>
      <h3>Import wearable readings</h3>
      <p>Choose a CSV file up to 1 MB. Saathi checks it in this browser. You can save the newest reading after review.</p>
      <div className="wear-example">
        <strong>Include these columns</strong>
        <p><b>measuredAt</b> with a time zone, e.g. 2026-01-15T08:00:00+05:30. Daily exports can use <b>date</b> (YYYY-MM-DD, midnight IST).</p>
        <p>One or more of <b>steps</b>, <b>heartRate</b> (bpm), <b>spo2</b> (%) and <b>sleepHours</b>.</p>
        <a href={'data:text/csv;charset=utf-8,' + encodeURIComponent(example)} className="link" download="saathi-example.csv">
          <Download size={16}/>Download example CSV
        </a>
      </div>
      <input type="file" ref={input} hidden accept=".csv,text/csv" aria-label="Wearable CSV" onChange={e => {
        const file = e.currentTarget.files?.[0]
        e.currentTarget.value = ''
        if (file) void importFile(file)
      }}/>
      <button className="primary" disabled={busy || !!progress} onClick={() => input.current?.click()}>
        <Upload size={17}/>Choose CSV file
      </button>
    </>}

    {view === 'bluetooth' && <>
      <h3><HeartPulse size={19}/>Bluetooth heart rate</h3>
      {canConnect ? <>
        <p>Turn on heart rate broadcasting on a compatible watch or chest strap. Saathi disconnects after one reading.</p>
        {!progress && <button className="primary" disabled={busy} onClick={pair}>
          <BluetoothIcon size={17}/>Find a monitor
        </button>}
      </> : <p>
        {window.isSecureContext ? 'This browser doesn’t offer Web Bluetooth.' : 'Bluetooth needs a secure connection.'}
        {' '}Try Chrome on Android over HTTPS with a monitor that broadcasts Bluetooth heart rate, or import a CSV export.
      </p>}
      {(!canConnect || error) && <button className="outline" onClick={() => show('csv')}>Import CSV</button>}
    </>}

    {progress && <Progress label={progress}/>}
    {progress && view === 'bluetooth' && <button className="outline" onClick={() => show('bluetooth')}>Cancel connection</button>}
    {error && <div className="wear-error" role="alert">{error}</div>}

    {typeof view === 'object' && <>
      <h3>Review reading</h3>
      <p>{view.note}</p>
      <ReadingSummary reading={view.reading}/>
      {notice && <div className="wear-warning">{notice}</div>}
      <p className="wear-note"><ShieldCheck size={18}/>This saves the reading to the demo server. The assigned clinician and a caretaker with daily reports enabled may see it.</p>
      <div className="action-row">
        <button className="outline" disabled={busy} onClick={() => show('menu')}>Cancel</button>
        <button className="primary" disabled={busy} onClick={async () => {
          if (await onSync(view.reading)) show('menu', 'Reading saved.')
        }}><ActionLabel action="sync">{view.reading.source === 'simulated' ? 'Sync simulated watch' : 'Save reading'}</ActionLabel></button>
      </div>
    </>}

    {view === 'disconnect' && <>
      <h3>Disconnect wearable?</h3>
      <p>This removes {readings.length === 1 ? 'the saved reading' : `all ${readings.length} saved readings`} from the patient’s wearable history. Earlier updates, your device and original files stay unchanged.</p>
      <div className="action-row">
        <button className="outline" disabled={busy} onClick={() => show('menu')}>Cancel</button>
        <button className="primary" disabled={busy} onClick={async () => {
          if (await onDisconnect()) show('menu', 'Wearable disconnected. Saved readings removed.')
        }}><ActionLabel action="disconnect">Disconnect and clear</ActionLabel></button>
      </div>
    </>}
  </div>
}
