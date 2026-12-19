import { useState } from 'react'
import type { FormEvent } from 'react'
import { ArrowLeft, Bell, CalendarDays, CheckCheck, HeartHandshake, Settings2, ShieldCheck, Siren, UserRoundPlus } from 'lucide-react'
import type { CareNotice } from './api'
import { useText } from './language'
import { ActionLabel } from './Progress'
import type { CareProps } from './CareSetup'
import './caretaker.css'

export function CaretakerForm({ journey, act, busy, onSaved }: CareProps & { onSaved: () => void }) {
  const t = useText()
  const { caretaker, patient } = journey
  const [removing, setRemoving] = useState(false)
  const [error, setError] = useState<'identity' | 'updates' | null>(null)

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const name = String(data.get('name')).trim()
    const relationship = String(data.get('relationship')).trim()
    const daily = data.has('daily')
    const emergency = data.has('emergency')
    if (!name || !relationship) return setError('identity')
    if (!daily && !emergency) return setError('updates')
    setError(null)
    if (await act({ action: 'caretaker', caretaker: { name, relationship, daily, emergency } })) onSaved()
  }

  if (removing) return <>
    <p>{t(`Stop sharing with ${caretaker?.name} and delete their inbox? You can add a caretaker again later.`, `${caretaker?.name} के साथ साझा करना बंद करें और उनका इनबॉक्स मिटाएँ? आप बाद में फिर देखभालकर्ता जोड़ सकते हैं।`)}</p>
    <div className="action-row">
      <button className="outline" disabled={busy} onClick={() => setRemoving(false)}>{t('Cancel', 'रद्द करें')}</button>
      <button className="primary" disabled={busy} onClick={async () => {
        if (await act({ action: 'caretaker', caretaker: null })) onSaved()
      }}><ActionLabel action="caretaker">{t('Stop sharing', 'साझा करना बंद करें')}</ActionLabel></button>
    </div>
  </>

  return <form className="setup-form" autoComplete="off" onSubmit={save}>
    <p>{t(`Choose what ${patient.name} shares with one caretaker. Use fictional details. Notifications stay in this browser’s demo inbox.`, `चुनें कि ${patient.name} एक देखभालकर्ता के साथ क्या साझा करें। काल्पनिक जानकारी भरें। सूचनाएँ इसी ब्राउज़र के डेमो इनबॉक्स में रहेंगी।`)}</p>
    <label>{t('Caretaker name', 'देखभालकर्ता का नाम')}<input required name="name" defaultValue={caretaker?.name} maxLength={80}/></label>
    <label>{t('Relationship to patient', 'मरीज़ से रिश्ता')}<input required name="relationship" defaultValue={caretaker?.relationship} maxLength={50} placeholder={t('e.g. Daughter', 'जैसे, बेटी')}/></label>
    <label className="sharing-choice">
      <input name="daily" type="checkbox" defaultChecked={caretaker?.daily}/>
      <span>{t('Daily report', 'दैनिक रिपोर्ट')}<small>{t('Share care call status and latest wearable readings on enrolment, then daily at 9 AM IST.', 'जोड़ते समय और फिर रोज़ सुबह 9 बजे (भारतीय समय) कॉल की स्थिति और डिवाइस की सबसे हाल की रीडिंग साझा करें।')}</small></span>
    </label>
    <label className="sharing-choice">
      <input name="emergency" type="checkbox" defaultChecked={caretaker?.emergency}/>
      <span>{t('Emergency alerts', 'आपात अलर्ट')}<small>{t('Allow the patient to send an urgent check-in request. This never calls emergency services.', 'मरीज़ को तुरंत हाल पूछने का अनुरोध भेजने दें। इससे आपातकालीन सेवाओं को कॉल नहीं जाता।')}</small></span>
    </label>
    {caretaker && <small>{t('Changing the name or relationship replaces the caretaker and clears the inbox. Turning off an update removes those messages.', 'नाम या रिश्ता बदलने से देखभालकर्ता बदल जाएगा और इनबॉक्स खाली हो जाएगा। कोई अपडेट बंद करने पर उससे जुड़े संदेश हट जाएँगे।')}</small>}
    {error && <div role="alert" className="error">{error === 'identity'
      ? t('Enter a name and relationship.', 'नाम और रिश्ता भरें।')
      : t('Choose at least one type of update or cancel setup.', 'कम से कम एक तरह का अपडेट चुनें या सेटअप रद्द करें।')}</div>}
    <div className="action-row">
      <button className="primary" disabled={busy}><ActionLabel action="caretaker">{caretaker ? t('Save preferences', 'पसंद सहेजें') : t('Allow sharing', 'साझा करने की अनुमति दें')}</ActionLabel></button>
      {caretaker && <button type="button" disabled={busy} className="link danger" onClick={() => setRemoving(true)}>{t('Remove caretaker', 'देखभालकर्ता हटाएँ')}</button>}
    </div>
  </form>
}

