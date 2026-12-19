import { ActionLabel, Progress } from './Progress'
import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft, Bluetooth as BluetoothIcon, Check, ChevronRight, Download, FileSpreadsheet,
  HeartPulse, ShieldCheck, Upload, Watch,
} from 'lucide-react'
import type { Reading } from './api'
import { useText } from './language'
import './wearables.css'

type Message = readonly [english: string, hindi: string]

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

function readMonitor(bluetooth: Bluetooth, onStatus: (message: Message) => void,
  onRate: (bpm: number, name?: string) => void, onError: (message: Message) => void) {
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
  function fail(message: Message) {
    if (stopped) return
    stop()
    onError(message)
  }
  function disconnected() {
    fail(['The monitor disconnected. Keep it nearby and try again.', 'मॉनिटर का कनेक्शन टूट गया। उसे पास रखकर फिर कोशिश करें।'])
  }
  function receive() {
    if (stopped || !sensor) return
    const bpm = heartRate(sensor.value)
    if (!bpm || bpm < 20 || bpm > 250) return
    stop()
    onRate(bpm, device?.name)
  }
  async function connect() {
    onStatus(['Choose a heart rate monitor in the Bluetooth window.', 'ब्लूटूथ विंडो में हृदय गति मॉनिटर चुनें।'])
    device = await bluetooth.requestDevice({ filters: [{ services: ['heart_rate'] }] })
    if (stopped) return
    if (!device.gatt) return fail(['This device does not support Bluetooth LE. Try a different monitor.',
      'यह डिवाइस ब्लूटूथ LE का समर्थन नहीं करता। कोई दूसरा मॉनिटर आज़माएँ।'])
    onStatus(['Connecting to your monitor…', 'मॉनिटर से कनेक्ट हो रहा है…'])
    timeout = window.setTimeout(() => fail(['No reading received. Check the fit and turn on heart rate broadcasting.',
      'कोई माप नहीं मिला। मॉनिटर ठीक से पहनें और हृदय गति प्रसारण चालू करें।']), 30000)
    device.addEventListener('gattserverdisconnected', disconnected)
    const server = await device.gatt.connect()
    if (stopped) return device.gatt.disconnect()
    const service = await server.getPrimaryService('heart_rate')
    if (stopped) return
    sensor = await service.getCharacteristic('heart_rate_measurement')
    if (stopped) return
    onStatus(['Connected. Keep the sensor against your skin while it takes a reading.',
      'कनेक्ट हो गया। माप लेते समय सेंसर को त्वचा से सटाकर रखें।'])
    sensor.addEventListener('characteristicvaluechanged', receive)
    await sensor.startNotifications()
  }
  connect().catch(error => {
    if (error.name === 'NotFoundError' && !device) fail(['No monitor selected. Try again or import a CSV file.',
      'कोई मॉनिटर नहीं चुना गया। दोबारा कोशिश करें या CSV फ़ाइल आयात करें।'])
    else if (['SecurityError', 'NotAllowedError'].includes(error.name)) {
      fail(['Bluetooth access was blocked. Check your browser permissions or import a CSV file.',
        'ब्लूटूथ की अनुमति नहीं मिली। ब्राउज़र की अनुमतियाँ जाँचें या CSV फ़ाइल आयात करें।'])
    } else fail(['Couldn’t read the monitor. Check that it broadcasts Bluetooth heart rate and try again.',
      'मॉनिटर से माप नहीं मिला। जाँचें कि वह ब्लूटूथ पर हृदय गति भेज रहा है और फिर कोशिश करें।'])
  })
  return stop
}

