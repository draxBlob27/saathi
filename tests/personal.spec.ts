import { expect, test, type Page } from '@playwright/test'
import type { Action, Journey } from '../src/api'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

test('health details and contact are editable without replacing the patient or enabling sharing', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto('/')
  await button(page, 'Profile').click()
  await button(page, 'Edit profile').click()
  const fields = {
    'Allergies': 'Demo allergy',
    'Health conditions': 'Demo condition',
    'Current medicines': 'Fictional medicine',
    'Contact name': 'Demo contact',
    'Phone number': '+91 00000 00000',
  }
  for (const [name, value] of Object.entries(fields)) await page.getByLabel(name, { exact: true }).fill(value)
  await button(page, 'Save profile').click()
  await expect(page.getByText('Profile saved')).toBeVisible()
  await page.reload()
  await button(page, 'Profile').click()
  for (const value of Object.values(fields)) await expect(page.getByText(value, { exact: true })).toBeVisible()
  await button(page, 'Edit profile').click()
  await page.getByLabel('Allergies').fill('Discard this change')
  await button(page, 'Cancel').click()
  await expect(page.getByText(fields.Allergies)).toBeVisible()
  await expect(page.getByText('No caretaker added')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Savita Sharma' })).toBeVisible()
  await button(page, 'हिन्दी').click()
  await expect(page.getByRole('heading', { name: 'आपातकालीन संपर्क' })).toBeVisible()
  await expect(page.getByText(fields['Contact name'])).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
})

test('timeline orders events and expands details from before and after a call reset', async ({ page }) => {
  let journey: Journey = await (await page.request.get('/api/journey')).json()
  async function submit(action: Action) {
    const { id, version, recipient } = journey
    const response = await page.request.post('/api/action', {
      data: { id, version, ...action, role: recipient },
    })
    await expect(response).toBeOK()
    journey = await response.json()
  }
  await submit({ action: 'report', doctorAvailable: true })
  await submit({ action: 'prescribe', prescription: {
    medicine: 'Example A', dosage: 'Example dose', frequency: 'Demo frequency',
    duration: 'Demo duration', instructions: 'Test directions',
  } })
  await submit({ action: 'reply', reply: 'phone' })
  await submit({ action: 'finish', captionOnly: true })
  await submit({ action: 'reset' })
  await submit({ action: 'checkin', checkIn: {
    mood: 1, pain: 0, sleep: 0, appetite: 1, mobility: 2, note: 'Fictional note',
  } })
  await page.goto('/')
  await button(page, 'Health').click()
  const timeline = page.getByRole('region', { name: 'Health timeline' })
  const filter = (name: string) => timeline.getByRole('button', { name, exact: true }).click()
  const summaries = timeline.locator('summary')
  await expect(summaries.first()).toContainText('Daily check-in')
  await summaries.first().press('Enter')
  await expect(timeline.getByText('Mobility · Very difficult')).toBeVisible()
  await expect(timeline.getByText(/Fictional note/)).toBeVisible()
  await filter('Calls')
  await expect(summaries).toHaveCount(3)
  await expect(summaries.first()).toContainText('Callback completed')
  await summaries.first().click()
  await expect(timeline.getByText('Previous call').first()).toBeVisible()
  await expect(timeline.getByText(/Follow-up ·/)).toHaveCount(0)
  await timeline.getByLabel('Timeline order').selectOption('asc')
  await expect(summaries.first()).toContainText('Call received')
  await filter('Prescriptions')
  await expect(summaries).toHaveCount(1)
  await summaries.first().click()
  await expect(timeline.getByText(/Test directions/)).toBeVisible()
  await filter('Readings')
  await summaries.first().click()
  await expect(timeline.locator('details[open]')).toContainText('Blood oxygen')
  await filter('Doses')
  await expect(timeline.getByText('No entries in this category yet.')).toBeVisible()
})
