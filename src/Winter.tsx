import { useId, useState } from 'react'
import { ArrowUpRight, Check, MessageCircle, Phone, Snowflake } from 'lucide-react'
import { useText } from './language'
import './winter.css'

function WinterLandscape({ fog }: { fog: boolean }) {
  return <svg className="winter-landscape" viewBox="0 0 210 106" preserveAspectRatio="xMaxYMax meet" aria-hidden="true">
    <circle className="winter-sun-halo" cx="148" cy="35" r={fog ? 21 : 26}/>
    <circle className="winter-sun" cx="148" cy="35" r="12"/>
    <path className="winter-ridge" d="M0 85c30-7 48-26 68-32 15-4 44 8 66 3 25-5 42-14 76-9v59H0Z"/>
    <path className="winter-slope" d="M0 99c37-11 59-5 83-10 23-4 40-20 56-21 26-3 47 3 71-5v43H0Z"/>
    {fog ? <>
      <path className="winter-pine" d="m157 55 5 9h-3l5 7h-6v6h-2v-6h-6l5-7h-3Zm21-7 6 11h-3l6 9h-7v8h-3v-8h-8l7-9h-5Zm20 7 5 9h-2l5 7h-7v7h-2v-7h-6l5-7h-3Z"/>
      <path className="winter-mist" d="M54 67h46m20 7h81M63 84h93m14 7h40"/>
    </> : <>
      <path className="winter-pine" d="m130 57 5 8h-3l6 8h-7v8h-2v-8h-7l5-8h-3Zm64-13 6 11h-3l6 9h-8v9h-2v-9h-7l6-9h-4Z"/>
      <path className="winter-house" d="M148 69v12h32V68l-16-11Z"/>
      <path className="winter-roof" d="m143 70 21-17 21 17h-6l-15-12-15 12Z"/>
      <path className="winter-window" d="M155 70h5v6h-5Zm12 0h5v6h-5Z"/>
      <path className="winter-mist" d="M77 93c27 0 34-5 53-7m30 8c19 0 33-3 50-8"/>
    </>}
  </svg>
}

export function WinterMornings({ steps, dates, report, linkToCall }: {
  steps: readonly [number, number], dates?: readonly [string, string],
  report: 'waiting' | 'scripted' | 'recorded', linkToCall: boolean,
}) {
  const t = useText()
  const title = useId()
  const [selected, select] = useState(0)
  const days = [
    {
      name: dates?.[0] ?? t('Yesterday', 'कल'),
      ask: t('Ask about her walk', 'टहलने के बारे में पूछें'),
      question: t('Did the weather change your plans for a walk?', 'क्या मौसम की वजह से आपके टहलने का प्लान बदल गया?'),
      answer: t('Fog kept Savita indoors', 'कोहरे की वजह से सविता घर पर रहीं'),
      detail: t('Savita said it was very foggy. She missed her morning walk.', 'सविता ने बताया कि घना कोहरा था। वह सुबह टहलने नहीं गईं।'),
    },
    {
      name: dates?.[1] ?? t('Today', 'आज'),
      ask: t('Ask how she felt', 'पूछें कि उन्हें कैसा लगा'),
      question: dates
        ? t('How did you feel when you got up that morning?', 'उस सुबह उठते समय आपको कैसा लगा?')
        : t('How did you feel when you got up today?', 'आज सुबह उठते समय आपको कैसा लगा?'),
      answer: t('Getting up was hard', 'बिस्तर से उठना मुश्किल था'),
      detail: t('Savita said it was hard to get out of bed. Her knees had hurt more for three days.',
        'सविता ने बताया कि बिस्तर से उठना मुश्किल था। तीन दिन से उनके घुटनों में ज़्यादा दर्द था।'),
    },
  ] as const
  const day = days[selected]
  const heading = report === 'scripted' ? day.answer : report === 'recorded' ? t('Savita’s recording', 'सविता का रिकॉर्ड किया हुआ संदेश') : day.ask
  const detail = report === 'scripted' ? day.detail : report === 'recorded'
    ? t('Savita sent her own message. Ask her what was different that morning.', 'सविता ने अपना संदेश भेजा। उनसे पूछें कि उस सुबह क्या अलग था।') : day.question
  const unit = t('steps', 'कदम')

  return <section className="winter-mornings" aria-labelledby={title}>
    <div className="winter-header">
      <div>
        <h3 id={title}>{t('Two winter mornings', 'सर्दियों की दो सुबहें')}</h3>
        <p>{t('Same step count. What changed for Savita?', 'कदम बराबर थे। सविता के लिए क्या बदला?')}</p>
      </div>
      <span className="winter-label"><Snowflake size={14} aria-hidden="true"/>{t('Simulated story', 'काल्पनिक कहानी')}</span>
    </div>
    <div className="winter-days" role="group" aria-label={t('Compare mornings', 'सुबहों की तुलना करें')}>
      {days.map(({ name }, index) => <button key={index} type="button" className={'winter-day ' + (index === 0 ? 'fog' : 'dawn')}
        aria-pressed={selected === index} aria-label={`${name}, ${steps[index]} ${unit}`} onClick={() => select(index)}>
        <WinterLandscape fog={index === 0}/>
        <span className="winter-day-label">{name}</span>
        <span className="winter-reading"><strong>{steps[index]}</strong><span>{unit}</span></span>
        {selected === index && <span className="winter-selected" aria-hidden="true"><Check size={13}/></span>}
      </button>)}
    </div>
    <div className="winter-footer">
      <div className="winter-detail" aria-live="polite" aria-atomic="true">
        <span className="winter-message-icon"><MessageCircle size={17} aria-hidden="true"/></span>
        <div><h4>{heading}</h4><p>{detail}</p></div>
      </div>
      {report === 'waiting' && linkToCall && <a className="winter-call" href="#patient-call">
        <Phone size={16} aria-hidden="true"/>{t('Go to the call', 'कॉल पर जाएँ')}<ArrowUpRight size={14} aria-hidden="true"/>
      </a>}
    </div>
  </section>
}
