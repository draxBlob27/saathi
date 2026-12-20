import { useState } from 'react'
import type { FormEvent } from 'react'
import { ArrowLeft, Bell, CalendarDays, CheckCheck, ClipboardList, HeartHandshake, Settings2, ShieldCheck, Siren, UserRoundPlus } from 'lucide-react'
import type { CareNotice } from './api'
import { useText } from './language'
import { ActionLabel } from './Progress'
import type { CareProps } from './CareSetup'
import './caretaker.css'

function matchingIdentity(value: string, previous: string) {
  const normalize = (text: string) => text.trim().replace(/\s+/g, ' ').toLowerCase()
  return normalize(value) === normalize(previous)
}

export function CaretakerForm({ restricted = false, journey, act, busy, onSaved, externalAvailable = false }: CareProps & {
  onSaved: () => void
  restricted?: boolean
  externalAvailable?: boolean
}) {
  const t = useText()
  const { caretaker, patient } = journey
  const [name, setName] = useState(caretaker?.name ?? '')
  const [relationship, setRelationship] = useState(caretaker?.relationship ?? '')
  const [sendExternally, setSendExternally] = useState(caretaker?.external ?? false)
  const [removing, setRemoving] = useState(false)
  const [error, setError] = useState<'identity' | 'updates' | null>(null)
  const replacing = !!caretaker && (
    !matchingIdentity(name, caretaker.name) || !matchingIdentity(relationship, caretaker.relationship)
  )

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const name = String(data.get('name')).trim()
    const relationship = String(data.get('relationship')).trim()
    const daily = data.has('daily')
    const emergency = data.has('emergency')
    const external = externalAvailable && !replacing && data.has('external')
    if (!name || !relationship) return setError('identity')
    if (!daily && !emergency) return setError('updates')
    setError(null)
    if (await act({ action: 'caretaker', caretaker: { name, relationship, daily, emergency, external } })) onSaved()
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
    <p>{restricted ? t('All caretaker accounts assigned to this team can see shared updates. The name here is a label. To change who has access, stop sharing and ask the administrator to update the accounts before sharing again.',
      'इस टीम के सभी देखभालकर्ता खाते साझा किए गए अपडेट देख सकते हैं। नाम बदलने से पहुँच नहीं बदलती। व्यक्ति बदलने के लिए पहले साझा करना रोकें और व्यवस्थापक से खाते बदलवाएँ।') : t(`Choose what ${patient.name} shares in the caretaker inbox.`, `चुनें कि ${patient.name} देखभालकर्ता के इनबॉक्स में क्या साझा करें।`)}</p>
    <label>{t('Caretaker name', 'देखभालकर्ता का नाम')}<input required name="name" value={name} onChange={event => setName(event.target.value)} maxLength={80}/></label>
    <label>{t('Relationship to patient', 'मरीज़ से रिश्ता')}<input required name="relationship" value={relationship} onChange={event => setRelationship(event.target.value)} maxLength={50} placeholder={t('e.g. Daughter', 'जैसे, बेटी')}/></label>
    <label className="sharing-choice">
      <input name="daily" type="checkbox" defaultChecked={caretaker?.daily}/>
      <span>{t('Daily report', 'दैनिक रिपोर्ट')}<small>{t('Share care call status and latest wearable readings on enrolment, then daily at 9 AM IST.', 'जोड़ते समय और फिर रोज़ सुबह 9 बजे (भारतीय समय) कॉल की स्थिति और डिवाइस की सबसे हाल की रीडिंग साझा करें।')}</small></span>
    </label>
    <label className="sharing-choice">
      <input name="emergency" type="checkbox" defaultChecked={caretaker?.emergency}/>
      <span>{t('Emergency alerts', 'आपात अलर्ट')}<small>{t('Allow the patient to send an urgent check-in request. This never calls emergency services.', 'मरीज़ को तुरंत हाल पूछने का अनुरोध भेजने दें। इससे आपातकालीन सेवाओं को कॉल नहीं जाता।')}</small></span>
    </label>
    {externalAvailable && <label className="sharing-choice">
      <input name="external" type="checkbox" checked={!replacing && sendExternally}
        onChange={event => setSendExternally(event.target.checked)} disabled={replacing}/>
      <span>{t('External notifications', 'ऐप के बाहर सूचनाएँ')}<small>{replacing
        ? t('Save the new caretaker before enabling external notifications.', 'बाहरी सूचनाएँ चालू करने से पहले नए देखभालकर्ता को सहेजें।')
        : t('Send a sign-in reminder to all confirmed subscribers on this team’s Amazon SNS topic. Details stay in Saathi.', 'इस टीम के Amazon SNS विषय के सभी पुष्टि किए हुए सदस्यों को साइन इन करने की सूचना भेजें। पूरी जानकारी साथी में रहेगी।')}</small></span>
    </label>}
    {caretaker && <small>{restricted ? t('Changing the display name or relationship clears the inbox and disables external notifications. Existing accounts keep access to new shared updates.',
      'नाम या रिश्ता बदलने से इनबॉक्स खाली हो जाता है और बाहरी सूचनाएँ बंद हो जाती हैं। नए साझा अपडेट मौजूदा खातों को दिखाई देंगे।') : t('Changing the name or relationship replaces the caretaker and clears the inbox. Turning off an update removes those messages.', 'नाम या रिश्ता बदलने से देखभालकर्ता बदल जाएगा और इनबॉक्स खाली हो जाएगा। कोई अपडेट बंद करने पर उससे जुड़े संदेश हट जाएँगे।')}</small>}
    {error && <div role="alert" className="error">{error === 'identity'
      ? t('Enter a name and relationship.', 'नाम और रिश्ता भरें।')
      : t('Choose at least one type of update or cancel setup.', 'कम से कम एक तरह का अपडेट चुनें या सेटअप रद्द करें।')}</div>}
    <div className="action-row">
      <button className="primary" disabled={busy}><ActionLabel action="caretaker">{caretaker ? t('Save preferences', 'पसंद सहेजें') : t('Allow sharing', 'साझा करने की अनुमति दें')}</ActionLabel></button>
      {caretaker && <button type="button" disabled={busy} className="link danger" onClick={() => setRemoving(true)}>{t('Remove caretaker', 'देखभालकर्ता हटाएँ')}</button>}
    </div>
  </form>
}

