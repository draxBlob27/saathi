import { createContext, useContext } from 'react'

export type Language = 'en' | 'hi'
export const LanguageContext = createContext<Language>('en')

const english = (en: string, _hi: string) => en
const hindi = (_en: string, hi: string) => hi

export function useText() {
  return useContext(LanguageContext) === 'hi' ? hindi : english
}

const day = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
})

export const istDay = (now: Date) => day.format(now)