const sources = {
  bluetooth: { name: ['Bluetooth monitor', 'ब्लूटूथ मॉनिटर'], icon: BluetoothIcon,
    hint: ['Read heart rate from a nearby sensor', 'पास के सेंसर से हृदय गति का माप लें'] },
  csv: { name: ['Import CSV', 'CSV आयात करें'], icon: FileSpreadsheet,
    hint: ['Review the latest reading in a wearable export', 'डिवाइस की CSV फ़ाइल का सबसे नया माप देखें'] },
  simulated: { name: ['Simulated watch', 'डेमो घड़ी'], icon: Watch,
    hint: ['Try a fictional reading without a device', 'बिना डिवाइस के काल्पनिक माप आज़माएँ'] },
} as const
const metrics = [
  { key: 'steps', label: ['Steps', 'कदम'], unit: ['', ''], min: 0, max: 150000, aliases: ['steps', 'stepcount'] },
  { key: 'heartRate', label: ['Heart rate', 'हृदय गति'], unit: [' bpm', ' bpm'], min: 20, max: 250, aliases: ['heartrate', 'bpm', 'heartratebpm'] },
  { key: 'spo2', label: ['SpO₂', 'SpO₂'], unit: ['%', '%'], min: 1, max: 100, aliases: ['spo2', 'oxygensaturation'] },
  { key: 'sleepHours', label: ['Sleep', 'नींद'], unit: [' h', ' घंटे'], min: 0, max: 24, aliases: ['sleephours', 'sleephrs'] },
] as const
const timeOptions = {
  timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit',
} as const
const timeFormat = new Intl.DateTimeFormat('en-IN', timeOptions)
const hindiTimeFormat = new Intl.DateTimeFormat('hi-IN', timeOptions)

class ExportError extends Error {
  constructor(readonly copy: Message) {
    super(copy[0])
  }
}

// Accept a single line per snapshot and quoted fields such as "2,450".
function csvRow(line: string, row: number) {
  const cells: string[] = []
  const field = /(?:\s*"((?:[^"]|"")*)"\s*|([^,"]*)),/y
  const input = line + ','
  while (field.lastIndex < input.length) {
    const match = field.exec(input)
    if (!match) throw new ExportError([`Row ${row} has invalid CSV formatting. Check the quotes and commas.`,
      `पंक्ति ${row} का CSV फ़ॉर्मैट अमान्य है। उद्धरण चिह्न और कॉमा जाँचें।`])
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
    throw new ExportError([`Row ${row} needs a valid date, time and time zone, like 2026-01-15T08:00:00+05:30.`,
      `पंक्ति ${row} में मान्य तारीख, समय और समय क्षेत्र चाहिए। उदाहरण 2026-01-15T08:00:00+05:30।`])
  }
  if (date.getTime() > Date.now()) throw new ExportError([`Row ${row} is in the future. Check the date and time zone.`,
    `पंक्ति ${row} में भविष्य की तारीख है। तारीख और समय क्षेत्र जाँचें।`])
  return date.toISOString()
}