export function CaretakerInbox({ journey, act, busy, manage, back, restricted = false }: CareProps & {
  manage: () => void, back: () => void, restricted?: boolean
}) {
  const t = useText()
  const { caretaker, notifications, patient } = journey
  const alerts = notifications.filter(item => item.kind === 'emergency')
  const reports = notifications.filter(item => item.kind === 'daily')
  const consultations = notifications.filter(item => item.kind === 'consultation')
  const unread = notifications.filter(item => !item.read).length

  return <div className="caretaker-page">
    <header className="caretaker-page-head">
      <h1>{t('Caretaker inbox', 'देखभालकर्ता का इनबॉक्स')}</h1>
      {!restricted && <button className="link" onClick={back}><ArrowLeft size={16} aria-hidden="true" />{t('Return to care journey', 'देखभाल पर लौटें')}</button>}
    </header>
    {!caretaker ? <section className="caretaker-card caretaker-empty">
      <span className="caretaker-icon"><HeartHandshake size={27} aria-hidden="true" /></span>
      {restricted ? <h2>{t('No updates are shared yet', 'अभी कोई अपडेट साझा नहीं हुआ है')}</h2> : <>
        <h2>{t(`Add a caretaker for ${patient.name}`, `${patient.name} के लिए देखभालकर्ता जोड़ें`)}</h2>
        <p>{t('Share daily health reports, emergency check-in requests or both.', 'दैनिक स्वास्थ्य रिपोर्ट, तुरंत हाल पूछने के अनुरोध या दोनों साझा करें।')}</p>
        <button className="primary" disabled={busy} onClick={manage}><UserRoundPlus size={17} aria-hidden="true" />{t('Add caretaker', 'देखभालकर्ता जोड़ें')}</button>
      </>}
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
          {consultations.length > 0 && <NoticeGroup kind="consultation" notices={consultations} />}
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
          {!restricted && <button className="outline caretaker-manage" disabled={busy} onClick={manage}><Settings2 size={17} aria-hidden="true" />{t('Manage sharing', 'साझा करने की सेटिंग')}</button>}
          {caretaker.external && <p className="caretaker-demo-note"><ShieldCheck size={16} aria-hidden="true" />{t('External notifications are on. Details stay in the inbox.', 'बाहरी सूचनाएँ चालू हैं। पूरी जानकारी इनबॉक्स में रहती है।')}</p>}
        </aside>
      </div>
    </>}
  </div>
}

