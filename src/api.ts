export type Reply = 'visit' | 'phone'

export interface Journey {
  id: string
  version: number
  stage: 'ready' | 'consent' | 'waiting' | 'review' | 'replied' | 'complete'
  doctorAvailable: boolean
  customReport: boolean
  consent: 'pending' | 'granted' | 'declined' | null
  recipient: 'primary' | 'covering' | null
  handoffMs: number | null
  reply: Reply | null
  followUpAt: string | null
  events: { title: string, detail: string, at: string }[]
  trace: { name: string, durationMs: number }[]
}

export interface MedicalRecord {
  id: string
  title: string
  date: string
  author: string
  lines: string[]
}

export interface Packet {
  summary: string
  transcript: string
  translation: string
  history: string[]
  uncertainties: string[]
  records: Pick<MedicalRecord, 'id' | 'title' | 'date'>[]
}

export type Action =
  | { action: 'report', doctorAvailable: boolean, transcript?: string }
  | { action: 'grant' | 'decline' | 'return' | 'reset' }
  | { action: 'finish', captionOnly: boolean }
  | { action: 'reply', reply: Reply }

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch('/api/' + path, init)
  if (!response.ok) {
    const reason = await response.json().catch(() => null)
    throw new Error(typeof reason?.detail === 'string' ? reason.detail : 'Could not reach Saathi. Please try again.')
  }
  return response.json()
}

export const getJourney = () => request<Journey>('journey')
export const getFeatures = () => request<{ speech: boolean }>('features')

export function submit(journey: Journey, action: Action) {
  return request<Journey>('action', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id: journey.id,
      version: journey.version,
      ...action,
      ...(action.action === 'reply' && { role: journey.recipient }),
    }),
  })
}

function recipientQuery(journey: Journey) {
  if (!journey.recipient) throw new Error('No clinician assigned')
  return new URLSearchParams({ id: journey.id, role: journey.recipient })
}

export const getPacket = (journey: Journey) =>
  request<Packet>('clinician?' + recipientQuery(journey))

export const getRecord = (journey: Journey, id: string) =>
  request<MedicalRecord>('records/' + encodeURIComponent(id) + '?' + recipientQuery(journey))
