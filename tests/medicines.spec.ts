import { expect, test, type Page } from '@playwright/test'
import type { Journey, Prescription, Schedule } from '../src/api'
import { istDay } from '../src/language'
import { todayDoses } from '../src/reminders'

const indiaTime = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})

async function openMedicines(page: Page) {
  await page.getByRole('button', { name: 'Medicines', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Medicines', exact: true })).toBeVisible()
}

async function issueFictionalPrescription(page: Page) {
  await page.getByRole('button', { name: 'Answer call' }).click()
  const skip = page.getByRole('button', { name: 'Skip line' })
  await skip.click()
  await skip.click()
  await skip.click()
  await page.getByRole('button', { name: 'Share with Dr. Sen' }).click()
  await page.getByRole('button', { name: 'Open clinician view' }).click()
  await page.getByRole('button', { name: 'Write prescription' }).click()
  const form = page.getByRole('dialog', { name: 'Write a prescription' })
  await form.getByLabel('Medicine', { exact: true }).fill('Fictional sample reminder')
  await form.getByLabel('Dosage', { exact: true }).fill('Example dose')
  await form.getByLabel('Frequency', { exact: true }).fill('Example frequency')
  await form.getByLabel('Duration', { exact: true }).fill('Example duration')
  await form.getByLabel(/Additional instructions/).fill('Fictional directions from the clinician.')
  await form.getByRole('button', { name: 'Send prescription' }).click()
  await expect(form).toBeHidden()
  await page.getByRole('button', { name: 'Care journey', exact: true }).click()
}

async function currentMinute() {
  const now = new Date()
  // The server uses real time and rejects occurrences before the creation minute.
  if (now.getSeconds() >= 53) await new Promise(resolve => setTimeout(resolve, (61 - now.getSeconds()) * 1_000))
  return new Date()
}

async function useCurrentMinute(page: Page) {
  const now = await currentMinute()
  const dialog = page.getByRole('dialog', { name: 'Set a medicine reminder' })
  await dialog.getByLabel('Start date').fill(istDay(now))
  await dialog.getByLabel('End date').fill(istDay(now))
  await dialog.getByLabel('Time 1', { exact: true }).fill(indiaTime.format(now))
}

for (const result of ['Taken', 'Skipped']) {
  test('mobile prescription reminders record a dose as ' + result, async ({ page }) => {
    test.setTimeout(70_000)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/')
    await openMedicines(page)
    await expect(page.getByRole('heading', { name: 'No prescriptions yet' })).toBeVisible()
    await page.getByRole('button', { name: 'Care journey', exact: true }).click()
    await issueFictionalPrescription(page)
    await openMedicines(page)

    await page.getByRole('button', { name: 'Set reminder' }).click()
    const form = page.getByRole('dialog', { name: 'Set a medicine reminder' })
    await expect(form.getByText('Fictional directions from the clinician.')).toBeVisible()
    await expect(form.getByLabel('Time 1', { exact: true })).toHaveValue('')
    await useCurrentMinute(page)
    await form.getByRole('button', { name: 'Add a time' }).click()
    await form.getByLabel('Time 2', { exact: true }).fill(await form.getByLabel('Time 1', { exact: true }).inputValue())
    await form.getByRole('button', { name: 'Review reminder' }).click()
    await expect(form.getByRole('alert')).toHaveText('Enter a different time for each reminder.')
    await form.getByRole('button', { name: 'Remove time 2' }).click()
    await useCurrentMinute(page)
    await form.getByRole('button', { name: 'Review reminder' }).click()

    const review = page.getByRole('dialog', { name: 'Review your reminder' })
    await expect(review).toContainText('India time (IST)')
    const before = await page.request.get('/api/journey')
    expect((await before.json()).schedules).toEqual([])
    await review.getByRole('button', { name: 'Confirm reminder' }).click()
    await expect(review).toBeHidden()

    const today = page.getByRole('region', { name: 'Today’s doses' })
    await expect(today.getByText('Due now')).toBeVisible({ timeout: 18_000 })
    await today.getByRole('button', { name: /^Snooze 10 min/ }).click()
    await expect(today.getByText('Snoozed', { exact: true })).toBeVisible()
    await today.getByRole('button', { name: result === 'Taken' ? /^Mark taken/ : /^Skip dose/ }).click()
    const history = page.getByRole('region', { name: 'Dose history' })
    await expect(history.getByText(result, { exact: true })).toBeVisible()

    await page.getByRole('button', { name: 'Stop reminder', exact: true }).click()
    const stop = page.getByRole('dialog', { name: 'Stop this reminder?' })
    await stop.getByRole('button', { name: 'Stop reminder', exact: true }).click()
    await expect(today.getByRole('heading', { name: 'No reminders today' })).toBeVisible()
    await expect(history.getByText(result, { exact: true })).toBeVisible()

    await page.getByRole('button', { name: 'Schedule again' }).click()
    const tomorrow = istDay(new Date(Date.now() + 86_400_000))
    await form.getByLabel('Start date').fill(tomorrow)
    await form.getByLabel('End date').fill(tomorrow)
    await form.getByLabel('Time 1', { exact: true }).fill('08:30')
    await form.getByRole('button', { name: 'Review reminder' }).click()
    await review.getByRole('button', { name: 'Confirm reminder' }).click()
    await expect(review).toBeHidden()
    await page.reload()
    await openMedicines(page)
    await expect(history.getByText(result, { exact: true })).toBeVisible()
    await expect(today.getByRole('heading', { name: 'No reminders today' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Stop reminder', exact: true })).toBeVisible()
  })
}

test('today’s occurrences use the IST day, creation minute and a cross-midnight snooze', () => {
  const prescription: Prescription = {
    id: 'prescription', journeyId: 'journey', doctor: 'Demo doctor', at: '2026-06-02T12:00:00Z',
    medicine: 'Fictional medicine', dosage: '', frequency: '', duration: '', instructions: '',
  }
  const schedule: Schedule = {
    id: 'schedule', prescriptionId: prescription.id, startDate: '2026-06-03', endDate: '2026-06-03',
    times: ['00:00', '00:01', '23:58'], createdAt: '2026-06-02T18:31:30Z', stoppedAt: null,
  }
  const journey = {
    prescriptions: [prescription], schedules: [schedule], doses: [{
      scheduleId: schedule.id, dueAt: '2026-06-03T23:58:00+05:30', status: 'snoozed' as const,
      at: '2026-06-03T23:59:00+05:30', snoozedUntil: '2026-06-04T00:09:00+05:30',
    }],
  } as Journey

  const start = todayDoses({ ...journey, doses: [] }, new Date('2026-06-03T00:01:30+05:30'))
  expect(start.map(({ dueAt, state }) => [dueAt, state])).toEqual([
    ['2026-06-02T18:31:00.000Z', 'due'],
    ['2026-06-03T18:28:00.000Z', 'upcoming'],
  ])
  const snoozing = new Date('2026-06-04T00:02:00+05:30')
  expect(todayDoses(journey, snoozing)).toEqual([{
    scheduleId: schedule.id, dueAt: '2026-06-03T18:28:00.000Z', state: 'snoozed', prescription,
    snoozedUntil: '2026-06-04T00:09:00+05:30',
  }])
  expect(todayDoses(journey, new Date('2026-06-04T00:09:00+05:30'))[0]?.state).toBe('due')
  expect(todayDoses(journey, new Date('2026-06-05T00:00:00+05:30'))).toEqual([])
  expect(todayDoses({ ...journey, schedules: [{ ...schedule, stoppedAt: '2026-06-03T23:59:30+05:30' }] }, snoozing)).toEqual([])
})

test('recreating a schedule cannot reopen a finalized dose for the same prescription', () => {
  const now = new Date('2026-06-03T10:30:55+05:30')
  const schedule: Schedule = {
    id: 'original', prescriptionId: 'a', startDate: '2026-06-03', endDate: '2026-06-03',
    times: ['10:30', '20:30'], createdAt: '2026-06-03T10:30:05+05:30', stoppedAt: null,
  }
  for (const status of ['taken', 'skipped'] as const) {
    const journey = {
      prescriptions: [{ id: 'a' }, { id: 'b' }],
      schedules: [
        { ...schedule, stoppedAt: '2026-06-03T10:30:30+05:30' },
        { ...schedule, id: 'replacement', createdAt: '2026-06-03T10:30:40+05:30' },
        { ...schedule, id: 'separate', prescriptionId: 'b', times: ['10:30'] },
      ],
      doses: [{ scheduleId: 'original', dueAt: '2026-06-03T05:00:00Z', status, snoozedUntil: null }],
    } as Journey
    expect(todayDoses(journey, now).map(dose => [dose.scheduleId, dose.state])).toEqual([
      ['replacement', status], ['separate', 'due'], ['replacement', 'upcoming'],
    ])
  }
})
