import { createContext, useContext, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import type { Action } from './api'
import './progress.css'

export const PendingAction = createContext<Action | null>(null)
type Operation = Action['action']

type Description = { label: string, hints?: readonly string[] }

function describe(pending: Action): Description {
  switch (pending.action) {
    case 'patient': return { label: 'Saving patient profile…' }
    case 'doctor': return { label: 'Saving doctor profile…' }
    case 'caretaker': return { label: pending.caretaker ? 'Saving sharing choices…' : 'Stopping sharing…' }
    case 'daily': return { label: 'Preparing daily report…' }
    case 'emergency': return { label: 'Sending demo alert…' }
    case 'read': return { label: 'Marking as read…' }
    case 'restore': return { label: 'Restoring sample data…' }
    case 'disconnect': return { label: 'Clearing readings…' }
    case 'sync': return { label: 'Saving reading…', hints: ['Updating health metrics…'] }
    case 'prescribe': return { label: 'Sending prescription…', hints: ['Updating the patient’s inbox…'] }
    case 'report': return pending.doctorAvailable
      ? { label: 'Preparing the handoff…', hints: ['Preparing the doctor’s summary…'] }
      : { label: 'Saving the patient’s message…', hints: ['Preparing the consent request…'] }
    case 'grant': return { label: 'Preparing the handoff…', hints: ['Sharing with Dr. Sen…'] }
    case 'decline': return { label: 'Saving your choice…' }
    case 'return': return { label: 'Checking back…' }
    case 'finish': return { label: 'Scheduling the follow-up…' }
    case 'reset': return { label: 'Resetting demo…' }
    case 'reply': return { label: 'Sending reply…', hints: ['Preparing the callback…'] }
  }
}

// Suppress flashes on fast connections. The request itself never waits for the animation.
export function Progress({ label, hints, fallback = null }: Description & { fallback?: ReactNode }) {
  const [index, setIndex] = useState(-1)
  const count = (hints?.length ?? 0) + 1

  useEffect(() => {
    let rotation: number | undefined
    const delay = window.setTimeout(() => {
      setIndex(0)
      if (count > 1 && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        rotation = window.setInterval(() => setIndex(i => (i + 1) % count), 3000)
      }
    }, 180)
    return () => {
      window.clearTimeout(delay)
      window.clearInterval(rotation)
    }
  }, [count])

  if (index < 0) return fallback
  return <span className="progress" role="status">
    <span className="sr-only">{label}</span>
    <span className="progress-ring" aria-hidden="true"/>
    <span className="progress-text" aria-hidden="true" key={index}>{hints?.[index - 1] ?? label}</span>
  </span>
}

export function ActionProgress({ pending }: { pending: Action }) {
  return <Progress {...describe(pending)}/>
}

export function ActionLabel({ action, children }: { action: Operation, children: ReactNode }) {
  const pending = useContext(PendingAction)
  return pending?.action === action ? <Progress {...describe(pending)} fallback={children}/> : children
}

export function PendingStatus({ actions }: { actions: Operation[] }) {
  const pending = useContext(PendingAction)
  return pending && actions.includes(pending.action) ? <ActionProgress pending={pending}/> : null
}