function parseExport(text: string) {
  const lines = text.trim().split(/\r\n?|\n/)
  const headers = csvRow(lines[0], 1).map(h => h.toLowerCase().replace(/[ _()%-]/g, ''))
  function column(names: readonly string[]) {
    const matches = headers.flatMap((h, i) => names.includes(h) ? [i] : [])
    if (matches.length > 1) throw new ExportError([`Use only one ${names[0]} column.`, `${names[0]} के लिए सिर्फ एक कॉलम रखें।`])
    return matches[0] ?? -1
  }
  const time = column(['measuredat', 'timestamp', 'datetime', 'date'])
  const columns = metrics.map(metric => ({ ...metric, index: column(metric.aliases) }))
  if (time < 0 || !columns.some(c => c.index >= 0)) {
    throw new ExportError(['Include measuredAt and at least one of steps, heartRate, spo2 or sleepHours.',
      'measuredAt के साथ steps, heartRate, spo2 या sleepHours में से कम से कम एक कॉलम रखें।'])
  }

  let latest: Reading | undefined
  let duplicate = false
  let count = 0
  for (let i = 1; i < lines.length; i++) {
    if (!lines[i].trim()) continue
    const row = i + 1
    const cells = csvRow(lines[i], row)
    if (cells.length !== headers.length) throw new ExportError([`Row ${row} should have ${headers.length} columns.`,
      `पंक्ति ${row} में ${headers.length} कॉलम होने चाहिए।`])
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
        const kindHi = key === 'sleepHours' ? 'संख्या' : 'पूर्ण संख्या'
        throw new ExportError([`Row ${row} needs ${kind} from ${min} to ${max} for ${key}.`,
          `पंक्ति ${row} में ${key} के लिए ${min} से ${max} के बीच की ${kindHi} भरें।`])
      }
      reading[key] = number
      hasValue = true
    }
    if (!hasValue) throw new ExportError([`Row ${row} has no measurements. Enter at least one value.`,
      `पंक्ति ${row} में कोई माप नहीं है। कम से कम एक माप भरें।`])
    if (!latest || latest.measuredAt < measuredAt) {
      latest = reading
      duplicate = false
    } else if (latest.measuredAt === measuredAt) duplicate = true
    count++
  }
  if (!latest) throw new ExportError(['Add at least one reading below the CSV header.', 'CSV की पहली पंक्ति के नीचे कम से कम एक माप जोड़ें।'])
  if (duplicate) throw new ExportError(['Multiple rows share the latest timestamp. Keep one reading for that time.',
    'सबसे नया समय एक से ज़्यादा पंक्तियों में है। उस समय का सिर्फ एक माप रखें।'])
  const note: Message = count === 1 ? ['One reading found.', 'एक माप मिला।']
    : [`Only the newest of ${count} readings will be saved.`, `${count} मापों में से सिर्फ सबसे नया माप सहेजा जाएगा।`]
  return { reading: latest, note }
}

const example = 'measuredAt,steps,heartRate,spo2,sleepHours\n2026-01-15T08:00:00+05:30,2450,76,98,7.5\n'
function ReadingSummary({ reading }: { reading: Reading }) {
  const t = useText()
  const name = sources[reading.source].name
  const label = reading.source === 'csv' ? t('CSV export', 'CSV फ़ाइल') : t(name[0], name[1])
  const date = new Date(reading.measuredAt)
  return <div className="wear-summary">
    <strong>{label}</strong>
    <time dateTime={reading.measuredAt}>{t(timeFormat.format(date) + ' IST', hindiTimeFormat.format(date) + ' भारतीय समय')}</time>
    <dl>
      {metrics.map(({ key, label, unit }) => {
        const value = reading[key]
        return value === null ? null : <div key={key}>
          <dt>{t(label[0], label[1])}</dt><dd>{key === 'steps' ? value.toLocaleString('en-IN') : value}{t(unit[0], unit[1])}</dd>
        </div>
      })}
    </dl>
  </div>
}

function replacementNotice(saved: Reading[], reading: Reading): Message | undefined {
  if (!saved.length) return
  const simulated = reading.source === 'simulated'
  if (simulated !== (saved[0].source === 'simulated')) return simulated
    ? ['Syncing the simulated watch will replace all saved CSV and Bluetooth readings.', 'डेमो घड़ी सिंक करने पर CSV और ब्लूटूथ के सभी सहेजे गए माप बदल जाएँगे।']
    : ['Saving this reading will replace all simulated watch readings.', 'यह माप सहेजने पर डेमो घड़ी के सभी माप बदल जाएँगे।']
  if (saved.some(r => Date.parse(r.measuredAt) === Date.parse(reading.measuredAt))) {
    return ['Saving will replace the reading at this same time.', 'सहेजने पर इसी समय का पुराना माप बदल जाएगा।']
  }
  if (saved.length >= 30) return ['Saathi keeps the 30 most recent readings. A newer reading replaces the oldest.',
    'साथी सबसे नए 30 माप रखता है। नया माप जुड़ने पर सबसे पुराना माप हट जाता है।']
}

