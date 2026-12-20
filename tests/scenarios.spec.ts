import { expect, test, type Page } from '@playwright/test'
import type { Journey } from '../src/api'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

async function readJourney(page: Page): Promise<Journey> {
  const response = await page.request.get('/api/journey')
  expect(response.ok()).toBe(true)
  return response.json()
}

test('the judge link opens with a completed consultation and a visible caretaker update', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/?demo=judge')
  await expect(page.getByRole('heading', { name: 'Follow-up scheduled' })).toBeVisible()
  const update = page.getByRole('region', { name: 'Latest caretaker update' })
  await expect(update).toBeInViewport()
  await expect(update).toContainText('Anjali Sharma · Daughter')
  await expect(update).toContainText('Latest daily report')
  await expect(update).toContainText('Urgent check-in requested')
  await expect(update).toContainText('Consultation summary shared')
  await expect(update).toContainText('620 steps')
  await expect(update).not.toContainText('Demo tablet (sample)')

  await expect(page.getByText('Hindi callback', { exact: true })).toBeVisible()
  await expect(page.getByText('Please come to the clinic today and bring your prescriptions.', { exact: true })).toBeVisible()
  await button(page, 'Replay callback').click()
  await expect(page.locator('audio')).toHaveAttribute('src', '/audio/visit.mp3')

  await page.getByRole('button', { name: /^Prescriptions/ }).click()
  const prescriptions = page.getByRole('list', { name: 'Issued prescriptions' })
  await expect(prescriptions.getByRole('listitem')).toHaveCount(1)
  await expect(prescriptions).toContainText('Demo tablet (sample)')
  await page.keyboard.press('Escape')
  await button(page, 'Medicines').click()
  await expect(page.getByText(/Your next reminders start on/)).toBeVisible()
  const reminders = page.getByRole('region', { name: 'Prescription reminders' })
  await expect(reminders).toContainText('Demo tablet (sample)')
  await expect(reminders).toContainText('08:00')

  await button(page, 'Health').click()
  const timeline = page.getByRole('region', { name: 'Health timeline' })
  await timeline.getByRole('button', { name: 'Check-ins' }).click()
  await expect(timeline.getByRole('listitem')).toHaveCount(3)

  await button(page, 'Home').click()
  await update.getByRole('button', { name: 'Open caretaker inbox' }).click()
  await expect(page.getByRole('heading', { name: 'Caretaker inbox' })).toBeVisible()
  await expect(page.getByText('Daily wellbeing summary', { exact: true })).toBeVisible()
  await expect(page.getByText('Emergency check-in requested', { exact: true })).toBeVisible()
  const consultation = page.getByRole('region', { name: 'Consultation summary' })
  await expect(consultation).toContainText(/visit the clinic today/i)
  await expect(consultation).toContainText('Demo tablet (sample)')
  await expect(consultation).not.toContainText('Fictional example for the walkthrough.')
  await button(page, 'Activity log').click()
  await expect(page.getByRole('region', { name: 'Handoff execution' }).getByRole('button', { name: /Prepare handoff/ })).toBeVisible()
  const initial = await readJourney(page)
  expect(initial.caretaker?.external).toBeFalsy()
  expect(initial.trace.every(step => step.durationMs > 0)).toBe(true)

  await page.reload()
  await expect(page.getByRole('heading', { name: 'Follow-up scheduled' })).toBeVisible()
  expect((await readJourney(page)).id).toBe(initial.id)
})

test('switching modes confirms replacement and preserves each browser’s chosen journey on reload', async ({ page, browser }) => {
  await page.goto('/')
  await expect(button(page, 'Answer call')).toBeVisible()
  await button(page, '14 days').click()
  await expect(page.getByText('14 of 14 days recorded')).toBeVisible()
  const ready = await readJourney(page)
  expect(ready.prescriptions).toHaveLength(0)
  expect(ready.followUpAt).toBeNull()

  const other = await browser.newPage()
  try {
    await other.goto('/?demo=judge')
    await expect(other.getByRole('heading', { name: 'Follow-up scheduled' })).toBeVisible()
    const otherJourney = await readJourney(other)

    await button(page, 'Explore completed journey').click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText('saved care data in this browser session')
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused()
    await page.keyboard.press('Escape')
    expect((await readJourney(page)).id).toBe(ready.id)
    await button(page, 'Explore completed journey').click()
    await dialog.getByRole('button', { name: 'Open completed journey' }).click()
    await expect(page.getByRole('heading', { name: 'Follow-up scheduled' })).toBeVisible()
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Follow-up scheduled' })).toBeVisible()

    await page.goto('/?demo=judge')
    await button(page, 'Start a fresh journey').click()
    await dialog.getByRole('button', { name: 'Start fresh' }).click()
    await expect(button(page, 'Answer call')).toBeVisible()
    const fresh = await readJourney(page)
    expect(fresh).toMatchObject({ stage: 'ready', followUpAt: null, prescriptions: [], checkIns: [], schedules: [] })
    await page.reload()
    await expect(button(page, 'Answer call')).toBeVisible()
    expect((await readJourney(page)).id).toBe(fresh.id)

    await other.reload()
    await expect(other.getByRole('heading', { name: 'Follow-up scheduled' })).toBeVisible()
    expect((await readJourney(other)).id).toBe(otherJourney.id)
  } finally {
    await other.close()
  }
})

