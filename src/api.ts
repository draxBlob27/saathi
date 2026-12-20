export type Reply = 'visit' | 'phone'
export type DemoScenarioAction = 'explore' | 'fresh'

export interface Patient {
  name: string
  age: number
  city: string
  history: string
  demo: boolean
}

export interface Doctor {
  name: string
  specialty: string
  clinic: string
  demo: boolean
}

export interface Caretaker {
  name: string
  relationship: string
  daily: boolean
  emergency: boolean
  external?: boolean
}

export interface Reading {
  source: 'simulated' | 'csv' | 'bluetooth'
  measuredAt: string
  steps: number | null
  heartRate: number | null
  spo2: number | null
  sleepHours: number | null
}

export interface PrescriptionInput {
  medicine: string
  dosage: string
  frequency: string
  duration: string
  instructions: string
}

export interface Prescription extends PrescriptionInput {
  id: string
  doctor: string
  at: string
  journeyId: string
}

export interface CareNotice {
  id: string
  kind: 'daily' | 'emergency' | 'consultation'
  detailHi?: string | null
  at: string
  title: string
  detail: string
  read: boolean
}

export interface HealthProfile {
  allergies: string
  conditions: string
  medicines: string
  emergencyName: string
  emergencyPhone: string
}

export interface CheckInData {
  id: string
  day: string
  at: string
  mood: number
  pain: number
  sleep: number
  appetite: number
  mobility: number
  note: string
}

export interface Schedule {
  id: string
  prescriptionId: string
  startDate: string
  endDate: string
  times: string[]
  createdAt: string
  stoppedAt: string | null
}

export interface Dose {
  scheduleId: string
  dueAt: string
  status: 'taken' | 'skipped' | 'snoozed'
  at: string
  snoozedUntil: string | null
}

export interface Milestone {
  id: string
  journeyId: string
  kind: 'report' | 'grant' | 'decline' | 'return' | 'reply' | 'finish'
  at: string
  detail: string
}

export interface Journey {
  profile: HealthProfile
  checkIns: CheckInData[]
  schedules: Schedule[]
  doses: Dose[]
  milestones: Milestone[]
  patient: Patient
  doctor: Doctor
  caretaker: Caretaker | null
  readings: Reading[]
  prescriptions: Prescription[]
  notifications: CareNotice[]
  id: string
  version: number
  stage: 'ready' | 'consent' | 'waiting' | 'review' | 'replied' | 'complete'
  doctorAvailable: boolean
  customReport: boolean
  shareWithCaretaker?: boolean
  consent: 'pending' | 'granted' | 'declined' | null
  recipient: 'primary' | 'covering' | null
  handoffMs: number | null
  reply: Reply | null
  followUpAt: string | null
  events: { title: string, detail: string, at: string }[]
  trace: {
    name: string
    durationMs: number
    id?: string
    dependsOn?: string[]
    detail?: string
    status?: 'complete' | 'fallback'
  }[]
}

export interface MedicalRecord {
  id: string
  title: string
  date: string
  author: string
  lines: string[]
}

export interface Packet {
  assistance?: 'local' | 'bedrock' | 'fallback'
  summary: string
  transcript: string
  translation: string
  history: string[]
  uncertainties: string[]
  records: Pick<MedicalRecord, 'id' | 'title' | 'date'>[]
}

export type Action =
  | { action: 'profile', profile: HealthProfile }
  | { action: 'checkin', checkIn: Omit<CheckInData, 'id' | 'day' | 'at'> }
  | { action: 'schedule', schedule: Omit<Schedule, 'id' | 'createdAt' | 'stoppedAt'> }
  | { action: 'stop', scheduleId: string }
  | { action: 'dose', scheduleId: string, dueAt: string, status: Dose['status'] }
  | { action: 'patient', patient: Omit<Patient, 'demo'> }
  | { action: 'doctor', doctor: Omit<Doctor, 'demo'> }
  | { action: 'caretaker', caretaker: Caretaker | null }
  | { action: 'daily' | 'emergency' | 'read' | 'restore' | 'disconnect' }
  | { action: 'sync', reading: Reading }
  | { action: 'prescribe', prescription: PrescriptionInput }
  | { action: 'report', doctorAvailable: boolean, transcript?: string, bedrock?: boolean, shareWithCaretaker?: boolean }
  | { action: 'grant' | 'decline' | 'return' | 'reset' }
  | { action: DemoScenarioAction }
  | { action: 'finish', captionOnly: boolean }
  | { action: 'reply', reply: Reply }

let view = ''
export function setSessionView(marker: string) {
  view = marker
}

export function viewHeaders(): Record<string, string> {
  return view ? { 'X-Saathi-View': view } : {}
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  // Give a stalled request a way out. Never automatically retry a write.
  const headers = new Headers(init?.headers)
  if (view) headers.set('X-Saathi-View', view)
  const response = await fetch('/api/' + path, { signal: AbortSignal.timeout?.(60_000), ...init, headers })
  if (response.status === 401) window.dispatchEvent(new Event('saathi:expired'))
  if (!response.ok) {
    const reason = await response.json().catch(() => null)
    throw new Error(typeof reason?.detail === 'string' ? reason.detail : 'Could not reach Saathi. Please try again.')
  }
  return response.json()
}

export type Role = 'patient' | 'primary' | 'covering' | 'caretaker'
export type Session = { enabled: boolean, role: Role | null, view: string }
export type Capabilities = { bedrock: boolean, external: boolean }
export async function getSession(): Promise<Session> {
  const response = await fetch('/api/auth/me', { cache: 'no-store', signal: AbortSignal.timeout?.(12_000) })
  if (!response.ok) throw new Error('Could not check sign-in')
  const account = await response.json()
  return { ...account, view: response.headers.get('X-Saathi-View') || '' }
}
export const getCapabilities = () => request<Capabilities>('capabilities')
export const getJourney = (demo?: 'judge') => request<Journey>(demo ? 'journey?demo=judge' : 'journey')
export const getFeatures = () => request<{ speech: boolean }>('features')

export function submit(journey: Journey, action: Action) {
  return request<Journey>('action', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id: journey.id,
      version: journey.version,
      ...action,
      ...((action.action === 'reply' || action.action === 'prescribe') && { role: journey.recipient }),
    }),
  })
}

type Recipient = Pick<Journey, 'id' | 'recipient'>

function recipientQuery(journey: Recipient) {
  if (!journey.recipient) throw new Error('No clinician assigned')
  return new URLSearchParams({ id: journey.id, role: journey.recipient })
}

export const getPacket = (journey: Recipient) =>
  request<Packet>('clinician?' + recipientQuery(journey))

export const getRecord = (journey: Recipient, id: string) =>
  request<MedicalRecord>('records/' + encodeURIComponent(id) + '?' + recipientQuery(journey))
