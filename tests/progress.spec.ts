import { expect, test, type Page } from '@playwright/test'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

async function expectProgress(page: Page, copy: string) {
  const progress = page.locator('.progress')
  await expect(progress).toHaveCount(1)
  await expect(progress).toHaveRole('status')
  await expect(progress).toBeVisible()
  await expect(progress.locator('.progress-ring')).toBeVisible()
  await expect(progress.locator('.progress-text')).toHaveText(copy)
  await expect(progress.locator('.sr-only')).toHaveText(copy)
}

test('delayed startup announces progress once and background refresh stays quiet', async ({ page }) => {
  const now = Date.now()
  await page.clock.install({ time: now })
  await page.clock.pauseAt(now + 60_000)
  const startup = Promise.withResolvers<void>()
  const refresh = Promise.withResolvers<void>()
  let requests = 0
  await page.route('**/api/journey', async route => {
    requests++
    await (requests === 1 ? startup : refresh).promise
    await route.continue()
  })

  const answer = button(page, 'Answer call')
  const progress = page.locator('.progress')
  try {
    const initial = page.waitForRequest('**/api/journey')
    await page.goto('/', { waitUntil: 'domcontentloaded' })
    await initial
    // Advance browser timers deterministically across the 180 ms display delay.
    await page.clock.runFor(150)
    await expect(progress).toBeHidden()
    await page.clock.runFor(100)
    await expectProgress(page, 'Opening your care journey…')
    await page.clock.runFor(3000)
    await expect(progress.locator('.progress-text')).toHaveText('Loading your latest check-in…')
    await expect(progress.locator('.sr-only')).toHaveText('Opening your care journey…')
    startup.resolve()
    await expect(answer).toBeVisible()
    await expect(progress).toBeHidden()

    const background = page.waitForRequest('**/api/journey')
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await background
    await page.clock.runFor(500)
    await expect(answer).toBeEnabled()
    await expect(progress).toBeHidden()
    const response = page.waitForResponse('**/api/journey')
    refresh.resolve()
    expect((await response).ok()).toBe(true)
    expect(requests).toBe(2)
  } finally {
    startup.resolve()
    refresh.resolve()
  }
})

test('a slow patient save keeps one status inside the dialog and submits only once', async ({ page }) => {
  await page.goto('/')
  await button(page, 'Care setup').click()
  await page.getByRole('button', { name: /Register patient/ }).click()
  await page.getByLabel('Patient name').fill('Jaya Test')
  await page.getByLabel('Age', { exact: true }).fill('64')
  await page.getByLabel('City').fill('Pune')
  await button(page, 'Review details').click()

  const save = Promise.withResolvers<void>()
  const actions: string[] = []
  await page.route('**/api/action', async route => {
    actions.push(route.request().postDataJSON().action)
    await save.promise
    await route.continue()
  })
  const dialog = page.getByRole('dialog')
  try {
    await button(page, 'Confirm patient').dblclick()
    await expectProgress(page, 'Saving patient profile…')
    await expect(dialog.getByRole('status').filter({ hasText: 'Saving patient profile…' })).toBeVisible()
    await expect(button(page, 'Edit details')).toBeDisabled()
    await page.keyboard.press('Escape')
    await expect(dialog).toBeVisible()
  } finally {
    save.resolve()
  }
  await expect(dialog).toContainText('Patient registered')
  await expect(page.locator('.progress')).toBeHidden()
  expect(actions).toEqual(['patient'])
})

test('a failed restore clears progress and leaves the confirmation available for retry', async ({ page }) => {
  await page.goto('/')
  await button(page, 'Care setup').click()
  const restore = button(page, 'Restore sample data')
  await restore.click()
  const failure = Promise.withResolvers<void>()
  await page.route('**/api/action', async route => {
    await failure.promise
    await route.fulfill({ status: 503, json: { detail: 'Sample data temporarily unavailable.' } })
  }, { times: 1 })
  try {
    await restore.click()
    await expectProgress(page, 'Restoring sample data…')
  } finally {
    failure.resolve()
  }
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('alert')).toContainText('Sample data temporarily unavailable.')
  await expect(page.locator('.progress')).toBeHidden()
  await expect(restore).toBeEnabled()
  await restore.click()
  await expect(dialog).toBeHidden()
  await expect(button(page, 'Answer call')).toBeEnabled()
  await expect(page.getByRole('alert')).toHaveCount(0)
})
