import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { ArrowRight, Languages, LockKeyhole, LogOut, ShieldCheck } from 'lucide-react'
import { getSession, setSessionView } from './api'
import type { Role, Session } from './api'
import { useText } from './language'
import { Progress } from './Progress'
import './sign-in.css'

export function SignOut() {
  const t = useText()
  return <form method="post" action="/api/auth/logout" className="account-exit">
    <button title={t('Sign out', 'साइन आउट करें')}><LogOut size={17}/><span>{t('Sign out', 'साइन आउट करें')}</span></button>
  </form>
}

export function AccessGate({ children, toggleLanguage }: {
  children: (role: Role | null) => ReactNode, toggleLanguage: () => void,
}) {
  const t = useText()
  const [session, setSession] = useState<Session>()
  const [failed, setFailed] = useState(false)
  const [checking, setChecking] = useState(false)
  useEffect(() => {
    let mounted = true
    let generation = 0
    async function check(block = false) {
      const start = ++generation
      if (block) setChecking(true)
      try {
        const current = await getSession()
        if (mounted && start === generation) {
          setSessionView(current.view)
          setSession(current)
          setChecking(false)
        }
      } catch {
        if (mounted && start === generation) setFailed(true)
      }
    }
    function expired() { void check(true) }
    function visibility() {
      if (document.hidden) {
        generation++
        setChecking(true)
      } else {
        void check(true)
      }
    }
    function restored(event: PageTransitionEvent) {
      if (event.persisted) expired()
    }
    function focus() { void check() }
    if (!session) void check()
    if (!session?.enabled) return () => { mounted = false }
    window.addEventListener('saathi:expired', expired)
    window.addEventListener('pageshow', restored)
    window.addEventListener('focus', focus)
    document.addEventListener('visibilitychange', visibility)
    return () => {
      mounted = false
      window.removeEventListener('saathi:expired', expired)
      window.removeEventListener('pageshow', restored)
      window.removeEventListener('focus', focus)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [session?.enabled])
  if (failed) return <main className="wrap">
    <div className="error" role="alert">
      {t('Saathi could not check your sign-in.', 'साथी आपका साइन-इन जाँच नहीं सका।')}
      <button className="link" onClick={() => window.location.reload()}>{t('Retry', 'फिर कोशिश करें')}</button>
    </div>
  </main>
  if (!session) return <main className="opening"><Progress label={t('Opening Saathi…', 'साथी खोल रहे हैं…')}/></main>
  if (!session.enabled) return children(null)
  if (session.role) return <div key={session.view + session.role} className="account-workspace" hidden={checking}>
    {children(session.role)}
  </div>
  return <main className="signin-page">
    <div className="signin-card panel">
      <div className="signin-cover"/>
      <section>
        <div className="between">
          <span className="brand"><img src="/saathi.svg" alt=""/>{t('Saathi', 'साथी')}</span>
          <button className="language-button" onClick={toggleLanguage}>
            <Languages size={18}/><span lang={t('hi', 'en')}>{t('हिन्दी', 'English')}</span>
          </button>
        </div>
        <h1>{t('Welcome back', 'आपका स्वागत है')}</h1>
        <p>{t('Sign in with the account your care team invited you to use.', 'अपनी देखभाल टीम से मिले खाते से साइन इन करें।')}</p>
        <a className="primary" href="/api/auth/login"><LockKeyhole size={18}/>
          {t('Sign in with Amazon Cognito', 'Amazon Cognito से साइन इन करें')}<ArrowRight size={18}/>
        </a>
        <small><ShieldCheck size={18}/>{t('Private demo · Use fictional data only', 'निजी डेमो · केवल काल्पनिक जानकारी दें')}</small>
      </section>
    </div>
  </main>
}
