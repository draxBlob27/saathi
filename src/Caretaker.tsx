import { useState } from 'react'
import type { FormEvent } from 'react'
import { ArrowLeft, Bell, CalendarDays, CheckCheck, HeartHandshake, Siren, UserRoundPlus } from 'lucide-react'
import { ActionLabel } from './Progress'
import type { CareProps } from './CareSetup'
import { timeIST } from './Vitals'

export function CaretakerForm({ journey, act, busy, onSaved }: CareProps & { onSaved: () => void }) {
  const { caretaker, patient } = journey
  const [removing, setRemoving] = useState(false)
  const [error, setError] = useState('')

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const name = String(data.get('name')).trim()
    const relationship = String(data.get('relationship')).trim()
    const daily = data.has('daily')
    const emergency = data.has('emergency')
    if (!name || !relationship) return setError('Enter a name and relationship.')
    if (!daily && !emergency) return setError('Choose at least one type of update or cancel setup.')
    setError('')
    if (await act({ action: 'caretaker', caretaker: { name, relationship, daily, emergency } })) onSaved()
  }

  if (removing) return <>
    <p>Stop sharing with {caretaker?.name} and delete their inbox? You can add a caretaker again later.</p>
    <div className="action-row">
      <button className="outline" disabled={busy} onClick={() => setRemoving(false)}>Cancel</button>
      <button className="primary" disabled={busy} onClick={async () => {
        if (await act({ action: 'caretaker', caretaker: null })) onSaved()
      }}><ActionLabel action="caretaker">Stop sharing</ActionLabel></button>
    </div>
  </>

  return <form className="setup-form" autoComplete="off" onSubmit={save}>
    <p>Choose what {patient.name} shares with one caretaker. Use fictional details. Notifications stay in this browser’s demo inbox.</p>
    <label>Caretaker name<input required name="name" defaultValue={caretaker?.name} maxLength={80}/></label>
    <label>Relationship to patient<input required name="relationship" defaultValue={caretaker?.relationship} maxLength={50} placeholder="e.g. Daughter"/></label>
    <label className="sharing-choice">
      <input name="daily" type="checkbox" defaultChecked={caretaker?.daily}/>
      <span>Daily report<small>Share check-in status and latest wearable readings on enrolment, then daily at 9 AM IST.</small></span>
    </label>
    <label className="sharing-choice">
      <input name="emergency" type="checkbox" defaultChecked={caretaker?.emergency}/>
      <span>Emergency alerts<small>Allow the patient to send an urgent check-in request. This never calls emergency services.</small></span>
    </label>
    {caretaker && <small>Changing the name or relationship replaces the caretaker and clears the inbox. Turning off an update removes those messages.</small>}
    {error && <div role="alert" className="error">{error}</div>}
    <div className="action-row">
      <button className="primary" disabled={busy}><ActionLabel action="caretaker">{caretaker ? 'Save preferences' : 'Allow sharing'}</ActionLabel></button>
      {caretaker && <button type="button" disabled={busy} className="link danger" onClick={() => setRemoving(true)}>Remove caretaker</button>}
    </div>
  </form>
}

export function CaretakerInbox({ journey, act, busy, manage, back }: CareProps & {
  manage: () => void, back: () => void
}) {
  const { caretaker, notifications, patient } = journey
  return <div className="caretaker-page">
    <div className="between log-head">
      <h1>Caretaker inbox</h1>
      <button className="link" onClick={back}><ArrowLeft size={16}/>Care journey</button>
    </div>
    {!caretaker ? <section className="panel no-caretaker">
      <span className="initials"><HeartHandshake/></span>
      <h2>Add a caretaker for {patient.name}</h2>
      <p>Share daily health reports, emergency check-in requests or both. Try the caretaker’s view in this browser.</p>
      <button className="primary" disabled={busy} onClick={manage}><UserRoundPlus size={17}/>Add caretaker</button>
    </section> : <div className="layout">
      <section className="panel updates">
        <div className="between">
          <h2><Bell size={20}/>Updates</h2>
          {notifications.some(item => !item.read) &&
            <button className="link" disabled={busy} onClick={() => act({ action: 'read' })}><ActionLabel action="read"><CheckCheck size={16}/>Mark all read</ActionLabel></button>}
        </div>
        {!notifications.length && <p>No updates yet. New alerts and reports will appear here.</p>}
        {notifications.map(item => <article key={item.id} className={item.kind}>
          <span className="initials">{item.kind === 'emergency' ? <Siren size={20}/> : <CalendarDays size={20}/>}</span>
          <div>
            <h3>{item.title}{!item.read && <span className="unread">New</span>}</h3>
            <time dateTime={item.at}>{timeIST.format(new Date(item.at))} IST</time>
            <p>{item.detail}</p>
          </div>
        </article>)}
      </section>
      <aside className="panel sharing-summary">
        <h2>{caretaker.name}</h2>
        <p>{caretaker.relationship} · Caring for {patient.name}</p>
        <div className="between">Daily report<strong>{caretaker.daily ? '9 AM IST' : 'Off'}</strong></div>
        <div className="between">Emergency alerts<strong>{caretaker.emergency ? 'On' : 'Off'}</strong></div>
        <button className="link" disabled={busy} onClick={manage}>Manage sharing</button>
        <p>Demo inbox only. No calls or texts are sent. To try an alert, select “Alert caretaker” in the care journey after enabling emergency alerts.</p>
      </aside>
    </div>}
  </div>
}