export function CaretakerInbox({ journey, act, busy, manage, back }: CareProps & {
  manage: () => void, back: () => void
}) {
  const t = useText()
  const { caretaker, notifications, patient } = journey
  const alerts = notifications.filter(item => item.kind === 'emergency')
  const reports = notifications.filter(item => item.kind === 'daily')
  const unread = notifications.filter(item => !item.read).length

  return <div className="caretaker-page">
    <header className="caretaker-page-head">
      <h1>{t('Caretaker inbox', 'देखभालकर्ता का इनबॉक्स')}</h1>
      <button className="link" onClick={back}><ArrowLeft size={16} aria-hidden="true" />{t('Return to care journey', 'देखभाल पर लौटें')}</button>
    </header>
    {!caretaker ? <section className="caretaker-card caretaker-empty">
      <span className="caretaker-icon"><HeartHandshake size={27} aria-hidden="true" /></span>
      <h2>{t(`Add a caretaker for ${patient.name}`, `${patient.name} के लिए देखभालकर्ता जोड़ें`)}</h2>
      <p>{t('Share daily health reports, emergency check-in requests or both. Try the caretaker’s view in this browser.', 'दैनिक स्वास्थ्य रिपोर्ट, तुरंत हाल पूछने के अनुरोध या दोनों साझा करें। देखभालकर्ता का डेमो इनबॉक्स इसी ब्राउज़र में खुलता है।')}</p>
      <button className="primary" disabled={busy} onClick={manage}><UserRoundPlus size={17} aria-hidden="true" />{t('Add caretaker', 'देखभालकर्ता जोड़ें')}</button>
    </section> : <>
      <div className="caretaker-overview">
        <div className="caretaker-overview-status">
          <span className="caretaker-icon"><Bell size={22} aria-hidden="true" /></span>
          <div>
            <strong role="status">{unread === 0 ? t('You’re all caught up', 'आपने सभी अपडेट पढ़ लिए हैं')
              : t(`${unread} unread ${unread === 1 ? 'update' : 'updates'}`, `${unread} अपठित अपडेट`)}</strong>
            <p>{t(`Updates shared by ${patient.name}`, `${patient.name} के साझा किए अपडेट`)}</p>
          </div>
        </div>
        {unread > 0 && <button className="outline caretaker-read" disabled={busy} onClick={() => void act({ action: 'read' })}>
          <ActionLabel action="read"><CheckCheck size={17} aria-hidden="true" />{t('Mark all read', 'सभी को पढ़ा हुआ चिह्नित करें')}</ActionLabel>
        </button>}
      </div>
      <div className="caretaker-grid">
        <div className="caretaker-updates">
          {caretaker.emergency && <NoticeGroup kind="emergency" notices={alerts} />}
          {caretaker.daily && <NoticeGroup kind="daily" notices={reports} />}
        </div>
        <aside className="caretaker-card caretaker-sharing" aria-labelledby="caretaker-sharing-heading">
          <header>
            <span className="caretaker-icon"><HeartHandshake size={22} aria-hidden="true" /></span>
            <div>
              <h2 id="caretaker-sharing-heading">{caretaker.name}</h2>
              <p>{caretaker.relationship}</p>
            </div>
          </header>
          <dl>
            <div><dt><CalendarDays size={17} aria-hidden="true" />{t('Daily report', 'दैनिक रिपोर्ट')}</dt><dd>{caretaker.daily ? t('9 AM IST', 'सुबह 9 बजे IST') : t('Off', 'बंद')}</dd></div>
            <div><dt><Siren size={17} aria-hidden="true" />{t('Emergency alerts', 'आपात अलर्ट')}</dt><dd>{caretaker.emergency ? t('On', 'चालू') : t('Off', 'बंद')}</dd></div>
          </dl>
          <button className="outline caretaker-manage" disabled={busy} onClick={manage}><Settings2 size={17} aria-hidden="true" />{t('Manage sharing', 'साझा करने की सेटिंग')}</button>
          <p className="caretaker-demo-note"><ShieldCheck size={16} aria-hidden="true" />{t('Demo inbox only. No calls or texts are sent.', 'यह डेमो इनबॉक्स है। कोई कॉल या संदेश नहीं भेजा जाता।')}</p>
        </aside>
      </div>
    </>}
  </div>
}

function NoticeGroup({ kind, notices }: { kind: CareNotice['kind'], notices: CareNotice[] }) {
  const t = useText()
  const time = new Intl.DateTimeFormat(t('en-IN', 'hi-IN'), { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' })
  const emergency = kind === 'emergency'
  const Icon = emergency ? Siren : CalendarDays
  const headingId = emergency ? 'caretaker-alerts' : 'caretaker-reports'
  return <section className={`caretaker-card caretaker-notices caretaker-notices-${kind}`} aria-labelledby={headingId}>
    <header>
      <span className="caretaker-icon"><Icon size={20} aria-hidden="true" /></span>
      <h2 id={headingId}>{emergency ? t('Emergency alerts', 'आपात अलर्ट') : t('Daily reports', 'दैनिक रिपोर्टें')}</h2>
    </header>
    {notices.length ? <ul className="caretaker-notice-list">
      {notices.map(item => <li key={item.id} className={item.read ? undefined : 'caretaker-notice-unread'}>
        <article>
          <div className="caretaker-notice-head">
            <h3>{t(item.title, emergency ? 'तुरंत हाल पूछने का अनुरोध' : 'सेहत का दैनिक सारांश')}</h3>
            {!item.read && <span className="caretaker-new">{t('New', 'नया')}</span>}
          </div>
          <time dateTime={item.at}>{time.format(new Date(item.at))} {t('IST', 'भारतीय समय')}</time>
          <p lang="en" dir="auto">{item.detail}</p>
        </article>
      </li>)}
    </ul> : <div className="caretaker-notices-empty">
      <p>{emergency ? t('No emergency alerts yet.', 'अभी कोई आपात अलर्ट नहीं है।') : t('No daily reports yet.', 'अभी कोई दैनिक रिपोर्ट नहीं है।')}</p>
      {emergency && <p>{t('Demo check-in requests sent from the care journey appear here.', 'देखभाल पेज से भेजे गए डेमो अनुरोध यहाँ दिखेंगे।')}</p>}
    </div>}
  </section>
}
