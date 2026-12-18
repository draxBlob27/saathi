import { expect, test } from '@playwright/test'
import type { Reading } from '../src/api'

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-01-14T10:00:00+05:30'))
  const sample = (measuredAt: string, values: Partial<Reading>): Reading => ({
    source: 'csv', measuredAt, steps: null, heartRate: null, spo2: null, sleepHours: null, ...values,
  })
  const readings = [
    sample('2026-01-14T08:00:00+05:30', { steps: 0, heartRate: 80 }),
    // Earlier on Jan 14 in India, despite the Jan 13 UTC timestamp.
    sample('2026-01-13T21:00:00Z', { steps: 700, heartRate: 90 }),
    sample('2026-01-13T08:00:00+05:30', { steps: 200 }),
    sample('2026-01-12T08:00:00+05:30', { heartRate: 60 }),
    sample('2026-01-11T08:00:00+05:30', { steps: 1000 }),
    sample('2026-01-10T08:00:00+05:30', { steps: 400 }),
    sample('2026-01-07T08:00:00+05:30', { steps: 900, spo2: 98 }),
    sample('2025-12-31T08:00:00+05:30', { sleepHours: 8 }),
  ]
  await page.route('**/api/journey', async route => {
    const response = await route.fetch()
    await route.fulfill({ response, json: { ...await response.json(), readings } })
  })
  await page.goto('/')
})

test('steps use the last daily value in India, count zero and leave gaps in the line', async ({ page }) => {
  const trend = page.locator('#metric-trend')
  const chart = page.getByRole('group', { name: 'Steps per day' })
  await expect(chart.getByRole('button')).toHaveCount(7)
  await expect(chart.getByRole('button', { name: 'Today, 14 Jan, 0 steps', exact: true })).toBeEnabled()
  await expect(chart.getByRole('button', { name: /12 Jan, No reading/ })).toBeDisabled()
  await expect(trend).toContainText('4 of 7 days recorded')
  await expect(trend.getByText('400 steps', { exact: true })).toBeVisible()
  // Both two-day runs must start their own path, with no connecting segment.
  const path = await chart.locator('svg path[fill="none"]').getAttribute('d')
  expect(path?.match(/[A-Za-z]/g)).toEqual(['M', 'C', 'M', 'C'])

  await trend.getByRole('button', { name: '14 days' }).click()
  await expect(chart.getByRole('button')).toHaveCount(14)
  await page.setViewportSize({ width: 320, height: 680 })
  await expect(chart.getByRole('button')).toHaveCount(14)
  const labels = await chart.locator('button > span:last-child:visible').evaluateAll(nodes =>
    nodes.filter(node => node.textContent).map(node => node.getBoundingClientRect().toJSON()))
  expect(labels).toHaveLength(4)
  for (let i = 1; i < labels.length; i++) expect(labels[i].left).toBeGreaterThan(labels[i - 1].right)
  await expect(trend).toContainText('5 of 14 days recorded')
  await expect(trend.getByText('500 steps', { exact: true })).toBeVisible()
})

test('metric selection on mobile respects the chosen range and reports empty periods', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const metrics = page.getByRole('group', { name: 'Latest health metrics' })
  const trend = page.locator('#metric-trend')
  const pulse = metrics.getByRole('button', { name: /Heart rate/ })
  await pulse.click()
  await expect(pulse).toHaveAttribute('aria-pressed', 'true')
  await expect(trend).toContainText('2 of 7 days recorded')
  await expect(trend.getByText('70 bpm', { exact: true })).toBeVisible()
  await metrics.getByRole('button', { name: /Blood oxygen/ }).click()
  await expect(trend).toContainText('No blood oxygen readings in the last 7 days.')
  await expect(trend.locator('.chart')).toHaveCount(0)
  await trend.getByRole('button', { name: '14 days' }).click()
  await expect(trend).toContainText('1 of 14 days recorded')
  await expect(trend.getByRole('button', { name: /7 Jan, 98 %/ })).toBeEnabled()
  await metrics.getByRole('button', { name: /Sleep/ }).click()
  await expect(trend).toContainText('No sleep readings in the last 14 days.')
  await expect(trend.getByRole('button', { name: '14 days', pressed: true })).toBeVisible()
})