test('an open confirmation cannot replace a journey updated in another tab', async ({ page, context }) => {
  await page.goto('/?demo=judge')
  await button(page, 'Start a fresh journey').click()
  const otherTab = await context.newPage()
  await otherTab.goto('/')
  await button(otherTab, 'Caretaker').click()
  await button(otherTab, 'Mark all read').click()
  await expect(otherTab.getByRole('status')).toHaveText('You’re all caught up')

  await page.bringToFront()
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('alert')).toContainText('The journey changed in another tab')
  await expect(dialog.getByRole('button', { name: 'Start fresh' })).toBeDisabled()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByRole('heading', { name: 'Follow-up scheduled' })).toBeVisible()
  expect((await readJourney(page)).notifications.every(notice => notice.read)).toBe(true)
})

test('Hindi scenario controls work on a small screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 760 })
  await page.goto('/?demo=judge')
  await button(page, 'हिन्दी').click()
  const choices = page.getByRole('group', { name: 'देखभाल के सफ़र के विकल्प' })
  await expect(choices.getByRole('button', { name: 'पूरा हुआ सफ़र देखें' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'देखभालकर्ता की ताज़ा जानकारी' })).toContainText('Anjali Sharma · बेटी')
  await expect(page.getByRole('region', { name: 'देखभालकर्ता की ताज़ा जानकारी' })).toContainText('ताज़ा दैनिक रिपोर्ट')
  await expect(page.getByRole('region', { name: 'देखभालकर्ता की ताज़ा जानकारी' })).toContainText('620 कदम')
  await expect(page.getByRole('region', { name: 'देखभालकर्ता की ताज़ा जानकारी' })).toContainText('परामर्श का सारांश साझा हुआ')
  expect(await page.locator('html').evaluate(html => html.scrollWidth)).toBeLessThanOrEqual(320)

  await choices.getByRole('button', { name: 'नया सफ़र शुरू करें' }).click()
  const dialog = page.getByRole('dialog', { name: 'नया सफ़र शुरू करें?' })
  await expect(dialog.getByRole('button', { name: 'रद्द करें' })).toBeFocused()
  await dialog.getByRole('button', { name: 'नया सफ़र शुरू करें' }).click()
  await expect(button(page, 'कॉल उठाएँ')).toBeVisible()
})

test('the latest consultation stays visible when daily reports are off', async ({ page }) => {
  let previousConsultation = false
  await page.route('**/api/journey?demo=judge', async route => {
    const response = await route.fetch()
    const journey: Journey = await response.json()
    const consultation = journey.notifications.find(notice => notice.kind === 'consultation')
    if (!consultation) throw new Error('The demo fixture is missing its consultation summary.')
    await route.fulfill({ response, json: {
      ...journey,
      caretaker: { ...journey.caretaker, daily: false },
      notifications: [previousConsultation ? { ...consultation, id: 'consultation-previous' } : consultation,
        ...journey.notifications.filter(notice => notice.kind === 'emergency')],
    } })
  })
  await page.goto('/?demo=judge')
  const update = page.getByRole('region', { name: 'Latest caretaker update' })
  await expect(update).toContainText('Consultation summary shared')
  await expect(update).not.toContainText('Urgent check-in requested')
  await expect(update).not.toContainText('Demo tablet (sample)')
  await update.getByRole('button', { name: 'Open caretaker inbox' }).click()
  await expect(page.getByRole('region', { name: 'Consultation summary' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Daily reports' })).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Emergency alerts' })).toBeVisible()

  previousConsultation = true
  await page.reload()
  await expect(update).toBeVisible()
  await expect(update).not.toContainText('Consultation summary shared')
  await update.getByRole('button', { name: 'Open caretaker inbox' }).click()
  await expect(page.getByRole('region', { name: 'Consultation summary' })).toBeVisible()
})
