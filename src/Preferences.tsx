import { useLayoutEffect, useState } from 'react'
import { Contrast, Languages, Moon, Sparkles, Type } from 'lucide-react'
import type { Language } from './language'
import { useText } from './language'

export type Preferences = {
  language: Language
  dark: boolean
  large: boolean
  contrast: boolean
  reduceMotion: boolean
}

function loadPreferences(): Preferences {
  let saved: Partial<Preferences> = {}
  try {
    saved = JSON.parse(localStorage.getItem('saathi.preferences') || '{}') || {}
  } catch { /* Storage can be blocked in a private session. */ }
  return {
    language: saved.language === 'hi' ? 'hi' : 'en',
    dark: saved.dark === true,
    contrast: saved.contrast === true,
    large: saved.large === true,
    reduceMotion: saved.reduceMotion === true,
  }
}

export function usePreferences() {
  const [preferences, setPreferences] = useState(loadPreferences)
  useLayoutEffect(() => {
    const root = document.documentElement
    root.lang = preferences.language
    root.dataset.theme = preferences.dark ? 'dark' : 'light'
    root.dataset.large = String(preferences.large)
    root.dataset.contrast = String(preferences.contrast)
    root.dataset.reduced = String(preferences.reduceMotion)
    try {
      localStorage.setItem('saathi.preferences', JSON.stringify(preferences))
    } catch { /* Retain preferences in memory. */ }
  }, [preferences])
  return { preferences, setPreferences }
}

export function DisplaySettings({ preferences, setPreferences }: ReturnType<typeof usePreferences>) {
  const t = useText()
  const switches = [
    { key: 'large', icon: Type, title: t('Large text', 'बड़ा टेक्स्ट') },
    { key: 'dark', icon: Moon, title: t('Dark mode', 'डार्क मोड') },
    { key: 'contrast', icon: Contrast, title: t('High contrast', 'ज़्यादा कंट्रास्ट') },
    { key: 'reduceMotion', icon: Sparkles, title: t('Reduce motion', 'एनिमेशन कम करें') },
  ] as const
  return <div className="preferences-list">
    <div className="language-choice">
      <Languages size={20}/>{t('Language', 'भाषा')}
      <div className="range">
        {(['en', 'hi'] as const).map(language =>
          <button key={language} lang={language} aria-pressed={preferences.language === language}
            onClick={() => setPreferences({ ...preferences, language })}>{language === 'hi' ? 'हिन्दी' : 'English'}</button>)}
      </div>
    </div>
    {switches.map(({ key, icon: Icon, title }) => (
      <button key={key} role="switch" aria-checked={preferences[key]}
        onClick={() => setPreferences({ ...preferences, [key]: !preferences[key] })}>
        <Icon size={20}/>{title}<span className="toggle"/>
      </button>
    ))}
    <small>{t('Applies to all care views on this device. Original records and prescriptions keep their language.',
      'इस डिवाइस पर देखभाल के सभी पेजों पर लागू होगा। मूल रिकॉर्ड और पर्चे अपनी भाषा में ही रहेंगे।')}</small>
  </div>
}
