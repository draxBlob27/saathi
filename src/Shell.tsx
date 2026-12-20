import {
  Activity, Bell, ChevronRight, CircleHelp, FileClock, HeartHandshake, Home,
  Languages, Pill, RotateCcw, Settings2, Stethoscope, UserRound, UserRoundPlus,
} from 'lucide-react'
import { SignOut } from './SignIn'
import type { DemoScenarioAction, Journey, Role } from './api'
import { useText } from './language'

export type Screen = 'Care journey' | 'Medicines' | 'Health' | 'Profile' | 'Clinician view' | 'Caretaker' | 'Activity log'
export type DialogType = 'setup' | 'emergency' | 'about' | 'wearable' | 'prescriptions' | 'caretaker'
  | 'reset' | 'scenario' | 'checkin' | 'preferences' | 'notifications' | 'timeline' | DemoScenarioAction

type Props = {
  role: Role | null
  screen: Screen
  journey?: Journey
  busy: boolean
  unread: number
  open: (dialog: DialogType) => void
  navigate: (screen: Screen) => void
  toggleLanguage: () => void
}

export function Shell({ role, screen, journey, busy, unread, open, navigate, toggleLanguage }: Props) {
  const t = useText()
  const patientViews = [
    { name: 'Care journey', label: t('Home', 'होम'), icon: Home },
    { name: 'Medicines', label: t('Medicines', 'दवाइयाँ'), icon: Pill },
    { name: 'Health', label: t('Health', 'सेहत'), icon: Activity },
    { name: 'Profile', label: t('Profile', 'प्रोफ़ाइल'), icon: UserRound },
  ] as const
  const roles = [
    { name: 'Care journey', label: t('Care journey', 'मरीज़ की देखभाल'), short: t('Patient', 'मरीज़'), icon: UserRound, notify: false },
    { name: 'Clinician view', label: t('Clinician view', 'डॉक्टर का पेज'), short: t('Doctor', 'डॉक्टर'), icon: Stethoscope, notify: journey?.stage === 'review' },
    { name: 'Caretaker', label: t('Caretaker', 'देखभालकर्ता'), short: t('Caretaker', 'सहायक'), icon: HeartHandshake, notify: journey?.notifications.some(n => !n.read) },
  ] as const
  const patient = patientViews.some(item => item.name === screen)
  const activeRole = role === 'patient' ? t('Patient', 'मरीज़')
    : role === 'caretaker' ? t('Caretaker', 'देखभालकर्ता')
    : role === 'primary' ? t('Usual doctor', 'नियमित डॉक्टर') : t('Covering doctor', 'वैकल्पिक डॉक्टर')
  const tools = [
    { label: t('Care setup', 'देखभाल सेटअप'), icon: UserRoundPlus, action: () => open('setup'), locked: busy },
    { label: t('Activity log', 'गतिविधि लॉग'), icon: FileClock, action: () => navigate('Activity log'), locked: false },
    { label: t('Restart scenario', 'स्थिति फिर से शुरू करें'), icon: RotateCcw, action: () => open('reset'), locked: busy },
    { label: t('How it works', 'यह कैसे काम करता है'), icon: CircleHelp, action: () => open('about'), locked: busy },
  ]
  return <header className="app-header">
    <div className="demo-strip">
      <div className="wrap">
        <div className="demo-disclosure">
          <span className="demo-badge">{t('Demo mode', 'डेमो मोड')}</span>
          <span>{t('Fictional patient data and simulated calls.', 'मरीज़ की जानकारी और कॉल काल्पनिक हैं।')}</span>
        </div>
        {role ? <span className="account-role">{activeRole}</span> : <nav className="demo-roles" aria-label={t('Care roles', 'देखभाल की भूमिकाएँ')}>
          {roles.map(({ name, label, short, icon: Icon, notify }) =>
            <button key={name} aria-label={label} title={label}
              aria-current={screen === name || (name === 'Care journey' && patient) ? 'page' : undefined}
              onClick={() => navigate(name)}>
              <Icon size={16}/><span>{short}</span>{notify && <i className="notify"/>}
            </button>)}
        </nav>}
        <div className="demo-tools">
          {(!role || role === 'patient') && tools.map(({ label, icon: Icon, action, locked }) =>
            <button key={label} aria-label={label} title={label} onClick={action} disabled={!journey || locked}>
              <Icon size={17}/><span>{label}</span>
            </button>)}
        </div>
        {role && <SignOut/>}
      </div>
    </div>
    <div className="wrap app-bar">
      <button className="brand" onClick={() => navigate(role && role !== 'patient' ? screen : 'Care journey')} aria-label={t('Saathi home', 'साथी होम')}>
        <img src="/saathi.svg" alt="" />{t('Saathi', 'साथी')}
      </button>
      {patient ? <nav className="patient-nav" aria-label={t('Patient navigation', 'मरीज़ के विकल्प')}>
        {patientViews.map(({ name, label, icon: Icon }) => (
          <button key={name} onClick={() => navigate(name)} aria-current={screen === name ? 'page' : undefined}>
            <Icon size={20}/>{label}
          </button>
        ))}
      </nav> : <span className="workspace-name">
        <ChevronRight size={18}/>
        {screen === 'Clinician view' ? t('Doctor', 'डॉक्टर') : screen === 'Caretaker' ? t('Caretaker', 'देखभालकर्ता') : t('Activity log', 'गतिविधि लॉग')}
      </span>}
      <div className="app-tools">
        <button className="language-button" title={t('Switch to Hindi', 'Switch to English')} onClick={toggleLanguage}>
          <Languages size={18}/><span lang={t('hi', 'en')}>{t('हिन्दी', 'English')}</span>
        </button>
        {patient && <button className="icon bell" disabled={!journey || busy} onClick={() => open('notifications')}
          aria-label={t('Notifications', 'सूचनाएँ')} aria-description={t(unread + ' unread', unread + ' अपठित')}
          title={t('Notifications', 'सूचनाएँ')}>
          <Bell size={21}/>{unread > 0 && <span>{unread > 9 ? '9+' : unread}</span>}
        </button>}
        <button className="icon" title={t('Preferences', 'सेटिंग्स')} aria-label={t('Preferences', 'सेटिंग्स')}
          disabled={!journey || busy} onClick={() => open('preferences')}><Settings2 size={22}/></button>
      </div>
    </div>
  </header>
}
