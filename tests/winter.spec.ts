import { expect, test } from '@playwright/test'
import type { Reading } from '../src/api'

test('the identical winter readings invite different questions before the call', async ({ page }) => {
  await page.goto('/')
  const comparison = page.getByRole('region', { name: 'Two winter mornings' })
  await expect(comparison.getByText('Simulated story')).toBeVisible()
  const yesterday = comparison.getByRole('button', { name: 'Yesterday, 620 steps' })
  const today = comparison.getByRole('button', { name: 'Today, 620 steps' })
  await expect(yesterday).toHaveAttribute('aria-pressed', 'true')
  await expect(comparison).toContainText('Did the weather change your plans for a walk?')
  await yesterday.focus()
  await page.keyboard.press('Tab')
  await expect(today).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(today).toHaveAttribute('aria-pressed', 'true')
  await expect(comparison).toContainText('How did you feel when you got up today?')
  await expect(comparison).not.toContainText(/knees|out of bed/)

  await comparison.getByRole('link', { name: 'Go to the call' }).click()
  await expect(page.locator('#patient-call')).toBeFocused()
  await page.getByRole('button', { name: 'Answer call' }).click()
  const skip = page.getByRole('button', { name: 'Skip line' })
  await skip.click()
  await skip.click()
  await expect(comparison).toContainText('Her knees had hurt more for three days.')
  await yesterday.click()
  await expect(comparison).toContainText('Fog kept Savita indoors')
  await expect(comparison.getByRole('link')).toHaveCount(0)
})

test('unrelated readings cannot show the simulation story, even with the same counts', async ({ page }) => {
  await page.route('**/api/journey', async route => {
    const response = await route.fetch()
    const journey = await response.json()
    journey.readings[1].source = 'csv'
    await route.fulfill({ response, json: journey })
  })
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Health overview' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Two winter mornings' })).toHaveCount(0)
  await expect(page.getByRole('group', { name: 'Steps per day' }).getByRole('button', { name: /620 steps/ })).toHaveCount(2)
})

test('a returning visitor can compare saved mornings within the selected IST date range', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-01-14T10:00:00+05:30'))
  const reading = (measuredAt: string, steps: number | null): Reading => ({
    source: 'simulated', measuredAt, steps, heartRate: 75, spo2: null, sleepHours: null,
  })
  const readings = [
    reading('2026-01-14T04:00:00Z', null),
    // Same UTC date, but consecutive calendar dates in India.
    reading('2026-01-07T18:35:00Z', 620),
    reading('2026-01-07T18:25:00Z', 620),
  ]
  await page.route('**/api/journey', async route => {
    const response = await route.fetch()
    await route.fulfill({ response, json: { ...await response.json(), readings } })
  })
  await page.goto('/')
  const comparison = page.getByRole('region', { name: 'Two winter mornings' })
  const trend = page.locator('#metric-trend')
  await expect(trend).toContainText('1 of 7 days recorded')
  await expect(comparison).toHaveCount(0)
  await trend.getByRole('button', { name: '14 days' }).click()
  await expect(comparison.getByRole('button', { name: '7 Jan, 620 steps' })).toBeVisible()
  await comparison.getByRole('button', { name: '8 Jan, 620 steps' }).click()
  await expect(comparison).toContainText('How did you feel when you got up that morning?')
  await expect(trend).toContainText('2 of 14 days recorded')
})

test('Hindi winter comparison fits the standalone Health page with large dark text', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 725 })
  await page.addInitScript(() => localStorage.setItem('saathi.preferences', JSON.stringify({ language: 'hi', large: true, dark: true })))
  await page.goto('/')
  const comparison = page.getByRole('region', { name: 'सर्दियों की दो सुबहें' })
  await comparison.getByRole('button', { name: 'आज, 620 कदम' }).click()
  await expect(comparison).toContainText('आज सुबह उठते समय आपको कैसा लगा?')
  await expect(comparison).toContainText('काल्पनिक कहानी')
  expect(await comparison.evaluate(element => element.scrollWidth)).toBeLessThanOrEqual((await comparison.boundingBox())!.width)
  await page.getByRole('navigation').getByRole('button', { name: 'सेहत', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'मेरी सेहत' })).toBeVisible()
  await expect(comparison).toBeVisible()
  await expect(comparison.getByRole('link')).toHaveCount(0)
})