interface WearablesProps {
  readings: Reading[]
  busy: boolean
  onSync: (reading: Reading) => Promise<boolean>
  onDisconnect: () => Promise<boolean>
}
type View = 'menu' | 'disconnect' | 'csv' | 'bluetooth' | { reading: Reading, note: Message }

export default function Wearables({ readings, busy, onSync, onDisconnect }: WearablesProps) {
  const t = useText()
  const [view, setView] = useState<View>('menu')
  const [message, setMessage] = useState<Message>()
  const [error, setError] = useState<Message>()
  const [progress, setProgress] = useState<Message>()
  const stop = useRef<(() => void) | undefined>(undefined)
  const input = useRef<HTMLInputElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const bluetooth = (navigator as Navigator & { bluetooth?: Bluetooth }).bluetooth
  const canConnect = window.isSecureContext && !!bluetooth?.requestDevice
  const notice = typeof view === 'object' && replacementNotice(readings, view.reading)

  useEffect(() => () => stop.current?.(), [])

  function show(next: View, status?: Message) {
    stop.current?.()
    stop.current = undefined
    setProgress(undefined)
    setError(undefined)
    setMessage(status)
    setView(next)
    content.current?.focus()
  }

  function chooseSource(source: Reading['source']) {
    if (source !== 'simulated') return show(source)
    show({
      reading: { source, measuredAt: new Date().toISOString(), steps: 620, heartRate: 78, spo2: 98, sleepHours: 6.5 },
      note: ['This is a fictional reading for the demo.', 'यह डेमो के लिए काल्पनिक माप है।'],
    })
  }

  async function importFile(file: File) {
    if (!/\.csv$/i.test(file.name)) return setError(['Choose a CSV file with a .csv extension.', '.csv एक्सटेंशन वाली फ़ाइल चुनें।'])
    if (file.size > 1_000_000) return setError(['Choose a CSV file up to 1 MB.', '1 MB तक की CSV फ़ाइल चुनें।'])
    let cancelled = false
    stop.current = () => { cancelled = true }
    setError(undefined)
    setProgress(['Checking your CSV…', 'CSV फ़ाइल की जाँच हो रही है…'])
    try {
      const text = await file.text()
      if (!cancelled) show(parseExport(text))
    } catch (e) {
      if (!cancelled) {
        setProgress(undefined)
        setError(e instanceof ExportError ? e.copy : ['Couldn’t read the file. Choose a CSV export.', 'फ़ाइल नहीं पढ़ी जा सकी। CSV फ़ाइल चुनें।'])
      }
    }
  }

  function pair() {
    if (!canConnect) return
    setError(undefined)
    stop.current = readMonitor(bluetooth, setProgress, (heartRate, name) => show({
      reading: { source: 'bluetooth', measuredAt: new Date().toISOString(), steps: null, heartRate, spo2: null, sleepHours: null },
      note: [`One reading from ${name || 'Heart rate monitor'}. The Bluetooth connection has ended.`,
        `${name || 'हृदय गति मॉनिटर'} से एक माप मिला। ब्लूटूथ कनेक्शन बंद हो गया है।`],
    }), reason => {
      setProgress(undefined)
      setError(reason)
    })
  }

  return <div className="wear" ref={content} tabIndex={-1} role="group" aria-label={t('Wearable readings', 'स्वास्थ्य डिवाइस के माप')}>
    {view === 'menu' && <>
      {message && <div className="wear-success" role="status"><Check size={17}/>{t(...message)}</div>}
      {readings.length > 0 && <>
        <div className="between">
          <h3>{t('Latest saved reading', 'सबसे नया सहेजा गया माप')}</h3>
          <button className="link" disabled={busy} onClick={() => show('disconnect')}>{t('Disconnect', 'डिवाइस हटाएँ')}</button>
        </div>
        <ReadingSummary reading={readings[0]}/>
      </>}
      <p>{t('Choose a source to preview one reading. Use test data only.', 'एक माप देखने के लिए स्रोत चुनें। सिर्फ परीक्षण डेटा का इस्तेमाल करें।')}</p>
      {(Object.keys(sources) as Reading['source'][]).map(source => {
        const { icon: Icon, name, hint } = sources[source]
        return <button key={source} className="wear-source" disabled={busy} onClick={() => chooseSource(source)}>
          <span className={'wear-icon ' + source}><Icon size={21}/></span>
          <span><strong>{t(name[0], name[1])}</strong>
            {source === 'bluetooth' && !canConnect ? t('Unavailable here · See how to connect', 'यहाँ उपलब्ध नहीं · कनेक्ट करने का तरीका देखें') : t(hint[0], hint[1])}
          </span>
          <ChevronRight size={18}/>
        </button>
      })}
    </>}

    {(view === 'csv' || view === 'bluetooth') &&
      <button className="link" onClick={() => show('menu')}><ArrowLeft size={16}/>{t('All sources', 'सभी स्रोत')}</button>}
    {view === 'csv' && <>
      <h3>{t('Import wearable readings', 'डिवाइस के माप आयात करें')}</h3>
      <p>{t('Choose a CSV file up to 1 MB. Saathi checks it in this browser. You can save the newest reading after review.',
        '1 MB तक की CSV फ़ाइल चुनें। साथी इसी ब्राउज़र में उसकी जाँच करता है। जाँचने के बाद आप सबसे नया माप सहेज सकते हैं।')}</p>
      <div className="wear-example">
        <strong>{t('Include these columns', 'ये कॉलम शामिल करें')}</strong>
        <p><b>measuredAt</b>{t(' with a time zone, e.g. 2026-01-15T08:00:00+05:30. Daily exports can use ',
          ' में समय क्षेत्र शामिल करें, जैसे 2026-01-15T08:00:00+05:30। रोज़ के माप वाली फ़ाइल में ')}
          <b>date</b>{t(' (YYYY-MM-DD, midnight IST).', ' (YYYY-MM-DD, भारतीय समय के अनुसार आधी रात) का इस्तेमाल कर सकते हैं।')}</p>
        <p>{t('One or more of ', 'कम से कम एक माप का कॉलम रखें ')}<b>steps</b>, <b>heartRate</b> (bpm), <b>spo2</b> (%) {t('and ', 'या ')}<b>sleepHours</b>{t('.', '।')}</p>
        <a href={'data:text/csv;charset=utf-8,' + encodeURIComponent(example)} className="link" download="saathi-example.csv">
          <Download size={16}/>{t('Download example CSV', 'नमूना CSV डाउनलोड करें')}
        </a>
      </div>
      <input type="file" ref={input} hidden accept=".csv,text/csv" aria-label={t('Wearable CSV', 'डिवाइस की CSV फ़ाइल')} onChange={e => {
        const file = e.currentTarget.files?.[0]
        e.currentTarget.value = ''
        if (file) void importFile(file)
      }}/>
      <button className="primary" disabled={busy || !!progress} onClick={() => input.current?.click()}>
        <Upload size={17}/>{t('Choose CSV file', 'CSV फ़ाइल चुनें')}
      </button>
    </>}

    {view === 'bluetooth' && <>
      <h3><HeartPulse size={19}/>{t('Bluetooth heart rate', 'ब्लूटूथ से हृदय गति')}</h3>
      {canConnect ? <>
        <p>{t('Turn on heart rate broadcasting on a compatible watch or chest strap. Saathi disconnects after one reading.',
          'ऐसी घड़ी या छाती पर पहने जाने वाले सेंसर में हृदय गति प्रसारण चालू करें। एक माप लेने के बाद साथी कनेक्शन बंद कर देता है।')}</p>
        {!progress && <button className="primary" disabled={busy} onClick={pair}>
          <BluetoothIcon size={17}/>{t('Find a monitor', 'मॉनिटर खोजें')}
        </button>}
      </> : <p>
        {window.isSecureContext ? t('This browser doesn’t offer Web Bluetooth.', 'इस ब्राउज़र में वेब ब्लूटूथ उपलब्ध नहीं है।')
          : t('Bluetooth needs a secure connection.', 'ब्लूटूथ के लिए सुरक्षित कनेक्शन चाहिए।')}
        {' '}{t('Try Chrome on Android over HTTPS with a monitor that broadcasts Bluetooth heart rate, or import a CSV export.',
          'Android पर Chrome में HTTPS से खोलें और ऐसा मॉनिटर इस्तेमाल करें जो ब्लूटूथ से हृदय गति भेजता हो। आप CSV फ़ाइल भी आयात कर सकते हैं।')}
      </p>}
      {(!canConnect || error) && <button className="outline" onClick={() => show('csv')}>{t('Import CSV', 'CSV आयात करें')}</button>}
    </>}

    {progress && <Progress label={t(...progress)}/>}
    {progress && view === 'bluetooth' && <button className="outline" onClick={() => show('bluetooth')}>{t('Cancel connection', 'कनेक्शन रद्द करें')}</button>}
    {error && <div className="wear-error" role="alert">{t(...error)}</div>}

    {typeof view === 'object' && <>
      <h3>{t('Review reading', 'माप जाँचें')}</h3>
      <p>{t(...view.note)}</p>
      <ReadingSummary reading={view.reading}/>
      {notice && <div className="wear-warning">{t(...notice)}</div>}
      <p className="wear-note"><ShieldCheck size={18}/>{t('This saves the reading to the demo server. The assigned clinician and a caretaker with daily reports enabled may see it.',
        'माप डेमो सर्वर पर सहेजा जाएगा। नियुक्त डॉक्टर और दैनिक रिपोर्ट पाने की अनुमति वाले देखभालकर्ता इसे देख सकते हैं।')}</p>
      <div className="action-row">
        <button className="outline" disabled={busy} onClick={() => show('menu')}>{t('Cancel', 'रद्द करें')}</button>
        <button className="primary" disabled={busy} onClick={async () => {
          if (await onSync(view.reading)) show('menu', ['Reading saved.', 'माप सहेजा गया।'])
        }}><ActionLabel action="sync">{view.reading.source === 'simulated'
          ? t('Sync simulated watch', 'डेमो घड़ी सिंक करें') : t('Save reading', 'माप सहेजें')}</ActionLabel></button>
      </div>
    </>}

    {view === 'disconnect' && <>
      <h3>{t('Disconnect wearable?', 'स्वास्थ्य डिवाइस हटाएँ?')}</h3>
      <p>{t(`This removes ${readings.length === 1 ? 'the saved reading' : `all ${readings.length} saved readings`} from the patient’s wearable history. Earlier updates, your device and original files stay unchanged.`,
        `इससे मरीज़ के डिवाइस इतिहास से ${readings.length === 1 ? 'सहेजा गया माप' : `सभी ${readings.length} सहेजे हुए माप`} हट जाएँगे। पुराने अपडेट, आपका डिवाइस और मूल फ़ाइलें सुरक्षित रहेंगी।`)}</p>
      <div className="action-row">
        <button className="outline" disabled={busy} onClick={() => show('menu')}>{t('Cancel', 'रद्द करें')}</button>
        <button className="primary" disabled={busy} onClick={async () => {
          if (await onDisconnect()) show('menu', ['Wearable disconnected. Saved readings removed.', 'डिवाइस हटा दिया गया। सहेजे हुए माप मिटा दिए गए।'])
        }}><ActionLabel action="disconnect">{t('Disconnect and clear', 'डिवाइस और माप हटाएँ')}</ActionLabel></button>
      </div>
    </>}
  </div>
}
