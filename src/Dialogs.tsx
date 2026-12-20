import { useLayoutEffect, useRef } from 'react'
import { Check, ChevronRight, Siren, X } from 'lucide-react'
import { CareSetup } from './CareSetup'
import type { CareProps } from './CareSetup'
import { CaretakerForm } from './Caretaker'
import { CheckIn } from './CheckIn'
import { DisplaySettings } from './Preferences'
import type { usePreferences } from './Preferences'
import { NotificationCenter, openTask } from './Today'
import type { useToday } from './Today'
import { useText } from './language'
import { Timeline } from './JourneyPanels'
import { PrescriptionInbox } from './Prescription'
import { ActionLabel } from './Progress'
import type { DialogType, Screen } from './Shell'
import Wearables from './Wearables'

interface Options extends CareProps {
  restricted: boolean
  externalAvailable: boolean
  kind: DialogType
  close: () => void
  open: (kind: DialogType) => void
  available: boolean
  setAvailable: (value: boolean) => void
  navigate: (screen: Screen) => void
  error: string
  inCall: boolean
  settings: ReturnType<typeof usePreferences>
  today: ReturnType<typeof useToday>
  now: Date
}

export function Modal({ restricted, externalAvailable, kind, close, open, journey, act, busy, available, setAvailable, navigate, error, inCall, settings, today, now }: Options) {
  const t = useText()
  const titles = {
    about: t('How it works', 'यह कैसे काम करता है'), reset: t('Reset demo?', 'डेमो रीसेट करें?'),
    scenario: t('Choose a scenario', 'स्थिति चुनें'), setup: t('Care setup', 'देखभाल सेटअप'),
    caretaker: t('Caretaker sharing', 'देखभालकर्ता से साझा करें'), emergency: t('Alert caretaker?', 'देखभालकर्ता को सूचना भेजें?'),
    prescriptions: t('Prescriptions', 'डॉक्टर के पर्चे'), wearable: t('Connect a wearable', 'डिवाइस जोड़ें'),
    preferences: t('Preferences', 'सेटिंग्स'), notifications: t('Notifications', 'सूचनाएँ'),
    checkin: t('Daily check-in', 'आज की सेहत'), timeline: t('Your call', 'आपकी कॉल'),
  }
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => { el.close() }
  }, [])

  const sendExternal = externalAvailable && journey.caretaker?.external
  function goTo(screen: Screen) {
    close()
    if (!restricted || screen !== 'Caretaker') navigate(screen)
  }

  return (
    <dialog ref={dialog} className={'modal ' + (kind === 'timeline' ? 'call-steps' : kind)}
      onCancel={e => { e.preventDefault(); if (!busy) close() }}
      aria-labelledby="dialog-title" onClick={e => { if (!busy && e.target === dialog.current) close() }}>
      <div>
        <div className="between">
          <h2 id="dialog-title">{titles[kind]}</h2>
          <button className="icon" aria-label={t('Close', 'बंद करें')} disabled={busy} onClick={close}><X size={20}/></button>
        </div>
        {kind === 'preferences' && <DisplaySettings {...settings}/>}
        {kind === 'notifications' && <NotificationCenter today={today} go={target => openTask(target, open, goTo)}/>}
        {kind === 'checkin' && <CheckIn journey={journey} busy={busy} act={act} now={now} done={close}/>}
        {kind === 'timeline' && <Timeline journey={journey} inCall={inCall}/>}
        {kind === 'setup' && <CareSetup restricted={restricted} journey={journey} act={act} busy={busy} inCall={inCall}
          done={() => goTo('Care journey')} caretaker={() => open('caretaker')} reset={() => open('reset')}/>}
        {kind === 'caretaker' && <CaretakerForm restricted={restricted} externalAvailable={externalAvailable} journey={journey} act={act} busy={busy}
          onSaved={() => goTo('Caretaker')}/>}
        {kind === 'emergency' && journey.caretaker?.emergency && <>
          <p>{sendExternal ? t('Send an urgent check-in request to the caretaker inbox and a generic notice to its Amazon SNS subscribers? This does not contact emergency services.',
            'देखभालकर्ता को हाल पूछने का अनुरोध और Amazon SNS के सदस्यों को सामान्य सूचना भेजें? इससे आपातकालीन सेवाओं से संपर्क नहीं होता।') : t('Send an urgent check-in request to ' + journey.caretaker.name + '’s demo inbox? This simulation does not contact anyone outside Saathi or call emergency services.',
             journey.caretaker.name + ' के डेमो इनबॉक्स में तुरंत हालचाल पूछने का अनुरोध भेजें? यह डेमो साथी के बाहर किसी से या आपातकालीन सेवाओं से संपर्क नहीं करता।')}</p>
          <div className="action-row">
            <button className="outline" disabled={busy} onClick={close}>{t('Cancel', 'रद्द करें')}</button>
            <button className="primary alert-action" disabled={busy} onClick={async () => {
              if (await act({ action: 'emergency' })) goTo('Caretaker')
            }}><ActionLabel action="emergency"><Siren size={17}/>{sendExternal ? t('Send alert', 'सूचना भेजें') : t('Send demo alert', 'डेमो सूचना भेजें')}</ActionLabel></button>
          </div>
        </>}
        {kind === 'prescriptions' && <>
          <PrescriptionInbox journey={journey}/>
          {journey.prescriptions.length > 0 &&
            <button className="link rx-plan" onClick={() => goTo('Medicines')}>{t('Manage medicine reminders', 'दवा के रिमाइंडर देखें')}<ChevronRight size={17}/></button>}
        </>}
        {kind === 'wearable' && <Wearables readings={journey.readings} busy={busy}
          onSync={async reading => Boolean(await act({ action: 'sync', reading }))}
          onDisconnect={async () => Boolean(await act({ action: 'disconnect' }))}/>}
        {kind === 'about' && <>
          <p>{restricted ? t('Your account opens the patient workspace for your care team.', 'आपका खाता आपकी देखभाल टीम का मरीज़ पेज खोलता है।') : t('Try Saathi with the sample patient or create fictional profiles in Care setup. All demo roles share this browser.',
            'उदाहरण वाले मरीज़ से शुरुआत करें या देखभाल सेटअप में काल्पनिक प्रोफ़ाइल बनाएँ। इस ब्राउज़र में सभी डेमो भूमिकाएँ एक ही सत्र साझा करती हैं।')}</p>
          <ol>
            <li>{t('Answer the Hindi call. Follow the captions or record a fictional message if transcription is enabled.', 'हिन्दी कॉल उठाएँ। कैप्शन पढ़ें या सुविधा उपलब्ध होने पर एक काल्पनिक संदेश रिकॉर्ड करें।')}</li>
            <li>{t('If the usual doctor is away, decide whether to share the report, records and latest readings with Dr. Sen.', 'अगर आपके डॉक्टर उपलब्ध नहीं हैं तो तय करें कि डॉ. सेन को रिपोर्ट, रिकॉर्ड और ताज़ा रीडिंग भेजनी हैं या नहीं।')}</li>
            <li>{restricted ? t('Your assigned doctor can review the handoff and send a prescription or reply from their own account.', 'आपके डॉक्टर अपने खाते से रिपोर्ट देखकर पर्चा या जवाब भेज सकते हैं।') : t('Switch to Doctor to review the handoff, send a demo prescription or reply.', 'डॉक्टर के पेज पर रिपोर्ट देखें, डेमो पर्चा या जवाब भेजें।')}</li>
            <li>{t('Return to Patient to hear the reply. Open Medicines to set reminders and Health for your timeline.', 'मरीज़ के पेज पर जवाब सुनें। दवाइयाँ में रिमाइंडर बनाएँ और सेहत में अपना इतिहास देखें।')}</li>
          </ol>
          <p>{externalAvailable ? t('Calls and prescriptions are simulated. An enabled SNS topic can send real notifications. Use fictional data only.', 'कॉल और पर्चे डेमो हैं। SNS चालू होने पर असली सूचनाएँ भेजी जा सकती हैं। केवल काल्पनिक जानकारी दें।') : t('Calls, prescriptions and caretaker alerts are simulated. Use fictional data only.', 'कॉल, पर्चे और अलर्ट सिर्फ़ डेमो के लिए हैं। केवल काल्पनिक जानकारी दें।')}</p>
          <button className="primary" onClick={close}>{t('Got it', 'समझ गया')}</button>
        </>}
        {kind === 'reset' && <>
          <p>{t('Clear the current call, activity log and scheduled follow-up? Your health timeline, check-ins, reminders, prescriptions and caretaker messages stay saved. For a fresh start, use Restore sample data in Care setup.',
            'मौजूदा कॉल, गतिविधि लॉग और तय फ़ॉलो-अप हटाएँ? सेहत का इतिहास, चेक-इन, रिमाइंडर, पर्चे और देखभालकर्ता के संदेश सुरक्षित रहेंगे। नई शुरुआत के लिए देखभाल सेटअप से उदाहरण का डेटा वापस लाएँ।')}</p>
          <div className="action-row">
            <button className="outline" disabled={busy} onClick={close}>{t('Cancel', 'रद्द करें')}</button>
            <button className="primary" disabled={busy} onClick={() => act({ action: 'reset' })}><ActionLabel action="reset">{t('Reset demo', 'डेमो रीसेट करें')}</ActionLabel></button>
          </div>
        </>}
        {kind === 'scenario' && <>
          <p>{t('Saathi contacts ' + journey.doctor.name + ' first. Choose what happens when ' + journey.patient.name + ' calls.',
            'साथी पहले ' + journey.doctor.name + ' से संपर्क करता है। चुनें कि कॉल पर आगे क्या होगा।')}</p>
          {[false, true].map(option => (
            <button className="option" key={String(option)} aria-pressed={available === option}
              onClick={() => { setAvailable(option); close() }}>
              <span>
                <strong>{option ? t('Doctor available', 'डॉक्टर उपलब्ध') : t('Doctor away', 'डॉक्टर अनुपलब्ध')}</strong>
                {option ? t('The usual doctor can reply directly.', 'आपके डॉक्टर सीधे जवाब दे सकते हैं।') : t('The patient decides whether to involve Dr. Sen.', 'मरीज़ तय करेंगे कि डॉ. सेन से संपर्क करना है या नहीं।')}
              </span>
              {available === option && <Check size={20}/>}
            </button>
          ))}
        </>}
        {error && <div className="error" role="alert">{error}</div>}
      </div>
    </dialog>
  )
}
