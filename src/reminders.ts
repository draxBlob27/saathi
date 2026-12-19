import type { Dose, Journey, Prescription } from './api'
import { istDay } from './language'

export interface ReminderDose {
  scheduleId: string
  dueAt: string
  prescription: Prescription
  state: 'due' | 'upcoming' | 'taken' | 'skipped' | 'snoozed'
  snoozedUntil: string | null
}

export function todayDoses(journey: Journey, now: Date): ReminderDose[] {
  const day = istDay(now)
  const nowTime = now.getTime()
  const prescriptions = new Map(journey.prescriptions.map(prescription => [prescription.id, prescription]))
  const schedules = journey.schedules.filter(schedule => !schedule.stoppedAt)
  const schedulesById = new Map(schedules.map(schedule => [schedule.id, schedule]))
  // Recreating a schedule must not prompt for a dose already recorded for the same prescription.
  const prescriptionIds = new Map(journey.schedules.map(schedule => [schedule.id, schedule.prescriptionId]))
  const recorded = new Map<string, Dose>()
  const snoozes = new Map<string, Dose>()
  for (const dose of journey.doses) {
    const due = Date.parse(dose.dueAt)
    if (dose.status === 'snoozed') snoozes.set(`${dose.scheduleId}:${due}`, dose)
    else recorded.set(`${prescriptionIds.get(dose.scheduleId)}:${due}`, dose)
  }
  const result: ReminderDose[] = []

  function addOccurrence(scheduleId: string, dueTime: number, prescription: Prescription) {
    const log = recorded.get(`${prescription.id}:${dueTime}`) ?? snoozes.get(`${scheduleId}:${dueTime}`)
    const snoozedUntil = log?.snoozedUntil ?? null
    const state = log?.status === 'taken' || log?.status === 'skipped' ? log.status
      : snoozedUntil && Date.parse(snoozedUntil) > nowTime ? 'snoozed'
      : dueTime > nowTime ? 'upcoming' : 'due'
    result.push({ scheduleId, dueAt: new Date(dueTime).toISOString(), prescription, state, snoozedUntil })
  }

  for (const schedule of schedules) {
    const prescription = prescriptions.get(schedule.prescriptionId)
    if (!prescription || day < schedule.startDate || day > schedule.endDate) continue
    const firstMinute = Math.floor(Date.parse(schedule.createdAt) / 60_000) * 60_000
    for (const time of schedule.times) {
      const dueTime = Date.parse(`${day}T${time}:00+05:30`)
      if (dueTime >= firstMinute) addOccurrence(schedule.id, dueTime, prescription)
    }
  }

  for (const dose of journey.doses) {
    if (dose.status !== 'snoozed' || !dose.snoozedUntil || istDay(new Date(dose.snoozedUntil)) !== day) continue
    const dueTime = Date.parse(dose.dueAt)
    if (istDay(new Date(dueTime)) >= day) continue
    const schedule = schedulesById.get(dose.scheduleId)
    const prescription = schedule && prescriptions.get(schedule.prescriptionId)
    if (prescription) addOccurrence(dose.scheduleId, dueTime, prescription)
  }

  return result.sort((a, b) => a.dueAt.localeCompare(b.dueAt) || a.scheduleId.localeCompare(b.scheduleId))
}