// Use the saved notice, since today's readings can change after the report was sent.
export function NoticeDetail({ notice }: { notice: CareNotice }) {
  const t = useText()
  const text = notice.detail
  if (notice.kind === 'consultation') return <span lang={t('en', notice.detailHi ? 'hi' : 'en')}>{t(text, notice.detailHi ?? text)}</span>
  if (notice.kind === 'emergency') return t(text, text.replace(/ requested an urgent check-in[.]$/, ' ने तुरंत हाल पूछने का अनुरोध किया है।'))
  const en = text.replace('IST (simulated) ·', 'IST (sample wearable data) ·')
  const boundary = en.indexOf(' · ')
  if (boundary < 0) return en
  const hi = en.slice(0, boundary) + en.slice(boundary)
    .replace('No care call has started.', 'अभी कॉल शुरू नहीं हुई है।')
    .replace('A care decision is pending.', 'देखभाल के फ़ैसले का इंतज़ार है।')
    .replace('A clinician response is pending.', 'डॉक्टर के जवाब का इंतज़ार है।')
    .replace('A callback is ready.', 'वापसी कॉल तैयार है।')
    .replace('The latest care call is complete.', 'पिछली कॉल पूरी हो गई है।')
    .replace(/Follow-up scheduled for (.+? IST)[.]/, 'अगली कॉल $1 पर तय है।')
    .replace('No wearable readings have been shared.', 'डिवाइस की रीडिंग साझा नहीं की गई हैं।')
    .replace('(sample wearable data)', '(डिवाइस के नमूना आँकड़े)')
    .replace(' steps', ' कदम').replace('pulse ', 'नाड़ी ').replace(' bpm', ' प्रति मिनट')
    .replace('oxygen ', 'ऑक्सीजन ').replace(/sleep ([0-9.]+) h/, 'नींद $1 घंटे')
  return t(en, hi)
}

function NoticeGroup({ kind, notices }: { kind: CareNotice['kind'], notices: CareNotice[] }) {
  const t = useText()
  const time = new Intl.DateTimeFormat(t('en-IN', 'hi-IN'), { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' })
  const labels = {
    emergency: { Icon: Siren, heading: t('Emergency alerts', 'आपात अलर्ट'), titleHi: 'तुरंत हाल पूछने का अनुरोध', empty: t('No emergency alerts yet.', 'अभी कोई आपात अलर्ट नहीं है।') },
    daily: { Icon: CalendarDays, heading: t('Daily reports', 'दैनिक रिपोर्टें'), titleHi: 'सेहत का दैनिक सारांश', empty: t('No daily reports yet.', 'अभी कोई दैनिक रिपोर्ट नहीं है।') },
    consultation: { Icon: ClipboardList, heading: t('Consultation summary', 'परामर्श का सारांश'), titleHi: '', empty: '' },
  }
  const { Icon, heading, titleHi, empty } = labels[kind]
  const headingId = 'caretaker-notices-' + kind
  return <section className={`caretaker-card caretaker-notices caretaker-notices-${kind}`} aria-labelledby={headingId}>
    <header>
      <span className="caretaker-icon"><Icon size={20} aria-hidden="true" /></span>
      <h2 id={headingId}>{heading}</h2>
    </header>
    {notices.length ? <ul className="caretaker-notice-list">
      {notices.map(item => <li key={item.id} className={item.read ? undefined : 'caretaker-notice-unread'}>
        <article>
          <div className="caretaker-notice-head">
            {kind !== 'consultation' && <h3>{t(item.title, titleHi)}</h3>}
            {!item.read && <span className="caretaker-new">{t('New', 'नया')}</span>}
          </div>
          <time dateTime={item.at}>{time.format(new Date(item.at))} {t('IST', 'भारतीय समय')}</time>
          <p dir="auto"><NoticeDetail notice={item}/></p>
        </article>
      </li>)}
    </ul> : <div className="caretaker-notices-empty">
      <p>{empty}</p>
    </div>}
  </section>
}
